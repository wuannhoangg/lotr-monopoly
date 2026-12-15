// Trạng thái "đã xem hướng dẫn" (localStorage). Tách khỏi Tutorial.tsx để file component chỉ export component.
export const TUTORIAL_KEY = "middle-earth-monopoly:tutorial-v1";

/** Đã xem hướng dẫn chưa; trả false nếu localStorage không dùng được */
export function isTutorialDone(): boolean {
  try {
    return window.localStorage.getItem(TUTORIAL_KEY) === "1";
  } catch {
    return false;
  }
}

/** Ghi nhận đã xem hướng dẫn; bỏ qua lỗi khi localStorage bị chặn */
export function markTutorialDone(): void {
  try {
    window.localStorage.setItem(TUTORIAL_KEY, "1");
  } catch {
    /* không có bộ nhớ: lần sau sẽ hiện lại, chấp nhận được */
  }
}

/** The scene counts as settled after this long since the game started (shader compiles and model decodes are over). */
const SETTLE_MIN_MS = 3000;
/** Rendered frames required before the tutorial opens. */
const SETTLE_MIN_FRAMES = 45;
/** Median frame gap (ms) that counts as steady rendering, not a compile stall. */
const SETTLE_STEADY_MS = 60;
/** Opens anyway after this long, so the tutorial always shows (e.g. the tab was in the background). */
const SETTLE_MAX_MS = 20000;

/**
 * Calls `open` once the 3D scene has settled after a game starts: at least SETTLE_MIN_MS, SETTLE_MIN_FRAMES rendered
 * frames, and a steady frame cadence. Opening the overlay during the initial load would stack its cost on the compiles.
 * Returns a cancel function (the game was left before the tutorial opened).
 */
export function whenSceneSettled(open: () => void): () => void {
  const t0 = performance.now();
  let last = t0;
  let frames = 0;
  const gaps: number[] = [];
  let raf = 0;
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    cancelAnimationFrame(raf);
    window.clearTimeout(maxTimer);
    open();
  };
  const tick = (now: number) => {
    if (done) return;
    frames++;
    gaps.push(now - last);
    if (gaps.length > 20) gaps.shift();
    last = now;
    if (now - t0 >= SETTLE_MIN_MS && frames >= SETTLE_MIN_FRAMES) {
      const sorted = [...gaps].sort((a, b) => a - b);
      if (sorted[sorted.length >> 1] < SETTLE_STEADY_MS) {
        finish();
        return;
      }
    }
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
  const maxTimer = window.setTimeout(finish, SETTLE_MAX_MS);
  return () => {
    done = true;
    cancelAnimationFrame(raf);
    window.clearTimeout(maxTimer);
  };
}
