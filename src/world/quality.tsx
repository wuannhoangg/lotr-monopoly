// Render quality presets and an adaptive governor.
//
// Public API (UI-agnostic; no React needed to call it):
//   setQuality("low" | "med" | "high" | "auto")
//     An explicit level pins the quality and turns the governor off. The choice is saved in localStorage
//     ("mm.quality") and restored on the next visit. "auto" clears the saved choice.
//   getQuality()        -> the level in effect right now ("low" | "med" | "high")
//   getQualitySetting() -> what the user chose: an explicit level or "auto"
//   subscribeQuality(cb) -> call cb on every change (for non-React UI); returns an unsubscribe function
//   useQuality()        -> React hook: { level, setting, preset }, re-renders on change
//
// Default is "auto", starting at "med". The governor (<QualityGovernor />, rendered inside the Canvas):
//   - steps DOWN one level when the average FPS over a 3 s window is below 40;
//   - steps UP one level when the average FPS over a 10 s window is above 58 (hysteresis: the gap between
//     40 and 58 stops it from oscillating);
//   - ignores the first 6 s (shader compiles) and waits 2 s after every step before measuring again.
import { useRef, useSyncExternalStore } from "react";
import { useFrame } from "@react-three/fiber";

export type QualityLevel = "low" | "med" | "high";
export type QualitySetting = QualityLevel | "auto";

export interface QualityPreset {
  /** [min, max] device pixel ratio. R3F picks clamp(devicePixelRatio, min, max). */
  dpr: [number, number];
  shadows: boolean;
  /** shadow map edge in texels (square) */
  shadowMap: number;
  bloom: boolean;
  /** bloom render-target scale relative to the frame (Bloom resolutionScale) */
  bloomScale: number;
  /** MSAA samples of the post-processing composer. 0 on integrated GPUs (fill cost); FXAA-free look is fine. */
  msaa: number;
}

export const QUALITY_PRESETS: Record<QualityLevel, QualityPreset> = {
  high: { dpr: [1, 1.5], shadows: true, shadowMap: 1024, bloom: true, bloomScale: 0.5, msaa: 2 },
  med: { dpr: [1, 1.25], shadows: true, shadowMap: 1024, bloom: true, bloomScale: 0.5, msaa: 0 },
  low: { dpr: [0.75, 1], shadows: false, shadowMap: 512, bloom: false, bloomScale: 0.5, msaa: 0 },
};

const STORAGE_KEY = "mm.quality";
const DEFAULT_START: QualityLevel = "med";
const DOWN_FPS = 40; // step down when the average over DOWN_WINDOW is below this
const UP_FPS = 58; // step up when the average over UP_WINDOW is above this
const DOWN_WINDOW = 3;
const UP_WINDOW = 10;
const WARMUP_SECONDS = 6;
const SETTLE_SECONDS = 2;
const ORDER: QualityLevel[] = ["high", "med", "low"];

function readSaved(): QualitySetting {
  try {
    const v = globalThis.localStorage?.getItem(STORAGE_KEY);
    return v === "low" || v === "med" || v === "high" ? v : "auto";
  } catch {
    return "auto"; // storage blocked (private window): fall back to auto
  }
}

function writeSaved(v: QualitySetting) {
  try {
    if (v === "auto") globalThis.localStorage?.removeItem(STORAGE_KEY);
    else globalThis.localStorage?.setItem(STORAGE_KEY, v);
  } catch {
    /* storage blocked: the choice lasts for this page only */
  }
}

let setting: QualitySetting = readSaved();
let level: QualityLevel = setting === "auto" ? DEFAULT_START : setting;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((l) => l());
}

export function setQuality(next: QualitySetting): void {
  // Prefs are re-applied whenever any preference changes (volume, music...). The same setting again is a no-op:
  // resetting "auto" to DEFAULT_START would bounce the Canvas back to "med" (rebuilding targets) while the
  // governor has the device on "low"/"high", only for the governor to step down again a moment later.
  if (next === setting) return;
  setting = next;
  if (next !== "auto") level = next;
  else level = DEFAULT_START;
  writeSaved(next);
  emit();
}

export function getQuality(): QualityLevel {
  return level;
}

export function getQualitySetting(): QualitySetting {
  return setting;
}

export function subscribeQuality(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

// Lets _tools/perf.mjs pin a level without a UI button (harmless in production).
(globalThis as unknown as { __mmQuality: unknown }).__mmQuality = { set: setQuality, get: getQuality };

/** React hook: current level, the user's setting and the preset; re-renders when either changes. */
export function useQuality(): { level: QualityLevel; setting: QualitySetting; preset: QualityPreset } {
  const current = useSyncExternalStore(subscribeQuality, getQuality, getQuality);
  const chosen = useSyncExternalStore(subscribeQuality, getQualitySetting, getQualitySetting);
  return { level: current, setting: chosen, preset: QUALITY_PRESETS[current] };
}

/** Inside the Canvas: measures frame times and steps the level down or up (auto mode only). */
export function QualityGovernor() {
  // t: seconds in the current window, n: frames in it, pause: seconds left before measuring again
  const acc = useRef({ downT: 0, downN: 0, upT: 0, upN: 0, pause: WARMUP_SECONDS });
  useFrame((_, dt) => {
    const w = acc.current;
    // Skip hitch frames and the first frame after the tab returns (dt can be seconds): they are not the device's
    // steady frame rate and would otherwise drag a 3 s window below the step-down threshold.
    if (!(dt > 0) || dt > 0.25) return;
    if (w.pause > 0) {
      w.pause -= dt;
      return;
    }
    if (setting !== "auto") {
      w.downT = w.downN = w.upT = w.upN = 0;
      return;
    }
    const i = ORDER.indexOf(level);
    w.downT += dt;
    w.downN++;
    w.upT += dt;
    w.upN++;
    if (w.downT >= DOWN_WINDOW) {
      const fps = w.downN / w.downT;
      w.downT = w.downN = 0;
      if (fps < DOWN_FPS && i < ORDER.length - 1) {
        level = ORDER[i + 1];
        w.upT = w.upN = 0;
        w.pause = SETTLE_SECONDS;
        emit();
        return;
      }
    }
    if (w.upT >= UP_WINDOW) {
      const fps = w.upN / w.upT;
      w.upT = w.upN = 0;
      if (fps > UP_FPS && i > 0) {
        level = ORDER[i - 1];
        w.downT = w.downN = 0;
        w.pause = SETTLE_SECONDS;
        emit();
      }
    }
  });
  return null;
}
