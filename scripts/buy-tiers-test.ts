import assert from "node:assert/strict";
import { applyAction, createGame } from "../src/game/engine";
import { BOARD } from "../src/game/board";
import { RULE_PRESETS, type GameRules } from "../src/game/rules";
import type { GameState } from "../src/game/types";
import { buyTiers } from "../src/ui/buyTiers";

const rng = () => 0.5;

function game(rules: GameRules = RULE_PRESETS.quick): GameState {
  return createGame(
    [
      { name: "P1", isAI: false },
      { name: "P2", isAI: false },
    ],
    rng,
    rules,
  );
}

function withBuy(state: GameState, tile: number): GameState {
  state.pending = { type: "buy", tile };
  return state;
}

function check(name: string, fn: () => void): void {
  fn();
  console.log(`  ok    ${name}`);
}

check("luật tắt chỉ có một bậc", () => {
  const tiers = buyTiers(game(RULE_PRESETS.standard), 1, 1500);
  assert.equal(tiers.length, 1);
  assert.equal(tiers[0].houses, 0);
});

check("luật bật + street có năm bậc và giá đúng", () => {
  const state = game(RULE_PRESETS.quick);
  const tiers = buyTiers(state, 1, 1500);
  assert.equal(tiers.length, 5);
  assert.deepEqual(tiers.map((tier) => tier.totalPrice), [60, 110, 160, 210, 260]);
  assert.deepEqual(tiers.map((tier) => tier.extraCost), [0, 50, 100, 150, 200]);
  assert.deepEqual(tiers.map((tier) => tier.rent), [2, 10, 30, 90, 160]);
});

check("vòng đầu khóa Nhà 3 và Nhà 4", () => {
  const tiers = buyTiers(game(RULE_PRESETS.quick), 1, 1500);
  assert.equal(tiers[2].locked, null);
  assert.equal(tiers[3].locked, "firstRound");
  assert.equal(tiers[4].locked, "firstRound");
});

check("thiếu vàng khóa bậc bằng funds", () => {
  const tiers = buyTiers(game(RULE_PRESETS.quick), 1, 100);
  assert.equal(tiers[0].locked, null);
  assert.equal(tiers[1].locked, "funds");
  assert.equal(tiers[2].locked, "funds");
});

check("ô bến chỉ có một bậc", () => {
  const tiers = buyTiers(game(RULE_PRESETS.quick), 5, 1500);
  assert.equal(BOARD[5].kind, "railroad");
  assert.equal(tiers.length, 1);
  assert.equal(tiers[0].totalPrice, 200);
});

check("tổng giá khớp applyAction", () => {
  const state = game(RULE_PRESETS.quick);
  const tiers = buyTiers(state, 1, state.players[0].cash);
  state.turnNumber = 3;
  for (const tier of tiers) {
    const candidate = withBuy(game(RULE_PRESETS.quick), 1);
    candidate.turnNumber = 3;
    const result = applyAction(candidate, { type: "buy", houses: tier.houses }, rng);
    assert.equal(result.tiles[1].owner, 0);
    assert.equal(candidate.players[0].cash - result.players[0].cash, tier.totalPrice);
  }
});

console.log("buy-tiers-test: tất cả kiểm tra đều đạt.");
