// Nội dung chat chữ của phòng mạng: danh sách tin, câu nhanh, ô nhập. Khung và nút (sảnh: khung nhúng; ván: thẻ trong
// bảng NetDock) do NetDock.tsx lo. Dữ liệu và gửi tin: src/net/lobbyStore (chat, chatUnread, sendChat, markChatRead).
// Kiểu dáng: chat.css.
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useLobby, type ChatMessage } from "../net/lobbyStore";
import { PLAYER_COLORS } from "../game/engine";
import "./chat.css";

/** Câu chat nhanh: gửi ngay như một tin thường */
const QUICK_LINES = ["Nhanh lên!", "Hay lắm!", "Cho mình mua với", "Xin chào", "GG"];
/** Giới hạn độ dài một tin (chủ phòng kiểm tra lại, protocol CHAT_MAX_CHARS) */
const MAX_CHARS = 300;
/** Thông báo riêng khi tin chưa gửi được (chưa vào xong phòng): nội dung ô nhập được giữ lại */
const NOT_READY_TEXT = "Chưa kết nối xong, thử lại sau giây lát.";
/** Bao lâu thì thông báo riêng tự ẩn (ms) */
const HINT_MS = 3000;

/** Màu tên người gửi, như màu người chơi trong HUD (PLAYER_COLORS theo mã người chơi trong ván, theo ghế trong sảnh) */
export function seatColor(seat: number | null, gameSeats: number[]): string {
  if (seat === null) return "#6b5530";
  const pid = gameSeats.indexOf(seat);
  return PLAYER_COLORS[(pid >= 0 ? pid : seat) % PLAYER_COLORS.length];
}

/** Giờ:phút của máy chủ phòng (ts là mili giây) */
function clock(ts: number): string {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

function ChatLine({ m, gameSeats }: { m: ChatMessage; gameSeats: number[] }) {
  if (m.kind === "system") {
    return (
      <div className="chat-line chat-sys">
        <span className="chat-time">{clock(m.ts)}</span>
        {m.text}
      </div>
    );
  }
  return (
    <div className="chat-line">
      <span className="chat-time">{clock(m.ts)}</span>
      <span className="chat-name" style={{ color: seatColor(m.seat, gameSeats) }}>
        {m.name}:
      </span>{" "}
      {m.text}
    </div>
  );
}

/**
 * The chat body. `autoFocus`: the cursor goes into the box when it appears (game panel). `onEscape`: Esc in the box
 * (the game panel closes). Keys typed here stop at the box, so the game hotkeys never see them.
 */
export function ChatBody({ autoFocus = false, onEscape }: { autoFocus?: boolean; onEscape?: () => void }) {
  const chat = useLobby((s) => s.chat);
  const unread = useLobby((s) => s.chatUnread);
  const gameSeats = useLobby((s) => s.gameSeats);
  const [draft, setDraft] = useState("");
  const [hint, setHint] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // The newest line stays in view
  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [chat]);

  // Lines count as read while the chat is on screen (this body is on screen)
  useEffect(() => {
    if (unread > 0) useLobby.getState().markChatRead();
  }, [unread]);

  useEffect(() => {
    if (autoFocus) inputRef.current?.focus();
  }, [autoFocus]);

  // The private notice goes away by itself
  useEffect(() => {
    if (!hint) return;
    const t = window.setTimeout(() => setHint(null), HINT_MS);
    return () => window.clearTimeout(t);
  }, [hint]);

  /** Sends a line. False (and the notice) when the host has not welcomed this tab yet: the caller keeps the text. */
  const sendLine = (text: string): boolean => {
    if (useLobby.getState().sendChat(text)) return true;
    setHint(NOT_READY_TEXT);
    return false;
  };
  const submit = () => {
    const text = draft.trim();
    if (!text) return;
    if (sendLine(text)) setDraft("");
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    // Keys typed here belong to the chat: the game hotkeys (F, H, M, C, Esc, tutorial arrows) must not see them
    e.stopPropagation();
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Enter") {
      e.preventDefault();
      submit();
    } else if (e.key === "Escape") {
      e.preventDefault();
      inputRef.current?.blur();
      onEscape?.();
    }
  };

  return (
    <>
      <div className="chat-list" role="log" aria-live="polite" aria-label="Tin nhắn trong phòng" ref={listRef}>
        {chat.length === 0 ? (
          <p className="chat-empty">Chưa có tin nhắn.</p>
        ) : (
          chat.map((m, i) => <ChatLine key={`${m.id}-${i}`} m={m} gameSeats={gameSeats} />)
        )}
      </div>
      <div className="chat-quick" role="group" aria-label="Câu chat nhanh">
        {QUICK_LINES.map((q) => (
          <button type="button" key={q} onClick={() => sendLine(q)}>
            {q}
          </button>
        ))}
      </div>
      {hint && (
        <p className="chat-hint" role="status">
          {hint}
        </p>
      )}
      <div className="chat-form">
        <input
          ref={inputRef}
          type="text"
          value={draft}
          maxLength={MAX_CHARS}
          placeholder="Nhập tin nhắn…"
          aria-label="Nội dung tin nhắn"
          autoComplete="off"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={onKeyDown}
        />
        <button type="button" className="chat-send" onClick={submit} disabled={!draft.trim()} aria-label="Gửi tin nhắn">
          Gửi
        </button>
      </div>
    </>
  );
}
