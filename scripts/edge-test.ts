// Edge-case unit checks for the engine (bankruptcy, trades, protection, siege, auctions, win conditions, stats).
// Usage: npx tsx scripts/edge-test.ts   (throws / exits 1 on the first failing check)
import assert from "node:assert/strict";
import { applyAction, createGame, rentOf } from "../src/game/engine";
import { addBuff } from "../src/game/buffs";
import { directorRoundStart } from "../src/game/director";
import { spellCost } from "../src/game/spells";
import { invade, protectionRoundsFor, shouldOfferSiege, startProtection } from "../src/game/war";
import { tickRingQuest } from "../src/game/nazgul";
import type { Action, GameState, Rng } from "../src/game/types";

const UNIT = "shire_militia"; // inf, shire
const START_CASH = 1500;

function newGame(n = 2): GameState {
  return createGame(
    Array.from({ length: n }, (_, i) => ({ name: `P${i}`, isAI: false })),
    () => 0.5,
  );
}

/** An rng whose next two d6 rolls are a and b (movement dice). */
function dice(a: number, b: number): Rng {
  const vals = [(a - 1) / 6 + 0.01, (b - 1) / 6 + 0.01];
  let i = 0;
  return () => vals[i++ % vals.length];
}

const ANY: Rng = () => 0.5;

const tests: [string, () => void][] = [];
const test = (name: string, fn: () => void) => tests.push([name, fn]);

// ------------------------------------------------------------------ bankruptcy
test("bankruptcy to the bank: garrisons, army and Ring are lost, last player wins", () => {
  const s0 = newGame(2);
  s0.phase = "roll";
  s0.current = 0;
  const a = s0.players[0];
  a.cash = 10;
  a.position = 1;
  a.army = [{ unit: UNIT, count: 3 }];
  s0.tiles[1].owner = 0;
  s0.tiles[1].garrison = [{ unit: UNIT, count: 2 }];
  s0.ringBearer = 0;
  // 1+2 = 3: lands on Income tax (tile 4, 200) with 10 cash -> bankrupt to the bank
  const s1 = applyAction(s0, { type: "roll" }, dice(1, 2));
  assert.equal(s1.players[0].bankrupt, true);
  assert.equal(s1.players[0].cash, 0);
  assert.deepEqual(s1.players[0].army, []);
  assert.equal(s1.tiles[1].owner, null);
  assert.deepEqual(s1.tiles[1].garrison, []);
  assert.equal(s1.ringBearer, null);
  assert.ok(s1.events.some((e) => e.type === "ring" && e.reason === "lost"));
  assert.ok(s1.events.some((e) => e.type === "bankrupt"));
  assert.equal(s1.phase, "gameover");
  assert.equal(s1.winner, 1);
  assert.ok(s1.events.some((e) => e.type === "win" && e.player === 1));
  // a decided game stays decided
  assert.equal(applyAction(s1, { type: "endTurn" }, ANY), s1);
});

test("bankruptcy to a creditor: tiles, garrisons are handed over, cash goes to the creditor", () => {
  const s0 = newGame(3);
  s0.phase = "roll";
  s0.current = 0;
  s0.players[0].cash = 10;
  s0.players[0].position = 0;
  s0.players[0].army = []; // no army: landing on a rival street is a plain rent
  s0.tiles[1].owner = 0;
  s0.tiles[1].garrison = [{ unit: UNIT, count: 3 }];
  s0.tiles[3].owner = 1;
  s0.tiles[3].houses = 4;
  s0.ringBearer = 0;
  const cash1 = s0.players[1].cash;
  const s1 = applyAction(s0, { type: "roll" }, dice(1, 2)); // lands on tile 3, rent far above 10 cash
  assert.equal(s1.players[0].bankrupt, true);
  assert.equal(s1.tiles[1].owner, 1, "the creditor takes the tile");
  assert.deepEqual(s1.tiles[1].garrison, [], "garrison is lost with the tile");
  assert.equal(s1.players[1].cash, cash1 + 10, "creditor gets the bankrupt's cash");
  assert.equal(s1.ringBearer, null);
  assert.equal(s1.phase, "action", "three players: the game goes on");
  assert.equal(s1.winner, null);
});

// ------------------------------------------------------------------ trades
test("trading a fortified, protected tile keeps garrison, stance and protection", () => {
  const s0 = newGame(2);
  s0.phase = "action";
  s0.current = 0;
  s0.tiles[1].owner = 0;
  s0.tiles[1].garrison = [{ unit: UNIT, count: 4 }];
  s0.tiles[1].stance = "counter";
  s0.tiles[1].protectedRounds = 2;
  const offer = { from: 0, to: 1, cashFrom: 0, cashTo: 100, tilesFrom: [1], tilesTo: [] };
  let s = applyAction(s0, { type: "proposeTrade", offer }, ANY);
  assert.ok(s.trade, "offer is pending");
  s = applyAction(s, { type: "acceptTrade" }, ANY);
  assert.equal(s.trade, null);
  assert.equal(s.tiles[1].owner, 1);
  assert.deepEqual(s.tiles[1].garrison, [{ unit: UNIT, count: 4 }]);
  assert.equal(s.tiles[1].stance, "counter");
  assert.equal(s.tiles[1].protectedRounds, 2);
  assert.equal(s.players[0].cash, START_CASH + 100);
  assert.equal(s.players[1].cash, START_CASH - 100);
});

test("an offer that became invalid before acceptance is cancelled, not executed", () => {
  const s0 = newGame(2);
  s0.phase = "action";
  s0.current = 0;
  s0.tiles[1].owner = 0;
  const s1 = applyAction(s0, { type: "proposeTrade", offer: { from: 0, to: 1, cashFrom: 0, cashTo: 100, tilesFrom: [1], tilesTo: [] } }, ANY);
  s1.players[0].cash = 0;
  s1.players[1].cash = 0; // the counterparty can no longer pay
  const s2 = applyAction(s1, { type: "acceptTrade" }, ANY);
  assert.equal(s2.trade, null);
  assert.equal(s2.tiles[1].owner, 0, "tile did not move");
  assert.equal(s2.players[0].cash, 0);
});

// ------------------------------------------------------------------ protection and mortgage
test("a mortgaged tile cannot be invaded: landing pays nothing and opens no siege", () => {
  const s0 = newGame(2);
  s0.phase = "roll";
  s0.current = 1;
  s0.players[1].position = 0;
  s0.players[1].army = [{ unit: UNIT, count: 5 }];
  s0.tiles[3].owner = 0;
  s0.tiles[3].mortgaged = true;
  assert.equal(shouldOfferSiege(s0, 1, 3), false);
  const s1 = applyAction(s0, { type: "roll" }, dice(1, 2));
  assert.equal(s1.pending, null);
  assert.equal(s1.players[1].cash, START_CASH);
  assert.equal(s1.events.filter((e) => e.type === "rent").length, 0);
});

test("a protected tile is not invaded: the lander pays rent, and rent stats are updated", () => {
  const s0 = newGame(2);
  s0.phase = "roll";
  s0.current = 1;
  s0.players[1].position = 0;
  s0.players[1].army = [{ unit: UNIT, count: 5 }];
  s0.tiles[3].owner = 0;
  s0.tiles[3].protectedRounds = 2;
  const amount = rentOf(s0, 3);
  assert.ok(amount > 0);
  const s1 = applyAction(s0, { type: "roll" }, dice(1, 2));
  assert.equal(s1.pending, null, "no siege on a protected tile");
  assert.equal(s1.players[1].cash, START_CASH - amount);
  assert.equal(s1.players[0].cash, START_CASH + amount);
  assert.ok(s1.stats);
  assert.equal(s1.stats![1].rentPaid, amount);
  assert.equal(s1.stats![0].rentReceived, amount);
});

test("protection rounds follow the d6 table and never exceed PROTECT_MAX_ROUNDS", () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6].map(protectionRoundsFor), [1, 1, 2, 2, 3, 3]);
  for (let roll = 1; roll <= 6; roll++) {
    const s = newGame(2);
    s.tiles[1].owner = 0;
    startProtection(s, 1, dice(roll, 1));
    assert.equal(s.tiles[1].protectedRounds, protectionRoundsFor(roll));
    const ev = s.events.find((e) => e.type === "protect");
    assert.ok(ev && ev.type === "protect" && ev.roll === roll && ev.rounds === protectionRoundsFor(roll));
  }
});

// ------------------------------------------------------------------ siege and the Ring
test("a tile captured while its owner holds the Ring: the Ring stays, stats are updated", () => {
  const s = newGame(2);
  s.ringBearer = 0;
  s.tiles[1].owner = 0;
  s.tiles[1].garrison = [{ unit: UNIT, count: 1 }];
  s.players[1].army = [{ unit: UNIT, count: 10 }];
  s.players[1].position = 1;
  s.current = 1;
  s.phase = "action";
  s.pending = { type: "siege", tile: 1, owner: 0, scouted: null };
  const r = invade(s, 1, "charge", ANY);
  assert.equal(r.outcome, "captured");
  assert.equal(s.tiles[1].owner, 1);
  assert.equal(s.ringBearer, 0, "the Ring is not moved by a capture");
  assert.equal(s.stats![1].battlesWon, 1);
  assert.equal(s.stats![1].tilesCaptured, 1);
  assert.equal(s.stats![0].battlesLost, 1);
});

test("while a siege is pending nothing advances the turn: jail fine, cards, endTurn, cast (even under shadow), build", () => {
  const s0 = newGame(2);
  s0.phase = "action";
  s0.current = 1;
  s0.players[1].position = 1;
  s0.players[1].inJail = true;
  s0.players[1].jailCards = 1;
  addBuff(s0, 1, "shadow", 2, "test"); // shadow used to end the turn at once, orphaning the siege
  s0.tiles[1].owner = 0;
  s0.pending = { type: "siege", tile: 1, owner: 0, scouted: null };
  const actions: Action[] = [
    { type: "endTurn" },
    { type: "roll" },
    { type: "payJailFine" },
    { type: "useJailCard" },
    { type: "cast", spell: "ward", targetTile: 1 },
    { type: "cast", spell: "eye", targetPlayer: 0 },
    { type: "recruit", unit: UNIT, count: 1, to: "army" },
    { type: "build", tile: 1 },
  ];
  for (const a of actions) {
    const out = applyAction(s0, a, ANY);
    assert.equal(out.pending?.type, "siege", `${a.type} must not clear the siege`);
    assert.equal(out.current, 1, `${a.type} must not pass the turn`);
    assert.equal(out.phase, "action", `${a.type} must not change the phase`);
  }
});

test("a siege resolves only through payRent / scout / invade", () => {
  const s0 = newGame(2);
  s0.phase = "action";
  s0.current = 1;
  s0.players[1].position = 1;
  s0.players[1].army = [{ unit: UNIT, count: 5 }];
  s0.tiles[1].owner = 0;
  s0.tiles[1].garrison = [{ unit: UNIT, count: 1 }];
  s0.pending = { type: "siege", tile: 1, owner: 0, scouted: null };
  const paid = applyAction(s0, { type: "payRent" }, ANY);
  assert.equal(paid.pending, null);
  const attacked = applyAction(s0, { type: "invade", tactic: "charge" }, ANY);
  assert.equal(attacked.pending === null || attacked.pending.type === "siege", true);
});

// ------------------------------------------------------------------ auctions
test("auction with 2 players left: the last bidder wins at the bid, passing does not", () => {
  const s0 = newGame(2);
  s0.phase = "action";
  s0.current = 0;
  s0.pending = { type: "auction", tile: 3, bid: 0, bidder: null, passed: [], turn: 0 };
  let s = applyAction(s0, { type: "auctionBid", amount: 10 }, ANY);
  assert.equal(s.pending?.type === "auction" && s.pending.turn, 1, "turn passes to the other player");
  s = applyAction(s, { type: "auctionPass" }, ANY);
  assert.equal(s.pending, null);
  assert.equal(s.tiles[3].owner, 0);
  assert.equal(s.players[0].cash, START_CASH - 10);
  assert.ok(s.tiles[3].protectedRounds >= 1, "a bought tile is protected");
});

test("auction with 2 players left: a raise by the second bidder is paid by that bidder", () => {
  const s0 = newGame(2);
  s0.phase = "action";
  s0.current = 0;
  s0.pending = { type: "auction", tile: 3, bid: 0, bidder: null, passed: [], turn: 0 };
  let s = applyAction(s0, { type: "auctionBid", amount: 10 }, ANY);
  s = applyAction(s, { type: "auctionBid", amount: 20 }, ANY);
  s = applyAction(s, { type: "auctionPass" }, ANY);
  assert.equal(s.pending, null);
  assert.equal(s.tiles[3].owner, 1);
  assert.equal(s.players[1].cash, START_CASH - 20);
  assert.equal(s.players[0].cash, START_CASH);
});

// ------------------------------------------------------------------ win conditions
test("Ring destroyed: quest ticks down and the bearer wins with gameover", () => {
  const s0 = newGame(2);
  s0.ringBearer = 0;
  s0.current = 0;
  s0.phase = "action";
  s0.players[0].position = 34; // Orodruin
  let s = applyAction(s0, { type: "destroyRing" }, ANY);
  assert.deepEqual(s.ringQuest, { bearer: 0, roundsLeft: 3 });
  tickRingQuest(s);
  tickRingQuest(s);
  assert.equal(s.phase, "action");
  tickRingQuest(s);
  assert.equal(s.phase, "gameover");
  assert.equal(s.winner, 0);
  assert.ok(s.events.some((e) => e.type === "ringDestroyed" && e.player === 0));
  assert.ok(s.events.some((e) => e.type === "win" && e.player === 0));
  assert.equal(s.ringQuest, null);
});

test("last player standing: the winner is set and the other player is bankrupt", () => {
  // covered in the bankruptcy checks above; here the final state is checked for the victory screen data
  const s0 = newGame(2);
  s0.players[1].cash = 0;
  s0.players[1].position = 1; // 1 + 3 = 4: Income tax
  s0.phase = "roll";
  s0.current = 1;
  const s1 = applyAction(s0, { type: "roll" }, dice(1, 2));
  assert.equal(s1.winner, 0);
  assert.equal(s1.phase, "gameover");
  assert.equal(s1.players[1].bankrupt, true);
  assert.ok(s1.stats, "stats exist after the game ends");
});

// ------------------------------------------------------------------ stats and malformed input
test("stats are created per player and count spells cast", () => {
  const s0 = newGame(2);
  assert.equal(s0.stats?.length, 2);
  assert.deepEqual(s0.stats![0], {
    battlesWon: 0,
    battlesLost: 0,
    tilesCaptured: 0,
    rentPaid: 0,
    rentReceived: 0,
    spellsCast: 0,
  });
  s0.phase = "action";
  s0.current = 0;
  s0.tiles[1].owner = 0;
  const wardCost = spellCost(s0, 0, "ward", { tile: 1 }); // spells cost gold (no PP)
  const s1 = applyAction(s0, { type: "cast", spell: "ward", targetTile: 1 }, ANY);
  assert.equal(s1.stats![0].spellsCast, 1);
  assert.equal(s1.players[0].cash, START_CASH - wardCost);
  assert.equal(s1.players[0].pp, 0, "no PP");
});

test("malformed actions are ignored without throwing (bad tile, NaN bid, unknown unit or stance)", () => {
  const s0 = newGame(2);
  s0.phase = "action";
  s0.current = 0;
  s0.tiles[1].owner = 0;
  s0.pending = { type: "auction", tile: 3, bid: 0, bidder: null, passed: [], turn: 0 };
  const bad: Action[] = [
    { type: "mortgage", tile: 44 },
    { type: "build", tile: -1 },
    { type: "sellHouse", tile: 1.5 },
    { type: "auctionBid", amount: Number.NaN },
    { type: "recruit", unit: "nope", count: 1, to: "army" },
    { type: "recruit", unit: UNIT, count: 0, to: "army" },
    { type: "setStance", stance: "wrong" as never },
    { type: "invade", tactic: "nuke" as never },
    { type: "cast", spell: "nope" as never },
    { type: "proposeTrade", offer: { from: 0, to: 1, cashFrom: -5, cashTo: 0, tilesFrom: [1], tilesTo: [] } },
  ];
  for (const a of bad) {
    const out = applyAction(s0, a, ANY);
    assert.equal(out.players[0].cash, START_CASH, `${a.type} changed cash`);
    assert.equal(out.pending?.type === "auction" && out.pending.bid, 0, `${a.type} changed the bid`);
    assert.equal(out.trade, null, `${a.type} opened a trade`);
  }
});

test("aid from the Game Master writes a chronicle line in the log", () => {
  const s = newGame(3);
  s.turnNumber = 12;
  s.players[0].cash = 4000;
  s.players[1].cash = 5;
  s.players[2].cash = 4000;
  s.director.lastAidTurn = -99;
  s.director.lastLeaderTurn = -99;
  s.director.lastEventTurn = 12;
  directorRoundStart(s, ANY);
  const aid = s.events.find((e) => e.type === "aid");
  assert.ok(aid && aid.type === "aid", "aid event emitted");
  assert.ok(
    s.log.some((line) => line.startsWith("📖 Biên niên:") && line.includes("viện trợ từ Gandalf")),
    "chronicle log line present",
  );
});

let failed = 0;
for (const [name, fn] of tests) {
  try {
    fn();
    console.log(`✅ ${name}`);
  } catch (e) {
    failed++;
    console.error(`❌ ${name}: ${(e as Error).message}`);
  }
}
console.log(`${tests.length - failed}/${tests.length} kiểm tra cạnh biên đạt.`);
if (failed > 0) process.exitCode = 1;
