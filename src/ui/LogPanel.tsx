// Biên niên sử: nhật ký sự kiện (tự cuộn tới dòng mới nhất). Dòng chiến tranh, lời dẫn chuyện, ân huệ/lời nguyền
// và sự kiện thế giới được tô màu riêng. Phân loại dựa trên tiền tố/từ khóa engine đã ghi (xem buffs.ts, director.ts).
// Trên laptop/desktop: kéo cạnh trái (rộng), cạnh dưới (cao) hoặc góc để đổi kích thước (xem chronicleSize.ts).
import {
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  useEffect,
  useRef,
} from "react";
import { useStore } from "../store";
import { BUFF_META } from "../game/buffs";
import { S } from "./strings";
import { Icon } from "./icons";
import { isSmallScreen, useIsSmallScreen, useUiFlag, useUiNumber } from "./uiPrefs";
import {
  CHRONICLE_MIN_H,
  CHRONICLE_MIN_W,
  chronicleBounds,
  clampChronicle,
  commitChronicle,
  commitPreview,
  getSavedChronicle,
  previewChronicle,
  useChronicleRailStyle,
  useChronicleSize,
  useViewportKey,
} from "./chronicleSize";

/** Cỡ chữ biên niên sử (px): mặc định dễ đọc, A−/A+ trong khoảng này */
const LOG_SIZE_DEFAULT = 15;
const LOG_SIZE_MIN = 12;
const LOG_SIZE_MAX = 20;
/** Bước đổi kích thước bằng phím mũi tên (px) */
const KEY_STEP = 16;

type LogKind =
  | "battle"
  | "ring"
  | "magic"
  | "hero"
  | "narrate"
  | "aid"
  | "buffGood"
  | "buffBad"
  | "world"
  | "";

/** Nhãn các hiệu ứng lời nguyền (tag curse) để tô đỏ dòng ghi nhận hiệu ứng */
const CURSE_LABELS = Object.values(BUFF_META)
  .filter((m) => m.tag === "curse")
  .map((m) => m.label);
const CURSE_RE = new RegExp(CURSE_LABELS.join("|"));

/**
 * Thứ tự quan trọng: dòng Game Master (📜, 🧙 viện trợ) và hiệu ứng/thế giới được kiểm tra trước,
 * vì lời dẫn chuyện có thể chứa từ "Nhẫn" hay "⚔".
 */
const RULES: [RegExp, LogKind][] = [
  [/^📜/, "narrate"],
  [/Gandalf viện trợ/, "aid"],
  [/🌍/, "world"],
  [/✨.*hiệu ứng|hiệu ứng .* đã hết/, "buffGood"],
];

function logKind(line: string): LogKind {
  for (const [re, kind] of RULES) {
    if (re.test(line)) {
      if (kind === "buffGood") return CURSE_RE.test(line) ? "buffBad" : "buffGood";
      return kind;
    }
  }
  if (/Nhẫn|Nazgûl|💍|🦇/.test(line)) return "ring";
  if (/⚔|chiếm|giữ được|giữ vững|tấn công|quân công/.test(line)) return "battle";
  if (/thăng cấp|đại chiêu|⭐|🎩|🏹 |⛏️|🪓/.test(line)) return "hero";
  if (/chiêu mộ|thế trận|do thám|niệm|bảo hộ|🔮|🐉|🔥|🌋|🦅|👁|🛡️/.test(line)) return "magic";
  return "";
}

const clampTo = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** Cột phải (.wu-rail): áp chiều rộng đã nhớ cho cả biên niên sử và bảng chức năng đứng trên nó */
export function ChronicleRail({ className, children }: { className: string; children: ReactNode }) {
  const style = useChronicleRailStyle();
  return (
    <div className={className} style={style}>
      {children}
    </div>
  );
}

type Edge = "w" | "h" | "wh";

export function LogPanel({ dockOpen = false }: { dockOpen?: boolean }) {
  const log = useStore((s) => s.game?.log);
  const ref = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  /** Người chơi đang ở cuối danh sách (đổi kích thước thì giữ ở cuối) */
  const pinned = useRef(true);
  const drag = useRef<{ id: number; edge: Edge; x: number; y: number; w0: number; h0: number; moved: boolean } | null>(
    null,
  );
  const [open, setOpen] = useUiFlag("log-open", () => !isSmallScreen());
  const [size, setSize] = useUiNumber("log-size", LOG_SIZE_DEFAULT, LOG_SIZE_MIN, LOG_SIZE_MAX);
  const small = useIsSmallScreen();
  useViewportKey();
  const stored = useChronicleSize();
  useEffect(() => {
    const el = ref.current;
    if (el && open) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [log, open]);
  // Đổi kích thước làm dòng xuống hàng lại: nếu đang ở cuối danh sách thì vẫn giữ ở cuối
  useEffect(() => {
    const el = ref.current;
    if (el && open && pinned.current) el.scrollTop = el.scrollHeight;
  }, [stored, dockOpen, size, open]);
  // Cửa sổ đổi kích thước: kẹp lại kích thước đã lưu vào khung nhìn mới (không kẹp khi đang kéo)
  useEffect(() => {
    const onResize = () => {
      const s = getSavedChronicle();
      if (!s || drag.current) return;
      const c = clampChronicle(s, false);
      if (c.w !== s.w || c.h !== s.h) commitChronicle(c);
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  if (!log) return null;

  const resizable = open && !small;
  const eff = clampChronicle(stored ?? { w: null, h: null }, dockOpen);
  /** Kích thước đang hiển thị (đo từ DOM) */
  const measure = () => {
    const r = panelRef.current?.getBoundingClientRect();
    return { w: r?.width || 272, h: r?.height || 200 };
  };

  const onGripDown = (edge: Edge) => (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    // Không để việc kéo tay cầm xoay hay di chuyển camera 3D, hoặc kích hoạt cử chỉ khác
    e.stopPropagation();
    e.preventDefault();
    const m = measure();
    drag.current = { id: e.pointerId, edge, x: e.clientX, y: e.clientY, w0: m.w, h0: m.h, moved: false };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // trình duyệt không hỗ trợ: kéo vẫn chạy khi con trỏ ở trong tay cầm
    }
    e.currentTarget.focus({ preventScroll: true });
  };

  const onGripMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    e.stopPropagation();
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.moved && Math.abs(dx) < 3 && Math.abs(dy) < 3) return;
    d.moved = true;
    const b = chronicleBounds(dockOpen);
    const cur = getSavedChronicle() ?? { w: null, h: null };
    const useW = d.edge !== "h";
    const useH = d.edge !== "w";
    // Cạnh trái: kéo sang trái thì rộng thêm (panel neo mép phải)
    previewChronicle({
      w: useW ? clampTo(d.w0 - dx, CHRONICLE_MIN_W, b.maxW) : cur.w,
      h: useH ? clampTo(d.h0 + dy, CHRONICLE_MIN_H, b.maxH) : cur.h,
    });
  };

  const onGripEnd = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // đã nhả
    }
    commitPreview();
  };

  const onGripKey = (edge: Edge) => (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const horizontal = e.key === "ArrowLeft" || e.key === "ArrowRight";
    const vertical = e.key === "ArrowUp" || e.key === "ArrowDown";
    const isEnds = e.key === "Home" || e.key === "End";
    const useW = edge !== "h";
    const useH = edge !== "w";
    if (!((horizontal && useW) || (vertical && useH) || isEnds)) return;
    e.preventDefault();
    e.stopPropagation();
    const b = chronicleBounds(dockOpen);
    const cur = measure();
    const saved = getSavedChronicle() ?? { w: null, h: null };
    let nw = cur.w;
    let nh = cur.h;
    if (e.key === "Home") {
      nw = CHRONICLE_MIN_W;
      nh = CHRONICLE_MIN_H;
    } else if (e.key === "End") {
      nw = b.maxW;
      nh = b.maxH;
    } else {
      if (e.key === "ArrowLeft") nw += KEY_STEP;
      if (e.key === "ArrowRight") nw -= KEY_STEP;
      if (e.key === "ArrowUp") nh -= KEY_STEP;
      if (e.key === "ArrowDown") nh += KEY_STEP;
    }
    commitChronicle(clampChronicle({ w: useW ? nw : saved.w, h: useH ? nh : saved.h }, dockOpen));
  };

  /** Nhấp đúp tay cầm: về kích thước mặc định */
  const onGripReset = () => commitChronicle(null);

  const shown = measure();
  const grip = (edge: Edge, cls: string, label: string, icon?: ReactNode) => {
    const b = chronicleBounds(dockOpen);
    return (
      <div
        role="separator"
        tabIndex={0}
        className={`log-grip ${cls}`}
        aria-label={label}
        aria-orientation={edge === "w" ? "vertical" : edge === "h" ? "horizontal" : undefined}
        aria-valuemin={edge === "h" ? CHRONICLE_MIN_H : CHRONICLE_MIN_W}
        aria-valuemax={edge === "h" ? b.maxH : b.maxW}
        aria-valuenow={Math.round(edge === "h" ? shown.h : shown.w)}
        aria-valuetext={`${Math.round(shown.w)} × ${Math.round(shown.h)} px`}
        title={S.log.resizeHint}
        onPointerDown={onGripDown(edge)}
        onPointerMove={onGripMove}
        onPointerUp={onGripEnd}
        onPointerCancel={onGripEnd}
        onKeyDown={onGripKey(edge)}
        onDoubleClick={onGripReset}
      >
        {icon}
      </div>
    );
  };

  const style = { ["--log-size" as string]: `${size}px` } as CSSProperties;
  if (resizable && eff.h != null) Object.assign(style, { height: `${eff.h}px`, maxHeight: "none", flex: "0 0 auto" });

  return (
    <div className={"panel log-panel" + (open ? "" : " collapsed")} style={style} ref={panelRef}>
      <div className="log-title">
        <span className="log-title-text">
          <Icon name="chronicle" size={15} /> {S.log.title}
        </span>
        <span className="log-tools">
          {open && (
            <>
              <button
                className="log-tool"
                onClick={() => setSize(size - 1)}
                disabled={size <= LOG_SIZE_MIN}
                title="Thu nhỏ chữ"
                aria-label="Thu nhỏ chữ"
              >
                A−
              </button>
              <button
                className="log-tool"
                onClick={() => setSize(size + 1)}
                disabled={size >= LOG_SIZE_MAX}
                title="Phóng to chữ"
                aria-label="Phóng to chữ"
              >
                A+
              </button>
            </>
          )}
          <button
            className="log-tool"
            onClick={() => setOpen(!open)}
            aria-expanded={open}
            title={open ? "Thu gọn biên niên sử" : "Mở biên niên sử"}
            aria-label={open ? "Thu gọn biên niên sử" : "Mở biên niên sử"}
          >
            <Icon name={open ? "chevUp" : "chevDown"} size={14} />
          </button>
        </span>
      </div>
      {open && (
        <div
          className="log-body"
          ref={ref}
          onScroll={(e) => {
            const el = e.currentTarget;
            pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
          }}
        >
          {log.slice(-80).map((line, i) => {
            const kind = logKind(line);
            return (
              <div key={i} className={"log-line" + (kind ? ` wu-log-${kind}` : "")}>
                {line}
              </div>
            );
          })}
        </div>
      )}
      {resizable && (
        <>
          {grip("w", "log-grip-w", S.log.resizeW)}
          {grip("h", "log-grip-h", S.log.resizeH)}
          {grip(
            "wh",
            "log-grip-wh",
            S.log.resizeWH,
            <svg className="log-grip-dots" viewBox="0 0 10 10" aria-hidden="true">
              <circle cx="1.8" cy="8.2" r="1.1" />
              <circle cx="1.8" cy="4.8" r="1.1" />
              <circle cx="1.8" cy="1.8" r="1.1" />
              <circle cx="5" cy="8.2" r="1.1" />
              <circle cx="5" cy="5" r="1.1" />
              <circle cx="8.2" cy="8.2" r="1.1" />
            </svg>,
          )}
        </>
      )}
    </div>
  );
}
