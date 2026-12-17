// DOM overlays for the war cinematics: full-screen flashes and vignettes (CSS keyframes), the "Bỏ qua" skip
// button, and the registry that lets skipCinematic() end the cinematic that is currently playing.
// Every DOM call is wrapped: the FX must never throw because the page is missing or storage is blocked.

/** A cinematic that can be cut short: its duration in seconds and a skip that jumps to its final state. */
export interface Playing {
  dur: number;
  skip: () => void;
}

let skipFn: (() => void) | null = null;
interface DomRoot {
  flash: HTMLDivElement;
  vignette: HTMLDivElement;
  mood: HTMLDivElement;
  banner: HTMLDivElement;
  toast: HTMLDivElement;
  button: HTMLButtonElement;
}
let root: DomRoot | null = null;

function ensureDom(): NonNullable<typeof root> | null {
  if (root) return root;
  if (typeof document === "undefined" || !document.body) return null;
  try {
    const style = document.createElement("style");
    style.textContent =
      "@keyframes wf-fade{0%{opacity:1}100%{opacity:0}}" +
      "@keyframes wf-pulse{0%{opacity:0}12%{opacity:1}40%{opacity:.35}70%{opacity:.9}100%{opacity:0}}" +
      "@keyframes wf-banner{0%{opacity:0;transform:translate(-50%,-12px)}12%{opacity:1;transform:translate(-50%,0)}80%{opacity:1}100%{opacity:0}}";
    document.head.appendChild(style);

    const overlay = (zIndex: number): HTMLDivElement => {
      const el = document.createElement("div");
      el.style.position = "fixed";
      el.style.left = "0";
      el.style.top = "0";
      el.style.width = "100%";
      el.style.height = "100%";
      el.style.pointerEvents = "none";
      el.style.opacity = "0";
      el.style.zIndex = String(zIndex);
      document.body.appendChild(el);
      return el;
    };
    const flash = overlay(80);
    const vignette = overlay(79);
    // persistent world-event mood (winter, darkness, ...): faded in and out, never blocks clicks
    const mood = overlay(70);
    mood.style.transition = "opacity 1.2s ease";
    // centred announcement line for world events and buffs (CSS keyframes, then removed by the animation end)
    const banner = document.createElement("div");
    banner.style.position = "fixed";
    banner.style.left = "50%";
    banner.style.top = "16%";
    banner.style.transform = "translate(-50%,0)";
    banner.style.padding = "8px 22px";
    banner.style.font = '700 26px Alegreya SC, "Times New Roman", serif';
    banner.style.letterSpacing = "0.05em";
    banner.style.whiteSpace = "normal";
    banner.style.maxWidth = "86vw";
    banner.style.textAlign = "center";
    banner.style.textShadow = "0 2px 10px rgba(0,0,0,0.85), 0 0 18px rgba(0,0,0,0.6)";
    banner.style.pointerEvents = "none";
    banner.style.opacity = "0";
    banner.style.zIndex = "76";
    document.body.appendChild(banner);
    // small inline toast for minor events (recruit, stance, buff, ...): one line, never blocks the board
    const toast = document.createElement("div");
    toast.style.position = "fixed";
    toast.style.left = "50%";
    toast.style.top = "27%";
    toast.style.transform = "translate(-50%,0)";
    toast.style.padding = "4px 14px";
    toast.style.font = '600 15px Alegreya SC, "Times New Roman", serif';
    toast.style.letterSpacing = "0.03em";
    toast.style.whiteSpace = "nowrap";
    toast.style.background = "rgba(20,14,8,0.72)";
    toast.style.border = "1px solid rgba(201,162,39,0.6)";
    toast.style.borderRadius = "14px";
    toast.style.pointerEvents = "none";
    toast.style.opacity = "0";
    toast.style.zIndex = "76";
    document.body.appendChild(toast);
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "Bỏ qua ▶";
    button.style.position = "fixed";
    button.style.right = "18px";
    button.style.bottom = "18px";
    button.style.zIndex = "90";
    button.style.display = "none";
    button.style.padding = "8px 16px";
    button.style.font = '600 15px Alegreya SC, "Times New Roman", serif';
    button.style.letterSpacing = "0.04em";
    button.style.color = "#f2d27a";
    button.style.background = "rgba(20,14,8,0.82)";
    button.style.border = "1px solid #c9a227";
    button.style.borderRadius = "4px";
    button.style.cursor = "pointer";
    button.addEventListener("click", () => skipCinematic());
    document.body.appendChild(button);
    root = { flash, vignette, mood, banner, toast, button };
    return root;
  } catch {
    return null;
  }
}

function restartAnim(el: HTMLElement, anim: string): void {
  el.style.animation = "none";
  void el.offsetWidth; // force reflow so the keyframes restart
  el.style.animation = anim;
}

/** Full-screen colour flash that fades out over `ms` (e.g. the white-gold flash of a Ring's destruction). */
export function screenFlash(color: string, ms: number): void {
  try {
    const d = ensureDom();
    if (!d) return;
    d.flash.style.background = `radial-gradient(ellipse at center, ${color} 0%, rgba(255,255,255,0) 80%)`;
    restartAnim(d.flash, `wf-fade ${Math.max(100, ms)}ms ease-out`);
  } catch {
    // no DOM: skip the overlay
  }
}

/** Red vignette that pulses once over `ms` (a Nazgûl strike). */
export function vignetteRed(ms: number): void {
  try {
    const d = ensureDom();
    if (!d) return;
    d.vignette.style.background =
      "radial-gradient(ellipse at center, rgba(0,0,0,0) 35%, rgba(190,12,12,0.85) 100%)";
    restartAnim(d.vignette, `wf-pulse ${Math.max(200, ms)}ms ease-out`);
  } catch {
    // no DOM: skip the overlay
  }
}

// Mood colours of the persistent world events (CSS background of the full-screen overlay).
const MOODS: Record<string, string> = {
  winter: "radial-gradient(ellipse at center, rgba(0,0,0,0) 55%, rgba(120,170,230,0.35) 100%)",
  harvest: "radial-gradient(ellipse at center, rgba(0,0,0,0) 60%, rgba(255,190,60,0.42) 100%)",
  war: "radial-gradient(ellipse at center, rgba(0,0,0,0) 50%, rgba(180,40,20,0.5) 100%)",
  darkness:
    "radial-gradient(ellipse at center, rgba(0,0,0,0) 30%, rgba(30,0,0,0.6) 68%, rgba(150,10,10,0.72) 100%)",
  moonlight: "radial-gradient(ellipse at center, rgba(0,0,0,0) 55%, rgba(120,150,255,0.3) 100%)",
};

/** Persistent mood overlay for an active world event (null clears it). Fades in and out. */
export function setMood(id: string | null): void {
  try {
    const d = ensureDom();
    if (!d) return;
    d.mood.style.background = (id && MOODS[id]) || "none";
    d.mood.style.opacity = id ? "1" : "0";
  } catch {
    // no DOM
  }
}

/** Short centred announcement (world event started, buff granted). Colour is CSS. */
export function showBanner(text: string, color = "#f2d27a", ms = 2600): void {
  try {
    const d = ensureDom();
    if (!d) return;
    d.banner.textContent = text;
    d.banner.style.color = color;
    restartAnim(d.banner, `wf-banner ${Math.max(800, ms)}ms ease-out forwards`);
  } catch {
    // no DOM
  }
}

/** One-line toast for a minor event; `ms` is how long it stays (kept at or under 0.8 s by the director). */
export function showToast(text: string, color = "#f2d27a", ms = 800): void {
  try {
    const d = ensureDom();
    if (!d) return;
    d.toast.textContent = text;
    d.toast.style.color = color;
    restartAnim(d.toast, `wf-banner ${Math.max(300, ms)}ms ease-out forwards`);
  } catch {
    // no DOM
  }
}

/** Show or hide the "Bỏ qua" button (shown while a skippable cinematic plays). */
export function setSkipVisible(on: boolean): void {
  try {
    const d = ensureDom();
    if (d) d.button.style.display = on ? "block" : "none";
  } catch {
    // no DOM
  }
}

/** Set by the director while a skippable cinematic plays; null otherwise. */
export function setActiveSkip(fn: (() => void) | null): void {
  skipFn = fn;
}

/** Cut the cinematic that is playing short (jumps to its final state and lets the queue continue). No-op if none. */
export function skipCinematic(): void {
  const f = skipFn;
  skipFn = null;
  setSkipVisible(false);
  f?.();
}
