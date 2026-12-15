// Âm thanh menu. Nhấn nút dùng sfx.clank() của fx/sound.ts. fx/sound.ts không có tiếng "rê chuột",
// nên tiếng tick nhẹ ở đây tự tổng hợp bằng WebAudio, cùng quy tắc tắt tiếng và âm lượng của Thiết lập.
import { sfx } from "../../fx/sound";
import { useStore } from "../../store";

let ctx: AudioContext | null = null;
let unlocked = false;

if (typeof window !== "undefined") {
  const unlock = () => {
    unlocked = true;
    window.removeEventListener("pointerdown", unlock);
    window.removeEventListener("keydown", unlock);
  };
  window.addEventListener("pointerdown", unlock, { passive: true });
  window.addEventListener("keydown", unlock);
}

function audio(): AudioContext | null {
  if (!unlocked) return null;
  try {
    if (!ctx) {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
    }
    if (ctx.state === "suspended") void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

/** Tick ngắn khi rê chuột hoặc đổi focus sang một nút. */
export function hoverTick(): void {
  const { muted, prefs } = useStore.getState();
  if (muted) return;
  const c = audio();
  if (!c) return;
  const t = c.currentTime;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = "sine";
  o.frequency.setValueAtTime(1500, t);
  o.frequency.exponentialRampToValueAtTime(1100, t + 0.04);
  const peak = Math.max(0.0002, 0.03 * prefs.volume);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + 0.005);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
  o.connect(g);
  g.connect(c.destination);
  o.start(t);
  o.stop(t + 0.07);
}

/** Tiếng kim loại khi bấm nút. */
export function pressTick(): void {
  sfx.clank();
}
