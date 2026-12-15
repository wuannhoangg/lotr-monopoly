// Self-contained checks for buffs, race passives, world events and the Game Master director (WP-A).
// Usage: npx tsx scripts/buff-test.ts   (throws on the first failure)
import assert from "node:assert/strict";
import { applyAction, createGame, rentOf } from "../src/game/engine";
import { BOARD, groupIndices } from "../src/game/board";
import {
  BUFF_META,
  RACE_ID,
  RACE_PASSIVE,
  addBuff,
  buffMult,
  buffRounds,
  buildCostOf,
  corruptionToll,
  hasBuff,
  plaguePerTurn,
  raceRoundStart,
  scoutsForFree,
  tickBuffs,
} from "../src/game/buffs";
import { spellCost } from "../src/game/spells";
import { WORLD_EVENT_IDS, WORLD_EVENT_META, startWorldEvent, tickWorldEvent, worldRentMult } from "../src/game/worldEvents";
import { NARRATOR_LINES, directorRoundStart } from "../src/game/director";
import { CHANCE_CARDS, COMMUNITY_CARDS } from "../src/game/cards";
import { recruitableUnits, UNITS } from "../src/game/units";
import { armyTotal } from "../src/game/hero";
import {
  BUFF_COURAGE_MULT,
  BUFF_FEAST_MULT,
  BUFF_PLAGUE_PER_TURN,
  DWARF_BUILD_MULT,
  HOBBIT_CORRUPTION_MULT,
  ORC_MILITIA_PER_ROUND,
  WARD_ROUNDS,
  WORLD_HARVEST_RENT_MULT,
  WORLD_MOON_SPELL_DISCOUNT,
  WORLD_WAR_RECRUIT_MULT,
  WORLD_WINTER_RENT_MULT,
  DIRECTOR_QUIET_ROUNDS,
} from "../src/game/balance";
import type { GameEvent, GameState, Rng } from "../src/game/types";

const constRng = (v: number): Rng => () => v;

/** Four players: hobbit, elf, dwarf, wizard (race ids 0..3) */
function newGame(): GameState {
  return createGame(
    [
      { name: "Hobbit", isAI: false, race: 0 },
      { name: "Elf", isAI: false, race: 1 },
      { name: "Dwarf", isAI: false, race: 2 },
      { name: "Wizard", isAI: false, race: 3 },
    ],
    constRng(0.5),
  );
}

/** Roll 0.5 on both dice gives 4 + 4 = 8 steps (doubles) */
const ROLL_STEPS = 8;
const RENT_TILE = 8; // a street reached by a roll of 8 from Go
const BROWN_TILE_A = groupIndices("brown")[0];
const BROWN_TILE_B = groupIndices("brown")[1];

let passed = 0;
function check(name: string, fn: () => void): void {
  fn();
  passed++;
  console.log(`  ok    ${name}`);
}

function eventsOf<T extends GameEvent["type"]>(s: GameState, type: T): Extract<GameEvent, { type: T }>[] {
  return s.events.filter((e): e is Extract<GameEvent, { type: T }> => e.type === type);
}

// ---------------------------------------------------------------- buffs

check("buff stacking: same kind merges (stacks up to 2, duration = max)", () => {
  const s = newGame();
  addBuff(s, 0, "courage", 2, "test");
  assert.equal(buffRounds(s.players[0], "courage"), 2);
  assert.equal(s.players[0].buffs[0].stacks, 1);
  addBuff(s, 0, "courage", 1, "test");
  assert.equal(s.players[0].buffs.length, 1);
  assert.equal(s.players[0].buffs[0].stacks, 2);
  assert.equal(s.players[0].buffs[0].rounds, 2);
  addBuff(s, 0, "courage", 3, "test");
  assert.equal(s.players[0].buffs[0].stacks, 2, "stacks are capped");
  assert.equal(s.players[0].buffs[0].rounds, 3);
  assert.ok(Math.abs(buffMult(s.players[0], "army") - (1 + BUFF_COURAGE_MULT * 2)) < 1e-9);
});

check("buff opposites cancel (courage vs shadow), new buff not added", () => {
  const s = newGame();
  addBuff(s, 0, "shadow", 2, "test");
  s.events = [];
  addBuff(s, 0, "courage", 2, "test");
  assert.equal(hasBuff(s.players[0], "shadow"), false);
  assert.equal(hasBuff(s.players[0], "courage"), false);
  assert.ok(s.events.some((e) => e.type === "buff" && e.kind === "shadow" && e.added === false));
});

check("buff ticks down per owner turn and expires with a buff event", () => {
  const s = newGame();
  addBuff(s, 1, "feast", 2, "test");
  s.events = [];
  tickBuffs(s, 1);
  assert.equal(buffRounds(s.players[1], "feast"), 1);
  assert.equal(eventsOf(s, "buff").length, 0, "no event while still active");
  tickBuffs(s, 1);
  assert.equal(hasBuff(s.players[1], "feast"), false);
  const ev = eventsOf(s, "buff");
  assert.equal(ev.length, 1);
  assert.equal(ev[0].added, false);
  assert.equal(ev[0].kind, "feast");
});

check("every buff kind has a Vietnamese label and description", () => {
  for (const [kind, meta] of Object.entries(BUFF_META)) {
    assert.ok(meta.label.length > 0 && meta.desc.length > 0, kind);
  }
  assert.ok(Object.keys(BUFF_META).length >= 8);
});

check("feast: pass-Go income is multiplied", () => {
  const s = newGame();
  s.players[0].position = 35; // roll 8 passes Go
  addBuff(s, 0, "feast", 3, "test");
  const next = applyAction(s, { type: "roll" }, constRng(0.5));
  const pass = eventsOf(next, "passGo");
  assert.equal(pass.length, 1);
  assert.equal(pass[0].amount, Math.round(200 * BUFF_FEAST_MULT));
});

check("haste: +1 step on dice moves", () => {
  const s = newGame();
  addBuff(s, 0, "haste", 3, "test");
  const next = applyAction(s, { type: "roll" }, constRng(0.5));
  const mv = eventsOf(next, "move")[0];
  assert.equal(mv.to, ROLL_STEPS + 1);
});

check("sanctuary: owner pays no rent", () => {
  const s = newGame();
  assert.equal(BOARD[RENT_TILE].kind, "street", "tile 8 must be a street");
  s.tiles[RENT_TILE].owner = 1;
  addBuff(s, 0, "sanctuary", 3, "test");
  s.events = [];
  const next = applyAction(s, { type: "roll" }, constRng(0.5));
  assert.equal(eventsOf(next, "rent").length, 0);
  assert.equal(next.players[0].cash, 1500);
  assert.equal(next.pending, null, "no siege either");
});

check("cursedGold: the owner receives half the rent, the rest goes to the bank", () => {
  const s = newGame();
  s.tiles[RENT_TILE].owner = 1;
  addBuff(s, 1, "cursedGold", 3, "test");
  const base = rentOf(s, RENT_TILE);
  const next = applyAction(s, { type: "roll" }, constRng(0.5));
  assert.equal(next.players[0].cash, 1500 - base);
  assert.equal(next.players[1].cash, 1500 + Math.floor(base / 2));
});

check("siege is not offered on a tile owned by a sanctuary holder", () => {
  const s = newGame();
  s.players[0].army = [{ unit: Object.keys(UNITS)[0], count: 3 }];
  s.tiles[RENT_TILE].owner = 1;
  addBuff(s, 1, "sanctuary", 3, "test");
  const next = applyAction(s, { type: "roll" }, constRng(0.5));
  assert.equal(next.pending, null);
});

check("fog: scouting is refused on a fogged owner's tile", () => {
  const s = newGame();
  s.tiles[RENT_TILE].owner = 1;
  s.players[0].position = RENT_TILE;
  s.phase = "action";
  s.pending = { type: "siege", tile: RENT_TILE, owner: 1, scouted: null };
  addBuff(s, 1, "fog", 3, "test");
  const next = applyAction(s, { type: "scout" }, constRng(0.5));
  assert.equal(next.pending?.type === "siege" ? next.pending.scouted : "x", null);
  assert.ok(next.log[next.log.length - 1].includes("Sương mù"));
});

check("shadow: spells cannot be cast", () => {
  const s = newGame();
  s.tiles[1].owner = 0;
  addBuff(s, 0, "shadow", 3, "test");
  const cashBefore = s.players[0].cash;
  const next = applyAction(s, { type: "cast", spell: "ward", targetTile: 1 }, constRng(0.5));
  assert.equal(next.players[0].cash, cashBefore, "no gold is paid under shadow");
  assert.equal(next.players[0].castThisTurn, false);
  assert.equal(next.tiles[1].protectedRounds, 0);
});

check("plague is paid at the owner's turn start, then the buff ticks", () => {
  const s = newGame();
  addBuff(s, 0, "plague", 2, "test");
  assert.equal(plaguePerTurn(s.players[0]), BUFF_PLAGUE_PER_TURN);
  const endFromLast = (st: GameState) => {
    st.current = 3;
    st.phase = "action";
    st.dice = [1, 2];
    st.doublesCount = 0;
    return applyAction(st, { type: "endTurn" }, constRng(0.5));
  };
  const first = endFromLast(s);
  assert.equal(first.current, 0);
  assert.equal(first.players[0].cash, 1500 - BUFF_PLAGUE_PER_TURN);
  assert.equal(buffRounds(first.players[0], "plague"), 1);
  const second = endFromLast(first);
  assert.equal(second.players[0].cash, 1500 - 2 * BUFF_PLAGUE_PER_TURN);
  assert.equal(hasBuff(second.players[0], "plague"), false);
});

// ---------------------------------------------------------------- race passives

check("race passives: RACE_PASSIVE has all five races", () => {
  for (let r = 0; r <= 4; r++) assert.ok(RACE_PASSIVE[r].name && RACE_PASSIVE[r].desc, `race ${r}`);
});

check("hobbit: ring corruption halved; start with one jail escape", () => {
  const s = newGame();
  assert.equal(corruptionToll(s.players[0], 20), Math.ceil(20 * HOBBIT_CORRUPTION_MULT));
  assert.equal(corruptionToll(s.players[1], 20), 20);
  assert.equal(s.players[0].jailCards, 1);
  assert.equal(s.players[1].jailCards, 0);
});

check("dwarf: buildings cost 20% less (real build action)", () => {
  const s = newGame();
  const houseCost = BOARD[BROWN_TILE_A].houseCost!;
  s.tiles[BROWN_TILE_A].owner = 2;
  s.tiles[BROWN_TILE_B].owner = 2;
  s.players[2].cash = 1000;
  s.current = 2;
  const expected = Math.round(houseCost * DWARF_BUILD_MULT);
  assert.equal(buildCostOf(s.players[2], houseCost), expected);
  const next = applyAction(s, { type: "build", tile: BROWN_TILE_A }, constRng(0.5));
  assert.equal(next.players[2].cash, 1000 - expected);
});

check("elf: scouting is free (automatic on siege)", () => {
  const s = newGame();
  assert.equal(scoutsForFree(s.players[1]), true);
  assert.equal(scoutsForFree(s.players[0]), false);
  assert.equal(RACE_ID.ELF, 1);
});

check("wizard: no Palantír power (pp stays 0 through a round change); orc: free militia each round", () => {
  const s = newGame();
  assert.equal(s.players[3].pp, 0);
  raceRoundStart(s);
  assert.equal(s.players[3].pp, 0, "the wizard passive is a spell discount now, not PP");
  s.players[2].race = RACE_ID.ORC;
  raceRoundStart(s);
  assert.equal(armyTotal(s.players[2].army), ORC_MILITIA_PER_ROUND);
  assert.equal(s.players[2].army[0].unit, "orc_warrior");
});

// ---------------------------------------------------------------- spells / recruit / world events

check("moonlight: spells cost WORLD_MOON_SPELL_DISCOUNT gold less (price and the amount paid)", () => {
  const s = newGame();
  s.tiles[1].owner = 0;
  const plain = spellCost(s, 0, "ward", { tile: 1 });
  startWorldEvent(s, "moonlight");
  const lit = spellCost(s, 0, "ward", { tile: 1 });
  assert.equal(lit, plain - WORLD_MOON_SPELL_DISCOUNT, "moonlight takes the discount off the price");
  const next = applyAction(s, { type: "cast", spell: "ward", targetTile: 1 }, constRng(0.5));
  assert.equal(next.players[0].cash, 1500 - lit, "the cast pays the discounted price");
  assert.equal(next.tiles[1].protectedRounds, WARD_ROUNDS);
});

check("war: recruit prices are discounted (net payment), refused recruit costs nothing", () => {
  const s = newGame();
  const unit = recruitableUnits("shire")[0];
  s.tiles[1].owner = 0;
  s.players[0].position = 1;
  s.players[0].cash = 1000;
  s.phase = "action";
  startWorldEvent(s, "war");
  const next = applyAction(s, { type: "recruit", unit: unit.id, count: 1, to: "army" }, constRng(0.5));
  const discount = Math.floor(unit.cost * (1 - WORLD_WAR_RECRUIT_MULT));
  assert.equal(next.players[0].cash, 1000 - (unit.cost - discount));
  assert.equal(armyTotal(next.players[0].army), 1);

  const refused = applyAction(s, { type: "recruit", unit: unit.id, count: 1000, to: "army" }, constRng(0.5));
  assert.equal(refused.players[0].cash, 1000);
});

check("winter: dice moves are one step shorter", () => {
  const s = newGame();
  startWorldEvent(s, "winter");
  const next = applyAction(s, { type: "roll" }, constRng(0.5));
  assert.equal(eventsOf(next, "move")[0].to, ROLL_STEPS - 1);
});

check("harvest and winter scale rent (charged amount)", () => {
  const s = newGame();
  s.tiles[RENT_TILE].owner = 1;
  const base = rentOf(s, RENT_TILE);
  startWorldEvent(s, "harvest");
  assert.equal(worldRentMult(s), WORLD_HARVEST_RENT_MULT);
  const h = eventsOf(applyAction(s, { type: "roll" }, constRng(0.5)), "rent")[0];
  assert.equal(h.amount, Math.round(base * WORLD_HARVEST_RENT_MULT));

  const w = newGame();
  w.tiles[RENT_TILE].owner = 1;
  w.players[0].position = 1; // winter shortens the roll to 7: start from 1 so the hero still lands on tile 8
  startWorldEvent(w, "winter");
  assert.equal(worldRentMult(w), WORLD_WINTER_RENT_MULT);
  const r = eventsOf(applyAction(w, { type: "roll" }, constRng(0.5)), "rent")[0];
  assert.equal(r.amount, Math.round(base * WORLD_WINTER_RENT_MULT));
});

check("world events last WORLD_EVENT_ROUNDS rounds and emit start/end", () => {
  const s = newGame();
  s.events = [];
  startWorldEvent(s, "winter");
  assert.equal(s.worldEvent?.roundsLeft, 3);
  tickWorldEvent(s);
  tickWorldEvent(s);
  assert.equal(s.worldEvent?.roundsLeft, 1);
  tickWorldEvent(s);
  assert.equal(s.worldEvent, null);
  const ev = eventsOf(s, "worldEvent");
  assert.equal(ev[0].started, true);
  assert.equal(ev[ev.length - 1].started, false);
  assert.equal(WORLD_EVENT_IDS.length, 5);
  for (const id of WORLD_EVENT_IDS) assert.ok(WORLD_EVENT_META[id].label && WORLD_EVENT_META[id].desc);
});

check("darkness: the Nazgul's 2d6 total is doubled in one round change", () => {
  const s = newGame();
  startWorldEvent(s, "darkness");
  s.ringBearer = 0;
  s.players[0].position = 20; // forward 20 = backward 20: the Nazgul moves forward
  s.nazgul = { tile: 0, active: true };
  s.current = 3;
  s.phase = "action";
  s.dice = [1, 2];
  s.doublesCount = 0;
  const next = applyAction(s, { type: "endTurn" }, constRng(0.5)); // d6 = 4 each: roll 8, doubled 16
  assert.equal(next.nazgul.tile, 16);
  const nz = eventsOf(next, "nazgul");
  assert.equal(nz.length, 1, "one move per round change");
  assert.deepEqual(nz[0].roll, [4, 4]);
});

// ---------------------------------------------------------------- cards

check("cards: at least 8 new buff / world-event cards", () => {
  const fresh = [...CHANCE_CARDS, ...COMMUNITY_CARDS].filter(
    (c) => c.effect.kind === "buff" || c.effect.kind === "worldEvent",
  );
  assert.ok(fresh.length >= 8, `got ${fresh.length}`);
});

// ---------------------------------------------------------------- Game Master

check("director: leader is put under the Eye of Sauron, poorest gets aid", () => {
  const s = newGame();
  s.turnNumber = 10;
  s.players[0].cash = 8000;
  for (const i of [1, 2, 3]) s.players[i].cash = 100;
  directorRoundStart(s, constRng(0.99));
  assert.equal(hasBuff(s.players[0], "shadow"), true);
  assert.ok(eventsOf(s, "buff").some((e) => e.kind === "shadow" && e.added));
  const aid = eventsOf(s, "aid");
  assert.equal(aid.length, 1);
  assert.equal(aid[0].amount, 100);
  assert.ok(eventsOf(s, "narrate").length >= 1);
});

check("director: quiet spell triggers a random world event", () => {
  const s = newGame();
  s.turnNumber = DIRECTOR_QUIET_ROUNDS + 1;
  directorRoundStart(s, constRng(0.99));
  assert.notEqual(s.worldEvent, null);
  assert.ok(eventsOf(s, "worldEvent").some((e) => e.started));
  // a running world event is not replaced
  const id = s.worldEvent!.id;
  s.turnNumber += 1;
  directorRoundStart(s, constRng(0.99));
  assert.equal(s.worldEvent!.id, id);
});

check("director: no triggers for a balanced table; narrator lines exist", () => {
  const s = newGame();
  s.turnNumber = 3;
  directorRoundStart(s, constRng(0.99));
  assert.equal(hasBuff(s.players[0], "shadow"), false);
  assert.equal(eventsOf(s, "aid").length, 0);
  assert.ok(NARRATOR_LINES.length >= 25);
  // narrator fires on a low roll
  directorRoundStart(s, constRng(0));
  assert.ok(eventsOf(s, "narrate").length >= 1);
});

console.log(`PASS: ${passed} buff / race / world-event / director checks`);
