// Kiểm tra lõi game cho 5 và 6 người chơi, luật đội 2v2 / 3v3.
import assert from "node:assert/strict";
import { applyAction, createGame, PLAYER_COLORS } from "../src/game/engine";
import { DEFAULT_RULES, RULE_PRESETS, type GameRules } from "../src/game/rules";
import { nextAiAction } from "../src/game/ai";
import { defaultTeams, teamModeLabel, teamModeSupported } from "../src/game/teams";
import { MAX_PLAYERS, MIN_PLAYERS } from "../src/game/limits";
import { PERSONALITY_ORDER } from "../src/game/aiWeights";
import { groupIndices } from "../src/game/board";
import type { Action, GameState, PlayerConfig, Rng } from "../src/game/types";

const ANY: Rng = () => 0.5;

/** Mulberry32 seeded rng for reproducible AI games. */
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

const dice = (a: number, b: number): Rng => {
  const values = [(a - 1) / 6 + 0.01, (b - 1) / 6 + 0.01];
  let i = 0;
  return () => values[i++ % values.length];
};

function humanConfigs(n: number): PlayerConfig[] {
  return Array.from({ length: n }, (_, i) => ({ name: `P${i}`, isAI: false }));
}

function aiConfigs(n: number): PlayerConfig[] {
  return Array.from({ length: n }, (_, i) => ({
    name: `AI${i + 1}`,
    isAI: true,
    ai: { personality: PERSONALITY_ORDER[i % PERSONALITY_ORDER.length], difficulty: 1 as const },
  }));
}

function game(n: number, rules: GameRules = DEFAULT_RULES, configs: PlayerConfig[] = humanConfigs(n)): GameState {
  return createGame(configs, ANY, rules);
}

function check(name: string, fn: () => void): void {
  fn();
  console.log(`  ok    ${name}`);
}

/** Structural invariants after every action in the 5/6-seat games. */
function assertInvariants(s: GameState, label: string): void {
  const n = s.players.length;
  assert.ok(n >= MIN_PLAYERS && n <= MAX_PLAYERS, `${label}: số người ngoài khoảng`);
  assert.equal(s.tiles.length, 40, `${label}: bàn phải có 40 ô`);
  const ids = new Set<number>();
  for (const [index, p] of s.players.entries()) {
    assert.equal(p.id, index, `${label}: id người chơi phải trùng vị trí`);
    assert.ok(!ids.has(p.id), `${label}: id trùng ${p.id}`);
    ids.add(p.id);
    assert.ok(Number.isInteger(p.position) && p.position >= 0 && p.position < 40, `${label}: vị trí sai ${p.name}=${p.position}`);
    if (!p.bankrupt) assert.ok(p.cash >= 0, `${label}: tiền âm ${p.name}=${p.cash}`);
    else assert.equal(p.cash, 0, `${label}: người phá sản còn tiền ${p.name}=${p.cash}`);
  }
  s.tiles.forEach((tile, i) => {
    if (tile.owner !== null) {
      assert.ok(tile.owner >= 0 && tile.owner < n, `${label}: ô ${i} chủ không hợp lệ ${tile.owner}`);
      assert.equal(s.players[tile.owner].bankrupt, false, `${label}: ô ${i} thuộc người đã phá sản`);
    }
  });
  if (s.teams) {
    assert.equal(s.teams.length, n, `${label}: mảng đội phải dài bằng số người`);
    assert.ok(s.teams.every((team) => team === 0 || team === 1), `${label}: đội phải là 0 hoặc 1`);
  }
  if (s.phase === "gameover") {
    assert.notEqual(s.winner, null, `${label}: gameover phải có người thắng`);
    if (s.teams) assert.ok(s.winnerTeam === 0 || s.winnerTeam === 1, `${label}: ván đội phải có winnerTeam`);
  }
}

check("helpers teams dùng đúng cho 4 và 6 người, tắt với số khác", () => {
  assert.deepEqual(defaultTeams(4), [0, 1, 1, 0]);
  assert.deepEqual(defaultTeams(6), [0, 1, 1, 0, 0, 1]);
  for (const n of [0, 1, 2, 3, 5, 7]) {
    assert.equal(defaultTeams(n), null);
    assert.equal(teamModeSupported(n), false);
    assert.equal(teamModeLabel(n), null);
  }
  assert.equal(teamModeSupported(4), true);
  assert.equal(teamModeSupported(6), true);
  assert.equal(teamModeLabel(4), "2 đấu 2");
  assert.equal(teamModeLabel(6), "3 đấu 3");
});

check("createGame nhận 2..MAX_PLAYERS người và ném lỗi ngoài khoảng", () => {
  for (let n = MIN_PLAYERS; n <= MAX_PLAYERS; n++) {
    const s = game(n);
    assert.equal(s.players.length, n);
    assert.equal(s.current, 0);
    assert.equal(s.teams, undefined);
    for (const [i, p] of s.players.entries()) {
      assert.equal(p.position, 0);
      assert.equal(p.color, PLAYER_COLORS[i % PLAYER_COLORS.length]);
    }
    assertInvariants(s, `createGame-${n}`);
  }
  assert.throws(() => createGame(humanConfigs(1), ANY), /Số người chơi/);
  assert.throws(() => createGame(humanConfigs(MAX_PLAYERS + 1), ANY), /Số người chơi/);
  const six = game(6);
  assert.equal(new Set(six.players.map((p) => p.color)).size, 6, "6 màu người chơi phải khác nhau");
});

check("5 người bật luật đội thì đội bị tắt, 4/6 người bật đúng đội", () => {
  const teamsOn = { ...DEFAULT_RULES, teams: true };
  assert.equal(game(5, teamsOn).teams, undefined);
  assert.equal(game(2, teamsOn).teams, undefined);
  assert.equal(game(3, teamsOn).teams, undefined);
  assert.deepEqual(game(4, teamsOn).teams, [0, 1, 1, 0]);
  assert.deepEqual(game(6, teamsOn).teams, [0, 1, 1, 0, 0, 1]);
});

check("thứ tự lượt đi đủ 6 người rồi quay lại người đầu", () => {
  const s = game(6);
  s.dice = [1, 2];
  s.phase = "action";
  let cur = s;
  const order: number[] = [cur.current];
  for (let i = 0; i < 6; i++) {
    cur = applyAction(cur, { type: "endTurn" }, ANY);
    cur.phase = "action";
    cur.dice = [1, 2]; // no doubles -> no extra turn
    order.push(cur.current);
  }
  assert.deepEqual(order, [0, 1, 2, 3, 4, 5, 0]);
});

check("phá sản giữa vòng 6 người chuyển lượt sang người kế tiếp còn sống", () => {
  let s = game(6);
  s.players[1].cash = 0;
  s.players[1].position = 1; // 1 + 3 = ô 4 (thuế 200) -> phá sản
  s.current = 1;
  s.phase = "roll";
  s = applyAction(s, { type: "roll" }, dice(1, 2));
  assert.equal(s.players[1].bankrupt, true);
  assert.equal(s.phase, "action");
  s = applyAction(s, { type: "endTurn" }, ANY);
  assert.equal(s.current, 2);
  assert.equal(s.phase, "roll");
  assertInvariants(s, "bankrupt-6");
});

check("3 đấu 3: đội 0 phá sản hết thì đội 1 thắng với winnerTeam = 1", () => {
  let s = game(6, { ...DEFAULT_RULES, teams: true });
  const team0 = [0, 3, 4];
  for (const [step, id] of team0.entries()) {
    s.current = id;
    s.phase = "roll";
    s.players[id].cash = 0;
    s.players[id].position = 1;
    s = applyAction(s, { type: "roll" }, dice(1, 2));
    assert.equal(s.players[id].bankrupt, true);
    if (step < team0.length - 1) {
      assert.notEqual(s.phase, "gameover");
      s = applyAction(s, { type: "endTurn" }, ANY);
    }
  }
  assert.equal(s.phase, "gameover");
  assert.equal(s.winReason, "team");
  assert.equal(s.winnerTeam, 1);
  assert.ok(s.winner !== null && s.teams?.[s.winner] === 1);
  assertInvariants(s, "3v3-bankrupt");
});

check("3 đấu 3: thắng tức thì tính đủ 4 nhóm màu trên đất cả đội", () => {
  const s = game(6, { ...RULE_PRESETS.quick, teams: true });
  const groups = ["brown", "lightblue", "pink", "orange"] as const;
  const team0Members = [0, 3, 4]; // đội 0 gồm người 0, 3, 4; đội 1 gồm người 1, 2, 5
  groups.forEach((group, gi) => {
    for (const tile of groupIndices(group)) s.tiles[tile].owner = team0Members[gi % team0Members.length];
  });
  s.phase = "action";
  const next = applyAction(s, { type: "endTurn" }, ANY);
  assert.equal(next.phase, "gameover");
  assert.equal(next.winReason, "groups");
  assert.equal(next.winnerTeam, 0);
  assert.equal(next.winner, 0);
  assertInvariants(next, "3v3-groups");
});

function playAi(n: number, rules: GameRules, seed: number, maxSteps = 2000, quickMaxTurns = 80): GameState {
  const rng = makeRng(seed);
  let s = game(n, rules, aiConfigs(n));
  assertInvariants(s, `ai-${n}-start`);
  const seen = new Set<number>();
  let steps = 0;
  while (s.phase !== "gameover" && steps < maxSteps) {
    if (rules.preset === "quick" && s.turnNumber > quickMaxTurns) {
      const next = applyAction(s, { type: "timeUp" }, rng);
      assert.ok(next.logSeq > s.logSeq, `ai-${n}: timeUp không tiến triển`);
      s = next;
      steps++;
      break;
    }
    const action: Action | null = nextAiAction(s, rng);
    assert.notEqual(action, null, `ai-${n}: AI bị kẹt ở bước ${steps} phase=${s.phase} pending=${JSON.stringify(s.pending)}`);
    const next = applyAction(s, action as Action, rng);
    assert.ok(next.logSeq > s.logSeq, `ai-${n}: hành động không tiến triển ${JSON.stringify(action)}`);
    s = next;
    steps++;
    seen.add(s.current);
    assertInvariants(s, `ai-${n}-step-${steps}`);
  }
  const alive = s.players.filter((p) => !p.bankrupt).map((p) => p.id);
  for (const id of alive) {
    if (steps >= 20) assert.ok(seen.has(id), `ai-${n}: người chơi ${id} không có lượt trong ${steps} bước`);
  }
  return s;
}

check("AI chơi ván 5 người không đội tới khi kết thúc hoặc 2000 bước", () => {
  const s = playAi(5, RULE_PRESETS.standard, 5105);
  assertInvariants(s, "ai-5");
  assert.equal(s.teams, undefined);
});

check("AI chơi ván 6 người không đội tới khi kết thúc hoặc 2000 bước", () => {
  const s = playAi(6, RULE_PRESETS.standard, 6106);
  assertInvariants(s, "ai-6");
  assert.equal(s.teams, undefined);
});

check("AI chơi ván 6 người đội 3 đấu 3 (luật nhanh) tới khi kết thúc hoặc 2000 bước", () => {
  const s = playAi(6, { ...RULE_PRESETS.quick, teams: true }, 6306);
  assertInvariants(s, "ai-6-3v3");
  assert.deepEqual(s.teams, [0, 1, 1, 0, 0, 1]);
  if (s.phase === "gameover") assert.ok(s.winnerTeam === 0 || s.winnerTeam === 1);
});

check("AI chơi ván 4 người đội 2 đấu 2 tới khi kết thúc hoặc 2000 bước", () => {
  const s = playAi(4, { ...RULE_PRESETS.quick, teams: true }, 4304);
  assertInvariants(s, "ai-4-2v2");
  assert.deepEqual(s.teams, [0, 1, 1, 0]);
  if (s.phase === "gameover") assert.ok(s.winnerTeam === 0 || s.winnerTeam === 1);
});

console.log("six-players-test: tất cả kiểm tra đều đạt.");
