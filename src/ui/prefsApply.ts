// Applies user preferences to the presentation layer: master volume (fx sound bus), ambient music pad,
// and graphics quality (src/world/quality.tsx: setQuality accepts low | med | high | auto).
import * as sound from "../fx/sound";
import { setQuality } from "../world/quality";
import type { Prefs } from "../store";

/** Optional hook in fx/sound.ts: setMasterVolume(0..1). Looked up at runtime so a missing export never breaks the build. */
function masterVolumeFn(): ((v: number) => void) | null {
  const f = (sound as unknown as Record<string, unknown>).setMasterVolume;
  return typeof f === "function" ? (f as (v: number) => void) : null;
}

let current: { prefs: Prefs; muted: boolean } | null = null;
let gestureSeen = false;
let gestureListening = false;

function applyNow(): void {
  if (!current) return;
  const { prefs, muted } = current;
  try {
    masterVolumeFn()?.(prefs.volume);
  } catch {
    // sound bus not ready: volume applies on the next change
  }
  try {
    // the ambient pad needs an AudioContext, which browsers only allow after a user gesture
    if (gestureSeen) sound.setAmbient(prefs.music && !muted);
  } catch {
    // audio unavailable: the game plays silently
  }
  try {
    setQuality(prefs.quality);
  } catch {
    // a broken quality hook must not block the settings panel
  }
}

/** Call from App whenever prefs or mute change (cheap, idempotent). */
export function applyPrefs(prefs: Prefs, muted: boolean): void {
  current = { prefs, muted };
  if (!gestureListening && typeof window !== "undefined") {
    gestureListening = true;
    const onGesture = () => {
      gestureSeen = true;
      // initSound() unlocks the AudioContext on the same gesture; apply after it has run
      window.setTimeout(applyNow, 60);
      window.removeEventListener("pointerdown", onGesture);
      window.removeEventListener("keydown", onGesture);
    };
    window.addEventListener("pointerdown", onGesture);
    window.addEventListener("keydown", onGesture);
  }
  applyNow();
}
