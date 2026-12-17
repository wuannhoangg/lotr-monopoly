import assert from "node:assert/strict";
import { applyAction, createGame } from "../src/game/engine";
import { groupIndices } from "../src/game/board";
import { RULE_PRESETS, type GameRules } from "../src/game/rules";
import type { GameState, Rng } from "../src/game/types";

const ANY: Rng = () => 0.5;
const dice = (a: number, b: number): Rng => {
  const values = [(a - 1) / 6 + 0.01, (b - 1) / 6 + 0.01];
  let i = 0;
  return () => values[i++ % values.length];
};

function game(rules: GameRules = { ...RULE_PRESETS.standard, teams: true }): GameState {
  return createGame(
    [0, 1, 2, 3].map((i) => ({ name: `P${i}`, isAI: false })),
    ANY,
    rules,
  );
}

function check(name: string, fn: () => void): void {
  fn();
  console.log(`  ok    ${name}`);
}

check("creates the prescribed 2v2 assignment", () => {
  assert.deepEqual(game().teams, [0, 1, 1, 0]);
});

check("team landing does not create rent or siege", () => {
  const s = game();
  s.tiles[3].owner = 0;
  s.players[3].position = 0;
  s.current = 3;
  s.phase = "roll";
  const next = applyAction(s, { type: "roll" }, dice(1, 2));
  assert.equal(next.players[3].cash, 1500);
  assert.equal(next.players[0].cash, 1500);
  assert.equal(next.pending, null);
});

check("invade and harmful cast against a teammate are rejected", () => {
  const s = game();
  s.tiles[3].owner = 0;
  s.pending = { type: "siege", tile: 3, owner: 0, scouted: null };
  s.players[3].position = 3;
  s.players[3].army = [{ unit: "inf", count: 2 }];
  s.current = 3;
  s.phase = "action";
  const refusedInvade = applyAction(s, { type: "invade", tactic: "charge" }, ANY);
  assert.equal(refusedInvade.pending?.type, "siege");
  refusedInvade.pending = null;
  refusedInvade.players[3].army = [{ unit: "inf", count: 2 }];
  refusedInvade.players[0].army = [{ unit: "inf", count: 1 }];
  const cash = refusedInvade.players[3].cash;
  const refusedCast = applyAction(refusedInvade, { type: "cast", spell: "lightning", targetPlayer: 0 }, ANY);
  assert.equal(refusedCast.players[3].cash, cash);
  assert.equal(refusedCast.players[0].army[0].count, 1);
  assert.equal(refusedCast.events.some((event) => event.type === "spell"), false);
});

check("instant win counts four colour groups across the team", () => {
  const s = game({ ...RULE_PRESETS.quick, teams: true });
  for (const group of ["brown", "lightblue", "pink", "orange"] as const) {
    for (const tile of groupIndices(group)) s.tiles[tile].owner = group === "brown" ? 0 : 3;
  }
  s.phase = "action";
  const next = applyAction(s, { type: "endTurn" }, ANY);
  assert.equal(next.winner, 0);
  assert.equal(next.winnerTeam, 0);
  assert.equal(next.winReason, "groups");
});

check("timeUp selects the richest team and records its team", () => {
  const s = game({ ...RULE_PRESETS.standard, teams: true, gameMinutes: 30 });
  s.players[0].cash = 1200;
  s.players[3].cash = 100;
  s.players[1].cash = 1100;
  s.players[2].cash = 1000;
  const next = applyAction(s, { type: "timeUp" }, ANY);
  assert.equal(next.winnerTeam, 1);
  assert.equal(next.winner, 1);
  assert.equal(next.winReason, "timeUp");
});

check("bankruptcy of both members lets the other team win", () => {
  const s = game();
  s.players[1].cash = 0;
  s.current = 1;
  s.phase = "roll";
  let next = applyAction(s, { type: "roll" }, dice(1, 3));
  assert.equal(next.players[1].bankrupt, true);
  next = applyAction(next, { type: "endTurn" }, ANY);
  next.players[2].cash = 0;
  next.phase = "roll";
  next = applyAction(next, { type: "roll" }, dice(1, 3));
  assert.equal(next.players[2].bankrupt, true);
  assert.equal(next.winnerTeam, 0);
  assert.equal(next.winReason, "team");
});

console.log("teams-test: tất cả kiểm tra đều đạt.");
