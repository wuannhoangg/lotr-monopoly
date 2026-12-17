// Focused checks for the timed-only world events.
// Usage: npx tsx scripts/events-test.ts
import assert from "node:assert/strict";
import { applyAction, createGame, actionChangedState } from "../src/game/engine";
import { DIRECTOR_QUIET_ROUNDS } from "../src/game/balance";
import { BOARD } from "../src/game/board";
import { directorRoundStart } from "../src/game/director";
import { nextAiAction } from "../src/game/ai";
import { RULE_PRESETS } from "../src/game/rules";
import { startWorldEvent, TIMED_WORLD_EVENT_IDS, WORLD_EVENT_IDS } from "../src/game/worldEvents";
import type { GameState, Rng } from "../src/game/types";

const ZERO: Rng = () => 0;
const HALF: Rng = () => 0.5;
const players = [
  { name: "A", isAI: true },
  { name: "B", isAI: true },
  { name: "C", isAI: true },
  { name: "D", isAI: true },
];

function game(rules = RULE_PRESETS.standard): GameState {
  return createGame(players, ZERO, rules);
}

function event<K extends GameState["events"][number]["type"]>(s: GameState, type: K): Extract<GameState["events"][number], { type: K }>[] {
  return s.events.filter((e): e is Extract<GameState["events"][number], { type: K }> => e.type === type);
}

function check(name: string, fn: () => void): void {
  fn();
  console.log(`✅ ${name}`);
}

check("festival adds 100 to pass-Go salary and does nothing without the event", () => {
  const plain = game();
  plain.players[0].position = 35;
  const noEvent = applyAction(plain, { type: "roll" }, HALF);
  assert.equal(event(noEvent, "passGo")[0]?.amount, 200);

  const festival = game();
  festival.players[0].position = 35;
  startWorldEvent(festival, "festival");
  festival.events = [];
  const next = applyAction(festival, { type: "roll" }, HALF);
  assert.equal(event(next, "passGo")[0]?.amount, 300);
});

check("shield refuses invade without changing gameplay state and AI pays rent", () => {
  const s = game();
  s.players[0].isAI = true;
  s.players[0].position = 8;
  s.players[0].army = [{ unit: "shire_militia", count: 2 }];
  s.tiles[8].owner = 1;
  s.phase = "action";
  s.pending = { type: "siege", tile: 8, owner: 1, scouted: null };
  startWorldEvent(s, "shield");
  s.events = [];
  const before = JSON.stringify({ ...s, events: [], eventSeq: 0, log: [], logSeq: 0 });
  const refused = applyAction(s, { type: "invade", tactic: "charge" }, HALF);
  assert.equal(actionChangedState(s, refused), false);
  assert.equal(JSON.stringify({ ...refused, events: [], eventSeq: 0, log: [], logSeq: 0 }), before);
  assert.match(refused.log.at(-1) ?? "", /Hiệp ước Elrond/);

  const ai = nextAiAction(s, HALF);
  assert.deepEqual(ai, { type: "payRent" });
});

check("eruption removes one house from the leader's fullest street", () => {
  const s = game();
  s.players[0].cash = 5000;
  s.players[1].cash = 1000;
  s.tiles[1].owner = 0;
  s.tiles[1].houses = 2;
  s.tiles[3].owner = 0;
  s.tiles[3].houses = 4;
  startWorldEvent(s, "eruption");
  assert.equal(s.tiles[1].houses, 2);
  assert.equal(s.tiles[3].houses, 3);
  assert.ok(event(s, "sellBuilding").some((e) => e.tile === 3 && e.level === 3));
  assert.match(s.log.at(-1) ?? "", /mất 1 nhà/);

  const empty = game();
  empty.players[0].cash = 5000;
  startWorldEvent(empty, "eruption");
  assert.equal(empty.tiles.some((t) => t.houses !== 0), false);
  assert.equal(event(empty, "sellBuilding").length, 0);
  assert.match(empty.log.at(-1) ?? "", /không có nhà/);
});

function fixedDirectorPick(value: number) {
  return () => value;
}

check("director standard excludes new ids; quick can select all eight ids", () => {
  const standardSeen = new Set<string>();
  for (let i = 0; i < 2000; i++) {
    const s = game(RULE_PRESETS.standard);
    s.turnNumber = DIRECTOR_QUIET_ROUNDS + 1;
    s.director.lastEventTurn = 0;
    directorRoundStart(s, fixedDirectorPick((i % 5 + 0.1) / 5));
    const id = s.worldEvent?.id;
    assert.ok(id);
    standardSeen.add(id);
    assert.ok(WORLD_EVENT_IDS.includes(id));
  }
  assert.deepEqual([...standardSeen].sort(), [...WORLD_EVENT_IDS].sort());

  const quickSeen = new Set<string>();
  for (let i = 0; i < TIMED_WORLD_EVENT_IDS.length; i++) {
    const s = game(RULE_PRESETS.quick);
    s.turnNumber = DIRECTOR_QUIET_ROUNDS + 1;
    s.director.lastEventTurn = 0;
    directorRoundStart(s, fixedDirectorPick((i + 0.1) / TIMED_WORLD_EVENT_IDS.length));
    assert.ok(s.worldEvent);
    quickSeen.add(s.worldEvent!.id);
  }
  assert.deepEqual([...quickSeen].sort(), [...TIMED_WORLD_EVENT_IDS].sort());
  assert.equal(BOARD.filter((tile) => tile.kind === "street").length > 0, true);
});

console.log("events-test: all checks passed");
