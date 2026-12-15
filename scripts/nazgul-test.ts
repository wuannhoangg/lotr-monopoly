// Tests for the Nazgûl owner rules: it exists only while someone holds the Ring, spawns 10 tiles behind the bearer,
// despawns when the Ring is lost or the game ends, moves by a 2d6 roll toward the bearer, strikes on reaching the bearer,
// and its roll is doubled by a ring quest and by the darkness world event.
// Usage: npx tsx scripts/nazgul-test.ts
import assert from "node:assert/strict";
import { NAZGUL_CASH_LOSS, NAZGUL_SPAWN_BEHIND } from "../src/game/balance";
import { createGame, applyAction } from "../src/game/engine";
import { moveNazgul, syncNazgul } from "../src/game/nazgul";
import { startWorldEvent } from "../src/game/worldEvents";
import type { GameEvent, GameState, Rng } from "../src/game/types";

const BOARD_LEN = 40;
let failures = 0;

function check(name: string, fn: () => void): void {
  try {
    fn();
    console.log(`PASS  ${name}`);
  } catch (err) {
    failures++;
    console.log(`FAIL  ${name}\n      ${(err as Error).message}`);
  }
}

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

/** v = 0.99 gives d6 = 6 (roll 12); v = 0 gives d6 = 1 (roll 2, and a Ring drop on a strike). */
const constRng = (v: number): Rng => () => v;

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

function eventsOf<T extends GameEvent["type"]>(s: GameState, type: T): Extract<GameEvent, { type: T }>[] {
  return s.events.filter((e): e is Extract<GameEvent, { type: T }> => e.type === type);
}

function nazgulEvents(s: GameState) {
  return eventsOf(s, "nazgul");
}

// ---------------------------------------------------------------- spawn / despawn

check("spawn: Ring held and Nazgul inactive -> spawns 10 tiles behind the bearer, active, spawn event", () => {
  const s = newGame();
  s.ringBearer = 2;
  s.players[2].position = 15;
  s.nazgul = { tile: 0, active: false };
  syncNazgul(s);
  assert.equal(NAZGUL_SPAWN_BEHIND, 10);
  assert.deepEqual(s.nazgul, { tile: 5, active: true });
  assert.deepEqual(nazgulEvents(s), [{ type: "nazgul", from: 5, to: 5, attacked: null, spawn: true }]);
});

check("spawn: wraps around index 0 (bearer on tile 3 -> Nazgul on tile 33)", () => {
  const s = newGame();
  s.ringBearer = 0;
  s.players[0].position = 3;
  syncNazgul(s);
  assert.equal(s.nazgul.tile, 33);
  assert.equal(s.nazgul.active, true);
});

check("spawn: no Ring -> nothing happens (no event, stays inactive)", () => {
  const s = newGame();
  s.nazgul = { tile: 12, active: false };
  syncNazgul(s);
  assert.deepEqual(s.nazgul, { tile: 12, active: false });
  assert.deepEqual(nazgulEvents(s), []);
});

check("no respawn: Ring changes hands (duel) while active -> keeps its tile and hunts the new bearer", () => {
  const s = newGame();
  s.ringBearer = 0;
  s.players[0].position = 20;
  s.nazgul = { tile: 10, active: true };
  s.ringBearer = 1;
  s.players[1].position = 30;
  syncNazgul(s);
  assert.deepEqual(s.nazgul, { tile: 10, active: true });
  assert.deepEqual(nazgulEvents(s), [], "no spawn or despawn event on a hand-over");
});

check("despawn: Ring lost (ringBearer null) -> active false, despawn event, tile kept", () => {
  const s = newGame();
  s.ringBearer = null;
  s.nazgul = { tile: 7, active: true };
  syncNazgul(s);
  assert.deepEqual(s.nazgul, { tile: 7, active: false });
  assert.deepEqual(nazgulEvents(s), [{ type: "nazgul", from: 7, to: 7, attacked: null, despawn: true }]);
});

check("despawn: game over with the Ring still held -> despawns", () => {
  const s = newGame();
  s.ringBearer = 0;
  s.players[0].position = 5;
  s.nazgul = { tile: 35, active: true };
  s.phase = "gameover";
  syncNazgul(s);
  assert.equal(s.nazgul.active, false);
  assert.equal(nazgulEvents(s)[0].despawn, true);
});

check("missing 'active' in an old save is treated as inactive (spawns when a bearer exists)", () => {
  const s = newGame();
  s.ringBearer = 3;
  s.players[3].position = 22;
  (s as unknown as { nazgul: unknown }).nazgul = { tile: 0 }; // pre-redesign save shape
  syncNazgul(s);
  assert.deepEqual(s.nazgul, { tile: 12, active: true });
});

check("integration: endTurn with a held Ring spawns the Nazgul through applyAction", () => {
  const s = newGame();
  s.ringBearer = 0;
  s.players[0].position = 9;
  s.nazgul = { tile: 0, active: false };
  s.current = 3;
  s.phase = "action";
  s.dice = [1, 2];
  s.doublesCount = 0;
  const next = applyAction(s, { type: "endTurn" }, constRng(0.5));
  assert.equal(next.nazgul.active, true);
  assert.equal(next.nazgul.tile, 39);
  assert.equal(nazgulEvents(next).filter((e) => e.spawn).length, 1);
});

// ---------------------------------------------------------------- inactive no-op

check("inactive: moveNazgul does nothing and emits no event", () => {
  const s = newGame();
  s.ringBearer = 0;
  s.players[0].position = 20;
  s.nazgul = { tile: 0, active: false };
  moveNazgul(s, constRng(0.99));
  assert.deepEqual(s.nazgul, { tile: 0, active: false });
  assert.deepEqual(nazgulEvents(s), []);
});

check("no bearer: moveNazgul does nothing even when active", () => {
  const s = newGame();
  s.ringBearer = null;
  s.nazgul = { tile: 0, active: true };
  moveNazgul(s, constRng(0.99));
  assert.deepEqual(s.nazgul, { tile: 0, active: true });
  assert.deepEqual(nazgulEvents(s), []);
});

// ---------------------------------------------------------------- 2d6 movement

check("2d6: roll is carried in the event and the move equals the roll total (forward, distance 20)", () => {
  const s = newGame();
  s.ringBearer = 0;
  s.players[0].position = 20; // distance 20 both ways: the tie goes forward; a 2..12 roll never reaches it
  s.nazgul = { tile: 0, active: true };
  moveNazgul(s, constRng(0)); // roll [1,1]
  const ev = nazgulEvents(s)[0];
  assert.deepEqual(ev.roll, [1, 1]);
  assert.equal(ev.attacked, null);
  assert.equal(s.nazgul.tile, 2);
  assert.equal(ev.to, 2);
});

check("2d6: over many seeds every roll is in [1,6]x2 and the Nazgul moves exactly the roll total", () => {
  for (let seed = 1; seed <= 300; seed++) {
    const s = newGame();
    s.ringBearer = 0;
    s.players[0].position = 20;
    s.nazgul = { tile: 0, active: true };
    moveNazgul(s, makeRng(seed));
    const ev = nazgulEvents(s)[0];
    const [d1, d2] = ev.roll as [number, number];
    assert.ok(d1 >= 1 && d1 <= 6 && d2 >= 1 && d2 <= 6, `roll out of range ${d1},${d2}`);
    const total = d1 + d2;
    assert.ok(total >= 2 && total <= 12);
    assert.equal(s.nazgul.tile, (0 + total) % BOARD_LEN, `seed ${seed}: moved ${total}`);
  }
});

check("2d6: max roll (12) moves 12 tiles toward the shorter direction (backward)", () => {
  const s = newGame();
  s.ringBearer = 0;
  s.players[0].position = 25; // forward 25, backward 15 -> shorter is backward
  s.nazgul = { tile: 0, active: true };
  moveNazgul(s, constRng(0.99)); // roll [6,6]
  assert.deepEqual(nazgulEvents(s)[0].roll, [6, 6]);
  assert.equal(s.nazgul.tile, 28);
});

check("2d6: wraps the shorter way around the board (forward, through index 0)", () => {
  const s = newGame();
  s.ringBearer = 0;
  s.players[0].position = 15; // from 37: forward 18, backward 22 -> forward
  s.nazgul = { tile: 37, active: true };
  moveNazgul(s, constRng(0.99));
  assert.equal(s.nazgul.tile, 9);
});

// ---------------------------------------------------------------- strike

check("strike: reaching the bearer's tile attacks (attacked = bearer id), cash and army lost, Ring stays", () => {
  const s = newGame();
  const p = s.players[0];
  s.ringBearer = 0;
  p.position = 5;
  p.cash = 1000;
  s.nazgul = { tile: 2, active: true };
  moveNazgul(s, constRng(0.99)); // roll 12 >= distance 3; no Ring drop (0.99 >= NAZGUL_DROP_CHANCE)
  const ev = nazgulEvents(s)[0];
  assert.equal(ev.attacked, 0);
  assert.equal(ev.to, 5);
  assert.equal(s.nazgul.tile, 5);
  assert.equal(p.cash, 1000 - Math.floor(1000 * NAZGUL_CASH_LOSS));
  assert.equal(s.ringBearer, 0);
});

check("strike: passing the bearer (wrap-around) also attacks", () => {
  const s = newGame();
  s.ringBearer = 0;
  s.players[0].position = 1;
  s.nazgul = { tile: 38, active: true }; // forward distance 3
  moveNazgul(s, constRng(0.99));
  assert.equal(nazgulEvents(s)[0].attacked, 0);
});

check("strike: a Ring drop on the strike clears the bearer and the Nazgul stays active until syncNazgul", () => {
  const s = newGame();
  s.ringBearer = 1;
  s.players[1].position = 12;
  s.nazgul = { tile: 10, active: true };
  moveNazgul(s, constRng(0)); // roll 2 reaches 12; 0 < drop chance -> Ring lost
  assert.equal(s.ringBearer, null);
  syncNazgul(s);
  assert.equal(s.nazgul.active, false);
  assert.equal(nazgulEvents(s).at(-1)?.despawn, true);
});

// ---------------------------------------------------------------- quest and darkness doubling

check("quest: the roll is doubled, so a 12 moves 24 and reaches a bearer 15 tiles back", () => {
  const s = newGame();
  s.ringBearer = 0;
  s.players[0].position = 25; // backward distance 15
  s.ringQuest = { bearer: 0, roundsLeft: 3 };
  s.nazgul = { tile: 0, active: true };
  moveNazgul(s, constRng(0.99));
  assert.equal(nazgulEvents(s)[0].attacked, 0);
  assert.equal(s.nazgul.tile, 25);
});

check("quest: without a quest the same roll (12) does not reach distance 15", () => {
  const s = newGame();
  s.ringBearer = 0;
  s.players[0].position = 25;
  s.nazgul = { tile: 0, active: true };
  moveNazgul(s, constRng(0.99));
  assert.equal(nazgulEvents(s)[0].attacked, null);
  assert.equal(s.nazgul.tile, 28);
});

check("darkness: the 2d6 total is doubled (roll [1,1] -> 4 tiles)", () => {
  const s = newGame();
  startWorldEvent(s, "darkness");
  s.ringBearer = 0;
  s.players[0].position = 20;
  s.nazgul = { tile: 0, active: true };
  moveNazgul(s, constRng(0));
  assert.equal(s.nazgul.tile, 4);
  assert.equal(nazgulEvents(s).length, 1);
});

check("quest and darkness together multiply (x4): roll [1,1] -> 8 tiles", () => {
  const s = newGame();
  startWorldEvent(s, "darkness");
  s.ringBearer = 0;
  s.players[0].position = 20;
  s.ringQuest = { bearer: 0, roundsLeft: 3 };
  s.nazgul = { tile: 0, active: true };
  moveNazgul(s, constRng(0));
  assert.equal(s.nazgul.tile, 8);
});

// ---------------------------------------------------------------- round change

check("round change: endTurn moves an active Nazgul exactly once", () => {
  const s = newGame();
  s.ringBearer = 0;
  s.players[0].position = 20;
  s.nazgul = { tile: 0, active: true };
  s.current = 3;
  s.phase = "action";
  s.dice = [1, 2];
  s.doublesCount = 0;
  const next = applyAction(s, { type: "endTurn" }, constRng(0)); // roll [1,1] -> 2
  assert.equal(nazgulEvents(next).length, 1);
  assert.equal(next.nazgul.tile, 2);
});

console.log(failures === 0 ? "\nAll nazgul tests passed." : `\n${failures} nazgul test(s) FAILED.`);
if (failures > 0) process.exit(1);
