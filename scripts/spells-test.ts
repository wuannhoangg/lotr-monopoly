// Deterministic checks for the 18 gold-cost spells: prices, effects, counter-play, cooldowns, one cast per turn,
// the wizard discount and free casts, and the timeStop extra turn.
// Usage: npx tsx scripts/spells-test.ts   (throws on the first failure)
import assert from "node:assert/strict";
import { applyAction, createGame } from "../src/game/engine";
import { BOARD } from "../src/game/board";
import { addBuff, buffMult, buffRounds, hasBuff, tickBuffs } from "../src/game/buffs";
import { estimateBattle, type BattleInput } from "../src/game/combat";
import {
  BUFF_COURAGE_MULT,
  EMPOWER_ROUNDS,
  EYE_SKIP_TURNS,
  FOG_SPELL_ROUNDS,
  HEX_ROUNDS,
  INVISIBLE_ROUNDS,
  SHIELD_LOSS_MULT,
  SHIELD_ROUNDS,
  SLEEP_ROUNDS,
  SPELL_COOLDOWN,
  SPELL_COST,
  TELEPORT_STEPS,
  TIME_STOP_EXTRA_TURNS,
  ULTIMATE_COOLDOWN_ROUNDS,
  WARD_COOLDOWN_ROUNDS,
  WARD_ROUNDS,
  WIZARD_SPELL_DISCOUNT,
  CHARM_UNITS,
} from "../src/game/balance";
import { armyTotal } from "../src/game/hero";
import { invade, battleModifiers, tickProtection } from "../src/game/war";
import {
  SPELL_IDS,
  SPELL_META,
  canCast,
  cast,
  spellCooldownLeft,
  spellCost,
  tickSpellCooldowns,
} from "../src/game/spells";
import type { Action, GameEvent, GameState, Rng, SpellId, Squad } from "../src/game/types";

const constRng = (v: number): Rng => () => v;

/** Movement dice: the next roll is a and b */
function dice(a: number, b: number): Rng {
  const vals = [(a - 1) / 6 + 0.01, (b - 1) / 6 + 0.01];
  let i = 0;
  return () => vals[i++ % vals.length];
}

/** Seeded LCG: deterministic battle dice */
function lcg(seed: number): Rng {
  let x = seed >>> 0;
  return () => {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    return x / 4294967296;
  };
}

const TEST_ARMY = "shire_militia";
const BAND: Record<1 | 2 | 3, [number, number]> = { 1: [60, 120], 2: [150, 300], 3: [350, 600] };
const STREETS = BOARD.filter((t) => t.kind === "street").map((t) => t.index);
const T1 = STREETS.find((i) => i >= 6)!; // a street reached by a short roll
const T2 = STREETS.find((i) => i > T1)!;
const PARK = 20;
assert.equal(BOARD[PARK].kind, "parking");
assert.equal(BOARD[T1].kind, "street");

/** Three players: 0 Hobbit, 1 Elf, 2 Wizard. Player 0 is on turn, phase "action", no pending choice. */
function newGame(): GameState {
  const s = createGame(
    [
      { name: "Hobbit", isAI: false, race: 0 },
      { name: "Elf", isAI: false, race: 1 },
      { name: "Wizard", isAI: false, race: 3 },
    ],
    constRng(0.5),
  );
  s.phase = "action";
  s.current = 0;
  s.dice = [1, 2];
  s.diceSum = 3;
  s.doublesCount = 0;
  return s;
}

const apply = (s: GameState, a: Action): GameState => applyAction(s, a, constRng(0.5));

function own(s: GameState, tile: number, owner: number | null, houses = 0, garrison: Squad[] = []): void {
  const ts = s.tiles[tile];
  ts.owner = owner;
  ts.houses = houses;
  ts.garrison = garrison.map((q) => ({ ...q }));
}

type SpellEv = Extract<GameEvent, { type: "spell" }>;
function spellEvents(s: GameState): SpellEv[] {
  return s.events.filter((e): e is SpellEv => e.type === "spell");
}
/** Asserts that the last action emitted exactly one spell event for `spell`, and returns it */
function oneSpell(s: GameState, spell: SpellId): SpellEv {
  const ev = spellEvents(s);
  assert.equal(ev.length, 1, `exactly one spell event for ${spell}`);
  assert.equal(ev[0].spell, spell);
  return ev[0];
}

/** Sets up a siege: player 0 (attacker) stands on `tile`, owned by player 1 with `garrison` */
function siegeSetup(s: GameState, tile: number, attArmy: Squad[], garrison: Squad[]): GameState {
  own(s, tile, 1, 0, garrison);
  s.players[0].position = tile;
  s.players[0].army = attArmy.map((q) => ({ ...q }));
  s.pending = { type: "siege", tile, owner: 1, scouted: null };
  s.phase = "action";
  return s;
}

let passed = 0;
function check(name: string, fn: () => void): void {
  fn();
  passed++;
  console.log(`  ok    ${name}`);
}

// ---------------------------------------------------------------- prices

check("prices: base costs sit in their tier band and match balance.ts; no target = base price", () => {
  assert.equal(SPELL_IDS.length, 18);
  for (const id of SPELL_IDS) {
    const m = SPELL_META[id];
    const [lo, hi] = BAND[m.tier];
    assert.ok(m.baseCost >= lo && m.baseCost <= hi, `${id}: ${m.baseCost} outside tier ${m.tier} (${lo}-${hi})`);
    assert.equal(m.baseCost, SPELL_COST[id], `${id} base cost`);
    assert.equal(spellCost(newGame(), 0, id), m.baseCost, `${id} fresh price`);
  }
});

check("prices: a rival army of 40 adds +50% to a player-target spell; tile price adds up to +50%", () => {
  const s = newGame();
  s.players[1].army = [{ unit: TEST_ARMY, count: 20 }];
  assert.equal(spellCost(s, 0, "hex", { player: 1 }), 125);
  s.players[1].army = [{ unit: TEST_ARMY, count: 40 }];
  assert.equal(spellCost(s, 0, "hex", { player: 1 }), 150);
  const priciest = [...STREETS].sort((a, b) => (BOARD[b].price ?? 0) - (BOARD[a].price ?? 0))[0];
  const price = BOARD[priciest].price!;
  assert.equal(
    spellCost(s, 0, "dragonfire", { tile: priciest }),
    Math.round(SPELL_COST.dragonfire * (1 + 0.5 * Math.min(1, price / 800))),
  );
});

check("wizard passive: every spell costs 25% less (rounded), above the floor", () => {
  const s = newGame();
  for (const id of SPELL_IDS) {
    const base = SPELL_META[id].baseCost;
    assert.equal(spellCost(s, 2, id), Math.round(base * (1 - WIZARD_SPELL_DISCOUNT)), id);
  }
});

// ---------------------------------------------------------------- casting rules

check("insufficient gold: the cast is refused, nothing is paid or changed", () => {
  const s = newGame();
  own(s, T1, 0);
  s.players[0].cash = 50;
  assert.match(canCast(s, 0, "ward", undefined, T1) ?? "", /Không đủ vàng/);
  const next = apply(s, { type: "cast", spell: "ward", targetTile: T1 });
  assert.equal(next.players[0].cash, 50);
  assert.equal(next.tiles[T1].protectedRounds, 0);
  assert.equal(spellEvents(next).length, 0);
  assert.equal(next.players[0].castThisTurn, false);
  assert.match(next.log[next.log.length - 1], /Không đủ vàng/);
});

check("one cast per turn: a second spell in the same turn is refused; only the first is paid", () => {
  const s = newGame();
  own(s, T1, 0);
  const s1 = apply(s, { type: "cast", spell: "empower" });
  const cash1 = s1.players[0].cash;
  assert.equal(cash1, 1500 - SPELL_COST.empower);
  assert.equal(s1.players[0].castThisTurn, true);
  assert.match(canCast(s1, 0, "fog") ?? "", /Mỗi lượt/);
  const s2 = apply(s1, { type: "cast", spell: "fog" });
  assert.equal(s2.players[0].cash, cash1);
  assert.equal(hasBuff(s2.players[0], "fog"), false);
});

check("per-spell cooldown: refused while cooling, ready after two round changes (tickSpellCooldowns)", () => {
  const s = newGame();
  const r = cast(s, 0, "empower", undefined, undefined, constRng(0.5));
  assert.deepEqual(r, { landed: null, error: null });
  assert.equal(spellCooldownLeft(s.players[0], "empower"), SPELL_COOLDOWN.empower);
  s.players[0].castThisTurn = false; // a new turn
  assert.match(canCast(s, 0, "empower") ?? "", /còn hồi trong 2 vòng/);
  assert.equal(canCast(s, 0, "fog"), null, "other spells are not on cooldown");
  tickSpellCooldowns(s);
  assert.match(canCast(s, 0, "empower") ?? "", /còn hồi trong 1 vòng/);
  tickSpellCooldowns(s);
  assert.equal(canCast(s, 0, "empower"), null);
});

check("wizard free cast: freeCastsLeft casts for 0 gold and ignores the one-cast limit", () => {
  const s = newGame();
  s.current = 2;
  s.players[2].castThisTurn = true;
  s.players[2].freeCastsLeft = 1;
  assert.equal(canCast(s, 2, "empower"), null);
  const next = apply(s, { type: "cast", spell: "empower" });
  assert.equal(next.players[2].cash, 1500);
  assert.equal(next.players[2].freeCastsLeft, 0);
  assert.equal(hasBuff(next.players[2], "courage"), true);
  assert.equal(oneSpell(next, "empower").cost, 0);
  assert.match(canCast(next, 2, "fog") ?? "", /Mỗi lượt/, "the free cast does not reset the limit");
});

check("wizard ultimate: one free cast this turn, then a 5-round cooldown; the next cast is paid", () => {
  const s = newGame();
  s.current = 2;
  own(s, T1, 2);
  const u = apply(s, { type: "ultimate" });
  assert.equal(u.players[2].freeCastsLeft, 1);
  assert.equal(u.players[2].ultimateReady, false);
  assert.equal(u.players[2].ultimateCooldown, ULTIMATE_COOLDOWN_ROUNDS);
  const free = apply(u, { type: "cast", spell: "ward", targetTile: T1 });
  assert.equal(free.players[2].cash, 1500, "the ultimate's cast is free");
  assert.equal(free.tiles[T1].protectedRounds, WARD_ROUNDS);
  const paid = apply(free, { type: "cast", spell: "fog" });
  assert.equal(paid.players[2].cash, 1500 - spellCost(free, 2, "fog"), "the next cast in the turn is paid");
  assert.equal(hasBuff(paid.players[2], "fog"), true);
});

check("every cast emits exactly one spell event with cost, value and rounds", () => {
  const s = newGame();
  own(s, T1, 0);
  const next = apply(s, { type: "cast", spell: "ward", targetTile: T1 });
  const ev = oneSpell(next, "ward");
  assert.equal(ev.player, 0);
  assert.equal(ev.cost, spellCost(s, 0, "ward", { tile: T1 }));
  assert.equal(next.players[0].cash, 1500 - ev.cost);
  assert.equal(ev.targetTile, T1);
  assert.equal(ev.targetPlayer, null);
  assert.equal(ev.value, WARD_ROUNDS);
  assert.equal(ev.rounds, WARD_ROUNDS);
  const e2 = oneSpell(apply(s, { type: "cast", spell: "empower" }), "empower");
  assert.equal(e2.cost, SPELL_COST.empower);
  assert.equal(e2.value, Math.round(BUFF_COURAGE_MULT * 100));
  assert.equal(e2.rounds, EMPOWER_ROUNDS);
});

// ---------------------------------------------------------------- the 18 spells

check("ward: own street protected 2 rounds, ward cooldown 6; refused on rivals' tiles, while protected or cooling", () => {
  const s = newGame();
  own(s, T1, 0);
  const next = apply(s, { type: "cast", spell: "ward", targetTile: T1 });
  assert.equal(next.tiles[T1].protectedRounds, WARD_ROUNDS);
  assert.equal(next.tiles[T1].wardCooldown, WARD_COOLDOWN_ROUNDS);
  oneSpell(next, "ward");
  const rival = newGame();
  own(rival, T2, 1);
  assert.match(canCast(rival, 0, "ward", undefined, T2) ?? "", /chính mình/);
  const prot = newGame();
  own(prot, T1, 0);
  prot.tiles[T1].protectedRounds = WARD_ROUNDS;
  assert.match(canCast(prot, 0, "ward", undefined, T1) ?? "", /được bảo hộ/);
  // protection runs out after two round changes, the ward cooldown (6) is still running
  tickProtection(next);
  tickProtection(next);
  assert.equal(next.tiles[T1].protectedRounds, 0);
  next.players[0].castThisTurn = false;
  next.players[0].spellCooldown = {}; // the spell-level cooldown is checked first
  assert.match(canCast(next, 0, "ward", undefined, T1) ?? "", /Kết giới còn hồi trong 4 vòng/);
});

check("ward: the protection blocks meteor, dragonfire, charm, sleep and earthquake from a rival", () => {
  const s = newGame();
  own(s, T1, 0, 3, [{ unit: TEST_ARMY, count: 4 }]);
  s.tiles[T1].protectedRounds = WARD_ROUNDS;
  for (const id of ["meteor", "dragonfire", "charm", "sleep", "earthquake"] as SpellId[]) {
    assert.match(canCast(s, 1, id, undefined, T1) ?? "", /được bảo hộ/, id);
  }
  tickProtection(s);
  tickProtection(s);
  assert.equal(canCast(s, 1, "meteor", undefined, T1), null, "open again once the ward runs out");
});

check("empower: courage (+25% army) for 2 owner turns, then gone", () => {
  const s = newGame();
  const next = apply(s, { type: "cast", spell: "empower" });
  assert.equal(buffRounds(next.players[0], "courage"), EMPOWER_ROUNDS);
  assert.equal(buffMult(next.players[0], "army"), 1 + BUFF_COURAGE_MULT);
  tickBuffs(next, 0);
  assert.equal(hasBuff(next.players[0], "courage"), true);
  tickBuffs(next, 0);
  assert.equal(hasBuff(next.players[0], "courage"), false);
});

check("hex: rival's rent received halved (cursedGold) for 3 turns; refused on a sanctuary target", () => {
  const s = newGame();
  const next = apply(s, { type: "cast", spell: "hex", targetPlayer: 1 });
  assert.equal(buffRounds(next.players[1], "cursedGold"), HEX_ROUNDS);
  assert.equal(buffMult(next.players[1], "rentReceived"), 0.5);
  const ev = oneSpell(next, "hex");
  assert.equal(ev.targetPlayer, 1);
  assert.equal(ev.value, 50);
  assert.equal(ev.rounds, HEX_ROUNDS);
  const sanct = newGame();
  addBuff(sanct, 1, "sanctuary", 2, "test");
  assert.match(canCast(sanct, 0, "hex", 1) ?? "", /Che chở/);
  const refused = apply(sanct, { type: "cast", spell: "hex", targetPlayer: 1 });
  assert.equal(refused.players[0].cash, 1500);
  assert.equal(hasBuff(refused.players[1], "cursedGold"), false);
});

check("fog: 2 rounds on self; an elf attacker gets no free stance view of a fogged tile", () => {
  const self = apply(newGame(), { type: "cast", spell: "fog" });
  assert.equal(buffRounds(self.players[0], "fog"), FOG_SPELL_ROUNDS);
  assert.equal(oneSpell(self, "fog").rounds, FOG_SPELL_ROUNDS);
  for (const fogged of [true, false]) {
    let s = newGame();
    own(s, T1, 0, 0, [{ unit: TEST_ARMY, count: 3 }]);
    if (fogged) s = apply(s, { type: "cast", spell: "fog" });
    s.current = 1;
    s.phase = "roll";
    s.dice = null;
    s.players[1].position = T1 - 4;
    s.players[1].army = [{ unit: TEST_ARMY, count: 2 }];
    const next = applyAction(s, { type: "roll" }, dice(1, 3));
    assert.equal(next.players[1].position, T1);
    assert.equal(next.pending?.type, "siege", `siege offered (fogged=${fogged})`);
    const seen = next.pending?.type === "siege" ? next.pending.scouted : "none";
    assert.equal(seen, fogged ? null : "shieldwall", `stance view (fogged=${fogged})`);
  }
});

check("shield: losses taken x0.7 for 2 rounds; the same battle costs the shielded attacker fewer units", () => {
  const plain = siegeSetup(newGame(), T1, [{ unit: TEST_ARMY, count: 12 }], [{ unit: TEST_ARMY, count: 10 }]);
  const shielded = siegeSetup(
    apply(newGame(), { type: "cast", spell: "shield" }),
    T1,
    [{ unit: TEST_ARMY, count: 12 }],
    [{ unit: TEST_ARMY, count: 10 }],
  );
  assert.equal(buffRounds(shielded.players[0], "shield"), SHIELD_ROUNDS);
  assert.equal(buffMult(shielded.players[0], "lossTaken"), SHIELD_LOSS_MULT);
  assert.equal(buffMult(plain.players[0], "lossTaken"), 1);
  const lost = (s: GameState) =>
    s.lastBattle!.rounds.reduce((n, r) => n + r.attLosses.reduce((m, q) => m + q.count, 0), 0);
  invade(plain, 0, "charge", lcg(7));
  invade(shielded, 0, "charge", lcg(7));
  assert.ok(lost(plain) > 0, "the plain attacker takes losses");
  assert.ok(lost(shielded) < lost(plain), `shielded ${lost(shielded)} < plain ${lost(plain)}`);
  assert.equal(oneSpell(apply(newGame(), { type: "cast", spell: "shield" }), "shield").value, 30);
});

check("invisible: rival spells and ultimates cannot target you; only the eye gets through and dispels it", () => {
  const s = newGame();
  const inv = apply(s, { type: "cast", spell: "invisible" });
  assert.equal(buffRounds(inv.players[0], "invisible"), INVISIBLE_ROUNDS);
  for (const id of ["hex", "teleport", "balrog", "lightning"] as SpellId[]) {
    assert.match(canCast(inv, 1, id, 0) ?? "", /tàng hình/, id);
  }
  assert.equal(canCast(inv, 1, "eye", 0), null, "the eye pierces invisibility");
  inv.current = 1;
  const eyed = apply(inv, { type: "cast", spell: "eye", targetPlayer: 0 });
  assert.equal(hasBuff(eyed.players[0], "invisible"), false);
  assert.equal(eyed.players[0].skipTurns, EYE_SKIP_TURNS);
  assert.equal(oneSpell(eyed, "eye").value, EYE_SKIP_TURNS);
});

check("heal: wounded units return to the army up to capacity; refused with none wounded or a full army", () => {
  const s = newGame();
  s.players[0].woundedUnits = [{ unit: TEST_ARMY, count: 5 }];
  s.players[0].army = [{ unit: TEST_ARMY, count: 14 }];
  const next = apply(s, { type: "cast", spell: "heal" });
  assert.equal(armyTotal(next.players[0].army), 16);
  assert.equal(armyTotal(next.players[0].woundedUnits ?? []), 3);
  assert.equal(oneSpell(next, "heal").value, 2);
  const none = newGame();
  assert.match(canCast(none, 0, "heal") ?? "", /Không có binh sĩ bị thương/);
  const full = newGame();
  full.players[0].woundedUnits = [{ unit: TEST_ARMY, count: 3 }];
  full.players[0].army = [{ unit: TEST_ARMY, count: 16 }];
  assert.match(canCast(full, 0, "heal") ?? "", /đầy/);
});

check("eagles: the hero flies to any tile with no pass-Go reward and lands there", () => {
  const s = newGame();
  s.players[0].position = 35;
  const next = apply(s, { type: "cast", spell: "eagles", targetTile: PARK });
  assert.equal(next.players[0].position, PARK);
  assert.equal(next.players[0].cash, 1500 - SPELL_COST.eagles);
  assert.equal(next.events.filter((e) => e.type === "passGo").length, 0);
  assert.equal(oneSpell(next, "eagles").value, PARK);
  assert.equal(next.pending, null);
  assert.equal(next.phase, "action");
  const d = newGame();
  d.players[0].position = 35;
  assert.deepEqual(cast(d, 0, "eagles", undefined, PARK, constRng(0.5)), { landed: PARK, error: null });
  const same = newGame();
  same.players[0].position = PARK;
  assert.match(canCast(same, 0, "eagles", undefined, PARK) ?? "", /đã đứng/);
  const jail = newGame();
  jail.players[0].inJail = true;
  assert.match(canCast(jail, 0, "eagles", undefined, PARK) ?? "", /giam/);
});

check("charm: 2 front-rank garrison units of a rival street join your army; refused when full or own tile", () => {
  const s = newGame();
  own(s, T1, 1, 0, [{ unit: TEST_ARMY, count: 4 }]);
  const next = apply(s, { type: "cast", spell: "charm", targetTile: T1 });
  assert.equal(armyTotal(next.players[0].army), CHARM_UNITS);
  assert.equal(armyTotal(next.tiles[T1].garrison), 4 - CHARM_UNITS);
  assert.equal(oneSpell(next, "charm").value, CHARM_UNITS);
  const full = newGame();
  own(full, T1, 1, 0, [{ unit: TEST_ARMY, count: 4 }]);
  full.players[0].army = [{ unit: TEST_ARMY, count: 16 }];
  assert.match(canCast(full, 0, "charm", undefined, T1) ?? "", /đầy/);
  const mine = newGame();
  own(mine, T1, 0, 0, [{ unit: TEST_ARMY, count: 4 }]);
  assert.match(canCast(mine, 0, "charm", undefined, T1) ?? "", /chính mình/);
  const empty = newGame();
  own(empty, T1, 1, 0, []);
  assert.match(canCast(empty, 0, "charm", undefined, T1) ?? "", /không có đồn trú/);
});

check("sleep: the rival garrison defends with power 0 while asleep; refused while asleep or protected; ends at the round change", () => {
  const s = newGame();
  own(s, T1, 1, 0, [{ unit: TEST_ARMY, count: 5 }]);
  const r = cast(s, 0, "sleep", undefined, T1, constRng(0.5));
  assert.deepEqual(r, { landed: null, error: null });
  assert.equal(s.tiles[T1].asleepRounds, SLEEP_ROUNDS);
  assert.equal(battleModifiers(s, 0, 1, T1).defMult, 0);
  const input: BattleInput = {
    tile: T1,
    attacker: 0,
    defender: 1,
    attArmy: [{ unit: TEST_ARMY, count: 5 }],
    defGarrison: s.tiles[T1].garrison,
    tactic: "charge",
    stance: "shieldwall",
    fortLevel: 0,
    attHeroLevel: 1,
    defHeroLevel: 1,
    ...battleModifiers(s, 0, 1, T1),
  };
  assert.equal(estimateBattle(input).defPower, 0);
  // a real siege on the sleeping tile: the defender's power is 0 in every round
  const sg = siegeSetup(s, T1, [{ unit: TEST_ARMY, count: 5 }], [{ unit: TEST_ARMY, count: 5 }]);
  sg.tiles[T1].asleepRounds = SLEEP_ROUNDS;
  invade(sg, 0, "charge", lcg(3));
  assert.ok(sg.lastBattle!.rounds.length > 0 && sg.lastBattle!.rounds.every((rd) => rd.defPower === 0));
  const again = newGame();
  own(again, T1, 1, 0, [{ unit: TEST_ARMY, count: 5 }]);
  again.tiles[T1].asleepRounds = SLEEP_ROUNDS;
  assert.match(canCast(again, 0, "sleep", undefined, T1) ?? "", /ngủ say/);
  const prot = newGame();
  own(prot, T1, 1, 0, [{ unit: TEST_ARMY, count: 5 }]);
  prot.tiles[T1].protectedRounds = 2;
  assert.match(canCast(prot, 0, "sleep", undefined, T1) ?? "", /bảo hộ/);
  tickProtection(s);
  assert.equal(s.tiles[T1].asleepRounds, 0);
});

check("teleport: a rival hero is pushed back 4 tiles with no landing (no rent, no purchase)", () => {
  const s = newGame();
  s.players[1].position = 12;
  const next = apply(s, { type: "cast", spell: "teleport", targetPlayer: 1 });
  assert.equal(next.players[1].position, 12 - TELEPORT_STEPS);
  const moves = next.events.filter((e): e is Extract<GameEvent, { type: "move" }> => e.type === "move" && e.player === 1);
  assert.equal(moves.length, 1);
  assert.equal(moves[0].from, 12);
  assert.equal(moves[0].to, 12 - TELEPORT_STEPS);
  assert.equal(moves[0].dice, null);
  assert.equal(next.pending, null);
  assert.equal(next.events.filter((e) => e.type === "rent" || e.type === "buy").length, 0);
  assert.equal(next.players[0].cash, 1500 - spellCost(s, 0, "teleport", { player: 1 }));
  assert.equal(oneSpell(next, "teleport").targetPlayer, 1);
  const jail = newGame();
  jail.players[1].inJail = true;
  assert.match(canCast(jail, 0, "teleport", 1) ?? "", /giam/);
});

check("lightning: 20% of the rival field army is lost and their blessings are dispelled (curses stay)", () => {
  const s = newGame();
  s.players[1].army = [{ unit: TEST_ARMY, count: 10 }];
  addBuff(s, 1, "courage", 2, "test");
  addBuff(s, 1, "feast", 2, "test");
  addBuff(s, 1, "cursedGold", 2, "test");
  const next = apply(s, { type: "cast", spell: "lightning", targetPlayer: 1 });
  assert.equal(armyTotal(next.players[1].army), 8);
  assert.equal(hasBuff(next.players[1], "courage"), false);
  assert.equal(hasBuff(next.players[1], "feast"), false);
  assert.equal(hasBuff(next.players[1], "cursedGold"), true);
  assert.equal(oneSpell(next, "lightning").value, 2);
  assert.match(canCast(newGame(), 0, "lightning", 1) ?? "", /không có đội quân/);
});

check("earthquake: one fortress level removed from a rival street; refused on own, empty or protected tiles", () => {
  const s = newGame();
  own(s, T1, 1, 3);
  const next = apply(s, { type: "cast", spell: "earthquake", targetTile: T1 });
  assert.equal(next.tiles[T1].houses, 2);
  assert.equal(oneSpell(next, "earthquake").value, 1);
  const mine = newGame();
  own(mine, T1, 0, 3);
  assert.match(canCast(mine, 0, "earthquake", undefined, T1) ?? "", /chính mình/);
  const none = newGame();
  own(none, T1, 1, 0);
  assert.match(canCast(none, 0, "earthquake", undefined, T1) ?? "", /không có pháo đài/);
  const prot = newGame();
  own(prot, T1, 1, 3);
  prot.tiles[T1].protectedRounds = 2;
  assert.match(canCast(prot, 0, "earthquake", undefined, T1) ?? "", /bảo hộ/);
});

check("dragonfire: 40% of a rival garrison burns (rounded up, at least 1); refused without a garrison or when protected", () => {
  const s = newGame();
  own(s, T1, 1, 0, [{ unit: TEST_ARMY, count: 5 }]);
  const next = apply(s, { type: "cast", spell: "dragonfire", targetTile: T1 });
  assert.equal(armyTotal(next.tiles[T1].garrison), 3);
  assert.equal(oneSpell(next, "dragonfire").value, 2);
  const one = newGame();
  own(one, T1, 1, 0, [{ unit: TEST_ARMY, count: 1 }]);
  const n1 = apply(one, { type: "cast", spell: "dragonfire", targetTile: T1 });
  assert.equal(armyTotal(n1.tiles[T1].garrison), 0, "at least one unit burns");
  const none = newGame();
  own(none, T1, 1, 0, []);
  assert.match(canCast(none, 0, "dragonfire", undefined, T1) ?? "", /không có đồn trú/);
  const prot = newGame();
  own(prot, T1, 1, 0, [{ unit: TEST_ARMY, count: 5 }]);
  prot.tiles[T1].protectedRounds = 2;
  assert.match(canCast(prot, 0, "dragonfire", undefined, T1) ?? "", /bảo hộ/);
});

check("balrog: 35% of a rival field army is lost (rounded up); refused against an empty army", () => {
  const s = newGame();
  s.players[1].army = [{ unit: TEST_ARMY, count: 10 }];
  const next = apply(s, { type: "cast", spell: "balrog", targetPlayer: 1 });
  assert.equal(armyTotal(next.players[1].army), 6);
  assert.equal(oneSpell(next, "balrog").value, 4);
  assert.equal(next.players[0].cash, 1500 - spellCost(s, 0, "balrog", { player: 1 }));
  assert.match(canCast(newGame(), 0, "balrog", 1) ?? "", /không có đội quân/);
});

check("eye: the rival skips their next turn; endTurn passes over them", () => {
  const s = newGame();
  const next = apply(s, { type: "cast", spell: "eye", targetPlayer: 1 });
  assert.equal(next.players[1].skipTurns, EYE_SKIP_TURNS);
  assert.equal(oneSpell(next, "eye").value, EYE_SKIP_TURNS);
  const ended = apply(next, { type: "endTurn" });
  assert.equal(ended.current, 2, "the Elf is skipped and the Wizard plays");
  assert.equal(ended.players[1].skipTurns, 0);
});

check("time stop: after endTurn the caster plays again at once (no round change, protections not ticked)", () => {
  const s = newGame();
  own(s, T1, 1);
  s.tiles[T1].protectedRounds = 2;
  const c = apply(s, { type: "cast", spell: "timeStop" });
  assert.equal(c.players[0].extraTurns, TIME_STOP_EXTRA_TURNS);
  assert.equal(oneSpell(c, "timeStop").cost, SPELL_COST.timeStop);
  const turn = c.turnNumber;
  const ended = apply(c, { type: "endTurn" });
  assert.equal(ended.current, 0, "the caster is still on turn");
  assert.equal(ended.phase, "roll");
  assert.equal(ended.turnNumber, turn, "no round change");
  assert.equal(ended.players[0].extraTurns, 0);
  assert.equal(ended.tiles[T1].protectedRounds, 2, "round-change protection tick did not run");
  assert.equal(ended.players[0].castThisTurn, false);
  const more = apply(ended, { type: "cast", spell: "empower" });
  assert.equal(hasBuff(more.players[0], "courage"), true, "a second spell is allowed in the extra turn");
});

check("meteor: 60% of a rival garrison dies (rounded up) and one fortress level falls; refused on protected or empty tiles", () => {
  const s = newGame();
  own(s, T1, 1, 2, [{ unit: TEST_ARMY, count: 10 }]);
  const next = apply(s, { type: "cast", spell: "meteor", targetTile: T1 });
  assert.equal(armyTotal(next.tiles[T1].garrison), 4);
  assert.equal(next.tiles[T1].houses, 1);
  assert.equal(oneSpell(next, "meteor").value, 6);
  const prot = newGame();
  own(prot, T1, 1, 2, [{ unit: TEST_ARMY, count: 10 }]);
  prot.tiles[T1].protectedRounds = 2;
  assert.match(canCast(prot, 0, "meteor", undefined, T1) ?? "", /bảo hộ/);
  const empty = newGame();
  own(empty, T1, 1, 0, []);
  assert.match(canCast(empty, 0, "meteor", undefined, T1) ?? "", /không có gì để tấn công/);
});

console.log(`PASS: ${passed} spell checks`);
