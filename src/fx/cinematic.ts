// Cinematic state shared with the scene. While a cinematic plays, <body> gets the class "cinematic" (DOM labels can
// fade with `body.cinematic ...` CSS) and cinematicLevel() eases from 0 to 1, so WebGL labels (tile names drawn as
// canvas sprites) can fade by a factor of (1 - 0.8 * cinematicLevel()) without any store access.
const FADE_S = 0.35;

let on = false;
let since = 0; // performance-clock seconds of the last on/off switch

/** Called by the event director when the queue starts (true) or drains (false). */
export function setCinematic(active: boolean): void {
  if (active === on) return;
  on = active;
  since = performance.now() / 1000;
  try {
    document.body?.classList.toggle("cinematic", active);
  } catch {
    // no DOM
  }
}

/** 0 when no cinematic is playing, 1 while one plays; eased over FADE_S seconds in both directions. */
export function cinematicLevel(): number {
  const k = Math.min(1, Math.max(0, (performance.now() / 1000 - since) / FADE_S));
  return on ? k : 1 - k;
}
