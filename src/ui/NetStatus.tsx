// Trạng thái kết nối khi đổi ứng dụng (DESIGN-MULTIPLAYER.md 10e). Khách: chip "Chủ phòng tạm rời đi" có đếm ngược
// (ván chờ, không ai thay chủ phòng); hết thời gian báo thì banner "Mất kết nối" với Thử lại và Rời phòng (ghế vẫn giữ).
// Chủ phòng: chip khi kết nối tín hiệu rớt, và chip cho khách đang rời đi. Chữ: src/net/text.ts. Kiểu: NetStatus.css.
import { useEffect, useState } from "react";
import { useLobby } from "../net/lobbyStore";
import { NET_TEXT } from "../net/text";
import "./NetStatus.css";

/** Current time, refreshed while a countdown is on screen (only then). */
function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [active]);
  return now;
}

export function NetStatus() {
  const role = useLobby((s) => s.role);
  const status = useLobby((s) => s.status);
  const link = useLobby((s) => s.link);
  const awaySeats = useLobby((s) => s.awaySeats);
  const seats = useLobby((s) => s.seats);
  const inRoom = role !== null && (status === "lobby" || status === "playing");
  const counting = inRoom && role === "client" && link.phase === "away" && link.until !== null;
  const now = useNow(counting);
  if (!inRoom) return null;

  if (role === "client") {
    if (link.phase === "lost") {
      return (
        <div className="net-status-wrap">
          <div className="net-status net-status-banner" role="alert">
            <span className="net-status-text">{NET_TEXT.linkLost}</span>
            <button type="button" className="net-status-btn" onClick={() => useLobby.getState().retryLink()}>
              {NET_TEXT.linkRetry}
            </button>
            <button type="button" className="net-status-btn net-status-btn-quiet" onClick={() => void useLobby.getState().leaveRoom()}>
              {NET_TEXT.linkLeave}
            </button>
          </div>
        </div>
      );
    }
    if (link.phase === "away" && link.until !== null) {
      const sec = Math.max(0, Math.ceil((link.until - now) / 1000));
      return (
        <div className="net-status-wrap">
          <div className="net-status net-status-chip" role="status">
            {NET_TEXT.hostAwayChip(sec)}
          </div>
        </div>
      );
    }
    if (link.phase === "back") {
      return (
        <div className="net-status-wrap">
          <div className="net-status net-status-chip net-status-ok" role="status">
            {NET_TEXT.linkBack}
          </div>
        </div>
      );
    }
    return null;
  }

  // host: its own signalling link, and the guests that said they are away
  const chips: { key: string; text: string; ok?: boolean }[] = [];
  if (link.phase === "reconnecting") chips.push({ key: "broker", text: NET_TEXT.brokerDown });
  if (link.phase === "back") chips.push({ key: "broker", text: NET_TEXT.brokerBack, ok: true });
  for (const a of awaySeats) {
    const name = seats[a.seat]?.name ?? "";
    chips.push({ key: `away-${a.seat}`, text: a.phase === "away" ? NET_TEXT.guestAway(name) : NET_TEXT.guestLost(name) });
  }
  if (chips.length === 0) return null;
  return (
    <div className="net-status-wrap">
      {chips.map((c) => (
        <div key={c.key} className={"net-status net-status-chip" + (c.ok ? " net-status-ok" : "")} role="status">
          {c.text}
        </div>
      ))}
    </div>
  );
}
