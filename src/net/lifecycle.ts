// Page lifecycle for app switching (DESIGN-MULTIPLAYER.md 10e). A phone browser freezes or throttles a hidden tab:
// timers stop, the PeerJS broker socket and the WebRTC data channels may close. Two parts here:
// - pure decisions (backoff, the guest's host-away phases, the host's seat hold, the peer-lost check). They take the
//   clock as an argument, so scripts/net-lifecycle-test.ts can test them without a browser.
// - the browser binding: visibilitychange, pageshow/pagehide, freeze/resume, online/offline, and the Screen Wake Lock.
// Nothing here keeps a frozen page alive (no silent audio, no service worker): it makes the return fast and the wait graceful.
import { HOST_AWAY_NOTICE_MS } from "./session";

// ------------------------------------------------------------------ pure decisions

/** Exponential backoff: baseMs * 2^attempt, capped at capMs. attempt 0 is the first wait. */
export function backoffMs(attempt: number, baseMs: number, capMs: number): number {
  const n = Math.max(0, Math.min(attempt, 30));
  return Math.min(capMs, baseMs * 2 ** n);
}

/**
 * A retry on the wall clock: `due(now)` says whether the next attempt may run. It uses timestamps, not tick counts,
 * so a throttled timer that fires late does not change the schedule.
 */
export class RetryClock {
  private attempts = 0;
  private nextAt = 0;
  private readonly baseMs: number;
  private readonly capMs: number;
  constructor(baseMs: number, capMs: number) {
    this.baseMs = baseMs;
    this.capMs = capMs;
  }
  due(now: number): boolean {
    return now >= this.nextAt;
  }
  /** One attempt was made: the next one is due after the backoff for this attempt. */
  attempted(now: number): void {
    this.nextAt = now + backoffMs(this.attempts, this.baseMs, this.capMs);
    this.attempts++;
  }
  /** The link is back: the next failure starts again from the base wait. */
  reset(): void {
    this.attempts = 0;
    this.nextAt = 0;
  }
  get count(): number {
    return this.attempts;
  }
}

/** What a guest believes about its host. "away": calm notice with countdown. "lost": notice gone, still retrying. */
export type HostPhase = "ok" | "away" | "lost" | "closed";

export interface HostWatch {
  /** Last time anything arrived from the host (ms, Date.now clock) */
  lastHeardAt: number;
  /** When the guest first saw the host as away (explicit hostAway, link loss). null while nothing says so. */
  awaySince: number | null;
}

export interface HostWatchLimits {
  /** Silence after which the host counts as away (hostSilentMs) */
  silentMs: number;
  /** The calm notice lasts this long (HOST_AWAY_NOTICE_MS) */
  noticeMs: number;
  /** The room is closed when the host has been away this long (hostBackMs, AWAY_MAX_MS) */
  maxMs: number;
}

/**
 * Guest side: the phase of the host at `now`.
 * - ok: heard recently, nothing says it is away.
 * - away: within the first noticeMs of an absence. Calm notice, the game waits, no AI takes over.
 * - lost: noticeMs has passed, the room is kept (auto-retry) until maxMs.
 * - closed: maxMs has passed. The caller closes the room.
 * Silence counts as away from `lastHeardAt + silentMs` on; an explicit awaySince (hostAway, link loss) is used as is.
 */
export function hostPhase(now: number, w: HostWatch, lim: HostWatchLimits): { phase: HostPhase; noticeEndsAt: number | null } {
  const since = w.awaySince ?? (now - w.lastHeardAt > lim.silentMs ? w.lastHeardAt + lim.silentMs : null);
  if (since === null) return { phase: "ok", noticeEndsAt: null };
  const elapsed = now - since;
  if (elapsed >= lim.maxMs) return { phase: "closed", noticeEndsAt: null };
  if (elapsed < lim.noticeMs) return { phase: "away", noticeEndsAt: since + lim.noticeMs };
  return { phase: "lost", noticeEndsAt: null };
}

/**
 * Host side: how long a dropped human's seat is held. A guest that said guestAway keeps it until its away window ends
 * (at least graceMs more); otherwise the normal grace applies.
 */
export function seatHoldMs(now: number, awayUntil: number | undefined, graceMs: number): number {
  return awayUntil !== undefined && awayUntil > now ? Math.max(graceMs, awayUntil - now) : graceMs;
}

/**
 * Host side: is a seated peer lost (silent beyond limitMs)? A peer inside its away window is not lost until the window
 * ends, so a guest whose tab is hidden keeps its seat.
 */
export function peerLost(now: number, heardAt: number, awayUntil: number | undefined, limitMs: number): boolean {
  if (awayUntil !== undefined && awayUntil > now) return false;
  return now - heardAt > limitMs;
}

/** Host side: "away" for the first HOST_AWAY_NOTICE_MS after a guest said so, then "lost" (the seat is still kept). */
export function awayPhase(now: number, awayAt: number, noticeMs: number = HOST_AWAY_NOTICE_MS): "away" | "lost" {
  return now - awayAt < noticeMs ? "away" : "lost";
}

// ------------------------------------------------------------------ dev hook (browser tests only)

let devMute = false;

/**
 * DEV only (the browser test _tools/net-lifecycle-e2e.mjs): while muted this page neither sends nor receives peer
 * messages, and its host pings stop. To its peers that is what a frozen page looks like. Never set in a build.
 */
export function setDevMute(on: boolean): void {
  devMute = on && (import.meta as { env?: { DEV?: boolean } }).env?.DEV === true;
}

export function devMuted(): boolean {
  return devMute;
}

// ------------------------------------------------------------------ browser binding

export interface LifecycleHandlers {
  /** The page went to the background or was frozen: the last chance to tell the peers (best effort). */
  onHidden?: () => void;
  /** The page is closing or navigating away (pagehide): the peers are told it is closing (a short window, see session.ts). */
  onUnload?: () => void;
  /** The page runs again (visible, pageshow, resume). hiddenMs is how long it was hidden (0 if unknown). */
  onResume?: (hiddenMs: number) => void;
  onOnline?: () => void;
  onOffline?: () => void;
}

/** Minimal shape of the browser objects used, so a test can pass fakes. */
export interface LifecycleEnv {
  doc: { visibilityState: string; addEventListener(t: string, f: () => void): void; removeEventListener(t: string, f: () => void): void };
  win: { addEventListener(t: string, f: () => void): void; removeEventListener(t: string, f: () => void): void };
  now: () => number;
}

/** Events fired together by one return (visibilitychange + pageshow + resume) count as one resume. */
const RESUME_DEDUPE_MS = 300;

/**
 * Starts listening. Returns a stop function. Handlers run at most once per transition: hidden once per hide,
 * resume once per return (the duplicate events of one return are merged).
 */
export function startPageLifecycle(h: LifecycleHandlers, env: LifecycleEnv): () => void {
  let hiddenSince: number | null = env.doc.visibilityState === "hidden" ? env.now() : null;
  let lastResume = -Infinity;
  const hidden = () => {
    if (hiddenSince !== null) return;
    hiddenSince = env.now();
    h.onHidden?.();
  };
  const resume = () => {
    const now = env.now();
    if (now - lastResume < RESUME_DEDUPE_MS) return;
    lastResume = now;
    const hiddenMs = hiddenSince === null ? 0 : now - hiddenSince;
    hiddenSince = null;
    h.onResume?.(hiddenMs);
    void requestScreenWake();
  };
  let unloaded = false;
  const onVisibility = () => (env.doc.visibilityState === "hidden" ? hidden() : resume());
  const onPageHide = () => {
    // The page is closing or navigating away: not a background switch, so onHidden does not run. A guest that closes
    // its tab must not keep its seat for the away window (the grace applies); a reload rejoins with its token.
    if (hiddenSince === null) hiddenSince = env.now();
    if (unloaded) return;
    unloaded = true;
    h.onUnload?.();
  };
  const onPageShow = () => resume();
  const onFreeze = () => hidden();
  const onResumeEvent = () => resume();
  const onOnline = () => h.onOnline?.();
  const onOffline = () => h.onOffline?.();
  env.doc.addEventListener("visibilitychange", onVisibility);
  env.doc.addEventListener("freeze", onFreeze);
  env.doc.addEventListener("resume", onResumeEvent);
  env.win.addEventListener("pagehide", onPageHide);
  env.win.addEventListener("pageshow", onPageShow);
  env.win.addEventListener("online", onOnline);
  env.win.addEventListener("offline", onOffline);
  return () => {
    env.doc.removeEventListener("visibilitychange", onVisibility);
    env.doc.removeEventListener("freeze", onFreeze);
    env.doc.removeEventListener("resume", onResumeEvent);
    env.win.removeEventListener("pagehide", onPageHide);
    env.win.removeEventListener("pageshow", onPageShow);
    env.win.removeEventListener("online", onOnline);
    env.win.removeEventListener("offline", onOffline);
  };
}

/** Starts the lifecycle on the real page (browser only). Returns a stop function, or a no-op outside a browser. */
export function startBrowserLifecycle(h: LifecycleHandlers): () => void {
  const g = globalThis as unknown as { document?: LifecycleEnv["doc"]; addEventListener?: unknown };
  if (!g.document || typeof g.addEventListener !== "function") return () => {};
  return startPageLifecycle(h, { doc: g.document, win: globalThis as unknown as LifecycleEnv["win"], now: () => Date.now() });
}

// ------------------------------------------------------------------ screen wake lock

interface WakeSentinel {
  released?: boolean;
  release(): Promise<void>;
  addEventListener?(t: string, f: () => void): void;
}

let wakeWanted = false;
let wakeSentinel: WakeSentinel | null = null;

/** Touch devices only (a laptop does not sleep during a game the same way). */
export function isTouchDevice(): boolean {
  try {
    const coarse = globalThis.matchMedia?.("(pointer: coarse)").matches === true;
    return coarse || (globalThis.navigator?.maxTouchPoints ?? 0) > 0;
  } catch {
    return false;
  }
}

/**
 * Keeps the screen on while `want` is true (a room, on a touch device). Feature-detected: without navigator.wakeLock
 * (old browsers, insecure pages) nothing happens. The lock is released by the browser when the page is hidden, so it is
 * requested again on every return.
 */
export function setScreenWake(want: boolean): void {
  wakeWanted = want;
  if (want) void requestScreenWake();
  else void releaseScreenWake();
}

async function requestScreenWake(): Promise<void> {
  if (!wakeWanted || wakeSentinel) return;
  if (globalThis.document?.visibilityState !== "visible") return;
  const wl = (globalThis.navigator as unknown as { wakeLock?: { request(t: "screen"): Promise<WakeSentinel> } } | undefined)?.wakeLock;
  if (!wl) return;
  try {
    const s = await wl.request("screen");
    wakeSentinel = s;
    s.addEventListener?.("release", () => {
      if (wakeSentinel === s) wakeSentinel = null;
    });
    if (!wakeWanted) void releaseScreenWake();
  } catch {
    // refused (battery saver, not visible, insecure page): the game works without it
  }
}

async function releaseScreenWake(): Promise<void> {
  const s = wakeSentinel;
  wakeSentinel = null;
  if (s && !s.released) await s.release().catch(() => {});
}
