// Màn hình kết thúc ván: hai kiểu thắng (Nhẫn bị hủy, hoặc người cuối cùng còn lại), tổng kết,
// bảng xếp hạng theo tài sản, biên niên sử và nút "Chơi lại" / "Về menu".
import { useEffect, useRef } from "react";
import { useStore } from "../store";
import { useLobby } from "../net/lobbyStore";
import { addRecord, buildRecord } from "../game/history";
import { netWorth, ownedTiles } from "../game/engine";
import type { PlayerConfig } from "../game/types";
import { money, S } from "./strings";
import { teamLabel } from "./teamInfo";
import { TeamChip } from "./TeamChip";
import { Corners, RingIcon, RuneDivider } from "./Ornaments";

const WIN_TITLE = {
  ring: { h: "Chiếc Nhẫn đã bị hủy", sub: "Bóng tối của Sauron tan biến khỏi Trung Địa" },
  last: { h: "Người cuối cùng đứng vững", sub: "Mọi đối thủ đã phá sản" },
} as const;

/** Lý do thắng của luật bàn mới (GameState.winReason); phá sản và Nhẫn vẫn dùng WIN_TITLE */
const REASON_SUB: Record<string, string> = {
  side: "Sở hữu trọn một cạnh của bàn cờ",
  groups: "Gom đủ các nhóm màu",
  stations: "Chiếm cả bốn bến",
  timeUp: "Hết giờ: người giàu nhất chiến thắng",
  team: "Cả đội đối thủ đã gục ngã",
};

export function GameOverModal() {
  const game = useStore((s) => s.game);
  const stats = useStore((s) => s.stats);
  const pieces = useStore((s) => s.pieces);
  const newGame = useStore((s) => s.newGame);
  const leaveToMenu = useStore((s) => s.leaveToMenu);
  const open = !!game && game.phase === "gameover" && game.winner !== null;
  const lobbyRole = useLobby((s) => s.role);
  const mySeat = useLobby((s) => s.mySeat);
  const gameSeats = useLobby((s) => s.gameSeats);
  const recordedFor = useRef<unknown>(null);

  // Ghi kết quả vào lịch sử ván (localStorage), đúng một lần cho mỗi ván
  useEffect(() => {
    if (!open || !game || recordedFor.current === game) return;
    recordedFor.current = game;
    const online = lobbyRole !== null;
    const pid = online ? (mySeat !== null ? gameSeats.indexOf(mySeat) : -1) : game.players.findIndex((p) => !p.isAI);
    addRecord(buildRecord(game, { myPlayerId: pid >= 0 ? pid : null, mode: online ? "online" : "solo" }));
  }, [open, game, lobbyRole, mySeat, gameSeats]);

  // Enter = chơi lại, Esc = về menu (chỉ khi màn này đang mở)
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") leaveToMenu();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, leaveToMenu]);

  if (!game || !open || game.winner === null) return null;
  const w = game.players[game.winner];
  const winType = stats.winType ?? "last";
  const title = WIN_TITLE[winType];
  const reasonSub = game.winReason ? REASON_SUB[game.winReason] : undefined;
  const teamGame = game.winnerTeam !== undefined && !!game.teams;
  const isWinnerSide = (id: number) => (teamGame ? game.teams?.[id] === game.winnerTeam : id === game.winner);
  const sideMembers = game.players.filter((p) => isWinnerSide(p.id));
  const ranking = [...game.players].sort(
    (a, b) =>
      (teamGame ? Number(isWinnerSide(b.id)) - Number(isWinnerSide(a.id)) : 0) ||
      Number(a.bankrupt) - Number(b.bankrupt) ||
      netWorth(game, b) - netWorth(game, a),
  );
  /** Engine counters (GameState.stats) when present; otherwise the presentation tally */
  const eng = game.stats;
  const st = (id: number) => {
    const e = eng?.[id];
    if (e) return { won: e.battlesWon, lost: e.battlesLost, tiles: e.tilesCaptured, rentIn: e.rentReceived, rentOut: e.rentPaid, spells: e.spellsCast };
    return null;
  };
  const totalBattles = eng
    ? eng.reduce((a, e) => a + e.battlesWon, 0)
    : stats.battlesFought.reduce((a, b) => a + b, 0) / 2;
  const battlesWonBy = sideMembers.reduce((sum, p) => sum + (st(p.id)?.won ?? stats.battlesWon[p.id] ?? 0), 0);
  const winnerLabel = teamGame ? teamLabel(game.winnerTeam as number) : w.name;
  const chronicle = stats.chronicle.slice(-14);

  const playAgain = () => {
    const configs: PlayerConfig[] = game.players.map((p) => ({
      name: p.name,
      isAI: p.isAI,
      race: p.race,
      ai: p.isAI ? { personality: p.personality, difficulty: p.difficulty } : undefined,
    }));
    const ids = game.players.length === pieces.length ? pieces : game.players.map((p) => p.race);
    newGame(configs, ids);
  };

  return (
    <div className="modal-mask">
      <div className="panel modal wide gameover" role="dialog" aria-modal="true" aria-label={title.h}>
        <Corners />
        <div className="victory-banner">
          <span className="victory-ring">
            <RingIcon size={34} />
          </span>
          <h2>
            {game.winnerTeam !== undefined
              ? `${teamLabel(game.winnerTeam)} chiến thắng`
              : winType === "ring" && !reasonSub
                ? title.h
                : S.gameOver.victory(w.name)}
          </h2>
          {game.winnerTeam !== undefined && game.teams && (
            <div className="go-team-banner">
              {game.players.filter((p) => game.teams?.[p.id] === game.winnerTeam).map((p) => p.name).join(" · ")}
            </div>
          )}
          <div className="victory-sub">
            {teamGame && game.winReason === "timeUp" ? "Hết giờ: đội giàu nhất chiến thắng" : (reasonSub ?? (winType === "ring" ? `${w.name}: ${title.sub}` : title.sub))}
          </div>
        </div>

        <div className="go-summary" role="list">
          <div className="go-stat" role="listitem">
            <b>{game.turnNumber}</b>
            <span>vòng chơi</span>
          </div>
          <div className="go-stat" role="listitem">
            <b>{Math.round(totalBattles)}</b>
            <span>trận đánh</span>
          </div>
          <div className="go-stat" role="listitem">
            <b>{battlesWonBy}</b>
            <span>trận thắng của {winnerLabel}</span>
          </div>
          <div className="go-stat" role="listitem">
            <b>{sideMembers.reduce((sum, p) => sum + ownedTiles(game, p.id).length, 0)}</b>
            <span>vùng đất của {winnerLabel}</span>
          </div>
        </div>

        <RuneDivider />
        <div className="ranking-title">{S.gameOver.ranking}</div>
        <div className="go-table-wrap">
          <table className="go-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Người chơi</th>
                <th>Tài sản</th>
                <th>Đất</th>
                <th>Trận (thắng/thua)</th>
                <th>Chiếm</th>
                <th>Thuê (nhận/trả)</th>
                <th>Phép</th>
              </tr>
            </thead>
            <tbody>
              {ranking.map((p, i) => (
                <tr key={p.id} className={p.bankrupt ? "dead" : ""}>
                  <td>{i + 1}</td>
                  <td>
                    <span style={{ color: p.color }}>●</span> {p.name}
                    {game.teams?.[p.id] !== undefined && <TeamChip team={game.teams[p.id]} />}
                    {p.bankrupt && <em> {S.gameOver.bankrupt}</em>}
                  </td>
                  <td>{money(netWorth(game, p))}</td>
                  <td>{ownedTiles(game, p.id).length}</td>
                  {(() => {
                    const e = st(p.id);
                    if (e)
                      return (
                        <>
                          <td>
                            {e.won}/{e.lost}
                          </td>
                          <td>{e.tiles}</td>
                          <td>
                            {money(e.rentIn)}/{money(e.rentOut)}
                          </td>
                          <td>{e.spells}</td>
                        </>
                      );
                    return (
                      <>
                        <td>
                          {stats.battlesWon[p.id] ?? 0}/{(stats.battlesFought[p.id] ?? 0) - (stats.battlesWon[p.id] ?? 0)}
                        </td>
                        <td>-</td>
                        <td>-</td>
                        <td>-</td>
                      </>
                    );
                  })()}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {chronicle.length > 0 && (
          <>
            <div className="ranking-title">Biên niên sử</div>
            <ol className="go-chron">
              {chronicle.map((line, i) => (
                <li key={i}>{line}</li>
              ))}
            </ol>
          </>
        )}

        <div className="btn-row go-foot">
          <button onClick={leaveToMenu}>{S.gameOver.returnToMenu}</button>
          <button className="primary" onClick={playAgain}>
            Chơi lại
          </button>
        </div>
      </div>
    </div>
  );
}
