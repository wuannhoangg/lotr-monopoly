// Sảnh chờ: mã phòng lớn, sáu thẻ ghế (2-6 người), khung "Bạn" (tên, chủng tộc, sẵn sàng), thanh chân (Bắt đầu).
// Chỉ chủ phòng đổi được ghế người khác (AI, tính cách, độ khó, đuổi). Dữ liệu và thao tác từ src/net/lobbyStore.
import { useEffect, useState } from "react";
import { MAX_PLAYERS } from "../../game/limits";
import { PERSONALITIES, DIFFICULTIES } from "../../game/aiWeights";
import type { AiDifficulty, PersonalityId } from "../../game/types";
import { Corners, RingIcon, RuneDivider } from "../Ornaments";
import { PIECE_INFO, S } from "../strings";
import { RacePicker } from "./RacePicker";
import { useMenu } from "./menuState";
import { useLobby, formatRoomCode, type LobbySeat } from "../../net/lobbyStore";
import { inviteLink } from "./menuConfig";
import { pressTick } from "./menuSfx";
import { NetDock } from "../NetDock";
import { useVoice } from "../../net/voiceStore";
import { isTypingTarget } from "../keyGuard";
import { RulesPanel } from "../RulesPanel";

const SEATS = MAX_PLAYERS;

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Không có quyền clipboard (http hoặc trình duyệt cũ): dùng ô chọn tạm
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  }
}

function SeatCard({
  index,
  seat,
  isMe,
  isHost,
  defaultDifficulty,
}: {
  index: number;
  seat: LobbySeat;
  isMe: boolean;
  isHost: boolean;
  defaultDifficulty: AiDifficulty;
}) {
  const L = useLobby.getState();
  const talking = useVoice((s) => s.speakingSeats.includes(index));
  const race = PIECE_INFO[seat.race] ?? PIECE_INFO[0];
  const kindLabel = isMe ? "Bạn" : seat.kind === "human" ? "Người chơi" : seat.kind === "ai" ? "AI" : "Đang chờ";
  const personality = PERSONALITIES.find((p) => p.id === seat.personality);
  const canEdit = isHost && index !== 0;
  const difficulty = seat.difficulty ?? defaultDifficulty;
  const setAi = (patch: { personality?: PersonalityId; difficulty?: AiDifficulty }) =>
    L.hostSetSeat(index, {
      kind: "ai",
      personality: patch.personality !== undefined ? patch.personality : seat.personality,
      difficulty: patch.difficulty !== undefined ? patch.difficulty : difficulty,
    });

  return (
    <article
      className={`seat seat-${seat.kind}` + (isMe ? " seat-me" : "") + (talking ? " voice-speaking" : "")}
      aria-label={`Ghế ${index + 1}: ${seat.kind === "open" ? "đang chờ" : seat.name}`}
    >
      <header className="seat-head">
        <span className="seat-no">Ghế {index + 1}</span>
        <span className="seat-head-right">
          <span className={`seat-kind kind-${isMe ? "me" : seat.kind}`}>
            {index === 0 && "★ "}
            {kindLabel}
          </span>
          {canEdit && seat.kind === "ai" && (
            <button type="button" className="small" onClick={() => L.hostSetSeat(index, { kind: "open" })}>
              Bỏ
            </button>
          )}
          {canEdit && seat.kind === "human" && (
            <button type="button" className="small danger" onClick={() => L.hostKick(index)} aria-label={`Đuổi ${seat.name}`}>
              Đuổi
            </button>
          )}
        </span>
      </header>

      {seat.kind === "open" ? (
        <div className="seat-empty">
          <span className="seat-empty-glyph" aria-hidden="true">
            ◌
          </span>
          <span>{isHost ? "Mở cho người chơi hoặc AI" : "Đang chờ người chơi…"}</span>
          {canEdit && (
            <button type="button" className="small" onClick={() => L.hostSetSeat(index, { kind: "ai", difficulty: defaultDifficulty })}>
              + Thêm AI
            </button>
          )}
        </div>
      ) : (
        <div className="seat-body">
          <span className="seat-race" aria-hidden="true">
            {race.icon}
          </span>
          <div className="seat-id">
            <span className="seat-name">{seat.name || (seat.kind === "ai" ? S.setup.defaultAiName(index) : "Người chơi")}</span>
            <span className="seat-sub">
              {race.name}
              {seat.kind === "ai" && personality ? ` · ${personality.emoji} ${personality.name}` : ""}
              {seat.kind === "ai" ? ` · ${DIFFICULTIES.find((d) => d.id === difficulty)?.name ?? ""}` : ""}
            </span>
          </div>
        </div>
      )}

      {seat.kind === "human" && (seat.ready || index === 0 || !seat.connected) && (
        <div className="seat-chips">
          {(seat.ready || index === 0) && <span className="chip ok">Sẵn sàng</span>}
          {!seat.connected && <span className="chip bad">Mất kết nối</span>}
        </div>
      )}

      {canEdit && seat.kind === "ai" && (
        <div className="seat-ai-controls">
          <select
            aria-label={`Tính cách AI ghế ${index + 1}`}
            title="Tính cách"
            value={seat.personality ?? ""}
            onChange={(e) => setAi({ personality: (e.target.value || undefined) as PersonalityId | undefined })}
          >
            <option value="">{S.setup.personalityAuto}</option>
            {PERSONALITIES.map((p) => (
              <option key={p.id} value={p.id}>
                {p.emoji} {p.name}
              </option>
            ))}
          </select>
          <div className="seg" role="radiogroup" aria-label={`Độ khó AI ghế ${index + 1}`}>
            {DIFFICULTIES.map((d) => (
              <button
                key={d.id}
                type="button"
                role="radio"
                aria-checked={difficulty === d.id}
                className={difficulty === d.id ? "on" : ""}
                title={d.desc}
                onClick={() => setAi({ difficulty: d.id })}
              >
                {d.name}
              </button>
            ))}
          </div>
        </div>
      )}
    </article>
  );
}

export function Lobby() {
  const L = useLobby();
  const go = useMenu((s) => s.go);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const isHost = L.role === "host";
  const me = L.mySeat !== null ? L.seats[L.mySeat] : undefined;
  const code = L.roomCode ?? "";
  const shownName = nameDraft ?? me?.name ?? "";

  // Esc: đóng hộp hỏi trước; nếu không có thì hỏi rời phòng
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTypingTarget(e)) return;
      if (e.key === "Escape") setConfirmLeave((c) => !c);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Thông báo tạm (hành động bị từ chối, người chơi rời, đã chép...)
  useEffect(() => {
    if (!L.notice) return;
    setToast(L.notice);
    useLobby.getState().dismissNotice();
  }, [L.notice]);
  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 2600);
    return () => window.clearTimeout(id);
  }, [toast]);

  // Tên: gửi lên sau khi ngừng gõ 350 ms (mỗi lần gõ là một tin nhắn mạng)
  useEffect(() => {
    if (nameDraft === null) return;
    const id = window.setTimeout(() => {
      const v = nameDraft.trim();
      if (v && v !== useLobby.getState().seats[useLobby.getState().mySeat ?? 0]?.name) {
        useLobby.getState().setMySeatInfo({ name: v });
      }
    }, 350);
    return () => window.clearTimeout(id);
  }, [nameDraft]);

  if (L.status === "creating") {
    return (
      <div className="screen-card panel oak">
        <div className="loading-row" role="status">
          <span className="spinner" aria-hidden="true" />
          Đang tạo phòng…
        </div>
      </div>
    );
  }

  if (L.status === "closed") {
    return (
      <div className="screen-card panel oak closed-card" role="alertdialog" aria-labelledby="closed-title">
        <Corners size={36} />
        <RingIcon size={34} />
        <h2 id="closed-title">Phòng đã đóng</h2>
        <RuneDivider />
        <p className="screen-lead">
          {L.error ?? "Chủ phòng đã rời, đóng tab, hoặc mất kết nối quá lâu. Ván này kết thúc tại đây."}
        </p>
        <div className="screen-actions">
          <button
            type="button"
            className="primary big"
            onClick={() => {
              useLobby.getState().clearError();
              go("menu");
            }}
          >
            Về menu
          </button>
        </div>
      </div>
    );
  }

  // The room screen needs all its seats. leaveRoom() empties them, and a screen still showing the room for a
  // moment must not draw seat cards from an empty list (MenuRoot moves to the menu on its own).
  if ((L.status !== "lobby" && L.status !== "playing") || L.seats.length < SEATS) return null;

  const seatsUsed = L.seats.filter((s) => s.kind !== "open").length;
  const waitingReady = L.seats.filter((s, i) => s.kind === "human" && i !== 0 && !s.ready).length;
  const canStart = isHost && seatsUsed >= 2 && waitingReady === 0;
  const startReason =
    seatsUsed < 2
      ? "Cần ít nhất 2 người chơi (kể cả AI)."
      : waitingReady > 0
        ? `Đang chờ ${waitingReady} người bấm Sẵn sàng.`
        : "";
  // Chỉ ghế có người hoặc AI mới giữ chủng tộc; ghế trống không khóa lựa chọn
  const takenByOthers = L.seats.filter((s, i) => i !== L.mySeat && s.kind !== "open").map((s) => s.race);

  const leave = () => {
    pressTick();
    setConfirmLeave(false);
    go("menu");
    void useLobby.getState().leaveRoom();
  };

  const copyCode = async () => {
    const ok = await copyText(code);
    setToast(ok ? "Đã chép mã phòng" : "Không chép được, hãy chọn mã thủ công");
  };
  const copyLink = async () => {
    const ok = await copyText(inviteLink(code));
    setToast(ok ? "Đã chép link mời" : "Không chép được link mời");
  };

  return (
    <section className="lobby panel oak" aria-labelledby="lobby-title">
      <Corners size={36} />
      <header className="lobby-top">
        <button type="button" className="small" onClick={() => setConfirmLeave(true)}>
          ← Rời phòng
        </button>
        <div className="lobby-code-block">
          <span className="lobby-code-label" id="lobby-title">
            Mã phòng
          </span>
          <span className="lobby-code" aria-label={`Mã phòng ${code}`}>
            {formatRoomCode(code)}
          </span>
        </div>
        <div className="lobby-copy">
          <button type="button" className="small" onClick={copyCode}>
            Sao chép mã
          </button>
          <button type="button" className="small" onClick={copyLink}>
            Sao chép link mời
          </button>
        </div>
      </header>

      {toast && (
        <p className="lobby-toast" role="status">
          {toast}
        </p>
      )}

      <div className="lobby-body">
        <div className="seat-grid" role="list" aria-label="Các ghế">
          {Array.from({ length: SEATS }, (_, i) => (
            <div role="listitem" key={i}>
              <SeatCard
                index={i}
                seat={L.seats[i]}
                isMe={L.mySeat === i}
                isHost={isHost}
                defaultDifficulty={L.settings.difficulty}
              />
            </div>
          ))}
        </div>

        <aside className="me-card">
          <h3 className="block-title">Bạn</h3>
          <label className="field">
            <span className="field-label">Tên</span>
            <input
              value={shownName}
              maxLength={18}
              onChange={(e) => setNameDraft(e.target.value)}
              onBlur={() => setNameDraft(null)}
              placeholder={S.setup.namePlaceholder}
            />
          </label>
          <div className="field">
            <span className="field-label">Chủng tộc</span>
            <RacePicker
              compact
              value={me?.race ?? 0}
              taken={takenByOthers}
              onPick={(race) => useLobby.getState().setMySeatInfo({ race })}
            />
          </div>
          {isHost && (
            <div className="field">
              <span className="field-label">Độ khó AI mặc định</span>
              <div className="seg" role="radiogroup" aria-label="Độ khó AI mặc định">
                {DIFFICULTIES.map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    role="radio"
                    aria-checked={L.settings.difficulty === d.id}
                    className={L.settings.difficulty === d.id ? "on" : ""}
                    title={d.desc}
                    onClick={() => useLobby.getState().hostSetDifficulty(d.id)}
                  >
                    {d.name}
                  </button>
                ))}
              </div>
            </div>
          )}
          {isHost ? (
            <p className="screen-lead small-print">Bạn là chủ phòng nên luôn sẵn sàng. Thêm AI hoặc chờ bạn bè vào.</p>
          ) : (
            <button
              type="button"
              className={"ready-btn" + (me?.ready ? " on" : "")}
              aria-pressed={!!me?.ready}
              onClick={() => useLobby.getState().setReady(!me?.ready)}
            >
              {me?.ready ? "✓ Đã sẵn sàng" : "Bấm để sẵn sàng"}
            </button>
          )}
        </aside>
      </div>

      <div className="lobby-rules">
        <RulesPanel
          rules={L.settings.rules}
          playerCount={seatsUsed}
          readOnly={!isHost}
          onChange={isHost ? (rules) => useLobby.getState().setRules(rules) : undefined}
        />
      </div>

      <footer className="lobby-foot">
        <div className="lobby-status">
          <span className={"conn-dot" + (L.ping !== undefined && L.ping > 400 ? " bad" : "")} aria-hidden="true" />
          <span>
            {seatsUsed}/{SEATS} ghế có người ·{" "}
            {isHost
              ? "Bạn là chủ phòng"
              : L.ping !== undefined
                ? `Độ trễ ${L.ping} ms · chờ chủ phòng bắt đầu`
                : "Chờ chủ phòng bắt đầu"}
          </span>
        </div>
        {isHost ? (
          <div className="start-wrap">
            {startReason && <span className="start-reason">{startReason}</span>}
            <button
              type="button"
              className="primary big"
              disabled={!canStart}
              onClick={() => {
                pressTick();
                useLobby.getState().hostStart();
              }}
            >
              Bắt đầu
            </button>
          </div>
        ) : (
          <span className="start-reason">Chủ phòng sẽ bấm Bắt đầu khi đủ người.</span>
        )}
      </footer>

      {confirmLeave && (
        <div className="confirm-layer" role="alertdialog" aria-modal="true" aria-label="Xác nhận rời phòng">
          <div className="confirm-card panel">
            <p>
              <b>Rời phòng?</b>{" "}
              {isHost ? "Phòng sẽ đóng với mọi người trong sảnh." : "Ghế của bạn sẽ được trả lại cho người khác."}
            </p>
            <div className="screen-actions">
              <button type="button" onClick={() => setConfirmLeave(false)} autoFocus>
                Ở lại
              </button>
              <button type="button" className="danger" onClick={leave}>
                Rời phòng
              </button>
            </div>
          </div>
        </div>
      )}
      <div className="lobby-dock">
        <NetDock variant="lobby" />
      </div>
    </section>
  );
}
