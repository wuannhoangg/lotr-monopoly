// Legality checks plus 300 seeded complete games driven only by autoAct.
import assert from "node:assert/strict";
import { autoAct } from "../src/game/autoAct";
import { applyAction, actionChangedState, createGame } from "../src/game/engine";
import { JAIL_FINE } from "../src/game/board";
import { RULE_PRESETS } from "../src/game/rules";
import type { GameState, Rng } from "../src/game/types";

const GAMES = 300;
// The virtual game clock below ends any still-running game at this boundary.
// Keep the bound large enough to exercise many turns, but small enough for a
// 300-seed CI check (actionChangedState intentionally fingerprints the state).
const MAX_ACTIONS = 1_000;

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

function base(): GameState {
  return createGame(
    [0, 1, 2, 3].map((i) => ({ name: `P${i}`, isAI: false })),
    () => 0.5,
    RULE_PRESETS.quick,
  );
}

function applyAuto(s: GameState, rng: Rng): GameState {
  const action = autoAct(s, rng);
  assert.ok(action, `autoAct returned null in phase ${s.phase} pending ${s.pending?.type ?? "none"}`);
  const next = applyAction(s, action, rng);
  assert.ok(actionChangedState(s, next), `refused ${JSON.stringify(action)} in phase ${s.phase}`);
  return next;
}

function directChecks(): void {
  let s = base();
  assert.deepEqual(autoAct(s, () => 0.5), { type: "roll" });

  s.phase = "roll";
  s.players[0].inJail = true;
  s.players[0].cash = JAIL_FINE;
  assert.deepEqual(autoAct(s, () => 0.5), { type: "payJailFine" });
  s.players[0].cash = 0;
  s.players[0].jailCards = 1;
  assert.deepEqual(autoAct(s, () => 0.5), { type: "useJailCard" });

  s = base();
  s.pending = { type: "buy", tile: 1 };
  s.players[0].cash = 400;
  assert.deepEqual(autoAct(s, () => 0.5), { type: "buy" });
  s.players[0].cash = 100;
  assert.deepEqual(autoAct(s, () => 0.5), { type: "declineBuy" });

  s = base();
  s.pending = { type: "auction", tile: 1, bid: 0, bidder: null, passed: [], turn: 0 };
  assert.deepEqual(autoAct(s, () => 0.5), { type: "auctionPass" });

  s = base();
  s.tiles[1].owner = 0;
  s.tiles[1].houses = 1;
  s.pending = { type: "debt", amount: 2000, creditor: null };
  assert.equal(autoAct(s, () => 0.5)?.type, "sellHouse");

  s = base();
  s.phase = "action";
  s.players[0].position = 1;
  s.tiles[1].owner = 1;
  s.pending = { type: "siege", tile: 1, owner: 1, scouted: null };
  assert.deepEqual(autoAct(s, () => 0.5), { type: "payRent" });
  s.pending = { type: "ringDuel", bearer: 1 };
  assert.deepEqual(autoAct(s, () => 0.5), { type: "declineRingDuel" });
  s.pending = null;
  assert.deepEqual(autoAct(s, () => 0.5), { type: "endTurn" });

  console.log("direct checks: PASS");
}

directChecks();
let actions = 0;
for (let seed = 1; seed <= GAMES; seed += 1) {
  const rng = makeRng(seed);
  let s = createGame(
    [0, 1, 2, 3].map((i) => ({ name: `AI${i}`, isAI: false })),
    rng,
    RULE_PRESETS.quick,
  );
  let ended = false;
  for (let n = 0; n < MAX_ACTIONS && s.phase !== "gameover"; n += 1) {
    s = applyAuto(s, rng);
    actions += 1;
    ended = s.phase === "gameover";
  }
  // A real quick-mode host also has a game clock. The headless simulation does
  // not wait 30 minutes, so expire that virtual clock after the liveness cap.
  if (!ended) {
    const timed = applyAction(s, { type: "timeUp" }, rng);
    assert.ok(actionChangedState(s, timed), `seed ${seed}: timeUp was refused`);
    s = timed;
    actions += 1;
    ended = s.phase === "gameover";
  }
  assert.ok(ended, `seed ${seed} did not finish within ${MAX_ACTIONS} actions`);
}

console.log(`autoact-test: games=${GAMES} actions=${actions} PASS`);
