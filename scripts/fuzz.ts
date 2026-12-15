// Robustness fuzzer: 300 games where seats are driven by a mix of nextAiAction (AI seats) and random
// "human-like" picks (human seats, plus random junk actions that the engine must ignore cleanly).
// Invariants are checked after EVERY applied action. A mid-game JSON round-trip is also verified:
// the restored state must continue exactly like the original when the RNG state is restored too.
// Usage: npx tsx scripts/fuzz.ts [games=300] [seedBase=1000]

import { createGame, applyAction, currentPlayer, maxRaisable, ownedTiles } from "../src/game/engine";
import { nextAiAction } from "../src/game/ai";
import { garrisonCapacity, armyCapacity } from "../src/game/war";
import { armyTotal } from "../src/game/hero";
import { SPELL_IDS as ALL_SPELL_IDS } from "../src/game/spells";
import { ARMY_CAP } from "../src/game/balance";
import { squadsTotal, UNITS } from "../src/game/units";
import { PERSONALITY_ORDER } from "../src/game/aiWeights";
import type { Action, AiDifficulty, GameState, Rng, SpellId, Stance, Tactic } from "../src/game/types";

const MAX_ACTIONS = 20000; // hard cap per game
const MAX_STALL = 400; // consecutive actions without any log/event progress = stuck
const HUMAN_STREAK_LIMIT = 200; // a human seat making this many random picks in a row gets an autopilot pick

/** Seeded RNG whose internal state can be saved and restored (used for the round-trip check). */
interface SeededRng {
  (): number;
  state: number;
}
function makeRng(seed: number): SeededRng {
  const f = (() => {
    f.state = (f.state + 0x6d2b79f5) | 0;
    let t = Math.imul(f.state ^ (f.state >>> 15), 1 | f.state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }) as SeededRng;
  f.state = seed >>> 0;
  return f;
}

/** Every spell of the redesign (spells are priced in gold; the fuzzer casts them with random targets) */
const SPELL_IDS: SpellId[] = [...ALL_SPELL_IDS];
const STANCES: Stance[] = ["shieldwall", "counter", "skirmish"];
const TACTICS: Tactic[] = ["charge", "flank", "barrage"];
const UNIT_IDS = Object.keys(UNITS);

function pick<T>(rng: Rng, xs: readonly T[]): T {
  return xs[Math.floor(rng() * xs.length)];
}
function int(rng: Rng, lo: number, hi: number): number {
  return lo + Math.floor(rng() * (hi - lo + 1));
}

/**
 * Human-like random choice. Mostly plausible actions for the current situation, plus some junk (out-of-range
 * numbers, unknown ids, wrong-phase actions). The engine must ignore every one of them without throwing.
 */
function humanAction(s: GameState, rng: Rng): Action {
  const p = currentPlayer(s);
  const owned = ownedTiles(s, p.id);
  const tileChoice = (): number => (owned.length && rng() < 0.6 ? pick(rng, owned) : int(rng, 0, 39));
  const junk = rng() < 0.2;
  if (junk) {
    const j = int(rng, 0, 9);
    if (j === 0) return { type: "recruit", unit: pick(rng, [...UNIT_IDS, "bogus_unit"]), count: int(rng, -2, 12), to: rng() < 0.5 ? "army" : "garrison" };
    if (j === 1) return { type: "cast", spell: pick(rng, [...SPELL_IDS, "nope" as SpellId]), targetTile: int(rng, -3, 45), targetPlayer: int(rng, 0, 7) };
    if (j === 2) return { type: "build", tile: int(rng, -1, 41) };
    if (j === 3) return { type: "auctionBid", amount: pick(rng, [-50, 0, 1, 1e6, NaN]) };
    if (j === 4) return { type: "invade", tactic: pick(rng, [...TACTICS, "nuke" as Tactic]) };
    if (j === 5) return { type: "ultimate", targetPlayer: int(rng, 0, 9) };
    if (j === 6) return { type: "setStance", stance: pick(rng, [...STANCES, "wrong" as Stance]) };
    if (j === 7) return { type: "mortgage", tile: int(rng, 0, 45) };
    if (j === 8) return { type: "proposeTrade", offer: { from: int(rng, 0, 5), to: int(rng, 0, 5), cashFrom: int(rng, 0, 900), cashTo: int(rng, 0, 900), tilesFrom: [tileChoice()], tilesTo: [int(rng, 0, 39)] } };
    return { type: "scout" };
  }
  const plausible: Action[] = [
    { type: "roll" },
    { type: "endTurn" },
    { type: "buy" },
    { type: "declineBuy" },
    { type: "payRent" },
    { type: "invade", tactic: pick(rng, TACTICS) },
    { type: "scout" },
    { type: "payJailFine" },
    { type: "useJailCard" },
    { type: "auctionBid", amount: int(rng, 10, 400) },
    { type: "auctionPass" },
    { type: "acceptTrade" },
    { type: "rejectTrade" },
    { type: "duelForRing" },
    { type: "declineRingDuel" },
    { type: "destroyRing" },
    { type: "build", tile: tileChoice() },
    { type: "sellHouse", tile: tileChoice() },
    { type: "mortgage", tile: tileChoice() },
    { type: "unmortgage", tile: tileChoice() },
    { type: "recruit", unit: pick(rng, UNIT_IDS), count: int(rng, 1, 4), to: rng() < 0.5 ? "army" : "garrison" },
    { type: "setStance", stance: pick(rng, STANCES) },
    { type: "cast", spell: pick(rng, SPELL_IDS), targetTile: tileChoice(), targetPlayer: int(rng, 0, 3) },
    { type: "ultimate", targetPlayer: int(rng, 0, 3) },
    { type: "payRent" },
  ];
  return pick(rng, plausible);
}

interface Stats {
  games: number;
  ok: number;
  stuck: number;
  actions: number;
  refusedJunk: number;
  autopilot: number;
  roundTripChecks: number;
  roundTripFailures: number;
  endings: Record<string, number>;
  rounds: number[];
}

/** Invariants of a state (throws on the first violation). */
function checkState(s: GameState, ctx: string): void {
  const fail = (msg: string): never => {
    throw new Error(`${msg} [${ctx}] phase=${s.phase} pending=${JSON.stringify(s.pending)}`);
  };
  for (const p of s.players) {
    if (!Number.isInteger(p.cash)) fail(`tiền không nguyên ${p.name}=${p.cash}`);
    if (p.bankrupt) {
      if (p.cash !== 0) fail(`phá sản nhưng còn tiền ${p.name}=${p.cash}`);
      if (p.army.length) fail(`phá sản nhưng còn quân ${p.name}`);
    } else if (p.cash < 0) fail(`tiền âm ${p.name}=${p.cash}`);
    if (p.pp !== 0) fail(`PP phải bằng 0 (đã bỏ PP) ${p.name}=${p.pp}`);
    if (p.hero.level !== 1) fail(`cấp anh hùng phải cố định 1 ${p.name}=${p.hero.level}`);
    if (p.position < 0 || p.position > 39) fail(`vị trí sai ${p.name}=${p.position}`);
    for (const q of p.army) if (!Number.isInteger(q.count) || q.count < 0) fail(`quân số sai ${p.name}`);
    if (armyTotal(p.army) > armyCapacity()) fail(`đạo quân vượt sức chứa ${p.name}`);
    if (armyCapacity() !== ARMY_CAP) fail(`sức chứa đạo quân không phải ARMY_CAP`);
  }
  s.tiles.forEach((t, i) => {
    if (!Number.isInteger(t.houses) || t.houses < 0 || t.houses > 5) fail(`houses ô ${i}=${t.houses}`);
    if (t.protectedRounds < 0 || t.protectedRounds > 3) fail(`protectedRounds ô ${i}=${t.protectedRounds}`);
    if (t.wardCooldown < 0) fail(`wardCooldown âm ô ${i}`);
    for (const q of t.garrison) if (!Number.isInteger(q.count) || q.count <= 0) fail(`đồn trú số sai ô ${i}`);
    if (t.owner === null) {
      if (t.garrison.length) fail(`ô ${i} không chủ nhưng có đồn trú`);
      if (t.mortgaged || t.houses) fail(`ô ${i} không chủ nhưng có nhà/thế chấp`);
    } else {
      if (t.owner < 0 || t.owner >= s.players.length) fail(`chủ ô ${i} không hợp lệ`);
      if (s.players[t.owner].bankrupt) fail(`ô ${i} thuộc người đã phá sản`);
      if (squadsTotal(t.garrison) > garrisonCapacity(t.houses)) fail(`đồn trú vượt sức chứa ô ${i}`);
    }
  });
  const alive = s.players.filter((p) => !p.bankrupt).length;
  if (s.phase === "gameover") {
    if (s.winner === null) fail("gameover không có người thắng");
    else if (!s.players[s.winner]) fail("winner không hợp lệ");
  } else {
    if (s.winner !== null) fail("có winner nhưng chưa gameover");
    if (alive < 2) fail("chưa gameover nhưng chỉ còn <2 người chơi");
  }
  if (s.ringBearer !== null && s.players[s.ringBearer].bankrupt) fail("Nhẫn ở tay người phá sản");
  if (s.ringQuest && s.ringQuest.bearer !== s.ringBearer) fail("ringQuest không khớp ringBearer");
  if (s.nazgul.tile < 0 || s.nazgul.tile > 39) fail("vị trí Nazgûl sai");
  if (s.pending?.type === "siege" && s.tiles[s.pending.tile].owner !== s.pending.owner) {
    fail("siege: chủ ô đã đổi");
  }
  if (s.pending?.type === "siege" && s.pending.owner === s.current) fail("siege trên ô của chính người đang đi");
}

/**
 * The pending state must be resolvable: the player who has to act can clear it with a legal choice.
 * Checked structurally (participants alive, amounts coverable) rather than by trying every action.
 */
function checkResolvable(s: GameState, ctx: string): void {
  if (s.phase === "gameover") return;
  const fail = (msg: string): never => {
    throw new Error(`không giải quyết được: ${msg} [${ctx}] pending=${JSON.stringify(s.pending)}`);
  };
  const pd = s.pending;
  if (pd) {
    switch (pd.type) {
      case "buy":
        if (s.tiles[pd.tile].owner !== null) fail("ô đã có chủ");
        break;
      case "auction":
        if (s.players[pd.turn]?.bankrupt) fail("người được đặt giá đã phá sản");
        break;
      case "siege":
        if (currentPlayer(s).bankrupt) fail("người vây hãm đã phá sản");
        break;
      case "ringDuel":
        if (s.ringBearer !== pd.bearer) fail("Nhẫn không còn ở người thách đấu");
        break;
      case "debt": {
        const p = currentPlayer(s);
        if (p.cash < pd.amount && p.cash + maxRaisable(s, p) < pd.amount) fail("nợ không thể gom đủ");
        break;
      }
    }
  }
  if (s.trade && (s.players[s.trade.to]?.bankrupt || s.players[s.trade.from]?.bankrupt)) {
    fail("giao dịch với người đã phá sản");
  }
}

/** Plays one game. Returns the final state (phase gameover or the action cap) and bookkeeping. */
function playGame(seed: number, stats: Stats): void {
  const gameRng = makeRng(seed);
  const aiRng = makeRng(seed ^ 0x9e3779b9);
  const humanRng = makeRng(seed ^ 0x85ebca6b);
  const seats = 4;
  const humanSeat = seed % seats; // one fixed seat is human in every game ...
  const humanIsPlayer = seed % 3 !== 0; // ... except on every third game (all AI)
  const configs = Array.from({ length: seats }, (_, i) => ({
    name: `P${i}`,
    isAI: !(humanIsPlayer && i === humanSeat),
    ai: { personality: PERSONALITY_ORDER[i], difficulty: ((seed + i) % 3) as AiDifficulty },
  }));
  let s = createGame(configs, gameRng);
  checkState(s, `seed=${seed} init`);

  const snapshotAt = 150 + (seed % 200); // mid-game snapshot for the round-trip check
  let snapshot: { json: string; gameRng: number; aiRng: number; humanRng: number } | null = null;
  let stall = 0;
  let humanStreak = 0;
  let actions = 0;
  let ringWin = false;
  const recent: string[] = [];

  while (s.phase !== "gameover") {
    if (actions >= MAX_ACTIONS) {
      throw new Error(
        `vượt ${MAX_ACTIONS} hành động: seed=${seed} vòng=${s.turnNumber} phase=${s.phase} current=${s.current} pending=${JSON.stringify(s.pending)} trade=${JSON.stringify(s.trade)} gần nhất=${recent.join(" | ")}`,
      );
    }
    const ctx = `seed=${seed} action#${actions}`;
    // the actor is the bidder during an auction, the trade target while a trade waits, otherwise the current player
    const p = s.pending?.type === "auction" ? s.players[s.pending.turn] : s.trade ? s.players[s.trade.to] : currentPlayer(s);
    let action: Action | null = null;
    const useAi = p.isAI || humanStreak >= HUMAN_STREAK_LIMIT;
    if (!p.isAI && humanStreak >= HUMAN_STREAK_LIMIT) stats.autopilot++;
    if (useAi) {
      action = nextAiAction(s, aiRng);
      if (!action && p.isAI) {
        throw new Error(`AI không có hành động: ${ctx} người chơi=${p.name} bankrupt=${p.bankrupt} phase=${s.phase} trade=${JSON.stringify(s.trade)} pending=${JSON.stringify(s.pending)}`);
      }
      // a human seat on autopilot without an AI choice (e.g. a human bidder) falls back to a random pick
      if (!action) action = humanAction(s, humanRng);
      if (!p.isAI) humanStreak = 0;
    } else {
      action = humanAction(s, humanRng);
      humanStreak++;
    }

    const before = s;
    // the engine must not throw for any action a human or the AI can send
    let next: GameState;
    try {
      next = applyAction(s, action, gameRng);
    } catch (e) {
      throw new Error(`applyAction ném lỗi: ${(e as Error).message} | action=${JSON.stringify(action)} [${ctx}]`);
    }
    if (next === before || (next.logSeq === before.logSeq && next.events.length === 0)) stats.refusedJunk++;
    checkState(next, `${ctx} action=${JSON.stringify(action)} trước=[${before.phase},cur=${before.current},pend=${JSON.stringify(before.pending)},pos=${p.position}] sự kiện=${JSON.stringify(next.events.map((e) => e.type + (e.type === "move" ? `${e.from}->${e.to}` : "")))}`);
    checkResolvable(next, `${ctx} action=${JSON.stringify(action)}`);

    if (next.logSeq === before.logSeq) {
      stall++;
      if (stall > MAX_STALL) throw new Error(`không tiến triển ${MAX_STALL} hành động: ${ctx}`);
    } else {
      stall = 0;
    }
    if (next.current !== before.current || next.phase !== before.phase) humanStreak = 0;

    s = next;
    actions++;
    if (next.events.some((e) => e.type === "ringDestroyed")) ringWin = true;
    recent.push(`${p.name}:${JSON.stringify(action)}→${next.phase}/${next.turnNumber}`);
    if (recent.length > 6) recent.shift();
    stats.actions++;

    if (actions === snapshotAt && snapshot === null) {
      snapshot = { json: JSON.stringify(s), gameRng: gameRng.state, aiRng: aiRng.state, humanRng: humanRng.state };
    }
  }

  // round-trip check: restore the mid-game snapshot and continue both branches with the same RNG state
  if (snapshot) {
    stats.roundTripChecks++;
    const restored: GameState = JSON.parse(snapshot.json);
    const reJson = JSON.stringify(restored);
    if (reJson !== snapshot.json) {
      stats.roundTripFailures++;
      throw new Error(`JSON round-trip không khớp: seed=${seed}`);
    }
    const a = makeRng(0);
    const b = makeRng(0);
    const ga = makeRng(0);
    const gb = makeRng(0);
    a.state = snapshot.aiRng;
    b.state = snapshot.aiRng;
    ga.state = snapshot.gameRng;
    gb.state = snapshot.gameRng;
    // rebuild the original mid-game state from the same JSON, then continue both with identical RNG states
    let left: GameState = JSON.parse(snapshot.json);
    let right: GameState = restored;
    for (let i = 0; i < 60 && left.phase !== "gameover"; i++) {
      const act = nextAiAction(left, a);
      if (!act) break;
      left = applyAction(left, act, ga);
      const act2 = nextAiAction(right, b);
      if (JSON.stringify(act2) !== JSON.stringify(act)) throw new Error(`hành động khác nhau sau khi khôi phục: seed=${seed} i=${i}`);
      right = applyAction(right, act2 ?? act, gb);
      if (JSON.stringify(left) !== JSON.stringify(right)) {
        stats.roundTripFailures++;
        throw new Error(`tương lai khác nhau sau khi khôi phục (cùng RNG): seed=${seed} i=${i}`);
      }
    }
  }

  stats.games++;
  stats.rounds.push(s.turnNumber);
  const ending = ringWin ? "ring" : s.phase === "gameover" ? "bankrupt/last" : "unfinished";
  stats.endings[ending] = (stats.endings[ending] ?? 0) + 1;
  stats.ok++;
}

// ------------------------------------------------------------------ main
const GAMES = Number(process.argv[2] ?? 300);
const SEED_BASE = Number(process.argv[3] ?? 1000);
const stats: Stats = {
  games: 0,
  ok: 0,
  stuck: 0,
  actions: 0,
  refusedJunk: 0,
  autopilot: 0,
  roundTripChecks: 0,
  roundTripFailures: 0,
  endings: {},
  rounds: [],
};
const failures: string[] = [];
for (let g = 0; g < GAMES; g++) {
  try {
    playGame(SEED_BASE + g, stats);
  } catch (e) {
    stats.stuck++;
    failures.push((e as Error).message);
  }
}
const sorted = [...stats.rounds].sort((a, b) => a - b);
console.log(`Fuzz: ${stats.ok}/${GAMES} ván không vi phạm bất biến (${stats.stuck} lỗi).`);
console.log(`Hành động: ${stats.actions} (trung bình ${(stats.actions / Math.max(1, stats.games)).toFixed(0)}/ván), không có tác dụng: ${stats.refusedJunk}`);
console.log(`Số vòng: trung vị ${sorted[Math.floor(sorted.length / 2)] ?? 0}, dài nhất ${sorted[sorted.length - 1] ?? 0}`);
console.log(`Kết thúc: ${Object.entries(stats.endings).map(([k, v]) => `${k}=${v}`).join(", ")}`);
console.log(`Người chơi người thật tự động (chống treo): ${stats.autopilot} lần`);
console.log(`Kiểm tra JSON round-trip: ${stats.roundTripChecks} (lỗi: ${stats.roundTripFailures})`);
for (const f of failures.slice(0, 10)) console.error("❌ " + f);
if (failures.length > 0) process.exitCode = 1;
