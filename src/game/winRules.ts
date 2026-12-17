// Pure instant-win helpers. Must not import react/three or the engine.

import { BOARD, GROUP_META } from "./board";
import type { GameState } from "./types";
import { rulesOf } from "./rules";
import { aliveTeams, teamMembers, teamNetWorth, teamOf } from "./teams";

export type InstantWinReason = "side" | "groups" | "stations";

/** Purchasable tiles on one of the four board sides; corner tiles are excluded. */
export function sideTiles(side: 0 | 1 | 2 | 3): number[] {
  const start = side * 10;
  return BOARD.filter(
    (tile) => tile.index >= start && tile.index < start + 10 && ["street", "railroad", "utility"].includes(tile.kind),
  ).map((tile) => tile.index);
}

function ownsUnmortgaged(s: GameState, player: number, tile: number): boolean {
  const state = s.tiles[tile];
  return state.owner === player && !state.mortgaged;
}

function ownsGroup(s: GameState, player: number, group: string): boolean {
  return BOARD.some((tile) => tile.kind === "street" && tile.group === group) &&
    BOARD.filter((tile) => tile.kind === "street" && tile.group === group).every((tile) => ownsUnmortgaged(s, player, tile.index));
}

/** Find an instant winner, in the same order as the quick-mode design. */
export function checkInstantWin(
  s: GameState,
): { player: number; reason: InstantWinReason; team?: number } | null {
  const rules = rulesOf(s).win;
  if (!rules.fullSide && !rules.threeGroups && !rules.fourStations) return null;

  if (s.teams) {
    const checked = new Set<number>();
    for (const p of s.players) {
      if (p.bankrupt) continue;
      const team = teamOf(s, p.id);
      if (team === null || checked.has(team)) continue;
      checked.add(team);
      const members = teamMembers(s, team).filter((id) => !s.players[id].bankrupt);
      const ownsTeamTile = (tile: number) => members.some((id) => ownsUnmortgaged(s, id, tile));
      if (rules.fullSide && ([0, 1, 2, 3] as const).some((side) => sideTiles(side).every(ownsTeamTile))) {
        return { player: members[0], team, reason: "side" };
      }
      if (rules.threeGroups) {
        const completeGroups = (Object.keys(GROUP_META) as string[]).filter((group) =>
          BOARD.filter((tile) => tile.kind === "street" && tile.group === group).every((tile) => ownsTeamTile(tile.index)),
        ).length;
        if (completeGroups >= 4) return { player: members[0], team, reason: "groups" };
      }
      if (rules.fourStations && BOARD.filter((tile) => tile.kind === "railroad").every((tile) => ownsTeamTile(tile.index))) {
        return { player: members[0], team, reason: "stations" };
      }
    }
    return null;
  }

  for (const p of s.players) {
    if (p.bankrupt) continue;
    if (rules.fullSide && ([0, 1, 2, 3] as const).some((side) => sideTiles(side).every((tile) => ownsUnmortgaged(s, p.id, tile)))) {
      return { player: p.id, reason: "side" };
    }
    if (rules.threeGroups) {
      const completeGroups = (Object.keys(GROUP_META) as string[]).filter((group) => ownsGroup(s, p.id, group)).length;
      if (completeGroups >= 3) return { player: p.id, reason: "groups" };
    }
    if (rules.fourStations && BOARD.filter((tile) => tile.kind === "railroad").every((tile) => ownsUnmortgaged(s, p.id, tile.index))) {
      return { player: p.id, reason: "stations" };
    }
  }
  return null;
}

export function richestTeamWinner(s: GameState): { player: number; team: number } {
  const teams = aliveTeams(s);
  if (teams.length === 0) return { player: 0, team: 0 };
  const cashOf = (team: number) =>
    teamMembers(s, team).reduce((sum, id) => sum + (s.players[id].bankrupt ? 0 : s.players[id].cash), 0);
  let bestTeam = teams[0];
  let bestWorth = teamNetWorth(s, bestTeam);
  for (const team of teams.slice(1)) {
    const worth = teamNetWorth(s, team);
    if (worth > bestWorth || (worth === bestWorth && (cashOf(team) > cashOf(bestTeam) || (cashOf(team) === cashOf(bestTeam) && team < bestTeam)))) {
      bestTeam = team;
      bestWorth = worth;
    }
  }
  const members = teamMembers(s, bestTeam).filter((id) => !s.players[id].bankrupt);
  const player = members.reduce((best, id) => {
    const p = s.players[id];
    const q = s.players[best];
    return p.cash > q.cash || (p.cash === q.cash && id < best) ? id : best;
  }, members[0]);
  return { player, team: bestTeam };
}

/** Richest living player, breaking ties by cash and then stable player id. */
export function richestWinner(s: GameState): number {
  const candidates = s.players.filter((p) => !p.bankrupt);
  if (candidates.length === 0) return 0;
  let best = candidates[0];
  let bestWorth = netWorth(s, best);
  for (const p of candidates.slice(1)) {
    const worth = netWorth(s, p);
    if (worth > bestWorth || (worth === bestWorth && (p.cash > best.cash || (p.cash === best.cash && p.id < best.id)))) {
      best = p;
      bestWorth = worth;
    }
  }
  return best.id;
}

function netWorth(s: GameState, p: GameState["players"][number]): number {
  let worth = p.cash;
  for (const [index, tile] of s.tiles.entries()) {
    if (tile.owner !== p.id) continue;
    const boardTile = BOARD[index];
    worth += Math.floor((boardTile.price ?? 0) / 2);
    if (boardTile.kind === "street") worth += (Math.min(tile.houses, 5) * (boardTile.houseCost ?? 0)) / 2;
  }
  return worth;
}
