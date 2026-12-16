// Regression tests for the logic bugs fixed in the QA round (qa/review/logic-tests.md §3.1-§3.7, §3.9, §3.11).
// Each check reproduces the original report scenario.
// Usage: npx tsx scripts/logic-fixes-test.ts
import assert from "node:assert/strict";
import { CHANCE_CARDS, COMMUNITY_CARDS } from "../src/game/cards";
import { actionChangedState, applyAction, createGame, netWorth } from "../src/game/engine";
import { addBuff } from "../src/game/buffs";
import { tickRingQuest } from "../src/game/nazgul";
import type { Action, GameState, Rng } from "../src/game/types";

const ANY: Rng = () => 0.5;
/** rng value that makes a d6 land on n */
const d = (n: number) => (n - 1) / 6 + 0.01;
/** rng returning vals in order, then `rest` */
function seqRng(vals: number[], rest = 0.5): Rng {
  let i = 0;
  return () => (i < vals.length ? vals[i++] : rest);
}
const roll = (a: number, b: number) => seqRng([d(a), d(b)]);

/** Two non-Hobbit players (no starting jail card), phase roll, turn 1 */
function newGame(n = 2): GameState {
  return createGame(
    Array.from({ length: n }, (_, i) => ({ name: `P${i}`, isAI: false, race: 1 + i })),
    ANY,
  );
}

const checks: [string, () => void][] = [];
const check = (name: string, fn: () => void) => checks.push([name, fn]);

// ---------------------------------------------------------------- §3.1 one roll per jail turn, turn ends
check("#1 jail: failed roll ends the roll phase; endTurn passes the turn; one roll per jail turn", () => {
  const s0 = newGame();
  s0.players[0].inJail = true;
  s0.players[0].position = 10;
  s0.phase = "roll";
  s0.current = 0;

  let s = applyAction(s0, { type: "roll" }, roll(1, 4));
  assert.equal(s.players[0].inJail, true);
  assert.equal(s.players[0].jailTurns, 1);
  assert.equal(s.players[0].position, 10);
  assert.equal(s.phase, "action", "a failed jail roll must leave the roll phase");
  assert.equal(s.current, 0);

  // a second roll in the same turn is refused
  const again = applyAction(s, { type: "roll" }, roll(1, 4));
  assert.equal(actionChangedState(s, again), false, "no second roll in the same jail turn");
  assert.equal(again.players[0].jailTurns, 1);

  // endTurn now works and passes to P1
  s = applyAction(s, { type: "endTurn" }, ANY);
  assert.equal(s.current, 1);
  assert.equal(s.phase, "roll");
  assert.equal(s.players[0].inJail, true);

  // P1 plays a harmless turn on the parking tile (17 + 3 = 20)
  s.players[1].position = 17;
  s = applyAction(s, { type: "roll" }, roll(1, 2));
  assert.equal(s.players[1].position, 20);
  assert.equal(s.phase, "action");
  s = applyAction(s, { type: "endTurn" }, ANY);
  assert.equal(s.current, 0);
  assert.equal(s.phase, "roll");
  assert.equal(s.players[0].jailTurns, 1, "jail attempts persist across turns");

  // turn 2 fails too
  s = applyAction(s, { type: "roll" }, roll(1, 4));
  assert.equal(s.players[0].jailTurns, 2);
  assert.equal(s.phase, "action");
  s.players[1].position = 17;
  s = applyAction(s, { type: "endTurn" }, ANY);
  s = applyAction(s, { type: "roll" }, roll(1, 2));
  s = applyAction(s, { type: "endTurn" }, ANY);
  assert.equal(s.current, 0);
  assert.equal(s.phase, "roll");

  // turn 3: still no double -> forced fine 50 and move by the dice just rolled (10 + 5 = 15)
  s.tiles[15].owner = 0; // own tile: no pending purchase after the forced move
  const before = s.players[0].cash;
  s = applyAction(s, { type: "roll" }, roll(1, 4));
  assert.equal(s.players[0].inJail, false);
  assert.equal(s.players[0].jailTurns, 0);
  assert.equal(s.players[0].cash, before - 50);
  assert.equal(s.players[0].position, 15);
  assert.equal(s.phase, "action");
  assert.equal(s.pending, null);
});

check("#1 jail: escaping by doubles moves the player (regression) and ends the roll", () => {
  const s0 = newGame();
  s0.players[0].inJail = true;
  s0.players[0].position = 10;
  s0.tiles[12].owner = 0;
  s0.phase = "roll";
  s0.current = 0;
  const s = applyAction(s0, { type: "roll" }, roll(1, 1));
  assert.equal(s.players[0].inJail, false);
  assert.equal(s.players[0].position, 12);
  assert.equal(s.phase, "action");
});

check("#1 jail: third failed roll with a debt moves only after the fine debt is settled", () => {
  const s0 = newGame();
  const p0 = s0.players[0];
  p0.inJail = true;
  p0.position = 10;
  p0.jailTurns = 2;
  p0.cash = 10;
  s0.tiles[8].owner = 0; // Weathertop: mortgage value 50
  s0.tiles[15].owner = 0; // the forced move lands here (own tile, no pending)
  s0.phase = "roll";
  s0.current = 0;

  let s = applyAction(s0, { type: "roll" }, roll(1, 4));
  assert.equal(s.players[0].inJail, false);
  assert.equal(s.players[0].position, 10, "the move waits until the fine is paid");
  assert.equal(s.phase, "action");
  assert.ok(s.pending && s.pending.type === "debt");
  assert.equal(s.pending.amount, 50);
  assert.equal(s.pending.jailMoveSteps, 5);

  // raising the money in the action phase settles the debt and then executes the forced move
  s = applyAction(s, { type: "mortgage", tile: 8 }, ANY);
  assert.equal(s.pending, null);
  assert.equal(s.players[0].cash, 10);
  assert.equal(s.players[0].position, 15);
  assert.equal(s.phase, "action");
});

// ---------------------------------------------------------------- §3.2 every jail entry costs the Ring
check("#2 jail card takes the Ring, aborts the quest and despawns the Nazgûl", () => {
  const s0 = newGame();
  const p0 = s0.players[0];
  p0.position = 5;
  s0.ringBearer = 0;
  s0.ringQuest = { bearer: 0, roundsLeft: 2 };
  s0.nazgul = { tile: 35, active: true };
  s0.chanceDeck = [6]; // Palantír: imprisoned by the Nazgûl
  s0.phase = "roll";
  s0.current = 0;

  const s = applyAction(s0, { type: "roll" }, roll(1, 1)); // 5 + 2 = 7, Palantír
  assert.equal(s.players[0].position, 10);
  assert.equal(s.players[0].inJail, true);
  assert.equal(s.ringBearer, null, "the Ring is lost on entering jail");
  assert.equal(s.ringQuest, null, "the ring quest is aborted");
  assert.equal(s.nazgul.active, false, "the Nazgûl despawns with the Ring");
  assert.ok(s.events.some((e) => e.type === "ring" && e.reason === "lost"));
  assert.ok(s.events.some((e) => e.type === "jail"));
  assert.ok(s.events.some((e) => e.type === "nazgul" && e.despawn));
});

check("#2 three consecutive doubles take the Ring and abort the quest", () => {
  const s0 = newGame();
  s0.doublesCount = 2;
  s0.ringBearer = 0;
  s0.ringQuest = { bearer: 0, roundsLeft: 3 };
  s0.nazgul = { tile: 35, active: true };
  s0.phase = "roll";
  s0.current = 0;

  const s = applyAction(s0, { type: "roll" }, roll(1, 1));
  assert.equal(s.players[0].inJail, true);
  assert.equal(s.ringBearer, null);
  assert.equal(s.ringQuest, null);
  assert.equal(s.nazgul.active, false);
  assert.ok(s.events.some((e) => e.type === "ring" && e.reason === "lost"));
});

check("#2 Eye of Sauron still takes the Ring (regression)", () => {
  const s0 = newGame();
  s0.players[0].position = 28;
  s0.ringBearer = 0;
  s0.phase = "roll";
  s0.current = 0;
  const s = applyAction(s0, { type: "roll" }, roll(1, 1)); // 28 + 2 = 30
  assert.equal(s.players[0].position, 10);
  assert.equal(s.players[0].inJail, true);
  assert.equal(s.ringBearer, null);
  assert.ok(s.events.some((e) => e.type === "ring" && e.reason === "lost"));
});

check("#2 a jailed bearer cannot start or finish the ring quest", () => {
  const s0 = newGame();
  const p0 = s0.players[0];
  p0.position = 34; // Orodruin
  p0.inJail = true;
  s0.ringBearer = 0;
  s0.phase = "action";
  s0.current = 0;
  const refused = applyAction(s0, { type: "destroyRing" }, ANY);
  assert.equal(refused.ringQuest, null, "destroyRing is refused while jailed");
  assert.ok(refused.log.some((line) => line.includes("bị giam")));

  // hand-built/old state: a jailed bearer with an active quest cannot win the tick
  const t = newGame();
  t.players[0].inJail = true;
  t.players[0].position = 34;
  t.ringBearer = 0;
  t.ringQuest = { bearer: 0, roundsLeft: 1 };
  t.phase = "action";
  t.events = [];
  tickRingQuest(t);
  assert.equal(t.winner, null);
  assert.equal(t.phase, "action");
  assert.equal(t.ringQuest, null);
  assert.equal(t.ringBearer, null, "the Ring is dropped defensively");
  assert.ok(t.events.some((e) => e.type === "ring" && e.reason === "lost"));
});

check("#2 ring corruption at turn start drops the Ring of a jailed bearer from an old save", () => {
  const s0 = newGame();
  s0.players[0].inJail = true;
  s0.ringBearer = 0;
  s0.current = 1;
  s0.phase = "action";
  s0.dice = [1, 2];
  const s = applyAction(s0, { type: "endTurn" }, ANY); // wraps to P0's turn
  assert.equal(s.current, 0);
  assert.equal(s.ringBearer, null);
});

// ---------------------------------------------------------------- §3.3 cursed gold rent shortfall
check("#3 cursedGold: shortfall is a debt to the owner; the owner receives their share and stats match", () => {
  const s0 = newGame();
  s0.tiles[3].owner = 1; // Bywater, base rent 4
  addBuff(s0, 1, "cursedGold", 3, "test");
  s0.players[0].position = 1;
  s0.players[0].cash = 3;
  s0.tiles[8].owner = 0; // Weathertop: mortgage value 50
  s0.phase = "roll";
  s0.current = 0;

  let s = applyAction(s0, { type: "roll" }, roll(1, 1)); // lands on tile 3
  assert.ok(s.pending && s.pending.type === "debt", "rent shortfall suspends a debt");
  assert.equal(s.pending.amount, 4);
  assert.equal(s.pending.creditor, 1, "debt goes to the cursed owner, not the bank");
  assert.equal(s.pending.creditorShare, 2);
  assert.equal(s.players[1].cash, 1500);

  s = applyAction(s, { type: "mortgage", tile: 8 }, ANY);
  assert.equal(s.pending, null);
  assert.equal(s.players[0].cash, 3 + 50 - 4);
  assert.equal(s.players[1].cash, 1500 + 2, "owner receives half the rent");
  assert.equal(s.stats![1].rentReceived, 2);
});

check("#3 cursedGold: bankruptcy on rent goes to the cursed owner, not the bank", () => {
  const s0 = newGame(3);
  s0.tiles[3].owner = 1;
  addBuff(s0, 1, "cursedGold", 3, "test");
  s0.tiles[8].owner = 0;
  s0.tiles[8].mortgaged = true; // no cash can be raised
  s0.players[0].position = 1;
  s0.players[0].cash = 0;
  s0.phase = "roll";
  s0.current = 0;

  const s = applyAction(s0, { type: "roll" }, roll(1, 1));
  assert.equal(s.players[0].bankrupt, true);
  assert.equal(s.tiles[8].owner, 1, "the debtor's assets go to the cursed owner");
  assert.equal(s.phase, "action");
});

// ---------------------------------------------------------------- §3.4 actionChangedState (refusal detection)
check("#4 actionChangedState ignores events/log-only changes; a refused action is detected", () => {
  const s0 = newGame();
  const s1 = applyAction(s0, { type: "roll" }, roll(1, 4)); // moves to tile 5, opens a buy pending, events=[move]
  assert.equal(s1.pending?.type, "buy");
  assert.ok(s1.events.length > 0);
  const logSeqBefore = s1.logSeq;

  const refused = applyAction(s1, { type: "scout" }, ANY); // no siege: refused, logs only
  assert.ok(refused.logSeq > logSeqBefore);
  assert.equal(refused.events.length, 0);
  // the old whole-JSON comparison wrongly saw a change
  assert.notEqual(JSON.stringify(refused), JSON.stringify(s1));
  // the engine helper reports no gameplay change
  assert.equal(actionChangedState(s1, refused), false);
  assert.equal(actionChangedState(s1, s1), false);

  const legal = applyAction(s1, { type: "buy" }, ANY);
  assert.equal(actionChangedState(s1, legal), true);
});

// ---------------------------------------------------------------- §3.5 no extra roll after escaping jail by doubles
check("#5 escaping jail with doubles gives no extra roll from endTurn; a normal double still does", () => {
  const s0 = newGame();
  s0.players[0].inJail = true;
  s0.players[0].position = 10;
  s0.tiles[12].owner = 0;
  s0.phase = "roll";
  s0.current = 0;

  let s = applyAction(s0, { type: "roll" }, roll(1, 1)); // 10 + 2 = 12 (own tile)
  assert.equal(s.players[0].inJail, false);
  assert.equal(s.players[0].position, 12);
  assert.equal(s.phase, "action");
  assert.deepEqual(s.dice, [1, 1]);
  s = applyAction(s, { type: "endTurn" }, ANY);
  assert.equal(s.current, 1, "the turn passes: no extra roll");
  assert.equal(s.phase, "roll");
  assert.ok(!s.log.some((line) => line.includes("được đi thêm một lượt")));

  // control: a normal doubles roll still earns an extra roll
  const t0 = newGame();
  t0.tiles[12].owner = 0;
  t0.players[0].position = 10;
  t0.phase = "roll";
  t0.current = 0;
  let t = applyAction(t0, { type: "roll" }, roll(1, 1));
  t = applyAction(t, { type: "endTurn" }, ANY);
  assert.equal(t.current, 0);
  assert.equal(t.phase, "roll");
  assert.ok(t.log.some((line) => line.includes("được đi thêm một lượt")));
});

// ---------------------------------------------------------------- §3.6 netWorth fortress valuation
check("#6 netWorth values a fortress (5 levels) at 5 x houseCost / 2", () => {
  const s = newGame();
  s.players[0].cash = 1000;
  s.tiles[1].owner = 0; // Hobbiton: price 60 -> mortgage 30, houseCost 50
  s.tiles[1].houses = 5;
  assert.equal(netWorth(s, s.players[0]), 1000 + 30 + 125); // 1155, not 1255
  s.tiles[1].houses = 4;
  assert.equal(netWorth(s, s.players[0]), 1000 + 30 + 100);
});

// ---------------------------------------------------------------- §3.7 asset management in roll and action phases
// Decision (coordinator review): #7 is NOT changed; building/selling/mortgaging/unmortgaging stays allowed before
// the roll (HUD buttons are enabled then, and standard Monopoly allows it), while other pending decisions still block it.
check("#7 build/sellHouse/mortgage/unmortgage work in both roll and action phases but not with another pending", () => {
  const s0 = newGame();
  s0.players[0].cash = 1500;
  s0.tiles[1].owner = 0;
  s0.tiles[3].owner = 0;
  s0.phase = "roll";
  s0.current = 0;

  // roll phase: all four work
  let s = applyAction(s0, { type: "build", tile: 1 }, ANY);
  assert.equal(s.tiles[1].houses, 1, "build allowed in roll phase");
  assert.equal(s.players[0].cash, 1450);
  s = applyAction(s, { type: "sellHouse", tile: 1 }, ANY);
  assert.equal(s.tiles[1].houses, 0, "sellHouse allowed in roll phase");
  s = applyAction(s, { type: "mortgage", tile: 1 }, ANY);
  assert.equal(s.tiles[1].mortgaged, true, "mortgage allowed in roll phase");
  s = applyAction(s, { type: "unmortgage", tile: 1 }, ANY);
  assert.equal(s.tiles[1].mortgaged, false, "unmortgage allowed in roll phase");

  // action phase: all four still work
  s.phase = "action";
  s = applyAction(s, { type: "build", tile: 1 }, ANY);
  assert.equal(s.tiles[1].houses, 1);
  s = applyAction(s, { type: "sellHouse", tile: 1 }, ANY);
  assert.equal(s.tiles[1].houses, 0);
  s = applyAction(s, { type: "mortgage", tile: 1 }, ANY);
  assert.equal(s.tiles[1].mortgaged, true);
  s = applyAction(s, { type: "unmortgage", tile: 1 }, ANY);
  assert.equal(s.tiles[1].mortgaged, false);

  // another pending decision (buy / auction / siege) blocks asset management
  const pend = newGame();
  pend.tiles[1].owner = 0;
  pend.tiles[3].owner = 0;
  pend.phase = "roll";
  pend.current = 0;
  pend.pending = { type: "buy", tile: 5 };
  const blocked = applyAction(pend, { type: "mortgage", tile: 1 }, ANY);
  assert.equal(blocked.tiles[1].mortgaged, false, "mortgage refused while a buy is pending");
  const blockedAuction = applyAction(
    { ...pend, pending: { type: "auction", tile: 5, bid: 0, bidder: null, passed: [], turn: 0 } },
    { type: "build", tile: 1 },
    ANY,
  );
  assert.equal(blockedAuction.tiles[1].houses, 0, "build refused while an auction is pending");

  // a pending trade blocks it too
  const trading = newGame();
  trading.tiles[1].owner = 0;
  trading.tiles[3].owner = 0;
  trading.phase = "roll";
  trading.trade = { from: 0, to: 1, cashFrom: 0, cashTo: 0, tilesFrom: [], tilesTo: [] };
  const blockedTrade = applyAction(trading, { type: "mortgage", tile: 1 }, ANY);
  assert.equal(blockedTrade.tiles[1].mortgaged, false, "mortgage refused while a trade is pending");

  // a bankrupt current player cannot manage assets
  const broke = newGame();
  broke.tiles[1].owner = 0;
  broke.phase = "roll";
  broke.players[0].bankrupt = true;
  const blockedBroke = applyAction(broke, { type: "mortgage", tile: 1 }, ANY);
  assert.equal(blockedBroke.tiles[1].mortgaged, false, "bankrupt player cannot mortgage");

  // game over: applyAction returns the state untouched
  const over = newGame();
  over.tiles[1].owner = 0;
  over.phase = "gameover";
  over.winner = 0;
  assert.equal(applyAction(over, { type: "mortgage", tile: 1 }, ANY), over);
});

check("#7 exception: a jail-fine debt at roll phase still allows raising money, and releases the player", () => {
  const s0 = newGame();
  const p0 = s0.players[0];
  p0.inJail = true;
  p0.position = 10;
  p0.cash = 10;
  s0.tiles[8].owner = 0; // mortgage value 50
  s0.phase = "roll";
  s0.current = 0;

  let s = applyAction(s0, { type: "payJailFine" }, ANY);
  assert.ok(s.pending && s.pending.type === "debt");
  assert.equal(s.pending.freesFromJail, true);
  assert.equal(s.players[0].inJail, true, "still jailed until the fine is settled");
  assert.equal(s.phase, "roll");

  s = applyAction(s, { type: "mortgage", tile: 8 }, ANY);
  assert.equal(s.pending, null);
  assert.equal(s.players[0].inJail, false, "released once the fine is paid");
  assert.equal(s.players[0].cash, 10);
  assert.equal(s.phase, "roll", "may now roll the dice");
  assert.ok(s.events.some((e) => e.type === "freed"));
});

// ---------------------------------------------------------------- §3.8 malformed proposeTrade
check("#8 malformed proposeTrade is ignored, never throws", () => {
  const s = newGame();
  s.phase = "action";
  const bad: unknown[] = [
    { type: "proposeTrade" },
    { type: "proposeTrade", offer: null },
    { type: "proposeTrade", offer: { from: 0, to: 1, cashFrom: 0, cashTo: 0 } },
    { type: "proposeTrade", offer: { from: 0, to: 1, cashFrom: 0, cashTo: 0, tilesFrom: "x", tilesTo: [] } },
    { type: "proposeTrade", offer: { from: 0, to: 1, cashFrom: "5", cashTo: 0, tilesFrom: [], tilesTo: [] } },
    { type: "proposeTrade", offer: { from: 0, to: 1, cashFrom: 0, cashTo: 0, tilesFrom: [99], tilesTo: [] } },
  ];
  for (const a of bad) {
    const out = applyAction(s, a as Action, ANY);
    assert.equal(out.trade, null, `${JSON.stringify(a)} must not open a trade`);
  }
});

// ---------------------------------------------------------------- §3.9 jail cards never duplicate on reshuffle
check("#9 a drawn jail card does not return to the deck when the Palantír deck is reshuffled", () => {
  const s0 = newGame();
  s0.players[0].position = 5;
  s0.chanceDeck = [7]; // CHANCE_CARDS[7] = jailCard
  s0.phase = "roll";
  s0.current = 0;

  let s = applyAction(s0, { type: "roll" }, roll(1, 1)); // 5 + 2 = 7, Palantír
  assert.equal(s.players[0].jailCards, 1);
  assert.equal(s.chanceDeck.length, 0);
  assert.ok(s.removedCards?.chance.includes(7));

  // force the next Palantír draw with an empty queue: the deck refills without the held card
  s.players[0].position = 5;
  s.phase = "roll";
  s.current = 0;
  s.dice = null;
  s.doublesCount = 0;
  s.pending = null;
  s = applyAction(s, { type: "roll" }, roll(1, 1));
  assert.equal(s.players[0].jailCards, 1, "no duplicate jail card");
  assert.equal(s.chanceDeck.includes(7), false, "the held jail card is excluded from the reshuffle");
  assert.equal(s.chanceDeck.length, CHANCE_CARDS.length - 1, "every card except the held jail card is in the deck");
  assert.notEqual(s.lastCard?.text, CHANCE_CARDS[7].text);
});

check("#9 a drawn jail card does not return to the deck when the Gandalf deck is reshuffled", () => {
  const s0 = newGame();
  s0.players[0].position = 0;
  s0.communityDeck = [7]; // COMMUNITY_CARDS[7] = jailCard
  s0.phase = "roll";
  s0.current = 0;

  let s = applyAction(s0, { type: "roll" }, roll(1, 1)); // 0 + 2 = 2, Gandalf
  assert.equal(s.players[0].jailCards, 1);
  assert.equal(s.communityDeck.length, 0);
  assert.ok(s.removedCards?.community.includes(7));

  s.players[0].position = 0;
  s.phase = "roll";
  s.current = 0;
  s.dice = null;
  s.doublesCount = 0;
  s.pending = null;
  s = applyAction(s, { type: "roll" }, roll(1, 1));
  assert.equal(s.players[0].jailCards, 1, "no duplicate jail card");
  assert.equal(s.communityDeck.includes(7), false, "the held jail card is excluded from the reshuffle");
  assert.equal(s.communityDeck.length, COMMUNITY_CARDS.length - 1);
  assert.notEqual(s.lastCard?.text, COMMUNITY_CARDS[7].text);
});

let failed = 0;
for (const [name, fn] of checks) {
  try {
    fn();
    console.log(`PASS  ${name}`);
  } catch (e) {
    failed++;
    console.log(`FAIL  ${name}\n      ${(e as Error).message}`);
  }
}
console.log(`${checks.length - failed}/${checks.length} logic-fix checks passed.`);
if (failed > 0) process.exit(1);
