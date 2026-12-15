// Deterministic checks for building-scaled tax: taxBreakdown math, payer-only counting, the tax tiles through the
// engine landing, and the taxHouses cards.
// Usage: npx tsx scripts/tax-test.ts   (throws on the first failure)
import assert from "node:assert/strict";
import { applyAction, createGame } from "../src/game/engine";
import { BOARD } from "../src/game/board";
import { CHANCE_CARDS, COMMUNITY_CARDS } from "../src/game/cards";
import { TAX_EXTRA_CAP, TAX_PER_HOUSE } from "../src/game/balance";
import { housesOwned, taxBreakdown, taxDue } from "../src/game/tax";
import type { Action, GameEvent, GameState, Rng } from "../src/game/types";

const constRng = (v: number): Rng => () => v;

/** Movement dice: the next roll is a and b (a !== b keeps it a normal move) */
function dice(a: number, b: number): Rng {
  const vals = [(a - 1) / 6 + 0.01, (b - 1) / 6 + 0.01];
  let i = 0;
  return () => vals[i++ % vals.length];
}

const STREETS = BOARD.filter((t) => t.kind === "street").map((t) => t.index);

/** Two players: 0 Hobbit (on turn, phase roll), 1 Elf */
function newGame(): GameState {
  const s = createGame(
    [
      { name: "Hobbit", isAI: false, race: 0 },
      { name: "Elf", isAI: false, race: 1 },
    ],
    constRng(0.5),
  );
  s.phase = "roll";
  s.current = 0;
  s.dice = null;
  return s;
}

function own(s: GameState, tile: number, owner: number | null, houses = 0): void {
  s.tiles[tile].owner = owner;
  s.tiles[tile].houses = houses;
}

const apply = (s: GameState, a: Action, rng: Rng = constRng(0.5)): GameState => applyAction(s, a, rng);
const eventsOf = <T extends GameEvent["type"]>(s: GameState, type: T): Extract<GameEvent, { type: T }>[] =>
  s.events.filter((e): e is Extract<GameEvent, { type: T }> => e.type === type);

let passed = 0;
function check(name: string, fn: () => void): void {
  fn();
  passed++;
  console.log(`  ok    ${name}`);
}

// ---------------------------------------------------------------- taxBreakdown math

check("taxBreakdown: no buildings = base; 3 house levels = base + 12; taxDue = total", () => {
  const s = newGame();
  assert.deepEqual(taxBreakdown(s, 0, 200), { base: 200, perHouse: TAX_PER_HOUSE, houses: 0, extra: 0, total: 200 });
  assert.equal(taxDue(s, 0, 200), 200);
  own(s, STREETS[0], 0, 3);
  assert.equal(housesOwned(s, 0), 3);
  const b = taxBreakdown(s, 0, 200);
  assert.deepEqual(b, { base: 200, perHouse: TAX_PER_HOUSE, houses: 3, extra: 12, total: 212 });
  assert.equal(taxDue(s, 0, 200), 212);
});

check("castle (5 levels) counts as 5 house levels: one castle = base + 20", () => {
  const s = newGame();
  own(s, STREETS[0], 0, 5);
  assert.equal(housesOwned(s, 0), 5);
  assert.equal(taxBreakdown(s, 0, 100).extra, 5 * TAX_PER_HOUSE);
  assert.equal(taxBreakdown(s, 0, 100).total, 120);
});

check("extra is capped at TAX_EXTRA_CAP (160): 40 levels reach the cap, 50 levels stay at the cap", () => {
  assert.equal(TAX_EXTRA_CAP, 160);
  const eight = newGame();
  for (let k = 0; k < 8; k++) own(eight, STREETS[k], 0, 5); // 40 levels x 4 = 160
  assert.equal(housesOwned(eight, 0), 40);
  assert.equal(taxBreakdown(eight, 0, 200).extra, 160);
  const ten = newGame();
  for (let k = 0; k < 10; k++) own(ten, STREETS[k], 0, 5); // 50 levels x 4 = 200, capped
  const b = taxBreakdown(ten, 0, 200);
  assert.equal(b.houses, 50);
  assert.equal(b.extra, TAX_EXTRA_CAP);
  assert.equal(b.total, 200 + TAX_EXTRA_CAP);
});

check("custom per-house rate (tax cards): base 20 + 20 per level, 3 levels = +60", () => {
  const s = newGame();
  own(s, STREETS[0], 0, 3);
  assert.deepEqual(taxBreakdown(s, 0, 20, 20), { base: 20, perHouse: 20, houses: 3, extra: 60, total: 80 });
  assert.equal(taxDue(s, 0, 20, 20), 80);
});

check("taxBreakdown counts only the payer's own tiles", () => {
  const s = newGame();
  own(s, STREETS[1], 1, 4);
  own(s, STREETS[2], null, 2); // unowned: never counted
  assert.equal(housesOwned(s, 0), 0);
  assert.equal(taxBreakdown(s, 0, 200).extra, 0);
  assert.equal(housesOwned(s, 1), 4);
  assert.equal(taxBreakdown(s, 1, 200).extra, 4 * TAX_PER_HOUSE);
});

// ---------------------------------------------------------------- tax tiles through the engine

check("tax tile 4 (Sauron, base 200): the engine charges base + building extra and emits a breakdown", () => {
  assert.equal(BOARD[4].kind, "tax");
  assert.equal(BOARD[4].taxAmount, 200);
  const s = newGame();
  own(s, STREETS[0], 0, 3);
  s.players[0].position = 0;
  const next = apply(s, { type: "roll" }, dice(1, 3)); // 1 + 3 = 4
  assert.equal(next.players[0].position, 4);
  assert.equal(next.players[0].cash, 1500 - 212);
  const taxes = eventsOf(next, "tax");
  assert.equal(taxes.length, 1);
  assert.deepEqual(
    { amount: taxes[0].amount, base: taxes[0].base, houses: taxes[0].houses, perHouse: taxes[0].perHouse, extra: taxes[0].extra },
    { amount: 212, base: 200, houses: 3, perHouse: TAX_PER_HOUSE, extra: 12 },
  );
  assert.equal(next.pending, null);
});

check("tax tile 38 (Cong Den, base 100): base only without buildings, base + extra with 3 levels", () => {
  assert.equal(BOARD[38].kind, "tax");
  assert.equal(BOARD[38].taxAmount, 100);
  const bare = newGame();
  bare.players[0].position = 34;
  const n0 = apply(bare, { type: "roll" }, dice(1, 3)); // 34 + 4 = 38
  assert.equal(n0.players[0].position, 38);
  assert.equal(n0.players[0].cash, 1400);
  assert.equal(eventsOf(n0, "tax")[0].amount, 100);
  assert.equal(eventsOf(n0, "tax")[0].extra, 0);
  const built = newGame();
  own(built, STREETS[0], 0, 3);
  built.players[0].position = 34;
  const n3 = apply(built, { type: "roll" }, dice(1, 3));
  assert.equal(n3.players[0].cash, 1500 - 112);
  assert.equal(eventsOf(n3, "tax")[0].amount, 112);
});

// ---------------------------------------------------------------- tax cards

check("taxHouses chance card (20 + 20 per level): 3 levels charge 80 and emit a tax event", () => {
  const idx = CHANCE_CARDS.findIndex((c) => c.effect.kind === "taxHouses" && c.effect.base === 20 && c.effect.perHouse === 20);
  assert.ok(idx >= 0, "the chance deck has the war-tax card");
  assert.equal(BOARD[7].kind, "chance");
  const s = newGame();
  own(s, STREETS[0], 0, 3);
  s.players[0].position = 3;
  s.chanceDeck = [idx, ...s.chanceDeck.filter((i) => i !== idx)];
  const next = apply(s, { type: "roll" }, dice(1, 3)); // 3 + 4 = 7 (Palantir)
  assert.equal(next.players[0].position, 7);
  assert.equal(next.lastCard?.text, CHANCE_CARDS[idx].text);
  assert.equal(next.players[0].cash, 1500 - 80);
  const taxes = eventsOf(next, "tax");
  assert.equal(taxes.length, 1);
  assert.deepEqual(
    { amount: taxes[0].amount, base: taxes[0].base, houses: taxes[0].houses, perHouse: taxes[0].perHouse, extra: taxes[0].extra },
    { amount: 80, base: 20, houses: 3, perHouse: 20, extra: 60 },
  );
  assert.equal(eventsOf(next, "card").length, 1);
});

check("taxHouses community card (0 + 30 per level): charges 90 with 3 levels; nothing without buildings", () => {
  const idx = COMMUNITY_CARDS.findIndex((c) => c.effect.kind === "taxHouses" && c.effect.base === 0 && c.effect.perHouse === 30);
  assert.ok(idx >= 0, "the community deck has the year-end survey card");
  assert.equal(BOARD[33].kind, "community");

  const bare = newGame();
  bare.players[0].position = 29;
  bare.communityDeck = [idx, ...bare.communityDeck.filter((i) => i !== idx)];
  const n0 = apply(bare, { type: "roll" }, dice(1, 3)); // 29 + 4 = 33 (Gandalf)
  assert.equal(n0.players[0].position, 33);
  assert.equal(n0.players[0].cash, 1500, "no buildings, no charge");
  assert.equal(eventsOf(n0, "tax").length, 0, "no tax event when nothing is due");
  assert.equal(eventsOf(n0, "card").length, 1);

  const built = newGame();
  own(built, STREETS[0], 0, 3);
  built.players[0].position = 29;
  built.communityDeck = [idx, ...built.communityDeck.filter((i) => i !== idx)];
  const n3 = apply(built, { type: "roll" }, dice(1, 3));
  assert.equal(n3.players[0].cash, 1500 - 90);
  assert.equal(eventsOf(n3, "tax")[0].amount, 90);
  assert.equal(eventsOf(n3, "tax")[0].extra, 90);
});

check("no card uses the removed 'repair' effect; both tax cards are in the decks", () => {
  const all = [...CHANCE_CARDS, ...COMMUNITY_CARDS];
  assert.equal(
    all.filter((c) => (c.effect.kind as string) === "repair").length,
    0,
  );
  assert.equal(CHANCE_CARDS.filter((c) => c.effect.kind === "taxHouses").length, 1);
  assert.equal(COMMUNITY_CARDS.filter((c) => c.effect.kind === "taxHouses").length, 1);
});

console.log(`PASS: ${passed} tax checks`);
