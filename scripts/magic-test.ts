// Tests for the HERO+MAGIC modules (hero ultimates, gold-priced Palantír spells, Nazgûl and the Ring).
// REDESIGN round: no XP / levels / PP; spells cost gold; ultimates start ready and recharge after ULTIMATE_COOLDOWN_ROUNDS.
// Usage: npx tsx scripts/magic-test.ts
import assert from "node:assert/strict";
import {
  NAZGUL_CASH_LOSS,
  ULTIMATE_COOLDOWN_ROUNDS,
} from "../src/game/balance";
import { createGame } from "../src/game/engine";
import {
  addXp,
  armyTotal,
  beginOwnTurn,
  heroMult,
  onBuy,
  onGoPass,
  takeFraction,
  tickUltimateCooldowns,
  ultimate,
} from "../src/game/hero";
import { canCast, cast, spellCost, tickSpellCooldowns } from "../src/game/spells";
import {
  abortRingQuestIfNeeded,
  declineRingDuel,
  moveNazgul,
  resolveRingDuel,
  startRingDuel,
  startRingQuest,
  tickRingQuest,
} from "../src/game/nazgul";
import type { GameEvent, GameState, Rng } from "../src/game/types";

// ---------------------------------------------------------------- helpers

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

/** rng that always returns v (v = 0.99 -> d6 of 6, no nazgul drop; v = 0 -> d6 of 1, drop) */
const constRng = (v: number): Rng => () => v;

/** rng returning the given values in order, then the last one forever */
function seqRng(...vals: number[]): Rng {
  let i = 0;
  return () => vals[Math.min(i++, vals.length - 1)];
}

/** Five players; player i has race i (0 hobbit, 1 elf, 2 dwarf, 3 wizard, 4 orc). Action phase, turn 1. */
function newState(): GameState {
  const s = createGame(
    [0, 1, 2, 3, 4].map((race) => ({ name: `P${race}`, isAI: false, race })),
    makeRng(1),
  );
  s.phase = "action";
  s.turnNumber = 1;
  s.events = [];
  return s;
}

function eventsOf<T extends GameEvent["type"]>(s: GameState, type: T): Extract<GameEvent, { type: T }>[] {
  return s.events.filter((e): e is Extract<GameEvent, { type: T }> => e.type === type);
}

/** Start a fresh turn for player 0 in a test: clears the one-cast limit and every spell cooldown. */
function freshTurn(s: GameState, playerId = 0): void {
  s.players[playerId].castThisTurn = false;
  s.players[playerId].spellCooldown = {};
}

let passed = 0;
function test(name: string, fn: () => void): void {
  try {
    fn();
    passed += 1;
    console.log(`  ok    ${name}`);
  } catch (e) {
    console.error(`  FAIL  ${name}`);
    throw e;
  }
}

// ---------------------------------------------------------------- hero: XP and levels are inert

test("XP, levels and PP are gone: addXp / onGoPass / onBuy change nothing and emit no levelUp", () => {
  const s = newState();
  const p = s.players[0];
  addXp(s, 0, 500);
  onGoPass(s, 0);
  onBuy(s, 0);
  assert.equal(p.hero.level, 1);
  assert.equal(p.hero.xp, 0);
  assert.equal(p.pp, 0);
  assert.equal(s.events.length, 0, "no levelUp events");
  assert.ok(Math.abs(heroMult(1) - 1) < 1e-9);
  assert.ok(Math.abs(heroMult(3) - 1) < 1e-9, "damage multiplier is 1 at every level");
});

test("beginOwnTurn resets the one-cast limit and the wizard free casts, and grants no PP", () => {
  const s = newState();
  const p = s.players[3];
  p.castThisTurn = true;
  p.freeCastsLeft = 1;
  p.pp = 0;
  beginOwnTurn(s, 3);
  assert.equal(p.castThisTurn, false);
  assert.equal(p.freeCastsLeft, 0);
  assert.equal(p.pp, 0, "no PP income");
  assert.equal(s.players[3].ultimateReady, true, "ultimates start ready and are not touched by a turn start");
});

test("ultimate cooldown: spent for ULTIMATE_COOLDOWN_ROUNDS round changes, then ready again", () => {
  const s = newState();
  const p = s.players[0];
  assert.equal(ultimate(s, 0, 1, makeRng(9)), null);
  assert.equal(p.ultimateReady, false);
  assert.equal(p.ultimateCooldown, ULTIMATE_COOLDOWN_ROUNDS);
  for (let i = 1; i < ULTIMATE_COOLDOWN_ROUNDS; i++) {
    tickUltimateCooldowns(s);
    assert.equal(p.ultimateReady, false, `still cooling after ${i} round change(s)`);
  }
  tickUltimateCooldowns(s);
  assert.equal(p.ultimateReady, true, "ready after the last round change");
});

// ---------------------------------------------------------------- army helpers

test("takeFraction removes ceil(frac x total), largest stacks first, dropping empty stacks", () => {
  const army = [
    { unit: "a", count: 20 },
    { unit: "b", count: 2 },
  ];
  // 22 units x 0.35 = 7.7 -> 8 removed, all from the largest stack
  assert.equal(takeFraction(army, 0.35), 8);
  assert.deepEqual(army, [
    { unit: "a", count: 12 },
    { unit: "b", count: 2 },
  ]);
  const exact = [{ unit: "c", count: 20 }];
  assert.equal(takeFraction(exact, 0.35), 7, "20 x 0.35 = 7 exactly, no float round-up");
  assert.deepEqual(exact, [{ unit: "c", count: 13 }]);
  const tiny = [{ unit: "x", count: 1 }];
  assert.equal(takeFraction(tiny, 0.4), 1, "at least one unit");
  assert.deepEqual(tiny, []);
  assert.equal(takeFraction([], 0.5), 0);
});

// ---------------------------------------------------------------- spells (gold)

function spellState(): GameState {
  const s = newState();
  s.players[0].cash = 5000;
  return s;
}

test("eagles teleports the hero without the pass-Go reward, charges gold and returns the landing tile", () => {
  const s = spellState();
  const cost = spellCost(s, 0, "eagles");
  const before = s.players[0].cash;
  const r = cast(s, 0, "eagles", undefined, 15, makeRng(2));
  assert.deepEqual(r, { landed: 15, error: null });
  const p = s.players[0];
  assert.equal(p.position, 15);
  assert.equal(p.cash, before - cost, "paid in gold");
  assert.equal(p.pp, 0, "no PP");
  assert.equal(p.castThisTurn, true);
  assert.deepEqual(s.lastMove, { player: 0, from: 0, to: 15 });
  assert.deepEqual(eventsOf(s, "move"), [{ type: "move", player: 0, from: 0, to: 15, dice: null }]);
  assert.equal(eventsOf(s, "passGo").length, 0);
  assert.equal(eventsOf(s, "spell").length, 1);
});

test("eagles refuses bad targets: out of range, own tile, while jailed", () => {
  const s = spellState();
  assert.match(canCast(s, 0, "eagles", undefined, 40) ?? "", /Ô không hợp lệ/);
  assert.match(canCast(s, 0, "eagles", undefined, -1) ?? "", /Ô không hợp lệ/);
  assert.match(canCast(s, 0, "eagles", undefined, 0) ?? "", /đã đứng/);
  s.players[0].inJail = true;
  assert.match(canCast(s, 0, "eagles", undefined, 5) ?? "", /bị giam/);
  assert.equal(canCast(spellState(), 0, "eagles", undefined, 39), null);
});

test("gold accounting: unaffordable spells refused; one cast per turn until beginOwnTurn", () => {
  const s = spellState();
  s.players[0].cash = 100;
  assert.match(canCast(s, 0, "eagles", undefined, 5) ?? "", /Không đủ vàng/);
  s.players[0].cash = 5000;
  s.tiles[1].owner = 0;
  const wardCost = spellCost(s, 0, "ward", { tile: 1 });
  assert.equal(cast(s, 0, "ward", undefined, 1, makeRng(3)).error, null);
  assert.equal(s.players[0].cash, 5000 - wardCost);
  const again = cast(s, 0, "ward", undefined, 1, makeRng(3));
  assert.match(again.error ?? "", /Mỗi lượt/);
  assert.equal(s.players[0].cash, 5000 - wardCost, "refused cast spends nothing");
  beginOwnTurn(s, 0);
  assert.equal(cast(s, 0, "fog", undefined, undefined, makeRng(3)).error, null, "a new turn allows a new cast");
});

test("spell cooldowns count down at round changes", () => {
  const s = spellState();
  assert.equal(cast(s, 0, "fog", undefined, undefined, makeRng(3)).error, null);
  assert.equal(s.players[0].spellCooldown?.fog, 2);
  s.players[0].castThisTurn = false; // isolate the cooldown check from the one-cast limit
  assert.match(canCast(s, 0, "fog") ?? "", /còn hồi/);
  tickSpellCooldowns(s);
  assert.equal(s.players[0].spellCooldown?.fog, 1);
  tickSpellCooldowns(s);
  assert.equal(s.players[0].spellCooldown?.fog ?? 0, 0, "cooldown fully expired");
  assert.equal(canCast(s, 0, "fog"), null, "ready again");
});

test("spells are refused outside the roll/action phase, with a pending decision, or when bankrupt", () => {
  const s = spellState();
  s.phase = "gameover";
  assert.ok(canCast(s, 0, "ward", undefined, 1));
  s.phase = "action";
  s.pending = { type: "debt", amount: 10, creditor: null };
  assert.ok(canCast(s, 0, "eagles", undefined, 5));
  s.pending = null;
  s.players[0].bankrupt = true;
  assert.ok(canCast(s, 0, "eagles", undefined, 5));
});

test("earthquake lowers a rival's fortress by one level (min 0) and refuses bad targets", () => {
  const s = spellState();
  s.tiles[1].owner = 1;
  s.tiles[1].houses = 2;
  const cost = spellCost(s, 0, "earthquake", { tile: 1 });
  const before = s.players[0].cash;
  assert.equal(cast(s, 0, "earthquake", undefined, 1, makeRng(4)).error, null);
  assert.equal(s.tiles[1].houses, 1);
  assert.equal(s.players[0].cash, before - cost);
  assert.equal(eventsOf(s, "spell")[0].targetTile, 1);

  freshTurn(s);
  s.tiles[1].houses = 0;
  assert.match(canCast(s, 0, "earthquake", undefined, 1) ?? "", /không có pháo đài/);
  s.tiles[1].houses = 3;
  s.tiles[1].owner = 0;
  assert.match(canCast(s, 0, "earthquake", undefined, 1) ?? "", /chính mình/);
  s.tiles[1].owner = null;
  assert.match(canCast(s, 0, "earthquake", undefined, 1) ?? "", /chưa có chủ/);
  s.tiles[1].owner = 1;
  s.tiles[1].protectedRounds = 2;
  assert.match(canCast(s, 0, "earthquake", undefined, 1) ?? "", /bảo hộ/);
});

test("eye makes the target skip a turn; cannot target self, nobody, or a bankrupt player", () => {
  const s = spellState();
  const cost = spellCost(s, 0, "eye", { player: 2 });
  const before = s.players[0].cash;
  assert.equal(cast(s, 0, "eye", 2, undefined, makeRng(5)).error, null);
  assert.equal(s.players[2].skipTurns, 1);
  assert.equal(s.players[0].cash, before - cost);
  freshTurn(s);
  assert.match(canCast(s, 0, "eye", 0) ?? "", /chính mình/);
  assert.match(canCast(s, 0, "eye") ?? "", /đối thủ/);
  s.players[1].bankrupt = true;
  assert.match(canCast(s, 0, "eye", 1) ?? "", /đối thủ/);
});

test("balrog removes 35% of the target's field army; empty army refused", () => {
  const s = spellState();
  s.players[1].army = [{ unit: "inf_x", count: 20 }];
  const cost = spellCost(s, 0, "balrog", { player: 1 });
  const before = s.players[0].cash;
  assert.equal(cast(s, 0, "balrog", 1, undefined, makeRng(6)).error, null);
  assert.deepEqual(s.players[1].army, [{ unit: "inf_x", count: 13 }]);
  assert.equal(s.players[0].cash, before - cost);
  freshTurn(s);
  assert.match(canCast(s, 0, "balrog", 2) ?? "", /không có đội quân/);
});

test("ward sets protection to 2 on an own tile only (refused while protected or on cooldown)", () => {
  const s = spellState();
  s.tiles[3].owner = 0;
  assert.equal(cast(s, 0, "ward", undefined, 3, makeRng(7)).error, null);
  assert.equal(s.tiles[3].protectedRounds, 2);
  freshTurn(s);
  // a protected tile cannot be warded again
  s.tiles[3].protectedRounds = 3;
  assert.match(canCast(s, 0, "ward", undefined, 3) ?? "", /bảo hộ/);
  assert.equal(s.tiles[3].protectedRounds, 3, "ward refused: protection unchanged");
  // the tile's ward cooldown (6 rounds) blocks a re-ward once the protection has run out
  s.tiles[3].protectedRounds = 0;
  assert.match(canCast(s, 0, "ward", undefined, 3) ?? "", /còn hồi trong/);
  freshTurn(s);
  s.tiles[6].owner = 1;
  assert.match(canCast(s, 0, "ward", undefined, 6) ?? "", /ô của chính mình/);
});

test("dragonfire removes 40% of a rival garrison (rounded up, min 1) and refuses bad targets", () => {
  const s = spellState();
  s.tiles[6].owner = 1;
  s.tiles[6].garrison = [{ unit: "inf_x", count: 10 }];
  assert.equal(cast(s, 0, "dragonfire", undefined, 6, makeRng(8)).error, null);
  assert.deepEqual(s.tiles[6].garrison, [{ unit: "inf_x", count: 6 }]);

  freshTurn(s);
  s.tiles[8].owner = 1;
  s.tiles[8].garrison = [{ unit: "inf_x", count: 1 }];
  assert.equal(cast(s, 0, "dragonfire", undefined, 8, makeRng(8)).error, null);
  assert.deepEqual(s.tiles[8].garrison, []);

  freshTurn(s);
  s.tiles[9].owner = 1;
  assert.match(canCast(s, 0, "dragonfire", undefined, 9) ?? "", /không có đồn trú/);
  s.tiles[9].garrison = [{ unit: "inf_x", count: 2 }];
  s.tiles[9].protectedRounds = 1;
  assert.match(canCast(s, 0, "dragonfire", undefined, 9) ?? "", /bảo hộ/);
  s.tiles[9].protectedRounds = 0;
  s.tiles[9].owner = 0;
  assert.match(canCast(s, 0, "dragonfire", undefined, 9) ?? "", /chính mình/);
});

// ---------------------------------------------------------------- ultimates

test("hobbit ultimate steals min(150, 20% of cash) and emits ultimate", () => {
  const s = newState();
  s.players[1].cash = 1000;
  s.players[0].ultimateReady = true;
  const before = s.players[0].cash;
  assert.equal(ultimate(s, 0, 1, makeRng(9)), null);
  assert.equal(s.players[1].cash, 850); // capped at 150
  assert.equal(s.players[0].cash, before + 150);
  assert.equal(s.players[0].ultimateReady, false);
  assert.deepEqual(eventsOf(s, "ultimate"), [{ type: "ultimate", player: 0, targetPlayer: 1, cooldown: ULTIMATE_COOLDOWN_ROUNDS }]);

  s.players[2].cash = 300;
  s.players[0].ultimateReady = true;
  assert.equal(ultimate(s, 0, 2, makeRng(9)), null);
  assert.equal(s.players[2].cash, 240); // 20% of 300 = 60
});

test("hobbit ultimate refusals: not ready, no target, self target, target without cash", () => {
  const s = newState();
  s.players[0].ultimateReady = false;
  assert.match(ultimate(s, 0, 1, makeRng(9)) ?? "", /chưa sẵn sàng/);
  s.players[0].ultimateReady = true;
  assert.match(ultimate(s, 0, undefined, makeRng(9)) ?? "", /đối thủ/);
  assert.match(ultimate(s, 0, 0, makeRng(9)) ?? "", /đối thủ/);
  s.players[1].cash = 0;
  assert.match(ultimate(s, 0, 1, makeRng(9)) ?? "", /không có vàng/);
  assert.equal(s.players[0].ultimateReady, true, "refused ultimate is not spent");
  assert.equal(eventsOf(s, "ultimate").length, 0);
});

test("elf ultimate kills 25% of the target's field army", () => {
  const s = newState();
  s.players[1].ultimateReady = true;
  s.players[0].army = [{ unit: "inf_x", count: 20 }];
  assert.equal(ultimate(s, 1, 0, makeRng(10)), null);
  assert.equal(armyTotal(s.players[0].army), 15); // 25% of 20 = 5
  assert.deepEqual(eventsOf(s, "ultimate"), [{ type: "ultimate", player: 1, targetPlayer: 0, cooldown: ULTIMATE_COOLDOWN_ROUNDS }]);
  s.players[1].ultimateReady = true;
  s.players[2].army = [];
  assert.match(ultimate(s, 1, 2, makeRng(10)) ?? "", /không có đội quân/);
});

test("dwarf ultimate summons up to 6 axemen, respecting the fixed army capacity (16)", () => {
  const s = newState();
  const p = s.players[2];
  p.ultimateReady = true;
  assert.equal(ultimate(s, 2, undefined, makeRng(11)), null);
  assert.deepEqual(p.army, [{ unit: "dwarf_axe", count: 6 }]);
  p.ultimateReady = true;
  assert.equal(ultimate(s, 2, undefined, makeRng(11)), null);
  assert.deepEqual(p.army, [{ unit: "dwarf_axe", count: 12 }]);
  p.ultimateReady = true;
  assert.equal(ultimate(s, 2, undefined, makeRng(11)), null);
  assert.deepEqual(p.army, [{ unit: "dwarf_axe", count: 16 }], "only the 4 remaining seats are filled");
  p.ultimateReady = true;
  assert.match(ultimate(s, 2, undefined, makeRng(11)) ?? "", /đầy/);
  assert.equal(p.ultimateReady, true);
});

test("wizard ultimate grants one free cast (cost 0, outside the one-per-turn limit), orc ultimate summons 8 orcs", () => {
  const s = newState();
  s.players[3].ultimateReady = true;
  assert.equal(ultimate(s, 3, undefined, makeRng(12)), null);
  assert.equal(s.players[3].freeCastsLeft, 1);
  assert.equal(s.players[3].pp, 0, "no PP from the wizard ultimate");
  // the next spell is free and does not use up this turn's cast
  const cashBefore = s.players[3].cash;
  assert.equal(cast(s, 3, "fog", undefined, undefined, makeRng(12)).error, null);
  assert.equal(s.players[3].cash, cashBefore, "free cast costs nothing");
  assert.equal(s.players[3].freeCastsLeft, 0);
  assert.equal(s.players[3].castThisTurn, false, "free cast does not count against the one-per-turn limit");
  // after that, a paid cast is allowed and then the turn is used up
  assert.equal(cast(s, 3, "empower", undefined, undefined, makeRng(12)).error, null);
  assert.equal(s.players[3].castThisTurn, true);
  assert.match(cast(s, 3, "shield", undefined, undefined, makeRng(12)).error ?? "", /Mỗi lượt/);

  s.players[4].ultimateReady = true;
  assert.equal(ultimate(s, 4, undefined, makeRng(12)), null);
  assert.deepEqual(s.players[4].army, [{ unit: "orc_warrior", count: 8 }]);
  assert.deepEqual(
    eventsOf(s, "ultimate").map((e) => e.player),
    [3, 4],
  );
});

// ---------------------------------------------------------------- nazgul movement (2d6, active only while the Ring is held)

test("Nazgûl inactive (no Ring) does nothing", () => {
  const s = newState();
  s.nazgul = { tile: 39, active: false };
  moveNazgul(s, constRng(0.99));
  assert.equal(s.nazgul.tile, 39);
  assert.deepEqual(eventsOf(s, "nazgul"), []);
});

test("Nazgûl chases the Ring bearer by its 2d6 roll along the shorter direction, crossing index 0 both ways", () => {
  // constRng(0.99): d6 = 6 each, so the roll is 12
  const s = newState();
  s.ringBearer = 0;
  s.players[0].position = 25; // backward distance 15 > 12: moves 12 backwards (0 -> 28)
  s.nazgul = { tile: 0, active: true };
  moveNazgul(s, constRng(0.99));
  assert.equal(s.nazgul.tile, 28);
  assert.equal(eventsOf(s, "nazgul")[0].attacked, null);
  assert.deepEqual(eventsOf(s, "nazgul")[0].roll, [6, 6]);

  const t = newState();
  t.ringBearer = 0;
  t.players[0].position = 15; // forward distance 18 from 37 > 12: moves 12 forward (37 -> 9)
  t.nazgul = { tile: 37, active: true };
  moveNazgul(t, constRng(0.99));
  assert.equal(t.nazgul.tile, 9);
  assert.equal(eventsOf(t, "nazgul")[0].attacked, null);
});

test("Nazgûl moves double the 2d6 total while a ring quest runs", () => {
  const s = newState();
  s.ringBearer = 0;
  s.players[0].position = 25; // backward distance 15: 12 x 2 = 24 >= 15 -> strikes
  s.ringQuest = { bearer: 0, roundsLeft: 3 };
  s.nazgul = { tile: 0, active: true };
  moveNazgul(s, constRng(0.99));
  assert.equal(eventsOf(s, "nazgul")[0].attacked, 0);
  assert.equal(s.nazgul.tile, 25);

  const t = newState();
  t.ringBearer = 0;
  t.players[0].position = 25;
  t.nazgul = { tile: 0, active: true };
  moveNazgul(t, constRng(0.99)); // no quest: 12 < 15, no strike
  assert.equal(t.nazgul.tile, 28);
});

test("Nazgûl attacks when it reaches the bearer: NAZGUL_CASH_LOSS cash and 40% army lost, the Ring stays", () => {
  const s = newState();
  const p = s.players[0];
  s.ringBearer = 0;
  p.position = 5;
  p.cash = 1000;
  p.army = [{ unit: "inf_x", count: 10 }];
  s.nazgul = { tile: 2, active: true }; // distance 3 <= roll 12 -> attack
  moveNazgul(s, constRng(0.99)); // 0.99 >= 0.1: no drop
  assert.equal(s.nazgul.tile, 5);
  assert.equal(p.cash, 1000 - Math.floor(1000 * NAZGUL_CASH_LOSS));
  assert.equal(armyTotal(p.army), 6);
  assert.equal(s.ringBearer, 0);
  assert.equal(p.hero.xp, 0, "no XP from surviving a Nazgûl attack (XP is gone)");
  assert.deepEqual(eventsOf(s, "nazgul"), [{ type: "nazgul", from: 2, to: 5, attacked: 0, roll: [6, 6] }]);
  assert.equal(eventsOf(s, "ring").length, 0);
});

test("Nazgûl attack can knock the Ring loose (ring/lost)", () => {
  const s = newState();
  s.ringBearer = 1;
  s.players[1].position = 12;
  s.nazgul = { tile: 10, active: true }; // roll 2 reaches the bearer
  moveNazgul(s, constRng(0)); // 0 < 0.1: drop
  assert.equal(s.ringBearer, null);
  assert.deepEqual(eventsOf(s, "ring"), [{ type: "ring", holder: null, reason: "lost" }]);
  assert.equal(s.players[1].hero.xp, 0);
});

test("Nazgûl passing the bearer (wrap-around) also attacks", () => {
  const s = newState();
  s.ringBearer = 0;
  s.players[0].position = 1;
  s.nazgul = { tile: 38, active: true }; // forward distance 3 <= 12
  moveNazgul(s, constRng(0.99));
  assert.equal(eventsOf(s, "nazgul")[0].attacked, 0);
  assert.equal(s.nazgul.tile, 1);
});

// ---------------------------------------------------------------- ring quest

test("ring quest: start requires the bearer on Orodruin, and only one quest at a time", () => {
  const s = newState();
  s.ringBearer = 0;
  s.players[0].position = 34;
  assert.equal(startRingQuest(s, 1), "Chỉ người giữ Chiếc Nhẫn mới có thể hủy Nhẫn.");
  s.players[0].position = 33;
  assert.match(startRingQuest(s, 0) ?? "", /Orodruin/);
  s.players[0].position = 34;
  assert.equal(startRingQuest(s, 0), null);
  assert.deepEqual(s.ringQuest, { bearer: 0, roundsLeft: 3 });
  assert.deepEqual(eventsOf(s, "ringQuest"), [{ type: "ringQuest", bearer: 0, roundsLeft: 3 }]);
  assert.match(startRingQuest(s, 0) ?? "", /đang diễn ra/);
});

test("ring quest: ticking three rounds destroys the Ring and the bearer wins", () => {
  const s = newState();
  s.ringBearer = 0;
  s.players[0].position = 34;
  startRingQuest(s, 0);
  s.events = [];
  tickRingQuest(s);
  assert.equal(s.ringQuest?.roundsLeft, 2);
  tickRingQuest(s);
  assert.equal(s.ringQuest?.roundsLeft, 1);
  assert.equal(s.phase, "action");
  s.events = [];
  tickRingQuest(s);
  assert.equal(s.phase, "gameover");
  assert.equal(s.winner, 0);
  assert.equal(s.ringQuest, null);
  assert.deepEqual(s.events, [
    { type: "ringQuest", bearer: 0, roundsLeft: 0 },
    { type: "ringDestroyed", player: 0 },
    { type: "win", player: 0 },
  ]);
});

test("ring quest aborts when the bearer loses the Ring (Nazgûl drop)", () => {
  const s = newState();
  s.ringBearer = 0;
  s.players[0].position = 34;
  startRingQuest(s, 0);
  s.nazgul = { tile: 30, active: true }; // roll 12 x 2 quest = 24 >= distance 4 -> attack
  moveNazgul(s, constRng(0));
  assert.equal(s.ringBearer, null);
  assert.equal(s.ringQuest, null);
  tickRingQuest(s);
  assert.equal(s.phase, "action");
  assert.equal(s.winner, null);
});

test("ring quest aborts when the Ring is taken in a duel", () => {
  const s = newState();
  s.ringBearer = 0;
  s.players[0].position = 34;
  s.players[1].position = 34;
  startRingQuest(s, 0);
  assert.equal(startRingDuel(s, 1), true);
  assert.equal(resolveRingDuel(s, 1, seqRng(0.99, 0)), 1); // 6 vs 1: challenger wins
  assert.equal(s.ringBearer, 1);
  assert.equal(s.ringQuest, null);
});

test("ring quest aborts when the bearer goes bankrupt, and when the Ring is gone", () => {
  const s = newState();
  s.ringBearer = 0;
  s.players[0].position = 34;
  startRingQuest(s, 0);
  s.players[0].bankrupt = true;
  tickRingQuest(s);
  assert.equal(s.ringQuest, null);
  assert.equal(s.winner, null);

  const t = newState();
  t.ringBearer = 0;
  t.players[0].position = 34;
  startRingQuest(t, 0);
  t.ringBearer = null; // e.g. Eye of Sauron landing
  assert.equal(abortRingQuestIfNeeded(t), true);
  assert.equal(t.ringQuest, null);
  assert.equal(abortRingQuestIfNeeded(t), false);
});

// ---------------------------------------------------------------- ring duel

test("ring duel: only on the bearer's tile, never against oneself", () => {
  const s = newState();
  s.ringBearer = 0;
  s.players[0].position = 10;
  s.players[1].position = 11;
  assert.equal(startRingDuel(s, 1), false);
  s.players[1].position = 10;
  assert.equal(startRingDuel(s, 0), false, "bearer cannot duel self");
  assert.equal(startRingDuel(s, 1), true);
  assert.deepEqual(s.pending, { type: "ringDuel", bearer: 0 });
  assert.equal(startRingDuel(s, 2), false, "a pending decision blocks a second duel");
});

test("ring duel: ties go to the bearer; the challenger must roll strictly higher", () => {
  const s = newState();
  s.ringBearer = 0;
  s.players[0].position = 10;
  s.players[1].position = 10;
  startRingDuel(s, 1);
  assert.equal(resolveRingDuel(s, 1, constRng(0.5)), 0); // both roll 4: tie goes to the bearer
  assert.equal(s.ringBearer, 0);
  assert.equal(s.pending, null);
  assert.deepEqual(eventsOf(s, "ringDuel"), [{ type: "ringDuel", challenger: 1, bearer: 0, winner: 0 }]);
  assert.equal(eventsOf(s, "ring").length, 0);
});

test("ring duel: a challenger's level gives no bonus (plain d6 vs d6), a tie still goes to the bearer", () => {
  const s = newState();
  s.ringBearer = 0;
  s.players[0].position = 10;
  s.players[1].position = 10;
  s.players[1].hero.level = 3; // inert: must not add to the roll
  startRingDuel(s, 1);
  assert.equal(resolveRingDuel(s, 1, seqRng(0.5, 0.5)), 0, "4 vs 4 is a tie, no level term");
  assert.equal(s.ringBearer, 0);
});

test("ring duel: a winning challenger takes the Ring (ring/stolen)", () => {
  const s = newState();
  s.ringBearer = 0;
  s.players[0].position = 10;
  s.players[1].position = 10;
  startRingDuel(s, 1);
  assert.equal(resolveRingDuel(s, 1, seqRng(0.99, 0.5)), 1); // 6 vs 4: challenger wins
  assert.equal(s.ringBearer, 1);
  assert.deepEqual(eventsOf(s, "ring"), [{ type: "ring", holder: 1, reason: "stolen" }]);
});

test("ring duel: declining clears the pending duel; resolving without one does nothing", () => {
  const s = newState();
  s.ringBearer = 0;
  s.players[0].position = 10;
  s.players[1].position = 10;
  assert.equal(resolveRingDuel(s, 1, constRng(0.5)), null);
  startRingDuel(s, 1);
  assert.equal(declineRingDuel(s), true);
  assert.equal(s.pending, null);
  assert.equal(declineRingDuel(s), false);
  assert.equal(s.ringBearer, 0);
});

console.log(`PASS: ${passed} magic tests (hero, spells, nazgul, ring quest, ring duel)`);
