// Engine checks for table rules, quick-mode victory conditions and timeUp.
import assert from "node:assert/strict";
import { applyAction, createGame, rentOf } from "../src/game/engine";
import { BOARD, groupIndices } from "../src/game/board";
import { DEFAULT_RULES, RULE_PRESETS, normalizeRules, type GameRules } from "../src/game/rules";
import { checkInstantWin, sideTiles } from "../src/game/winRules";
import type { GameState, Rng } from "../src/game/types";

const ANY: Rng = () => 0.5;
const dice = (a: number, b: number): Rng => {
  const values = [(a - 1) / 6 + 0.01, (b - 1) / 6 + 0.01];
  let i = 0;
  return () => values[i++ % values.length];
};

function game(rules: GameRules = DEFAULT_RULES, players = 2): GameState {
  return createGame(
    Array.from({ length: players }, (_, i) => ({ name: `P${i}`, isAI: false })),
    ANY,
    rules,
  );
}

function own(s: GameState, ids: number[], player = 0): void {
  for (const id of ids) s.tiles[id].owner = player;
}

function check(name: string, fn: () => void): void {
  fn();
  console.log(`  ok    ${name}`);
}

check("normalizeRules clamps dirty network data and fills defaults", () => {
  const rules = normalizeRules({
    preset: "bad",
    gameMinutes: 999,
    turnSeconds: 1,
    startCash: 20,
    passGoSalary: 5000,
    rentCap: 1,
    win: { fullSide: true, threeGroups: "yes" },
    buyWithHouses: 1,
  });
  assert.equal(rules.preset, "custom");
  assert.equal(rules.gameMinutes, 120);
  assert.equal(rules.turnSeconds, 15);
  assert.equal(rules.startCash, 500);
  assert.equal(rules.passGoSalary, 1000);
  assert.equal(rules.rentCap, 50);
  assert.equal(rules.win.fullSide, true);
  assert.equal(rules.win.threeGroups, false);
  assert.equal(rules.buyWithHouses, false);
});

check("standard preset keeps seeded createGame state unchanged", () => {
  const configs = [{ name: "A", isAI: true }, { name: "B", isAI: true }];
  const implicit = createGame(configs, ANY);
  const explicit = createGame(configs, ANY, RULE_PRESETS.standard);
  assert.deepEqual(explicit, implicit);
  assert.equal(implicit.players[0].cash, 1500);
  assert.deepEqual(implicit.rules, DEFAULT_RULES);
});

check("quick side victory ignores corners and requires unmortgaged properties", () => {
  const s = game(RULE_PRESETS.quick);
  own(s, sideTiles(0));
  assert.deepEqual(checkInstantWin(s), { player: 0, reason: "side" });
  s.tiles[sideTiles(0)[0]].mortgaged = true;
  assert.equal(checkInstantWin(s), null);
  assert.ok(!sideTiles(0).includes(0) && !sideTiles(0).includes(10));
});

check("quick victory recognizes three complete colour groups", () => {
  const rules = { ...RULE_PRESETS.quick, win: { fullSide: false, threeGroups: true, fourStations: false } };
  const s = game(rules);
  own(s, [...groupIndices("brown"), ...groupIndices("lightblue"), ...groupIndices("pink")]);
  assert.deepEqual(checkInstantWin(s), { player: 0, reason: "groups" });
});

check("quick victory recognizes all four stations", () => {
  const rules = { ...RULE_PRESETS.quick, win: { fullSide: false, threeGroups: false, fourStations: true } };
  const s = game(rules);
  own(s, BOARD.filter((tile) => tile.kind === "railroad").map((tile) => tile.index));
  assert.deepEqual(checkInstantWin(s), { player: 0, reason: "stations" });
});

check("timeUp is ignored when the rules have no game clock", () => {
  const s = game(DEFAULT_RULES, 3);
  s.phase = "roll";
  const result = applyAction(s, { type: "timeUp" }, ANY);
  assert.equal(result.winner, null);
  assert.notEqual(result.phase, "gameover");
});

check("timeUp chooses net worth, cash, then id and is not turn-gated", () => {
  const s = game({ ...DEFAULT_RULES, gameMinutes: 30 }, 3);
  s.phase = "roll";
  s.current = 0;
  s.pending = { type: "buy", tile: 1 };
  s.players[1].cash = 1600;
  s.players[2].cash = 1600;
  const result = applyAction(s, { type: "timeUp" }, ANY);
  assert.equal(result.winner, 1);
  assert.equal(result.winReason, "timeUp");
  assert.equal(result.phase, "gameover");
  assert.ok(result.events.some((event) => event.type === "win" && event.reason === "timeUp"));
});

check("buyWithHouses buys land plus houses and bypasses colour ownership", () => {
  const s = game(RULE_PRESETS.quick);
  s.pending = { type: "buy", tile: 1 };
  const result = applyAction(s, { type: "buy", houses: 2 }, ANY);
  assert.equal(result.tiles[1].owner, 0);
  assert.equal(result.tiles[1].houses, 2);
  assert.equal(result.players[0].cash, 1500 - 60 - 2 * 50);
});

check("buyWithHouses rejects insufficient funds and first-round overbuilding", () => {
  const poor = game(RULE_PRESETS.quick);
  poor.pending = { type: "buy", tile: 1 };
  poor.players[0].cash = 100;
  const unchanged = applyAction(poor, { type: "buy", houses: 1 }, ANY);
  assert.equal(unchanged.tiles[1].owner, null);
  assert.equal(unchanged.pending?.type, "buy");

  const capped = game(RULE_PRESETS.quick);
  capped.pending = { type: "buy", tile: 1 };
  assert.equal(applyAction(capped, { type: "buy", houses: 3 }, ANY).tiles[1].owner, null);
  capped.turnNumber = 3;
  capped.pending = { type: "buy", tile: 1 };
  assert.equal(applyAction(capped, { type: "buy", houses: 4 }, ANY).tiles[1].houses, 4);
});

check("rentCap applies after the rent calculation", () => {
  const rules = { ...RULE_PRESETS.standard, rentCap: 50 };
  const s = game(rules);
  own(s, [1, 3]);
  s.tiles[3].houses = 5;
  s.players[1].position = 0;
  s.current = 1;
  s.phase = "roll";
  assert.equal(rentOf(s, 3), 50);
  const result = applyAction(s, { type: "roll" }, dice(1, 2));
  assert.equal(result.players[1].cash, 1450);
  assert.equal(result.players[0].cash, 1550);
});

check("pass-Go salary comes from rules, including moveTo-style movement", () => {
  const rules = { ...RULE_PRESETS.standard, passGoSalary: 333 };
  const s = game(rules);
  s.players[0].position = 39;
  s.phase = "roll";
  const result = applyAction(s, { type: "roll" }, dice(1, 1));
  assert.equal(result.players[0].cash, 1500 + 333);
  assert.ok(result.events.some((event) => event.type === "passGo" && event.amount === 333));
});

console.log("rules-test: tất cả kiểm tra đều đạt.");
