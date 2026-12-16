// Phone mode: the game is played in landscape on phones.
// - Portrait on a phone-sized touch screen: a full-screen "rotate your phone" overlay (dismissible for the session).
// - Coarse-pointer phones that can go fullscreen (Android Chrome): a small button, and one attempt on the first tap
//   into a game, that asks for fullscreen and locks the orientation to landscape. Every call is feature-detected and
//   wrapped in try/catch; iOS Safari has neither API, so it silently gets only the overlay and the hint below.
// - iOS Safari outside a home-screen app: a one-time hint to add the game to the home screen (standalone mode is
//   the iOS substitute for fullscreen). Dismissal is remembered.
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { useStore } from "../store";
import { PHONE_S } from "./strings";
import { isSmallScreen, writeUiFlag } from "./uiPrefs";
import "./phone-modehint.css";

const FOLD_KEY = "middle-earth-monopoly:phone-folded"; // sessionStorage: panels folded once for this phone session

const IOS_HINT_SHORT = "Chia sẻ › Thêm vào Màn hình chính"; // one-line label for the compact pill (full text in PHONE_S.iosHint)
const IOS_HINT_AUTO_MS = 10000; // the pill dismisses itself after 10 s of play (and any touch outside it dismisses it sooner)

const PORTRAIT_OK_KEY = "middle-earth-monopoly:phone-portrait-ok"; // sessionStorage: "Cứ chơi dọc" for this session
const IOS_HINT_KEY = "middle-earth-monopoly:phone-ios-hint"; // localStorage: hint dismissed for good

const PHONE_PORTRAIT = "(pointer: coarse) and (max-width: 640px) and (orientation: portrait)";
const COARSE = "(pointer: coarse)";

function mq(query: string): boolean {
  try {
    return globalThis.matchMedia?.(query).matches ?? false;
  } catch {
    return false;
  }
}

/** Subscribes to a media query so the overlay appears and disappears when the phone is turned. */
function useMedia(query: string): boolean {
  const subscribe = (fn: () => void) => {
    const m = globalThis.matchMedia?.(query);
    m?.addEventListener?.("change", fn);
    return () => m?.removeEventListener?.("change", fn);
  };
  return useSyncExternalStore(subscribe, () => mq(query), () => false);
}

function readSession(key: string): string | null {
  try {
    return globalThis.sessionStorage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}
function writeSession(key: string, v: string): void {
  try {
    globalThis.sessionStorage?.setItem(key, v);
  } catch {
    /* blocked: the choice lasts for this page only */
  }
}
function readLocal(key: string): string | null {
  try {
    return globalThis.localStorage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}
function writeLocal(key: string, v: string): void {
  try {
    globalThis.localStorage?.setItem(key, v);
  } catch {
    /* blocked */
  }
}

/** iPhone and iPad (also iPadOS, which reports itself as a Mac with touch). */
function isIOS(): boolean {
  try {
    const ua = navigator.userAgent;
    return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  } catch {
    return false;
  }
}

/** Running as a home-screen app (iOS navigator.standalone, or display-mode standalone elsewhere). */
function isStandalone(): boolean {
  try {
    return (navigator as unknown as { standalone?: boolean }).standalone === true || mq("(display-mode: standalone)") || mq("(display-mode: fullscreen)");
  } catch {
    return false;
  }
}

/** Best-effort fullscreen and landscape lock. Silent on every failure (iOS has neither API). */
export async function requestLandscapeFullscreen(): Promise<void> {
  try {
    const root = document.documentElement as HTMLElement & { requestFullscreen?: () => Promise<void> };
    if (!document.fullscreenElement && typeof root.requestFullscreen === "function" && document.fullscreenEnabled !== false) {
      await root.requestFullscreen();
    }
  } catch {
    /* refused (no gesture, or unsupported) */
  }
  try {
    const o = screen.orientation as ScreenOrientation & { lock?: (t: string) => Promise<void> } | undefined;
    if (o && typeof o.lock === "function") await o.lock("landscape");
  } catch {
    /* refused: the rotate overlay still guides the player */
  }
}

async function leaveFullscreen(): Promise<void> {
  try {
    const o = screen.orientation as ScreenOrientation & { unlock?: () => void } | undefined;
    o?.unlock?.();
  } catch {
    /* ignore */
  }
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
  } catch {
    /* ignore */
  }
}

function RotateIcon() {
  return (
    <svg className="phone-rotate-icon" viewBox="0 0 64 64" aria-hidden="true">
      <rect x="20" y="8" width="24" height="42" rx="5" fill="none" stroke="currentColor" strokeWidth="3" />
      <path d="M50 18 A22 22 0 0 1 56 36" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
      <path d="M52.5 26.5 L56.5 37.5 L46.5 35" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M14 56 A22 22 0 0 1 8 38" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" opacity="0.55" />
    </svg>
  );
}

export function PhoneMode() {
  const started = useStore((s) => s.game !== null);
  const portraitPhone = useMedia(PHONE_PORTRAIT);
  const coarse = useMedia(COARSE);
  const [portraitOk, setPortraitOk] = useState(() => readSession(PORTRAIT_OK_KEY) === "1");
  const [fullscreen, setFullscreen] = useState(() => !!document.fullscreenElement);
  const [iosHint, setIosHint] = useState(() => readLocal(IOS_HINT_KEY) !== "1" && isIOS() && !isStandalone());
  const canFullscreen = typeof document.documentElement.requestFullscreen === "function" && document.fullscreenEnabled !== false;

  // a phone in landscape starts with the chronicle and player strip folded, whatever was remembered on desktop
  // (once per session: after that the player's own choice is kept)
  useEffect(() => {
    if (!isSmallScreen() || !coarse || readSession(FOLD_KEY) === "1") return;
    writeSession(FOLD_KEY, "1");
    writeUiFlag("log-open", false);
    writeUiFlag("left-open", false);
  }, [coarse]);

  // track fullscreen changes (the user can leave with the browser's own gesture)
  useEffect(() => {
    const on = () => setFullscreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", on);
    return () => document.removeEventListener("fullscreenchange", on);
  }, []);

  // one attempt on the first tap into a game (only where fullscreen exists; a gesture is required)
  useEffect(() => {
    if (!started || !coarse || !canFullscreen) return;
    const once = () => {
      if (mq("(orientation: landscape)") || document.fullscreenElement) return;
      void requestLandscapeFullscreen();
    };
    window.addEventListener("pointerup", once, { once: true });
    return () => window.removeEventListener("pointerup", once);
  }, [started, coarse, canFullscreen]);

  const dismissPortrait = useCallback(() => {
    writeSession(PORTRAIT_OK_KEY, "1");
    setPortraitOk(true);
  }, []);
  const dismissIos = useCallback(() => {
    writeLocal(IOS_HINT_KEY, "1");
    setIosHint(false);
  }, []);

  const showOverlay = portraitPhone && !portraitOk;
  const showIosHint = started && !showOverlay && iosHint && coarse;

  // the compact iOS hint is a one-time nudge: it goes away after ~10 s of play, and any touch outside it
  // (the board, the roll button, any control) dismisses it as well; dismissal is remembered like the button
  useEffect(() => {
    if (!showIosHint) return;
    const timer = globalThis.setTimeout(dismissIos, IOS_HINT_AUTO_MS);
    const onPointerDown = (e: PointerEvent) => {
      const t = e.target;
      if (t instanceof Element && t.closest(".phone-ios-hint")) return;
      dismissIos();
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    return () => {
      globalThis.clearTimeout(timer);
      window.removeEventListener("pointerdown", onPointerDown, true);
    };
  }, [showIosHint, dismissIos]);

  return (
    <>
      {showOverlay && (
        <div className="phone-rotate" role="dialog" aria-modal="true" aria-label={PHONE_S.rotateTitle}>
          <RotateIcon />
          <p className="phone-rotate-title">{PHONE_S.rotateTitle}</p>
          <p className="phone-rotate-sub">{PHONE_S.rotateSub}</p>
          <button type="button" className="phone-rotate-skip" onClick={dismissPortrait}>
            {PHONE_S.playPortrait}
          </button>
        </div>
      )}
      {showIosHint && (
        <div className="phone-ios-hint" role="note" title={PHONE_S.iosHint} aria-label={PHONE_S.iosHint}>
          <span>{IOS_HINT_SHORT}</span>
          <button type="button" onClick={dismissIos}>
            {PHONE_S.iosHintOk}
          </button>
        </div>
      )}
      {!showOverlay && coarse && canFullscreen && started && (
        <button
          type="button"
          className="panel phone-fs-btn"
          onClick={() => (fullscreen ? void leaveFullscreen() : void requestLandscapeFullscreen())}
          aria-label={fullscreen ? PHONE_S.exitFull : PHONE_S.enterFull}
          title={fullscreen ? PHONE_S.exitFull : PHONE_S.enterFull}
        >
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
            <path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      )}
    </>
  );
}
