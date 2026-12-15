// Self-play evolution of the AI weight vector (AiWeights), (mu+lambda) evolution strategy.
// Fitness = win rate of a candidate sitting in one seat (seat rotated every game) against three opponents drawn
// from {DEFAULT_WEIGHTS, hall of fame}. All candidates of a generation play the same seeded games (common random numbers).
// Writes the champion into src/game/aiWeights.ts (between the CHAMPION markers) and a log to scripts/evolve-log.txt.
//
// Usage: npx tsx scripts/evolve-ai.ts [--gens 18] [--mu 6] [--lambda 12] [--games 60] [--validate 200] [--seed 1] [--workers N] [--dry]

import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { appendFileSync, readFileSync, writeFileSync, existsSync, unlinkSync } from "node:fs";
import { cpus } from "node:os";
import { fileURLToPath } from "node:url";
import { createGame, applyAction, netWorth } from "../src/game/engine";
import { nextAiAction } from "../src/game/ai";
import {
  CHAMPION_WEIGHTS,
  DEFAULT_WEIGHTS,
  PERSONALITIES,
  WEIGHT_BOUNDS,
  clampWeights,
  formatChampion,
  type AiProfile,
  type AiWeights,
  type WeightKey,
} from "../src/game/aiWeights";
import type { GameState, Rng } from "../src/game/types";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const AIWEIGHTS_PATH = `${ROOT}src/game/aiWeights.ts`;
const LOG_PATH = `${ROOT}scripts/evolve-log.txt`;
const SELF = fileURLToPath(import.meta.url);

const MAX_ACTIONS = 8000; // per game; hitting it counts as a stuck game
const MAX_ROUNDS = 150; // per game for the evolution (longer games are judged by net worth)
const CHUNK = 20; // games per worker job
const KEYS = Object.keys(DEFAULT_WEIGHTS) as WeightKey[];

// ------------------------------------------------------------------ RNG helpers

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

// ------------------------------------------------------------------ game playing (runs in workers too)

interface Job {
  candidate: AiWeights; // sits in seat g % 4
  pool: AiWeights[]; // opponent pool
  gen: number;
  seedBase: number;
  from: number;
  to: number;
}

interface JobResult {
  wins: number;
  games: number;
  stuck: number;
  rounds: number;
}

/** Plays one game. Returns the winning seat, or null when the game got stuck (no winner determined). */
function playGame(profiles: AiProfile[], seed: number): { winner: number | null; rounds: number; stuck: boolean } {
  const rng = makeRng(seed);
  let state: GameState = createGame(
    profiles.map((_, i) => ({ name: `S${i}`, isAI: true })),
    rng,
  );
  const resolve = (p: { id: number }) => profiles[p.id];
  let actions = 0;
  let stall = 0;
  while (state.phase !== "gameover") {
    if (actions >= MAX_ACTIONS) return { winner: null, rounds: state.turnNumber, stuck: true };
    if (state.turnNumber > MAX_ROUNDS) break;
    const action = nextAiAction(state, rng, resolve);
    if (!action) return { winner: null, rounds: state.turnNumber, stuck: true };
    const next = applyAction(state, action, rng);
    stall = next.logSeq === state.logSeq ? stall + 1 : 0;
    if (stall > 200) return { winner: null, rounds: state.turnNumber, stuck: true };
    state = next;
    actions++;
  }
  if (state.winner !== null) return { winner: state.winner, rounds: state.turnNumber, stuck: false };
  const alive = state.players.filter((p) => !p.bankrupt);
  const richest = alive.sort((a, b) => netWorth(state, b) - netWorth(state, a))[0];
  return { winner: richest ? richest.id : null, rounds: state.turnNumber, stuck: false };
}

/** Games [from, to) of one candidate: candidate sits in seat g % 4, the others are drawn from the pool */
function evalChunk(job: Job): JobResult {
  const res: JobResult = { wins: 0, games: 0, stuck: 0, rounds: 0 };
  for (let g = job.from; g < job.to; g++) {
    const candSeat = g % 4;
    const profiles: AiProfile[] = [];
    for (let seat = 0; seat < 4; seat++) {
      if (seat === candSeat) {
        profiles.push({ weights: job.candidate, misplay: 0, noise: 0 });
      } else {
        const pick = ((job.gen * 7919 + g * 104729 + seat * 1299709) >>> 0) % job.pool.length;
        profiles.push({ weights: job.pool[pick], misplay: 0, noise: 0 });
      }
    }
    // the same game seeds for every candidate and every generation (common random numbers)
    const r = playGame(profiles, job.seedBase + g);
    res.games++;
    res.rounds += r.rounds;
    if (r.stuck) res.stuck++;
    if (r.winner === candSeat) res.wins++;
  }
  return res;
}

if (!isMainThread && workerData?.role === "eval") {
  parentPort!.on("message", (job: Job) => parentPort!.postMessage(evalChunk(job)));
}

// ------------------------------------------------------------------ worker pool

function startWorkers(n: number): Worker[] {
  return Array.from({ length: n }, () => new Worker(SELF, { workerData: { role: "eval" } }));
}

/** Runs jobs across the workers; results keep the job order */
function runJobs(workers: Worker[], jobs: Job[]): Promise<JobResult[]> {
  return new Promise((resolve, reject) => {
    if (jobs.length === 0) return resolve([]);
    const results: JobResult[] = new Array(jobs.length);
    let next = 0;
    let done = 0;
    const dispatch = (w: Worker) => {
      if (next >= jobs.length) return;
      const idx = next++;
      w.once("message", (r: JobResult) => {
        results[idx] = r;
        done++;
        if (done === jobs.length) resolve(results);
        else dispatch(w);
      });
      w.once("error", reject);
      w.postMessage(jobs[idx]);
    };
    for (const w of workers) dispatch(w);
  });
}

/** Candidate fitness on a set of games: all chunks of the candidate, in one batch */
async function evaluate(
  workers: Worker[],
  cands: AiWeights[],
  pool: AiWeights[],
  gen: number,
  seedBase: number,
  games: number,
): Promise<JobResult[]> {
  const jobs: Job[] = [];
  const owner: number[] = [];
  cands.forEach((c, ci) => {
    for (let from = 0; from < games; from += CHUNK) {
      jobs.push({
        candidate: c,
        pool,
        gen,
        seedBase,
        from,
        to: Math.min(games, from + CHUNK),
      });
      owner.push(ci);
    }
  });
  const res = await runJobs(workers, jobs);
  const total = cands.map((): JobResult => ({ wins: 0, games: 0, stuck: 0, rounds: 0 }));
  res.forEach((r, i) => {
    const t = total[owner[i]];
    t.wins += r.wins;
    t.games += r.games;
    t.stuck += r.stuck;
    t.rounds += r.rounds;
  });
  return total;
}

// ------------------------------------------------------------------ evolution operators

function gauss(rng: Rng): number {
  const u = Math.max(1e-12, rng());
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng());
}

/** Mutate each field with probability 0.3 by a Gaussian step of sigma x range */
function mutate(w: AiWeights, sigma: number, rng: Rng): AiWeights {
  const out = { ...w };
  for (const k of KEYS) {
    if (rng() > 0.3) continue;
    const [lo, hi] = WEIGHT_BOUNDS[k];
    out[k] = out[k] + gauss(rng) * sigma * (hi - lo);
  }
  return clampWeights(out);
}

function keyOf(w: AiWeights): string {
  return JSON.stringify(w);
}

function fmt(n: number): string {
  return n.toFixed(3);
}

function brief(w: AiWeights): string {
  return ["invadeWin", "armyShare", "monopolyMult", "reserve", "buyCashBuffer", "tradePremium", "ringAmbition", "spellEagerness"]
    .map((k) => `${k}=${fmt(w[k as WeightKey])}`)
    .join(" ");
}

function arg(name: string, def: number): number {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? Number(process.argv[i + 1]) : def;
}

// ------------------------------------------------------------------ main

async function main(): Promise<void> {
  // --validate-only: skip the evolution, re-run the validation of the CHAMPION_WEIGHTS currently in aiWeights.ts
  const VAL_ONLY = process.argv.includes("--validate-only");
  const GENS = VAL_ONLY ? 0 : arg("gens", 20);
  const MU = arg("mu", 6);
  const LAMBDA = arg("lambda", 12);
  const GAMES = arg("games", 150);
  const VALIDATE = arg("validate", 400);
  const TRAIN_SEED = 1000000; // fixed training game seeds (all generations)
  const VAL_SEED = 9000000; // validation seeds, disjoint from training
  const POOL = [DEFAULT_WEIGHTS]; // fixed opponent pool: the baseline AI only
  const cache = new Map<string, JobResult>(); // unchanged parents are not re-played
  const SEED = arg("seed", 1);
  const WORKERS = arg("workers", Math.max(1, cpus().length - 3)); // leave cores for other work
  const DRY = process.argv.includes("--dry");

  const rng = makeRng(SEED * 2654435761);
  const workers = startWorkers(WORKERS);
  const t0 = Date.now();
  const log = (line: string) => {
    console.log(line);
    appendFileSync(LOG_PATH, line + "\n");
  };
  if (existsSync(LOG_PATH) && !VAL_ONLY) unlinkSync(LOG_PATH);
  log(`# evolve-ai seed=${SEED} gens=${GENS} mu=${MU} lambda=${LAMBDA} games=${GAMES} workers=${WORKERS}${VAL_ONLY ? " (validate-only)" : ""}`);
  log(`# fitness = win rate in seat rotation vs the fixed default pool; 25% = equal to the baseline`);

  // initial population: the default plus strongly mutated copies (validate-only: just the current champion)
  let parents: AiWeights[] = VAL_ONLY ? [CHAMPION_WEIGHTS] : [DEFAULT_WEIGHTS];
  while (!VAL_ONLY && parents.length < MU) parents.push(mutate(DEFAULT_WEIGHTS, 0.25, rng));
  const curve: number[] = [];

  for (let gen = 0; gen < GENS; gen++) {
    const sigma = 0.12 - (0.09 * gen) / Math.max(1, GENS - 1);
    const children: AiWeights[] = [];
    for (let i = 0; i < LAMBDA; i++) children.push(mutate(parents[Math.floor(rng() * parents.length)], sigma, rng));
    const cands = [...parents, ...children];
    const fresh = [...new Map(cands.filter((w) => !cache.has(keyOf(w))).map((w) => [keyOf(w), w])).values()];
    const res = await evaluate(workers, fresh, POOL, gen, TRAIN_SEED, GAMES);
    fresh.forEach((w, i) => cache.set(keyOf(w), res[i]));
    const scored = cands
      .map((w) => {
        const r = cache.get(keyOf(w))!;
        return { w, fit: r.wins / r.games, stuck: r.stuck, rounds: r.rounds / r.games };
      })
      .sort((a, b) => b.fit - a.fit);
    parents = scored.slice(0, MU).map((x) => x.w);
    const best = scored[0];
    const meanTop = scored.slice(0, MU).reduce((a, x) => a + x.fit, 0) / MU;
    curve.push(best.fit);
    const stuck = scored.reduce((a, x) => a + x.stuck, 0);
    log(
      `gen ${String(gen).padStart(2)} | best ${fmt(best.fit)} | mu-mean ${fmt(meanTop)} | sigma ${fmt(sigma)} | ` +
        `avg rounds ${best.rounds.toFixed(0)} | stuck ${stuck} | t=${((Date.now() - t0) / 1000).toFixed(0)}s`,
    );
    log(`        best: ${brief(best.w)}`);
    if (DRY && gen >= 1) break;
  }

  const champion = parents[0];
  log(`# fitness curve (best per generation): ${curve.map(fmt).join(" ")}`);

  // validation: fresh seeds, champion in rotating seat vs three DEFAULT AIs, and the same count for default in seat vs default
  const valRes = await evaluate(workers, [champion, DEFAULT_WEIGHTS], POOL, 99, VAL_SEED, VALIDATE);
  const champWin = valRes[0].wins / valRes[0].games;
  const baseWin = valRes[1].wins / valRes[1].games;
  log(`# validation (${VALIDATE} fresh games, seat rotation):`);
  log(`#   champion vs 3 default AIs: ${(champWin * 100).toFixed(1)}% (equal = 25%)  stuck=${valRes[0].stuck}`);
  log(`#   default  vs 3 default AIs: ${(baseWin * 100).toFixed(1)}% (sanity, should be ~25%)`);
  log(`# champion ${brief(champion)}`);

  // per personality (Khó = exact weights = champion base + offsets), each in seat rotation vs 3 default AIs
  const PERS_GAMES = arg("persGames", 200);
  // built from the champion of this run (Khó: exact valuation, no misplays)
  const persCands = PERSONALITIES.map((p) => {
    const out: AiWeights = { ...champion };
    for (const k of Object.keys(p.offsets) as WeightKey[]) out[k] = champion[k] + (p.offsets[k] ?? 0);
    return clampWeights(out);
  });
  const persRes = await evaluate(workers, persCands, POOL, 99, VAL_SEED, PERS_GAMES);
  log(`# per personality, ${PERS_GAMES} games each, seat rotation vs 3 default AIs (target 18-33%):`);
  PERSONALITIES.forEach((p, i) => {
    const wr = persRes[i].wins / persRes[i].games;
    log(`#   ${p.id.padEnd(8)} ${p.name.padEnd(10)} ${(wr * 100).toFixed(1)}%  stuck=${persRes[i].stuck}`);
  });
  await Promise.all(workers.map((w) => w.terminate()));

  if (DRY || VAL_ONLY) {
    log("# --dry: aiWeights.ts not written");
    return;
  }
  const src = readFileSync(AIWEIGHTS_PATH, "utf8");
  const startMark = "// BEGIN CHAMPION (generated by scripts/evolve-ai.ts)\n";
  const endMark = "// END CHAMPION";
  const a = src.indexOf(startMark);
  const b = src.indexOf(endMark);
  if (a < 0 || b < 0) throw new Error("CHAMPION markers missing in aiWeights.ts");
  const next = src.slice(0, a) + startMark + formatChampion(champion) + src.slice(b);
  writeFileSync(AIWEIGHTS_PATH, next);
  log(`# wrote CHAMPION_WEIGHTS to src/game/aiWeights.ts (total ${((Date.now() - t0) / 1000).toFixed(0)}s)`);
}

if (isMainThread) {
  void main();
}
