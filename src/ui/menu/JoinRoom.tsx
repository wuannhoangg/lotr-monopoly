// Màn "Tham gia phòng": năm ô nhập mã (tự viết hoa, tự nhảy ô, dán được, chặn ký tự dễ nhầm),
// tự gửi khi đủ 5 ký tự hợp lệ, điền sẵn khi mở từ link mời (?join=CODE / #join=CODE).
import { useEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent } from "react";
import { Corners, RingIcon, RuneDivider } from "../Ornaments";
import { S } from "../strings";
import { useMenu } from "./menuState";
import { useLobby, forbiddenRoomCodeChars, isValidRoomCode, normalizeRoomCode } from "../../net/lobbyStore";
import { NET_TEXT } from "../../net/text";
import { ROOM_CODE_LENGTH, isRoomChar } from "./roomCode";
import { pressTick } from "./menuSfx";
import { isInAppBrowser } from "./menuConfig";

function forbiddenHint(chars: string[]): string {
  const list = [...new Set(chars)].join(", ");
  return `Mã phòng không dùng ký tự ${list} (dễ nhầm với số hoặc chữ khác). Thử ký tự khác.`;
}

export function JoinRoom() {
  const status = useLobby((s) => s.status);
  const lobbyError = useLobby((s) => s.error);
  const go = useMenu((s) => s.go);
  const prefill = useMenu((s) => s.joinPrefill);
  const [name, setName] = useState<string>(S.setup.defaultHumanName);
  const [chars, setChars] = useState<string[]>(() => Array(ROOM_CODE_LENGTH).fill(""));
  /** Thông báo cục bộ (sai ký tự, dán lỗi) hoặc lỗi từ sảnh */
  const [local, setLocal] = useState<{ text: string; error: boolean } | null>(null);
  const [shake, setShake] = useState(false);
  const boxes = useRef<(HTMLInputElement | null)[]>([]);
  const busy = status === "joining";
  const code = chars.join("");
  const lobbyMsg = status === "error" && lobbyError ? lobbyError : null;
  const msg = lobbyMsg ? { text: lobbyMsg, error: true } : local;

  const shakeNow = () => {
    setShake(false);
    window.requestAnimationFrame(() => setShake(true));
  };

  const fail = (text: string) => {
    setLocal({ text, error: true });
    shakeNow();
  };

  const submit = (value: string) => {
    if (!isValidRoomCode(value)) return;
    setLocal(null);
    pressTick();
    void useLobby.getState().joinRoom(value, name.trim() || S.setup.defaultHumanName);
  };

  // Mở lại màn này lúc có lỗi cũ: xóa lỗi để không hiện lại
  useEffect(() => {
    if (useLobby.getState().status === "error") useLobby.getState().clearError();
  }, []);

  // Link mời: điền sẵn một lần (cũng khi link được mở lúc đang ở màn này).
  // Trình duyệt trong ứng dụng (Messenger/FB/IG/Zalo/Line) KHÔNG tự gửi: tránh chiếm ghế ảo trước khi
  // người chơi kịp mở sang Safari/Chrome. Ở đó chỉ cần bấm "Vào sảnh" một lần là vào ngay.
  useEffect(() => {
    if (!prefill) return;
    useMenu.setState({ joinPrefill: null });
    const v = normalizeRoomCode(prefill);
    if (v.length === ROOM_CODE_LENGTH) {
      setChars(v.split(""));
      if (!isValidRoomCode(v)) {
        fail(forbiddenHint(forbiddenRoomCodeChars(v)));
      } else if (isInAppBrowser()) {
        setLocal({
          text: "Đang mở trong trình duyệt ứng dụng. Bấm 'Vào sảnh' bên dưới để vào ngay, hoặc chọn mở bằng Safari/Chrome.",
          error: false,
        });
      } else {
        submit(v);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefill]);

  // Lỗi từ sảnh: rung ô và đưa con trỏ về ô đầu để sửa mã
  useEffect(() => {
    if (lobbyMsg) {
      shakeNow();
      boxes.current[0]?.focus();
    }
  }, [lobbyMsg, status]);

  const focusBox = (i: number) => boxes.current[Math.max(0, Math.min(ROOM_CODE_LENGTH - 1, i))]?.focus();

  /** Đặt một ký tự vào ô i. */
  const typeChar = (i: number, raw: string) => {
    const c = raw.toUpperCase();
    if (!isRoomChar(c)) {
      if (forbiddenRoomCodeChars(c).length) fail(forbiddenHint([c]));
      return;
    }
    const next = chars.slice();
    next[i] = c;
    setChars(next);
    if (local?.error) setLocal(null);
    if (i < ROOM_CODE_LENGTH - 1) focusBox(i + 1);
    else if (isValidRoomCode(next.join(""))) submit(next.join(""));
  };

  const onKeyDown = (i: number, e: KeyboardEvent<HTMLInputElement>) => {
    if (busy) {
      e.preventDefault();
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key.length === 1) {
      e.preventDefault();
      typeChar(i, e.key);
    } else if (e.key === "Backspace") {
      e.preventDefault();
      const next = chars.slice();
      if (next[i]) {
        next[i] = "";
        setChars(next);
      } else if (i > 0) {
        next[i - 1] = "";
        setChars(next);
        focusBox(i - 1);
      }
    } else if (e.key === "ArrowLeft") {
      focusBox(i - 1);
    } else if (e.key === "ArrowRight") {
      focusBox(i + 1);
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (isValidRoomCode(code)) submit(code);
      else fail("Mã phòng cần đủ 5 ký tự.");
    }
  };

  const applyPaste = (text: string) => {
    const v = normalizeRoomCode(text);
    if (!v) return;
    const bad = forbiddenRoomCodeChars(v);
    if (bad.length) {
      fail(forbiddenHint(bad));
      return;
    }
    const kept = [...v].slice(0, ROOM_CODE_LENGTH);
    const next = Array<string>(ROOM_CODE_LENGTH).fill("");
    kept.forEach((c, k) => (next[k] = c));
    setChars(next);
    if (kept.length === ROOM_CODE_LENGTH) {
      focusBox(ROOM_CODE_LENGTH - 1);
      submit(kept.join(""));
    } else {
      focusBox(kept.length);
    }
  };

  const onPaste = (e: ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    applyPaste(e.clipboardData.getData("text"));
  };

  const pasteButton = async () => {
    try {
      applyPaste(await navigator.clipboard.readText());
    } catch {
      setLocal({ text: "Không đọc được bộ nhớ tạm. Hãy nhấn Ctrl+V trong ô mã.", error: true });
    }
  };

  const clearAll = () => {
    setChars(Array(ROOM_CODE_LENGTH).fill(""));
    setLocal(null);
    useLobby.getState().clearError();
    focusBox(0);
  };

  return (
    <div className="screen-card panel oak join-card" aria-labelledby="join-title">
      <Corners size={36} />
      <header className="screen-head">
        <h2 id="join-title">
          <RingIcon size={20} /> Tham gia phòng
        </h2>
        <RuneDivider />
        <p className="screen-lead">Nhập mã 5 ký tự do chủ phòng gửi. Đủ mã là vào sảnh ngay.</p>
      </header>

      <label className="field">
        <span className="field-label">Tên của bạn</span>
        <input
          value={name}
          maxLength={18}
          onChange={(e) => setName(e.target.value)}
          placeholder={S.setup.namePlaceholder}
          disabled={busy}
        />
      </label>

      <div className="field">
        <span className="field-label" id="code-label">
          Mã phòng
        </span>
        <div
          className={"code-boxes" + (shake ? " shake" : "")}
          role="group"
          aria-labelledby="code-label"
          onAnimationEnd={() => setShake(false)}
        >
          {chars.map((c, i) => (
            <input
              key={i}
              ref={(el) => {
                boxes.current[i] = el;
              }}
              className={"code-box" + (c ? " filled" : "")}
              value={c}
              inputMode="text"
              autoCapitalize="characters"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              aria-label={`Ký tự ${i + 1} trong ${ROOM_CODE_LENGTH}`}
              aria-invalid={msg?.error ? true : undefined}
              disabled={busy}
              autoFocus={i === 0}
              onKeyDown={(e) => onKeyDown(i, e)}
              onPaste={onPaste}
              onChange={(e) => {
                // Bàn phím điện thoại đôi khi không gửi keydown: lấy ký tự vừa gõ từ ô
                const raw = e.target.value.slice(-1);
                if (raw) typeChar(i, raw);
              }}
              onFocus={(e) => e.currentTarget.select()}
            />
          ))}
        </div>
        <p className={"code-msg" + (msg?.error ? " error" : "")} role={msg?.error ? "alert" : "status"}>
          {msg?.text ?? ""}
        </p>
      </div>

      {busy && (
        <div className="loading-row" role="status">
          <span className="spinner" aria-hidden="true" />
          <span>{NET_TEXT.joinProgress}</span>
          <button type="button" onClick={() => useLobby.getState().cancelJoin()}>
            Hủy
          </button>
        </div>
      )}

      <div className="screen-actions">
        <button type="button" onClick={() => go("menu")} disabled={busy}>
          Quay lại
        </button>
        <button type="button" onClick={pasteButton} disabled={busy}>
          Dán mã
        </button>
        <button type="button" onClick={clearAll} disabled={busy || !code}>
          Xóa
        </button>
        <button type="button" className="primary" disabled={busy || !isValidRoomCode(code)} onClick={() => submit(code)}>
          {lobbyMsg ? "Thử lại" : "Vào sảnh"}
        </button>
      </div>
    </div>
  );
}
