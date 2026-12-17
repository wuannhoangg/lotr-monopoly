// Pure team-mode helpers. Must not import react/three or the engine.

import { BOARD, mortgageValue } from "./board";
import { MAX_PLAYERS, MIN_PLAYERS } from "./limits";
import type { GameState, Player } from "./types";

export const TEAM_NAMES = ["Đội Mithril", "Đội Vàng Ròng"] as const;
export function teamName(team: number): string {
  return TEAM_NAMES[team] ?? `Đội ${team + 1}`;
}

/**
 * Team assignment by player count: 4 players = 2v2 [0,1,1,0], 6 players = 3v3 [0,1,1,0,0,1].
 * Any other count disables team mode (null).
 */
export function defaultTeams(n: number): number[] | null {
  if (!Number.isInteger(n) || n < MIN_PLAYERS || n > MAX_PLAYERS) return null;
  if (n === 4) return [0, 1, 1, 0];
  if (n === 6) return [0, 1, 1, 0, 0, 1];
  return null;
}

/** Vietnamese UI label for team mode ("2 đấu 2", "3 đấu 3"), or null when unsupported. */
export function teamModeLabel(n: number): string | null {
  if (n === 4) return "2 đấu 2";
  if (n === 6) return "3 đấu 3";
  return null;
}

export function teamModeSupported(n: number): boolean {
  return defaultTeams(n) !== null;
}

export function teamOf(s: GameState, id: number): number | null {
  const team = s.teams?.[id];
  if (team === undefined) return null;
  return Number.isInteger(team) && team >= 0 ? team : null;
}

export function sameTeam(s: GameState, a: number, b: number): boolean {
  if (a === b) return true;
  const ta = teamOf(s, a);
  const tb = teamOf(s, b);
  return ta !== null && ta === tb;
}

export function teamMembers(s: GameState, team: number): number[] {
  return s.players.filter((p) => teamOf(s, p.id) === team).map((p) => p.id);
}

export function aliveTeams(s: GameState): number[] {
  const teams = new Set<number>();
  for (const p of s.players) {
    const team = teamOf(s, p.id);
    if (!p.bankrupt && team !== null) teams.add(team);
  }
  return [...teams].sort((a, b) => a - b);
}

function playerNetWorth(s: GameState, p: Player): number {
  let worth = p.cash;
  for (const [index, tile] of s.tiles.entries()) {
    if (tile.owner !== p.id) continue;
    const boardTile = BOARD[index];
    worth += mortgageValue(index);
    if (boardTile.kind === "street") worth += (Math.min(tile.houses, 5) * (boardTile.houseCost ?? 0)) / 2;
  }
  return worth;
}

export function teamNetWorth(s: GameState, team: number): number {
  return teamMembers(s, team)
    .map((id) => s.players[id])
    .filter((p) => p && !p.bankrupt)
    .reduce((sum, p) => sum + playerNetWorth(s, p), 0);
}
