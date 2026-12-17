import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { useLobby } from "../net/lobbyStore";
import { useVoice } from "../net/voiceStore";
import { EMOTE_TEXT, EMOTES, sendEmote, useEmotes, type ActiveEmote, type EmoteId } from "../net/emotes";
import "./emotes.css";

export interface EmoteDockProps {
  /** Omit to use the current lobby seat. Pass null for a spectator. */
  mySeat?: number | null;
  /** Optional sender override for an embedding screen. */
  onSend?: (id: EmoteId) => boolean;
  className?: string;
}

/** Touch-friendly picker; it closes after a choice or an outside pointer press. */
export function EmoteDock({ mySeat, onSend, className = "" }: EmoteDockProps) {
  const lobbySeat = useLobby((state) => state.mySeat);
  const lobbyRole = useLobby((state) => state.role);
  // Local games have no lobby seat and use player 0. A network tab that has not been welcomed yet remains unable to send.
  const seat = mySeat === undefined ? (lobbyRole === null ? 0 : lobbySeat) : mySeat;
  const [open, setOpen] = useState(false);
  const send = (id: EmoteId) => {
    const ok = onSend ? onSend(id) : sendEmote(id, seat);
    if (ok) setOpen(false);
  };

  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);

  return (
    <div className={`emote-dock ${className}`.trim()} onPointerDown={(event) => event.stopPropagation()}>
      {open && (
        <div className="emote-picker" role="dialog" aria-label={EMOTE_TEXT.choose}>
          {EMOTES.map((emote) => (
            <button
              type="button"
              className="emote-choice"
              key={emote.id}
              onClick={() => send(emote.id)}
              disabled={seat === null && !onSend}
              aria-label={emote.label}
              title={emote.label}
            >
              <span aria-hidden="true">{emote.glyph}</span>
              <small>{emote.label}</small>
            </button>
          ))}
        </div>
      )}
      <button
        type="button"
        className="emote-toggle"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-label={EMOTE_TEXT.button}
        title={seat === null && !onSend ? EMOTE_TEXT.unavailable : EMOTE_TEXT.button}
      >
        😊
      </button>
    </div>
  );
}

export interface EmoteLayerProps {
  /** Player id -> seat mapping from the network lobby. */
  gameSeats?: number[];
  /** Selector for player cards; the default matches the existing HUD. */
  cardSelector?: string;
  className?: string;
}

function emotePosition(item: ActiveEmote, gameSeats: number[], cardSelector: string): CSSProperties {
  const playerId = gameSeats.indexOf(item.seat);
  const cards = typeof document === "undefined" ? [] : Array.from(document.querySelectorAll<HTMLElement>(cardSelector));
  const card = playerId >= 0 ? cards[playerId] : undefined;
  if (!card) return { left: "50%", top: "18%" };
  const rect = card.getBoundingClientRect();
  // Bên phải thẻ người chơi, ngang giữa thẻ (không đè lên tiêu đề hay bàn cờ quá nhiều)
  return { left: `${Math.round(rect.right + 30)}px`, top: `${Math.round(rect.top + rect.height / 2)}px` };
}

/** Pointer-transparent overlay, with an upper-centre fallback when a card is not found. */
export function EmoteLayer({ gameSeats = [], cardSelector = ".player-card", className = "" }: EmoteLayerProps) {
  const active = useEmotes((state) => state.active);
  const perPeer = useVoice((state) => state.perPeer);
  const [layoutTick, setLayoutTick] = useState(0);
  useEffect(() => {
    const update = () => setLayoutTick((value) => value + 1);
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, []);
  const positions = useMemo(
    () => new Map(active.filter((item) => !perPeer[item.seat]?.muted).map((item) => [item.key, emotePosition(item, gameSeats, cardSelector)])),
    [active, gameSeats, cardSelector, layoutTick, perPeer],
  );

  return (
    <div className={`emote-layer ${className}`.trim()} aria-live="polite">
      {active.filter((item) => positions.has(item.key)).map((item) => {
        const definition = EMOTES.find((emote) => emote.id === item.id);
        if (!definition) return null;
        return (
          <span className="emote-float" style={positions.get(item.key)} key={item.key} role="img" aria-label={definition.label}>
            {definition.glyph}
          </span>
        );
      })}
    </div>
  );
}
