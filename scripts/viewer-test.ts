// Who sees which decision panel (src/ui/viewerRules.ts): the viewer of a network game is their own seat's
// player, local games keep the hot-seat rules, and only the player who must answer gets a decision.
// Usage: npx tsx scripts/viewer-test.ts   (throws on the first failure)
import assert from "node:assert/strict";
import { createGame } from "../src/game/engine";
import type { GameState } from "../src/game/types";
import { isMyDecision, isMyTurn, viewerId } from "../src/ui/viewerRules";

const rng = () => 0.5;

/** Player 0 is a human, 1 and 2 are humans, 3 is an AI (a 4-seat network game with one AI seat) */
function game(): GameState {
  return createGame(
    [
      { name: "Chủ", isAI: false, race: 0 },
      { name: "Bạn", isAI: false, race: 1 },
      { name: "Ban", isAI: false, race: 2 },
      { name: "Bot", isAI: true, race: 3 },
    ],
    rng,
  );
}

let checks = 0;
const ok = (cond: boolean, what: string) => {
  assert.ok(cond, what);
  checks++;
};

// ---------------------------------------------------------------- viewerId
{
  const g = game();
  ok(g.current === 0, "fixture: player 0 is on turn");
  ok(viewerId(g, "host", 0) === 0, "network: viewer is my seat (host, on turn)");
  ok(viewerId(g, "client", 2) === 2, "network: viewer is my seat even when another player is on turn");
  ok(viewerId(g, "client", null) === null, "network: a spectator has no viewer");
  ok(viewerId(g, "client", 9) === null, "network: a seat outside the game has no viewer");
  ok(viewerId(g, "local", null) === 0, "local: the human on turn is the viewer");

  const ai = { ...g, current: 3 };
  ok(viewerId(ai, "local", null) === 0, "local: AI on turn -> first human is the viewer");
  ok(viewerId(ai, "host", 1) === 1, "network: AI on turn does not change my viewer");
  ok(viewerId(null, "local", null) === null, "no game: no viewer");
}

// ---------------------------------------------------------------- isMyTurn
{
  const g = game();
  ok(isMyTurn(g, 0) && !isMyTurn(g, 1), "turn: only the player on turn is my turn");
  ok(!isMyTurn({ ...g, current: 3 }, 3), "turn: an AI player is never my turn");
  ok(!isMyTurn({ ...g, phase: "gameover" }, 0), "turn: no turn after game over");
}

// ---------------------------------------------------------------- isMyDecision (network)
{
  const g = game();
  const buy: GameState = { ...g, pending: { type: "buy", tile: 1 } };
  ok(isMyDecision(buy, "host", 0), "buy: the player on turn decides");
  ok(!isMyDecision(buy, "client", 1), "buy: a friend on another machine does NOT decide");
  ok(!isMyDecision(buy, "client", 2), "buy: a third machine does NOT decide");
  ok(!isMyDecision(buy, "client", null), "buy: a spectator does NOT decide");

  const auction: GameState = {
    ...g,
    current: 0,
    pending: { type: "auction", tile: 1, bid: 0, bidder: null, passed: [], turn: 2 },
  };
  ok(isMyDecision(auction, "client", 2), "auction: the bidder whose turn it is decides");
  ok(!isMyDecision(auction, "host", 0), "auction: the player on turn does not decide when it is not their bid");
  ok(!isMyDecision(auction, "client", 1), "auction: other players do not decide");

  const trade: GameState = {
    ...g,
    trade: { from: 0, to: 1, cashFrom: 0, cashTo: 0, tilesFrom: [], tilesTo: [] },
  };
  ok(isMyDecision(trade, "client", 1), "trade: the recipient decides");
  ok(!isMyDecision(trade, "host", 0), "trade: the proposer does not decide");
  ok(!isMyDecision(trade, "client", 2), "trade: a bystander does not decide");

  const aiBuy: GameState = { ...g, current: 3, pending: { type: "buy", tile: 1 } };
  ok(!isMyDecision(aiBuy, "host", 0) && !isMyDecision(aiBuy, "client", 1), "AI actor: nobody gets a panel");

  const over: GameState = { ...buy, phase: "gameover" };
  ok(!isMyDecision(over, "host", 0), "game over: no decision");

  const duel: GameState = { ...g, pending: { type: "ringDuel", bearer: 2 } };
  ok(isMyDecision(duel, "host", 0) && !isMyDecision(duel, "client", 1), "ring duel: only the player on turn");
}

// ---------------------------------------------------------------- isMyDecision (local hot-seat)
{
  const g = game();
  const buy: GameState = { ...g, pending: { type: "buy", tile: 1 } };
  ok(isMyDecision(buy, "local", 0), "local: the human on turn decides (unchanged)");
  const auction: GameState = {
    ...g,
    current: 0,
    pending: { type: "auction", tile: 1, bid: 0, bidder: null, passed: [], turn: 2 },
  };
  ok(isMyDecision(auction, "local", null), "local hot-seat: the human bidder decides on this device");
  const aiAuction: GameState = { ...auction, pending: { type: "auction", tile: 1, bid: 0, bidder: null, passed: [], turn: 3 } };
  ok(!isMyDecision(aiAuction, "local", null), "local: an AI bidder gets no panel (unchanged)");
}

console.log(`viewer-test: ${checks} checks passed`);
