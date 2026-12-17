// Tên và màu đội cho chế độ đội 4 người (2 đấu 2) và 6 người (3 đấu 3) (GameState.teams: id đội theo id người chơi).
import { TEAM_NAMES, teamName } from "../game/teams";
export const TEAM_LABEL = TEAM_NAMES;
export const TEAM_COLOR = ["#2f7fb0", "#a8760a"] as const;

export function teamLabel(team: number): string {
  return teamName(team);
}
export function teamColor(team: number): string {
  return TEAM_COLOR[team] ?? "#c9a227";
}
