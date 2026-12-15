// Nội dung thẻ Voice của phòng mạng: nút vào/rời voice, micro, điếc, nói bằng V, và một dòng cho mỗi người chơi
// (tên màu, đèn sáng khi đang nói, âm lượng và tắt tiếng riêng). Người chưa vào voice hiện mờ, "chưa vào voice".
// Dùng trong thẻ Voice của bảng ván (NetDock.tsx) và trong khung voice của sảnh. Logic: src/net/voice.ts, trạng thái:
// src/net/voiceStore.ts. Kiểu dáng: netPanel.css. Các class voice-cluster, voice-btn, voice-note, voice-msg giữ cho kiểm thử.
import { useLobby, currentTransportRoom } from "../net/lobbyStore";
import { useVoice } from "../net/voiceStore";
import {
  VOICE_TEXT,
  clearVoiceNotice,
  dismissVoiceNote,
  joinVoice,
  leaveVoice,
  setDeafened,
  setPeerMuted,
  setPeerVolume,
  setPushToTalk,
  toggleMic,
} from "../net/voice";
import { PLAYER_COLORS } from "../game/engine";

const TRYSTERO_TEXT = "Voice chat chỉ chạy trên kết nối mặc định. Bỏ tham số ?net=trystero để dùng voice.";

export function HeadphoneIcon({ off = false }: { off?: boolean }) {
  return (
    <svg className="vp-ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M4 14v-2a8 8 0 0 1 16 0v2" />
      <rect x="3" y="14" width="4" height="6" rx="1.5" />
      <rect x="17" y="14" width="4" height="6" rx="1.5" />
      {off && <path d="M3 3l18 18" />}
    </svg>
  );
}

function SpeakerIcon({ off = false }: { off?: boolean }) {
  return (
    <svg className="vp-ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M4 9h4l5-4v14l-5-4H4z" />
      {off ? <path d="M16 9l5 6M21 9l-5 6" /> : <path d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" />}
    </svg>
  );
}

export function VoiceBody() {
  const status = useLobby((s) => s.status);
  const role = useLobby((s) => s.role);
  const seats = useLobby((s) => s.seats);
  const gameSeats = useLobby((s) => s.gameSeats);
  const mySeat = useLobby((s) => s.mySeat);
  const v = useVoice();
  const inRoom = role !== null && (status === "lobby" || status === "playing");
  if (!inRoom) return null;

  const room = currentTransportRoom();
  // The room exists but has no PeerJS peer: the Trystero fallback. No calls are possible there.
  const trystero = !!room && room.peer === undefined;
  // Not Trystero: the engine reports a missing peer or room itself (VOICE_TEXT), so the buttons stay usable
  const ready = !trystero;
  const joinLabel = v.joined ? "Rời voice" : v.joining ? "Đang vào…" : "Vào voice";
  const micLabel = !v.joined ? "Micro" : v.micOn ? "Tắt micro" : "Bật micro";
  const micText = !v.joined ? "Mic" : !v.micOn ? "Mic tắt" : v.pushToTalk ? "Giữ V" : "Mic bật";
  const humans = seats.map((s, i) => ({ s, i })).filter(({ s }) => s.kind === "human");
  const othersIn = v.inVoice.filter((i) => i !== mySeat);

  // Consent first: the one-time note is shown until acknowledged, and its buttons are the way in
  const join = (listenOnly: boolean) => {
    dismissVoiceNote();
    void joinVoice({ listenOnly });
  };
  const onJoinLeave = () => {
    if (v.joined) leaveVoice({ forget: true });
    else if (v.noteSeen) void joinVoice();
  };

  return (
    <div className="vp-body voice-dock">
      {trystero && (
        <p className="voice-msg error" role="status">
          {TRYSTERO_TEXT}
        </p>
      )}

      {!trystero && !v.noteSeen && !v.joined && (
        <div className="voice-note" role="note">
          <p>{VOICE_TEXT.note}</p>
          <div className="vp-actions">
            <button type="button" className="vp-btn primary" onClick={() => join(false)} disabled={!ready || v.joining}>
              Đã hiểu, vào voice
            </button>
            <button type="button" className="vp-btn" onClick={() => join(true)} disabled={!ready || v.joining}>
              Chỉ nghe
            </button>
          </div>
        </div>
      )}

      {(v.error || v.notice) && (
        <div className={"voice-msg" + (v.error ? " error" : "")} role="status">
          <span>{v.error ?? v.notice}</span>
          {v.error && !v.joined && (
            <button type="button" className="vp-btn" onClick={() => join(true)} disabled={!ready}>
              Vào chỉ nghe
            </button>
          )}
          <button type="button" className="voice-x" onClick={clearVoiceNotice} aria-label="Đóng thông báo">
            ×
          </button>
        </div>
      )}

      <div className="vp-controls voice-cluster" role="group" aria-label="Điều khiển voice">
        {/* until the note is answered its buttons are the way in (the join button would do nothing) */}
        {(v.noteSeen || v.joined || trystero) && (
          <button
            type="button"
            className={"vp-btn voice-btn vp-join" + (v.joined ? " on" : "")}
            aria-pressed={v.joined}
            aria-label={joinLabel}
            title={trystero ? TRYSTERO_TEXT : joinLabel}
            disabled={!ready || v.joining}
            onClick={onJoinLeave}
          >
            <HeadphoneIcon off={false} />
            {joinLabel}
          </button>
        )}
        {v.joined && (
          <button
            type="button"
            className={"vp-btn voice-btn voice-mic" + (v.micOn ? " on" : "") + (v.micSpeaking ? " speaking" : "")}
            aria-pressed={v.micOn}
            aria-label={micLabel}
            title={v.pushToTalk ? "Micro mở khi giữ phím V" : micLabel}
            disabled={v.joining}
            onClick={() => void toggleMic()}
          >
            {micText}
          </button>
        )}
        {v.joined && (
          <button
            type="button"
            className={"vp-btn voice-btn voice-deaf" + (v.deafened ? " on" : "")}
            aria-pressed={v.deafened}
            aria-label={v.deafened ? "Bật lại tiếng mọi người" : "Tắt tiếng mọi người"}
            title={v.deafened ? "Bật lại tiếng mọi người" : "Tắt tiếng mọi người"}
            onClick={() => setDeafened(!v.deafened)}
          >
            Điếc
          </button>
        )}
        {v.joined && (
          <button
            type="button"
            className={"vp-btn voice-btn" + (v.pushToTalk ? " on" : "")}
            aria-pressed={v.pushToTalk}
            title="Giữ phím V để nói (micro đóng khi thả)"
            onClick={() => setPushToTalk(!v.pushToTalk)}
          >
            Nói bằng phím V: {v.pushToTalk ? "bật" : "tắt"}
          </button>
        )}
        {!v.joined && v.noteSeen && !trystero && (
          <button type="button" className="vp-btn voice-btn" onClick={() => join(true)} disabled={!ready || v.joining} title="Nghe mọi người, không dùng micro">
            Chỉ nghe
          </button>
        )}
      </div>

      <ul className="vp-list" aria-label="Người chơi">
        {humans.map(({ s, i }) => {
          const me = i === mySeat;
          const inV = me ? v.joined : v.inVoice.includes(i);
          const talking = me ? v.micSpeaking : v.speakingSeats.includes(i);
          const pv = v.perPeer[i];
          const name = s.name || `Ghế ${i + 1}`;
          const pid = gameSeats.indexOf(i);
          const color = PLAYER_COLORS[(pid >= 0 ? pid : i) % PLAYER_COLORS.length];
          return (
            <li key={i} className={"vp-row" + (inV ? "" : " off") + (talking ? " talking" : "")}>
              <span className={"vp-dot" + (inV ? " in" : "") + (talking ? " talking" : "")} aria-hidden="true" />
              <span className="vp-name" style={{ color }} title={name}>
                {name}
                {me ? " (bạn)" : ""}
              </span>
              {me ? (
                <span className="vp-state">{!v.joined ? "chưa vào voice" : v.micOn ? "mic bật" : "mic tắt"}</span>
              ) : inV ? (
                <>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={Math.round((pv?.volume ?? 1) * 100)}
                    aria-label={`Âm lượng ${name}`}
                    onChange={(e) => setPeerVolume(i, Number(e.target.value) / 100)}
                    disabled={pv?.muted}
                  />
                  <button
                    type="button"
                    className={"vp-mute" + (pv?.muted ? " on" : "")}
                    aria-pressed={!!pv?.muted}
                    aria-label={pv?.muted ? `Bật tiếng ${name}` : `Tắt tiếng ${name}`}
                    title={pv?.muted ? `Bật tiếng ${name}` : `Tắt tiếng ${name}`}
                    onClick={() => setPeerMuted(i, !pv?.muted)}
                  >
                    <SpeakerIcon off={!!pv?.muted} />
                  </button>
                </>
              ) : (
                <span className="vp-state">chưa vào voice</span>
              )}
            </li>
          );
        })}
      </ul>
      {v.joined && othersIn.length === 0 && <p className="vp-empty">Chưa có ai khác trong voice.</p>}
    </div>
  );
}
