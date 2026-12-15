// Màn hình kết thúc ván: hai kiểu thắng (Nhẫn bị hủy, hoặc người cuối cùng còn lại), tổng kết,
// bảng xếp hạng theo tài sản, biên niên sử và nút "Chơi lại" / "Về menu".
import { useEffect } from "react";
import { useStore } from "../store";
import { netWorth, ownedTiles } from "../game/engine";
import type { PlayerConfig } from "../game/types";
import { money, S } from "./strings";
import { Corners, RingIcon, RuneDivider } from "./Ornaments";

const WIN_TITLE = {
  ring: { h: "Chiếc Nhẫn đã bị hủy", sub: "Bóng tối của Sauron tan biến khỏi Trung Địa" },
  last: { h: "Người cuối cùng đứng vững", sub: "Mọi đối thủ đã phá sản" },
} as const;

export function GameOverModal() {
  const game = useStore((s) => s.game);
  const stats = useStore((s) => s.stats);
  const pieces = useStore((s) => s.pieces);
  const newGame = useStore((s) => s.newGame);
  const leaveToMenu = useStore((s) => s.leaveToMenu);
  const open = !!game && game.phase === "gameover" && game.winner !== null;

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
  const ranking = [...game.players].sort(
    (a, b) => Number(a.bankrupt) - Number(b.bankrupt) || netWorth(game, b) - netWorth(game, a),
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
  const battlesWonBy = st(w.id)?.won ?? stats.battlesWon[w.id] ?? 0;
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
          <h2>{winType === "ring" ? title.h : S.gameOver.victory(w.name)}</h2>
          <div className="victory-sub">{winType === "ring" ? `${w.name}: ${title.sub}` : title.sub}</div>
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
            <span>trận thắng của {w.name}</span>
          </div>
          <div className="go-stat" role="listitem">
            <b>{ownedTiles(game, w.id).length}</b>
            <span>vùng đất của {w.name}</span>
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
