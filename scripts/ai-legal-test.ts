// AI legality test: plays 100 AI-only games and asserts the engine never refuses a proposal from nextAiAction.
// A refused proposal leaves the gameplay state unchanged (events reset + a log line do not count); the check uses
// the engine's actionChangedState helper, the same one the AI guard and the network host use.
// Usage: npx tsx scripts/ai-legal-test.ts
import { actionChangedState, createGame, applyAction } from "../src/game/engine";
import { nextAiAction, actorOf } from "../src/game/ai";
import { PERSONALITY_ORDER } from "../src/game/aiWeights";
import type { AiDifficulty, GameState, Rng } from "../src/game/types";

const GAMES = 100;
const MAX_ACTIONS = 4000;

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

let refused = 0;
let stalls = 0;
let actions = 0;
const refusedKinds: Record<string, number> = {};
const samples: string[] = [];

for (let seed = 1; seed <= GAMES; seed++) {
  const rng = makeRng(seed);
  const difficulty = (seed % 3) as AiDifficulty; // rotate difficulty 0, 1, 2
  let s: GameState = createGame(
    [0, 1, 2, 3].map((i) => ({
      name: `AI${i}`,
      isAI: true,
      ai: { personality: PERSONALITY_ORDER[i], difficulty },
    })),
    rng,
  );
  for (let n = 0; n < MAX_ACTIONS && s.phase !== "gameover"; n++) {
    if (!actorOf(s).isAI) throw new Error(`seed ${seed}: actor is not an AI seat`);
    const a = nextAiAction(s, rng);
    if (!a) {
      stalls++;
      break;
    }
    actions++;
    const next = applyAction(s, a, rng);
    if (!actionChangedState(s, next)) {
      refused++;
      const key = a.type === "cast" ? `cast:${a.spell}` : a.type;
      refusedKinds[key] = (refusedKinds[key] ?? 0) + 1;
      if (samples.length < 5) samples.push(`seed=${seed} ${JSON.stringify(a)} phase=${s.phase}`);
      break;
    }
    s = next;
  }
}

// Detector self-check: a refused action only resets events and appends a log line, and must still count as refused;
// a legal action (endTurn) must count as a change.
{
  const base = createGame(
    [
      { name: "A", isAI: false },
      { name: "B", isAI: false },
    ],
    makeRng(7),
  );
  base.phase = "action";
  base.events = [];
  const refusedState = applyAction(base, { type: "scout" }, makeRng(7));
  if (actionChangedState(base, refusedState)) {
    console.log("FAIL: actionChangedState treats a refused action (log-only change) as a state change");
    process.exit(1);
  }
  const legalState = applyAction(base, { type: "endTurn" }, makeRng(7));
  if (!actionChangedState(base, legalState)) {
    console.log("FAIL: actionChangedState misses a legal action");
    process.exit(1);
  }
}

console.log(`games=${GAMES} actions=${actions} refused=${refused} stalls=${stalls}`);
if (refused > 0) {
  console.log("refused by kind:", refusedKinds);
  for (const line of samples) console.log("  ", line);
}
const ok = refused === 0;
console.log(ok ? "PASS: 0 refused AI proposals" : "FAIL: the AI proposed actions the engine refuses");
if (!ok) process.exit(1);
