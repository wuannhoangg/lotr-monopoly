// Kiểm thử lịch sử không cần Jest/Vitest: localStorage được giả lập trong bộ nhớ.
import assert from "node:assert/strict";
import { createGame } from "../src/game/engine";
import {
  addRecord,
  buildRecord,
  clearHistory,
  loadHistory,
  summarize,
  type GameRecord,
} from "../src/game/history";
import type { GameState, Rng } from "../src/game/types";

const values = new Map<string, string>();
const localStorageMock: Storage = {
  get length() { return values.size; },
  clear() { values.clear(); },
  getItem(key) { return values.get(key) ?? null; },
  key(index) { return [...values.keys()][index] ?? null; },
  removeItem(key) { values.delete(key); },
  setItem(key, value) { values.set(key, String(value)); },
};
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: localStorageMock });

const fixedRng: Rng = () => 0.5;

function newGame(): GameState {
  const state = createGame(
    [
      { name: "Hobbit", isAI: false, race: 0 },
      { name: "Elf", isAI: true, race: 1 },
    ],
    fixedRng,
  );
  state.phase = "gameover";
  state.winner = 0;
  state.turnNumber = 10;
  state.winReason = "bankrupt";
  return state;
}

let passed = 0;
function check(name: string, test: () => void): void {
  test();
  passed++;
  console.log(`  ok    ${name}`);
}

function reset(): void {
  values.clear();
}

function validRecord(id: string, endedAt: number, iWon = true): GameRecord {
  const record = buildRecord(newGame(), { myPlayerId: 0, mode: "solo" });
  record.id = id;
  record.endedAt = endedAt;
  record.iWon = iWon;
  return record;
}

check("buildRecord dùng netWorth, xếp hạng và đánh dấu người chơi", () => {
  const state = newGame();
  state.players[0].cash = 2_000;
  state.players[1].cash = 1_000;
  const record = buildRecord(state, { myPlayerId: 0, mode: "solo" });
  assert.equal(record.winReason, "bankrupt");
  assert.equal(record.winnerName, "Hobbit");
  assert.equal(record.players[0]?.netWorth, 2_000);
  assert.equal(record.players[0]?.rank, 1);
  assert.equal(record.players[0]?.isMe, true);
  assert.equal(record.players[1]?.isMe, false);
});

check("buildRecord lấy preset, lý do mặc định và ID ổn định trong cùng phút", () => {
  const first = buildRecord(newGame(), { myPlayerId: null, mode: "online" });
  const second = buildRecord(newGame(), { myPlayerId: null, mode: "online" });
  assert.equal(first.mode, "online");
  assert.equal(first.rulesPreset, "standard");
  assert.equal(first.iWon, false);
  assert.equal(first.id, second.id);
});

check("loadHistory chịu JSON hỏng và bản ghi hỏng", () => {
  localStorageMock.setItem("tdtp.history.v1", "not-json");
  assert.deepEqual(loadHistory(), []);
  localStorageMock.setItem("tdtp.history.v1", JSON.stringify([validRecord("ok", 2), { id: "bad" }]));
  assert.equal(loadHistory().length, 1);
});

check("addRecord chống trùng và giữ bản ghi trùng mới hơn", () => {
  reset();
  addRecord(validRecord("same", 10));
  addRecord(validRecord("same", 20, false));
  assert.equal(loadHistory().length, 1);
  assert.equal(loadHistory()[0]?.endedAt, 20);
  assert.equal(loadHistory()[0]?.iWon, false);
});

check("addRecord giới hạn 50 và sắp xếp mới nhất trước", () => {
  reset();
  for (let i = 0; i < 55; i++) addRecord(validRecord(`record-${i}`, i));
  const records = loadHistory();
  assert.equal(records.length, 50);
  assert.equal(records[0]?.id, "record-54");
  assert.equal(records[49]?.id, "record-5");
});

check("summarize tính thắng, tỉ lệ, chuỗi hiện tại và tài sản cao nhất", () => {
  const first = validRecord("a", 3, true);
  const second = validRecord("b", 2, true);
  const third = validRecord("c", 1, false);
  first.players[0]!.netWorth = 4_000;
  const summary = summarize([first, second, third]);
  assert.deepEqual(summary, { totalGames: 3, wins: 2, winRate: 2 / 3, currentStreak: 2, bestNetWorth: 4_000 });
});

check("clearHistory xoá toàn bộ bản ghi", () => {
  reset();
  addRecord(validRecord("clear-me", 1));
  clearHistory();
  assert.deepEqual(loadHistory(), []);
});

check("ván 2 đấu 2: người thắng ghi theo đội, thắng theo đội của tôi, đồng đội xếp trước", () => {
  const state = createGame(
    [
      { name: "A", isAI: false, race: 0 },
      { name: "B", isAI: true, race: 1 },
      { name: "C", isAI: true, race: 2 },
      { name: "D", isAI: true, race: 3 },
    ],
    fixedRng,
  );
  state.teams = [0, 1, 1, 0];
  state.phase = "gameover";
  state.winner = 3;
  state.winnerTeam = 0;
  state.winReason = "timeUp";
  state.players[1].cash = 99_999; // giàu nhất nhưng thuộc đội thua
  const record = buildRecord(state, { myPlayerId: 0, mode: "solo" });
  assert.match(record.winnerName, /^Đội Mithril: A & D$/);
  assert.equal(record.iWon, true);
  assert.deepEqual(record.players.slice(0, 2).map((p) => p.name).sort(), ["A", "D"]);
  assert.equal(buildRecord(state, { myPlayerId: 1, mode: "solo" }).iWon, false);
});

console.log(`PASS: ${passed} history checks`);
