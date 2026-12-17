import { useEffect, useState } from "react";
import { clearHistory, loadHistory, summarize, type GameRecord } from "../game/history";
import { money, PIECE_INFO } from "./strings";
import { Corners, RuneDivider } from "./Ornaments";
import "./history.css";

const REASON_LABELS: Record<string, string> = {
  bankrupt: "Đối thủ phá sản",
  side: "Trọn một cạnh",
  groups: "Đủ 3 nhóm màu",
  stations: "Đủ 4 bến",
  timeUp: "Hết giờ: giàu nhất",
  ring: "Huỷ Chiếc Nhẫn",
  team: "Thắng đội",
};

function reasonLabel(reason: string): string {
  return REASON_LABELS[reason] ?? reason;
}

function formatDate(timestamp: number): string {
  return new Date(timestamp).toLocaleString("vi-VN");
}

export function HistoryModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [history, setHistory] = useState<GameRecord[]>([]);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (open) {
      setHistory(loadHistory());
      setExpandedId(null);
      setConfirmDelete(false);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;
  const stats = summarize(history);

  const deleteHistory = () => {
    clearHistory();
    setHistory([]);
    setExpandedId(null);
    setConfirmDelete(false);
  };

  return (
    <div className="modal-mask history-mask" onClick={onClose}>
      <div
        className="panel modal wide history-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Lịch sử ván"
        onClick={(event) => event.stopPropagation()}
      >
        <Corners />
        <div className="history-title-row">
          <h3>📜 Lịch sử ván</h3>
          <button className="history-close" type="button" aria-label="Đóng" onClick={onClose}>
            ✕
          </button>
        </div>

        <div className="history-stats" aria-label="Thống kê lịch sử">
          <div className="history-stat-item"><strong>{stats.totalGames}</strong><span>Tổng ván</span></div>
          <div className="history-stat-item"><strong>{stats.wins}</strong><span>Số thắng</span></div>
          <div className="history-stat-item"><strong>{(stats.winRate * 100).toFixed(1)}%</strong><span>Tỉ lệ thắng</span></div>
          <div className="history-stat-item"><strong>{stats.bestNetWorth ? money(stats.bestNetWorth) : "–"}</strong><span>Tài sản cao nhất</span></div>
        </div>
        <p className="history-streak">Chuỗi thắng hiện tại: <b>{stats.currentStreak}</b></p>
        <RuneDivider />

        {history.length === 0 ? (
          <p className="history-empty">Chưa có ván nào được lưu. Hãy bắt đầu một chuyến phiêu lưu mới!</p>
        ) : (
          <div className="history-list">
            {history.map((record) => {
              const expanded = expandedId === record.id;
              return (
                <div className="history-entry" key={record.id}>
                  <button
                    type="button"
                    className="history-card"
                    aria-expanded={expanded}
                    onClick={() => setExpandedId(expanded ? null : record.id)}
                  >
                    <span className="history-card-top">
                      <time dateTime={new Date(record.endedAt).toISOString()}>{formatDate(record.endedAt)}</time>
                      <span className={`history-result ${record.iWon ? "is-win" : "is-loss"}`}>
                        {record.iWon ? "Thắng" : "Thua"}
                      </span>
                    </span>
                    <span className="history-card-main"><b>{record.winnerName}</b> · {reasonLabel(record.winReason)}</span>
                    <span className="history-card-meta">
                      {record.durationTurns} lượt · {record.players.length} người · {record.mode === "solo" ? "Chơi một mình" : "Trực tuyến"}{record.rulesPreset === "quick" ? " · Chơi nhanh" : record.rulesPreset === "custom" ? " · Luật tuỳ chỉnh" : ""}
                    </span>
                  </button>
                  {expanded && (
                    <div className="history-ranking">
                      <h4>Bảng xếp hạng</h4>
                      <div className="history-table-wrap">
                        <table>
                          <thead><tr><th>Hạng</th><th>Người chơi</th><th>Tài sản</th><th>Trạng thái</th></tr></thead>
                          <tbody>
                            {record.players.map((player) => (
                              <tr key={`${record.id}-${player.name}-${player.rank}`}>
                                <td>{player.rank}</td>
                                <td><span className="history-race" aria-hidden="true">{PIECE_INFO[player.race]?.icon ?? "●"}</span> {player.name}{player.isMe ? " (Bạn)" : ""}</td>
                                <td>{money(player.netWorth)}</td>
                                <td>{player.bankrupt ? "Phá sản" : player.rank === 1 ? "Vô địch" : ""}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <RuneDivider />
        <div className="btn-row history-foot">
          {confirmDelete ? (
            <>
              <span className="history-confirm-text">Xoá toàn bộ lịch sử?</span>
              <button type="button" className="danger" onClick={deleteHistory}>Xác nhận xoá</button>
              <button type="button" onClick={() => setConfirmDelete(false)}>Huỷ</button>
            </>
          ) : (
            <button type="button" onClick={() => setConfirmDelete(true)} disabled={history.length === 0}>Xoá lịch sử</button>
          )}
          <button type="button" className="primary" onClick={onClose}>Đóng</button>
        </div>
      </div>
    </div>
  );
}
