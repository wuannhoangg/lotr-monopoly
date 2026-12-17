// Chat và voice khi chơi mạng. Chỉ hiện trong phòng (sảnh hoặc ván online).
// Sảnh: khung chat và khung voice cạnh nhau ở cuối sảnh. Ván: một bảng góc dưới trái với hai thẻ "Trò chuyện" và
// "Voice"; thu gọn thì còn hai nút tròn (huy hiệu tin chưa đọc, số người trong voice, vòng sáng khi có người nói).
// Trạng thái mở/đóng và thẻ đang chọn: netDockStore.ts. Nội dung: ChatPanel.tsx, VoicePanel.tsx. Kiểu dáng: netPanel.css.
import { useEffect, useRef, useState } from "react";
import { useStore } from "../store";
import { useLobby, type ChatMessage } from "../net/lobbyStore";
import { useVoice } from "../net/voiceStore";
import { ChatBody, seatColor } from "./ChatPanel";
import { HeadphoneIcon, VoiceBody } from "./VoicePanel";
import { Icon } from "./icons";
import { useNetDock } from "./netDockStore";
import "./netPanel.css";

/** Bong bóng tin mới hiện trong bấy nhiêu ms (bảng đang thu gọn) */
const TOAST_MS = 4000;

export function NetDock({ variant }: { variant: "lobby" | "game" }) {
  const status = useLobby((s) => s.status);
  const role = useLobby((s) => s.role);
  const gameOver = useStore((s) => s.game?.phase === "gameover");
  const inRoom = role !== null && (status === "lobby" || status === "playing");
  if (!inRoom) return null;
  // Màn kết thúc ván là hộp thoại giữa màn hình: ẩn bảng nổi để nó không đè lên bảng xếp hạng/nút.
  if (variant === "game" && gameOver) return null;
  return variant === "lobby" ? <LobbyDock /> : <GameDock />;
}

/** Sảnh: hai khung cạnh nhau, chat bên trái và voice bên phải (xếp dọc trên màn hẹp) */
function LobbyDock() {
  return (
    <div className="net-lobby">
      <section className="chat-box chat-box-lobby chat-lobby" aria-label="Trò chuyện trong phòng">
        <header className="net-head">
          <span className="net-title">
            <Icon name="chat" size={14} /> Trò chuyện
          </span>
        </header>
        <ChatBody />
      </section>
      <section className="chat-box voice-box-lobby" aria-label="Voice chat">
        <header className="net-head">
          <span className="net-title">
            <HeadphoneIcon /> Voice
          </span>
        </header>
        <VoiceBody />
      </section>
    </div>
  );
}

/** Ván: bảng với hai thẻ, hoặc hai nút tròn khi thu gọn */
function GameDock() {
  const open = useNetDock((s) => s.open);
  const tab = useNetDock((s) => s.tab);
  const setOpen = useNetDock((s) => s.setOpen);
  const setTab = useNetDock((s) => s.setTab);
  const show = useNetDock((s) => s.show);
  const chat = useLobby((s) => s.chat);
  const unread = useLobby((s) => s.chatUnread);
  const mySeat = useLobby((s) => s.mySeat);
  const gameSeats = useLobby((s) => s.gameSeats);
  const inVoice = useVoice((s) => s.inVoice.length);
  const joined = useVoice((s) => s.joined);
  const talking = useVoice((s) => s.speakingSeats.length > 0);
  const [toast, setToast] = useState<ChatMessage | null>(null);
  const prevLast = useRef<ChatMessage | undefined>(undefined);
  const openRef = useRef(open);
  openRef.current = open;
  const last = chat[chat.length - 1];

  // Collapsed: a new line from someone else shows as a bubble. A history that arrives after a reload (many old
  // lines at once) does not; a single line into an empty list does.
  useEffect(() => {
    const before = prevLast.current;
    prevLast.current = last;
    const isNew = !!last && (before ? last.id > before.id || last.id === 0 : chat.length === 1);
    const show = !!last && !openRef.current && isNew && last.seat !== mySeat;
    if (!show) {
      setToast(null);
      return;
    }
    setToast(last);
    const t = window.setTimeout(() => setToast(null), TOAST_MS);
    return () => window.clearTimeout(t);
  }, [last, mySeat, chat.length]);

  // Lines count as read while the chat tab is on screen
  useEffect(() => {
    if (open && tab === "chat" && unread > 0) useLobby.getState().markChatRead();
  }, [open, tab, unread]);

  const pulse = talking ? <span className="net-pulse" aria-hidden="true" /> : null;

  return (
    <div className="chat-game net-dock">
      {open && (
        <section className="chat-box chat-box-game net-panel" aria-label="Trò chuyện và voice">
          <header className="net-tabs">
            <div className="net-tablist" role="tablist" aria-label="Chọn bảng">
              <button
                type="button"
                role="tab"
                id="net-tab-chat"
                aria-selected={tab === "chat"}
                aria-controls="net-panel-body"
                className={"net-tab" + (tab === "chat" ? " on" : "")}
                onClick={() => setTab("chat")}
              >
                <Icon name="chat" size={13} />
                <span>Trò chuyện</span>
                {unread > 0 && (
                  <span className="net-badge" aria-label={`${unread} tin chưa đọc`}>
                    {unread > 9 ? "9+" : unread}
                  </span>
                )}
              </button>
              <button
                type="button"
                role="tab"
                id="net-tab-voice"
                aria-selected={tab === "voice"}
                aria-controls="net-panel-body"
                className={"net-tab" + (tab === "voice" ? " on" : "")}
                onClick={() => setTab("voice")}
              >
                <HeadphoneIcon />
                <span>Voice</span>
                {inVoice > 0 && <span className="net-badge voice">{inVoice}</span>}
                {pulse}
              </button>
            </div>
            <button type="button" className="chat-x" onClick={() => setOpen(false)} aria-label="Thu gọn" title="Thu gọn">
              <Icon name="close" size={12} />
            </button>
          </header>
          <div className="net-body" id="net-panel-body" role="tabpanel" aria-labelledby={tab === "chat" ? "net-tab-chat" : "net-tab-voice"}>
            {tab === "chat" ? <ChatBody autoFocus onEscape={() => setOpen(false)} /> : <VoiceBody />}
          </div>
        </section>
      )}

      {!open && toast && (
        <div className="chat-toast" role="status">
          {toast.kind === "chat" && (
            <span className="chat-name" style={{ color: seatColor(toast.seat, gameSeats) }}>
              {toast.name}:{" "}
            </span>
          )}
          {toast.text}
        </div>
      )}

      {!open && (
        <div className="net-fabs">
          <button
            type="button"
            className="chat-fab"
            onClick={() => show("chat")}
            aria-label={unread > 0 ? `Mở trò chuyện, ${unread} tin chưa đọc` : "Mở trò chuyện"}
            title="Trò chuyện"
          >
            <Icon name="chat" size={20} />
            {unread > 0 && (
              <span className="chat-badge" aria-hidden="true">
                {unread > 9 ? "9+" : unread}
              </span>
            )}
          </button>
          <button
            type="button"
            className={"voice-fab" + (joined ? " on" : "") + (talking ? " speaking" : "")}
            onClick={() => show("voice")}
            aria-label={inVoice > 0 ? `Mở voice, ${inVoice} người trong voice` : "Mở voice"}
            title="Voice"
          >
            <HeadphoneIcon />
            {inVoice > 0 && (
              <span className="chat-badge voice" aria-hidden="true">
                {inVoice}
              </span>
            )}
          </button>
        </div>
      )}
    </div>
  );
}
