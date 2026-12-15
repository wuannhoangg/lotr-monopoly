// Kích thước tùy chỉnh của biên niên sử trên laptop/desktop: rộng (kéo cạnh trái), cao (kéo cạnh dưới)
// hoặc cả hai (góc). Lưu trong localStorage khóa "mm.chronicleSize". Mọi truy cập storage đều bọc try/catch.
// Điện thoại không dùng (xem uiPrefs.isSmallScreen); khi không có kích thước lưu, CSS mặc định giữ nguyên.
import { type CSSProperties, useSyncExternalStore } from "react";
import { useIsSmallScreen } from "./uiPrefs";

export const CHRONICLE_KEY = "mm.chronicleSize";
export const CHRONICLE_MIN_W = 240;
export const CHRONICLE_MIN_H = 140;
/** Mép phải của cột (rail) và khoảng chừa bên trái cho bảng người chơi và bàn cờ */
const RIGHT_EDGE = 14;
const LEFT_RESERVE = 360;
/** Cột phải (.wu-rail, index.css) nằm giữa đỉnh 62px và đáy 132px: biên niên sử không ra khỏi khung này,
 *  nên không che thanh lượt phía trên hay thanh hành động phía dưới. */
const RAIL_TOP = 62;
const RAIL_BOTTOM = 132;
/** Chiều cao dành cho bảng chức năng (Thành trì / Anh hùng) khi đang mở phía trên biên niên sử */
const DOCK_RESERVE = 160;

export interface ChronicleSize {
  /** px; null = mặc định của CSS */
  w: number | null;
  h: number | null;
}

/** Giới hạn lớn nhất theo khung nhìn hiện tại */
export function chronicleBounds(dockOpen: boolean): { maxW: number; maxH: number } {
  const vw = globalThis.innerWidth || 1280;
  const vh = globalThis.innerHeight || 720;
  return {
    maxW: Math.max(CHRONICLE_MIN_W, vw - RIGHT_EDGE - LEFT_RESERVE),
    maxH: Math.max(CHRONICLE_MIN_H, vh - RAIL_TOP - RAIL_BOTTOM - (dockOpen ? DOCK_RESERVE : 0)),
  };
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** Đưa kích thước vào trong khung nhìn (chiều không set giữ null) */
export function clampChronicle(s: ChronicleSize, dockOpen: boolean): ChronicleSize {
  const { maxW, maxH } = chronicleBounds(dockOpen);
  return {
    w: s.w == null ? null : clamp(s.w, CHRONICLE_MIN_W, maxW),
    h: s.h == null ? null : clamp(s.h, CHRONICLE_MIN_H, maxH),
  };
}

// ---- store: giá trị đã lưu + bản xem trước khi đang kéo (chưa ghi) ------------------------------------

let saved: ChronicleSize | null | undefined; // undefined: chưa đọc storage
let preview: ChronicleSize | null = null;
const subs = new Set<() => void>();

function readSaved(): ChronicleSize | null {
  try {
    const raw = globalThis.localStorage?.getItem(CHRONICLE_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as { w?: unknown; h?: unknown } | null;
    const w = typeof v?.w === "number" && Number.isFinite(v.w) && v.w > 0 ? v.w : null;
    const h = typeof v?.h === "number" && Number.isFinite(v.h) && v.h > 0 ? v.h : null;
    return w == null && h == null ? null : { w, h };
  } catch {
    return null;
  }
}

function getSaved(): ChronicleSize | null {
  if (saved === undefined) saved = readSaved();
  return saved;
}

function notify() {
  subs.forEach((fn) => fn());
}

function subscribe(fn: () => void) {
  subs.add(fn);
  return () => {
    subs.delete(fn);
  };
}

/** Giá trị đang hiển thị: bản xem trước khi kéo, nếu không thì giá trị đã lưu */
function getCurrent(): ChronicleSize | null {
  return preview ?? getSaved();
}

/** Đã lưu (không tính bản xem trước) */
export function getSavedChronicle(): ChronicleSize | null {
  return getSaved();
}

/** Xem trước khi đang kéo: chỉ thay đổi hiển thị, chưa ghi */
export function previewChronicle(s: ChronicleSize): void {
  preview = s;
  notify();
}

/** Kết thúc kéo: ghi bản xem trước (nếu có) vào storage */
export function commitPreview(): void {
  if (preview) commitChronicle(preview);
  else notify();
}

/** Ghi kích thước; null (hoặc cả hai chiều null) = về mặc định */
export function commitChronicle(s: ChronicleSize | null): void {
  preview = null;
  const v = s && (s.w != null || s.h != null) ? s : null;
  saved = v;
  try {
    if (v) globalThis.localStorage?.setItem(CHRONICLE_KEY, JSON.stringify(v));
    else globalThis.localStorage?.removeItem(CHRONICLE_KEY);
  } catch {
    // storage bị chặn: kích thước chỉ giữ trong phiên này
  }
  notify();
}

/** Kích thước đang hiển thị (đã xem trước nếu đang kéo), chưa kẹp vào khung nhìn */
export function useChronicleSize(): ChronicleSize | null {
  return useSyncExternalStore(subscribe, getCurrent, () => null);
}

/** Render lại khi cửa sổ đổi kích thước (để kẹp lại giới hạn) */
export function useViewportKey(): string {
  return useSyncExternalStore(
    (fn: () => void) => {
      globalThis.addEventListener?.("resize", fn);
      return () => globalThis.removeEventListener?.("resize", fn);
    },
    () => `${globalThis.innerWidth}x${globalThis.innerHeight}`,
    () => "",
  );
}

/** Style của cột phải (rail) trên desktop: chiều rộng đã nhớ. Undefined = giữ chiều rộng CSS. */
export function useChronicleRailStyle(): CSSProperties | undefined {
  const size = useChronicleSize();
  const small = useIsSmallScreen();
  useViewportKey();
  if (small || size?.w == null) return undefined;
  const w = clampChronicle(size, false).w;
  return w == null ? undefined : { width: w };
}
