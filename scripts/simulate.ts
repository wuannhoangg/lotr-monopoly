// Headless simulation: 2..6 AI players play full games. Checks the structural invariants after EVERY action and
// prints aggregate war/ring statistics.
// Usage: npm run simulate -- [seed] [games] [difficulty] [--rules=standard|quick] [--players=2..6] [--teams]

import { createGame, applyAction, netWorth, currentPlayer } from "../src/game/engine";
import { nextAiAction } from "../src/game/ai";
import { armyCapacity, garrisonCapacity } from "../src/game/war";
import { armyTotal } from "../src/game/hero";
import { squadsTotal } from "../src/game/units";
import { PERSONALITY_ORDER } from "../src/game/aiWeights";
import { RULE_PRESETS, type GameRules } from "../src/game/rules";
import { teamModeLabel, teamModeSupported } from "../src/game/teams";
import { MAX_PLAYERS, MIN_PLAYERS } from "../src/game/limits";
import type { Action, AiDifficulty, GameEvent, GameState, Rng } from "../src/game/types";

const AI_NAMES = ["AI·Đỏ", "AI·Lam", "AI·Vàng", "AI·Tím", "AI·Ngọc", "AI·Hồng"];

/** Reproducible pseudo-random number generator (mulberry32) */
function makeRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const MAX_ACTIONS = 20000; // hard cap per game: hitting it counts as a stuck game
const MAX_NO_EVENT_RUN = 300; // consecutive actions without any event = refused/looping AI
const MAX_ROUNDS = 300; // safety net: longer games are judged by net worth (reported separately)
const MAX_SKIP_GAP = 8; // a living player must get a turn at least every 8 rounds

type Ending = "ring" | "bankrupt" | "timeUp" | "rounds";

interface GameStats {
  actions: number;
  rounds: number;
  battles: number;
  captures: number;
  holds: number;
  sieges: number; // siege offers (a player stands on an opponent's unprotected tile)
  undefended: number; // battles against an empty garrison
  spells: Record<string, number>;
  ringQuests: number;
  ringWins: number;
  ringDuels: number;
  ringLost: number;
  nazgulAttacks: number;
  recruits: number;
  bankruptcies: number;
  ended: Ending;
  reason?: string;
  winnerTeam?: number | null;
}

/** Structural invariants that must hold after every action. Throws on the first violation. */
function checkInvariants(s: GameState, seed: number, lastAction: Action | null): void {
  const fail = (msg: string): never => {
    throw new Error(
      `${msg} | seed=${seed} action=${JSON.stringify(lastAction)} phase=${s.phase} pending=${JSON.stringify(s.pending)}`,
    );
  };
  if (!Array.isArray(s.events)) fail("events không phải mảng");
  for (const p of s.players) {
    if (p.bankrupt) {
      if (p.cash !== 0) fail(`người chơi phá sản vẫn có tiền ${p.name}=${p.cash}`);
    } else if (p.cash < 0) {
      fail(`tiền âm ${p.name}=${p.cash}`);
    }
    if (p.hero.level !== 1) fail(`cấp anh hùng phải cố định 1 (redesign): ${p.name}=${p.hero.level}`);
    if (p.skipTurns < 0 || p.skipTurns > 3) fail(`skipTurns ngoài khoảng: ${p.name}=${p.skipTurns}`);
    if (p.pp !== 0) fail(`PP phải luôn bằng 0 (redesign): ${p.name}=${p.pp}`);
    if ((p.ultimateCooldown ?? 0) < 0) fail(`hồi đại chiêu âm: ${p.name}`);
    for (const [k, v] of Object.entries(p.spellCooldown ?? {})) {
      if ((v ?? 0) < 0) fail(`hồi phép âm: ${p.name} ${k}=${v}`);
    }
    if ((p.freeCastsLeft ?? 0) < 0) fail(`lượt phép miễn phí âm: ${p.name}`);
    for (const q of p.army) {
      if (!Number.isInteger(q.count) || q.count < 0) fail(`quân đội số lượng sai: ${p.name} ${q.unit}=${q.count}`);
    }
    if (armyTotal(p.army) > armyCapacity()) {
      fail(`đạo quân vượt sức chứa: ${p.name} ${armyTotal(p.army)}/${armyCapacity()}`);
    }
  }
  s.tiles.forEach((t, i) => {
    if (t.protectedRounds < 0 || t.protectedRounds > 3) fail(`protectedRounds ô ${i} = ${t.protectedRounds}`);
    if (t.wardCooldown < 0) fail(`wardCooldown âm ô ${i}`);
    if (t.houses < 0 || t.houses > 5) fail(`houses ô ${i} = ${t.houses}`);
    for (const q of t.garrison) {
      if (!Number.isInteger(q.count) || q.count < 0) fail(`đồn trú số lượng sai ô ${i}: ${q.unit}=${q.count}`);
    }
    if (t.owner === null && t.garrison.length > 0) fail(`ô ${i} không có chủ nhưng có đồn trú`);
    if (t.owner !== null) {
      if (s.players[t.owner].bankrupt) fail(`ô ${i} thuộc người đã phá sản`);
      if (squadsTotal(t.garrison) > garrisonCapacity(t.houses)) {
        fail(`đồn trú vượt sức chứa ô ${i}: ${squadsTotal(t.garrison)}/${garrisonCapacity(t.houses)}`);
      }
    }
  });
  if (s.ringBearer !== null) {
    const holder = s.players[s.ringBearer];
    if (!holder || holder.bankrupt) fail(`ringBearer không hợp lệ: ${s.ringBearer}`);
  }
  if (s.ringQuest) {
    if (s.ringQuest.bearer !== s.ringBearer) fail("ringQuest.bearer khác ringBearer");
    if (s.ringQuest.roundsLeft < 1 || s.ringQuest.roundsLeft > 3) fail(`roundsLeft sai: ${s.ringQuest.roundsLeft}`);
  }
  if (s.nazgul.tile < 0 || s.nazgul.tile > 39) fail(`vị trí Nazgûl sai: ${s.nazgul.tile}`);
  if (s.pending?.type === "siege") {
    const t = s.tiles[s.pending.tile];
    if (t.owner === null || t.owner !== s.pending.owner) fail("siege trên ô không thuộc chủ đang chờ");
    if (t.protectedRounds > 0 || t.mortgaged) fail("siege trên ô được bảo hộ hoặc thế chấp");
  }
  if (s.phase === "gameover" && s.winner === null) fail("gameover mà không có người thắng");
  if (s.winner !== null && s.phase !== "gameover") fail("có người thắng nhưng chưa gameover");
}

function countEvent(stats: GameStats, ev: GameEvent): void {
  switch (ev.type) {
    case "battle":
      stats.battles += 1;
      if (ev.result.captured) stats.captures += 1;
      else stats.holds += 1;
      if (ev.result.rounds[0]?.defPower === 0) stats.undefended += 1;
      break;
    case "spell":
      stats.spells[ev.spell] = (stats.spells[ev.spell] ?? 0) + 1;
      break;
    case "ringQuest":
      if (ev.roundsLeft === 3) stats.ringQuests += 1;
      break;
    case "ringDuel":
      stats.ringDuels += 1;
      break;
    case "ringDestroyed":
      stats.ringWins += 1;
      break;
    case "ring":
      if (ev.reason === "lost") stats.ringLost += 1;
      break;
    case "nazgul":
      if (ev.attacked !== null) stats.nazgulAttacks += 1;
      break;
    case "recruit":
      stats.recruits += 1;
      break;
    case "bankrupt":
      stats.bankruptcies += 1;
      break;
  }
}

function simulate(seed: number, rules: GameRules, quickMaxTurns: number, playerCount: number): { winner: string; winnerPlayer: number | null; stats: GameStats; logTail: string[] } {
  const rng = makeRng(seed);
  // AI seats: personality round-robin (Chiến binh, Thương gia, Pháp sư, Thủ thành), difficulty from argv[3] (default 1)
  let state: GameState = createGame(
    Array.from({ length: playerCount }, (_, i) => ({
      name: AI_NAMES[i % AI_NAMES.length],
      isAI: true,
      ai: { personality: PERSONALITY_ORDER[i % PERSONALITY_ORDER.length], difficulty: DIFFICULTY },
    })),
    rng,
    rules,
  );
  checkInvariants(state, seed, null);

  const stats: GameStats = {
    actions: 0,
    rounds: 0,
    battles: 0,
    captures: 0,
    holds: 0,
    sieges: 0,
    undefended: 0,
    spells: {},
    ringQuests: 0,
    ringWins: 0,
    ringDuels: 0,
    ringLost: 0,
    nazgulAttacks: 0,
    recruits: 0,
    bankruptcies: 0,
    ended: "rounds",
  };
  const lastSeen = state.players.map(() => state.turnNumber);
  let stall = 0;
  let noEventRun = 0;
  let endedByRing = false;

  while (state.phase !== "gameover") {
    if (stats.actions >= MAX_ACTIONS) {
      throw new Error(`vượt ${MAX_ACTIONS} hành động (kẹt): seed=${seed} pending=${JSON.stringify(state.pending)}`);
    }
    if (state.turnNumber > MAX_ROUNDS) break; // overlong: judged by net worth below

    if (rules.preset === "quick" && state.turnNumber > quickMaxTurns) {
      const next = applyAction(state, { type: "timeUp" }, rng);
      checkInvariants(next, seed, { type: "timeUp" });
      for (const ev of next.events) countEvent(stats, ev);
      state = next;
      stats.actions++;
      break;
    }

    const action = nextAiAction(state, rng);
    if (!action) {
      const p = currentPlayer(state);
      const owned = state.tiles
        .map((t, i) => ({ i, t }))
        .filter(({ t }) => t.owner === p.id)
        .map(({ i, t }) => `${i}:h${t.houses}${t.mortgaged ? "M" : ""}`)
        .join(" ");
      throw new Error(
        `AI bị kẹt: seed=${seed} người chơi=${p.name} tiền=${p.cash} phase=${state.phase} pending=${JSON.stringify(state.pending)} ô=[${owned}]`,
      );
    }
    const next = applyAction(state, action, rng);
    checkInvariants(next, seed, action);
    if (next.pending?.type === "siege" && state.pending?.type !== "siege") stats.sieges += 1;

    // liveness: every effective action writes a log line; no log growth means no progress at all
    if (next.logSeq === state.logSeq) {
      stall++;
      if (stall > 50) throw new Error(`trạng thái không tiến triển: seed=${seed} action=${JSON.stringify(action)}`);
    } else {
      stall = 0;
    }
    // refusals also write a log line, so also guard against long runs of actions that produce no event
    if (next.events.length === 0) {
      noEventRun++;
      if (noEventRun > MAX_NO_EVENT_RUN) {
        throw new Error(
          `AI lặp hành động không có hiệu lực: seed=${seed} action=${JSON.stringify(action)} phase=${next.phase}`,
        );
      }
    } else {
      noEventRun = 0;
    }

    // a living player must not be skipped forever (Eye of Sauron)
    if (next.current !== state.current) lastSeen[next.current] = next.turnNumber;
    for (const p of next.players) {
      if (!p.bankrupt && next.turnNumber - lastSeen[p.id] > MAX_SKIP_GAP) {
        throw new Error(`người chơi ${p.name} bị bỏ lượt quá lâu (từ vòng ${lastSeen[p.id]}): seed=${seed}`);
      }
    }

    for (const ev of next.events) {
      countEvent(stats, ev);
      if (ev.type === "ringDestroyed") endedByRing = true;
    }
    state = next;
    stats.actions++;
  }

  stats.rounds = state.turnNumber;
  if (state.phase === "gameover") {
    stats.ended = state.winReason === "timeUp" ? "timeUp" : endedByRing ? "ring" : "bankrupt";
    stats.reason = state.winReason ?? (endedByRing ? "ring" : "bankrupt");
  }

  let winnerName: string;
  if (state.winner !== null) {
    winnerName = state.players[state.winner].name;
  } else {
    const alive = state.players.filter((p) => !p.bankrupt);
    const richest = alive.sort((a, b) => netWorth(state, b) - netWorth(state, a))[0];
    winnerName = `${richest.name} (quá giới hạn mô phỏng, xét theo tài sản ròng)`;
  }
  stats.winnerTeam = state.winnerTeam ?? null;
  return { winner: winnerName, winnerPlayer: state.winner, stats, logTail: state.log.slice(-8) };
}

const args = process.argv.slice(2);
const rulesArg = args.find((arg) => arg.startsWith("--rules="));
const rulesName = rulesArg?.slice("--rules=".length) ?? (args[args.indexOf("--rules") + 1] ?? "standard");
const playersArg = args.find((arg) => arg.startsWith("--players="));
const playersRaw = Number(playersArg?.slice("--players=".length) ?? (args[args.indexOf("--players") + 1] ?? 4));
if (!Number.isInteger(playersRaw) || playersRaw < MIN_PLAYERS || playersRaw > MAX_PLAYERS) {
  console.error(`--players phải là số nguyên từ ${MIN_PLAYERS} đến ${MAX_PLAYERS} (nhận ${playersArg ?? "?"})`);
  process.exit(1);
}
const PLAYERS = playersRaw;
const teamsRequested = args.includes("--teams");
const teamsActive = teamsRequested && teamModeSupported(PLAYERS);
const rules = { ...RULE_PRESETS[rulesName === "quick" ? "quick" : "standard"], teams: teamsActive };
const maxTurnsArg = args.find((arg) => arg.startsWith("--max-turns="));
const quickMaxTurns = Number(maxTurnsArg?.slice("--max-turns=".length) ?? 160);
const positional = args.filter(
  (arg, i) =>
    !arg.startsWith("--") &&
    !(i > 0 && (args[i - 1] === "--rules" || args[i - 1] === "--players")),
);
const seed = Number(positional[0] ?? Date.now() % 100000);
const games = Number(positional[1] ?? 1);
const DIFFICULTY = Number(positional[2] ?? 1) as AiDifficulty;

interface Aggregate {
  ok: number;
  stuck: number;
  rounds: number[];
  endings: Record<Ending, number>;
  reasons: Record<string, number>;
  winnerSeats: number[];
  teamWins: number[];
  gamesWithBattles: number;
  totals: Omit<GameStats, "rounds" | "ended" | "spells"> & { spells: Record<string, number> };
}

const agg: Aggregate = {
  ok: 0,
  stuck: 0,
  rounds: [],
  endings: { ring: 0, bankrupt: 0, timeUp: 0, rounds: 0 },
  reasons: {},
  winnerSeats: Array.from({ length: PLAYERS }, () => 0),
  teamWins: [0, 0],
  gamesWithBattles: 0,
  totals: {
    actions: 0,
    battles: 0,
    captures: 0,
    holds: 0,
    sieges: 0,
    undefended: 0,
    ringQuests: 0,
    ringWins: 0,
    ringDuels: 0,
    ringLost: 0,
    nazgulAttacks: 0,
    recruits: 0,
    bankruptcies: 0,
    spells: {},
  },
};

for (let g = 0; g < games; g++) {
  const s = seed + g;
  try {
    const r = simulate(s, rules, quickMaxTurns, PLAYERS);
    agg.ok++;
    agg.rounds.push(r.stats.rounds);
    agg.endings[r.stats.ended]++;
    { const k = r.stats.reason ?? "-"; agg.reasons[k] = (agg.reasons[k] ?? 0) + 1; }
    if (r.winnerPlayer !== null) agg.winnerSeats[r.winnerPlayer]++;
    if (r.stats.winnerTeam !== null && r.stats.winnerTeam !== undefined) agg.teamWins[r.stats.winnerTeam]++;
    if (r.stats.battles > 0) agg.gamesWithBattles++;
    const t = agg.totals;
    t.actions += r.stats.actions;
    t.battles += r.stats.battles;
    t.captures += r.stats.captures;
    t.holds += r.stats.holds;
    t.undefended += r.stats.undefended;
    t.sieges += r.stats.sieges;
    t.ringQuests += r.stats.ringQuests;
    t.ringWins += r.stats.ringWins;
    t.ringDuels += r.stats.ringDuels;
    t.ringLost += r.stats.ringLost;
    t.nazgulAttacks += r.stats.nazgulAttacks;
    t.recruits += r.stats.recruits;
    t.bankruptcies += r.stats.bankruptcies;
    for (const [k, v] of Object.entries(r.stats.spells)) t.spells[k] = (t.spells[k] ?? 0) + v;
    console.log(
      `✅ seed=${s} người thắng=${r.winner} số vòng=${r.stats.rounds} kết thúc=${r.stats.ended} trận=${r.stats.battles} (chiếm ${r.stats.captures}) phép=${Object.values(r.stats.spells).reduce((a, b) => a + b, 0)} sự kiện Nhẫn=${r.stats.ringDuels + r.stats.ringQuests}`,
    );
    if (games === 1) {
      console.log("--- Cuối nhật ký ván đấu ---");
      for (const line of r.logTail) console.log("  " + line);
    }
  } catch (e) {
    agg.stuck++;
    console.error(`❌ seed=${s} thất bại:`, (e as Error).message);
    process.exitCode = 1;
  }
}

const n = agg.ok;
const avg = (x: number) => (n ? (x / n).toFixed(2) : "-");
const t = agg.totals;
const sortedRounds = [...agg.rounds].sort((a, b) => a - b);
const median = sortedRounds.length ? sortedRounds[Math.floor(sortedRounds.length / 2)] : 0;
const teamLabel = teamsRequested ? teamModeLabel(PLAYERS) : null;
const teamNote = teamsRequested && !teamsActive ? `, luật đội bị tắt với ${PLAYERS} người` : teamLabel ? `, ${teamLabel}` : "";
console.log(`Luật=${rules.preset}, ${PLAYERS} người${teamNote}${rules.preset === "quick" ? `, timeUp sau ${quickMaxTurns} lượt` : ""}`);
console.log(`Hoàn thành ${agg.ok}/${games} ván.${agg.stuck ? ` Kẹt/lỗi: ${agg.stuck}.` : ""}`);
console.log("--- Thống kê tổng hợp ---");
console.log(
  `Số vòng: trung bình ${avg(agg.rounds.reduce((a, b) => a + b, 0))}, trung vị ${median}, dài nhất ${sortedRounds[sortedRounds.length - 1] ?? 0}`,
);
console.log(
  `Kết thúc: thắng bằng Nhẫn ${agg.endings.ring}, phá sản ${agg.endings.bankrupt}, timeUp ${agg.endings.timeUp}, quá ${MAX_ROUNDS} vòng ${agg.endings.rounds}`,
);
console.log(`Lý do thắng (winReason): ${Object.entries(agg.reasons).map(([k, v]) => `${k}=${v}`).join(", ")}`);
console.log(`Thắng theo ghế: ${agg.winnerSeats.map((wins, i) => `${i}=${wins} (${n ? ((100 * wins) / n).toFixed(1) : "-"}%)`).join(", ")}`);
if (teamsActive) console.log(`Thắng theo đội: ${agg.teamWins.map((wins, i) => `${i}=${wins} (${n ? ((100 * wins) / n).toFixed(1) : "-"}%)`).join(", ")}`);
console.log(
  `Chiến trận: ${t.battles} trận (${avg(t.battles)}/ván), ${agg.gamesWithBattles}/${n} ván có trận. ` +
    `Chiếm được ${t.captures} (${t.battles ? ((100 * t.captures) / t.battles).toFixed(1) : "-"}% số trận), giữ được ${t.holds}`,
);
console.log(`Trận đánh vào đồn trú trống: ${t.undefended}/${t.battles}`);
console.log(`Đề nghị vây hãm: ${t.sieges}, tấn công được chấp nhận: ${t.battles} (${t.sieges ? ((100 * t.battles) / t.sieges).toFixed(1) : "-"}%), thất bại (giữ được): ${t.holds} (${t.battles ? ((100 * t.holds) / t.battles).toFixed(1) : "-"}% số trận)`);
console.log(`Phép thuật: ${Object.entries(t.spells).map(([k, v]) => `${k}=${v}`).join(", ") || "không có"}`);
console.log(
  `Nhẫn: ${t.ringQuests} nhiệm vụ hủy Nhẫn bắt đầu, ${t.ringWins} thắng, ${t.ringDuels} thách đấu, ${t.ringLost} lần mất Nhẫn`,
);
console.log(`Nazgûl tấn công: ${t.nazgulAttacks}; lượt chiêu mộ: ${t.recruits}; phá sản: ${t.bankruptcies}`);
console.log(`Hành động trung bình/ván: ${avg(t.actions)}`);
if (agg.stuck > 0) process.exitCode = 1;
