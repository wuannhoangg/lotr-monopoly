import { teamColor, teamLabel } from "./teamInfo";
import "./teams.css";

/** Huy hiệu đội nhỏ (2 đấu 2 với 4 người, 3 đấu 3 với 6 người), đặt cạnh tên người chơi. */
export function TeamChip({ team }: { team: number }) {
  return (
    <span className="team-chip" style={{ ["--team" as string]: teamColor(team) }} title={`${teamLabel(team)}: đất và chiến thắng tính chung cả đội`}>
      {teamLabel(team)}
    </span>
  );
}
