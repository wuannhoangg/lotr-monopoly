// Biên niên sử: nhật ký sự kiện (tự cuộn tới dòng mới nhất). Dòng chiến tranh, lời dẫn chuyện, ân huệ/lời nguyền
// và sự kiện thế giới được tô màu riêng. Phân loại dựa trên tiền tố/từ khóa engine đã ghi (xem buffs.ts, director.ts).
import { useEffect, useRef } from "react";
import { useStore } from "../store";
import { BUFF_META } from "../game/buffs";
import { S } from "./strings";
import { Icon } from "./icons";
import { isSmallScreen, useUiFlag, useUiNumber } from "./uiPrefs";

/** Cỡ chữ biên niên sử (px): mặc định dễ đọc, A−/A+ trong khoảng này */
const LOG_SIZE_DEFAULT = 15;
const LOG_SIZE_MIN = 12;
const LOG_SIZE_MAX = 20;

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

export function LogPanel() {
  const log = useStore((s) => s.game?.log);
  const ref = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useUiFlag("log-open", () => !isSmallScreen());
  const [size, setSize] = useUiNumber("log-size", LOG_SIZE_DEFAULT, LOG_SIZE_MIN, LOG_SIZE_MAX);
  useEffect(() => {
    const el = ref.current;
    if (el && open) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [log, open]);
  if (!log) return null;
  return (
    <div className={"panel log-panel" + (open ? "" : " collapsed")} style={{ ["--log-size" as string]: `${size}px` }}>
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
        <div className="log-body" ref={ref}>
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
    </div>
  );
}
