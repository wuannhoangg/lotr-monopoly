// Tiny helpers shared by the war-system modules (same semantics as the private helpers in engine.ts).
import type { GameEvent, GameState, PlayerStats } from "./types";

export function emit(s: GameState, ev: GameEvent): void {
  s.events.push(ev);
}

/** Summary counters (GameState.stats) are optional: states without them (old saves) simply skip the update. */
export function bumpStat(s: GameState, playerId: number, key: keyof PlayerStats, by = 1): void {
  const row = s.stats?.[playerId];
  if (row) row[key] += by;
}

export function log(s: GameState, msg: string): void {
  s.log.push(msg);
  s.logSeq += 1;
  if (s.log.length > 300) s.log.splice(0, s.log.length - 300);
}

/** Integer in [min, max] from an rng() in [0,1). */
export function rngInt(rng: () => number, min: number, max: number): number {
  return min + Math.floor(rng() * (max - min + 1));
}

/** d6 */
export function d6(rng: () => number): number {
  return rngInt(rng, 1, 6);
}
