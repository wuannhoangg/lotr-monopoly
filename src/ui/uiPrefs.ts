// Remembered layout choices (left player panel, action bar, chronicle size). Per browser, in localStorage.
// Every access is wrapped: storage may be blocked, in which case the defaults apply for the session.
import { useCallback, useSyncExternalStore } from "react";

const PREFIX = "middle-earth-monopoly:ui-";

function read(key: string): string | null {
  try {
    return globalThis.localStorage?.getItem(PREFIX + key) ?? null;
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    globalThis.localStorage?.setItem(PREFIX + key, value);
  } catch {
    // blocked storage: the choice lasts for this session only
  }
}

/** The phone layout media query: narrow screens, or a short landscape screen (a phone in landscape). */
export const SMALL_SCREEN_QUERY = "(max-width: 680px), (max-height: 500px) and (orientation: landscape)";

/** Phone-sized screens start with the side panels folded away (also a phone in landscape: a short, wide screen). */
export function isSmallScreen(): boolean {
  try {
    return globalThis.matchMedia?.(SMALL_SCREEN_QUERY).matches ?? false;
  } catch {
    return false;
  }
}

/** Re-renders when the phone layout query starts or stops matching (rotation, window resize). */
export function useIsSmallScreen(): boolean {
  return useSyncExternalStore(
    (fn: () => void) => {
      try {
        const mql = globalThis.matchMedia?.(SMALL_SCREEN_QUERY);
        mql?.addEventListener("change", fn);
        return () => mql?.removeEventListener("change", fn);
      } catch {
        return () => {};
      }
    },
    isSmallScreen,
    () => false,
  );
}

// Tiny store per key so several components can share one setting and re-render together.
const cache = new Map<string, string | null>();
const subs = new Map<string, Set<() => void>>();

function getValue(key: string, fallback: string): string {
  if (!cache.has(key)) cache.set(key, read(key));
  return cache.get(key) ?? fallback;
}

function setValue(key: string, value: string): void {
  cache.set(key, value);
  write(key, value);
  subs.get(key)?.forEach((fn) => fn());
}

/** A remembered string setting. `fallback` applies when nothing is stored yet. */
export function useUiSetting(key: string, fallback: string): [string, (v: string) => void] {
  const subscribe = useCallback(
    (fn: () => void) => {
      let set = subs.get(key);
      if (!set) subs.set(key, (set = new Set()));
      set.add(fn);
      return () => set?.delete(fn);
    },
    [key],
  );
  const value = useSyncExternalStore(subscribe, () => getValue(key, fallback), () => fallback);
  const update = useCallback((v: string) => setValue(key, v), [key]);
  return [value, update];
}

/** Remembered boolean. Returns `fallback` (a value or a function of the screen size) when nothing is stored. */
export function useUiFlag(key: string, fallback: boolean | (() => boolean)): [boolean, (v: boolean) => void] {
  const dflt = typeof fallback === "function" ? fallback() : fallback;
  const [raw, set] = useUiSetting(key, dflt ? "1" : "0");
  const stored = cache.get(key) ?? null;
  const value = stored === null ? dflt : raw === "1";
  return [value, (v: boolean) => set(v ? "1" : "0")];
}

/** Writes a remembered flag from outside a component (PhoneMode folds the panels once per phone session). */
export function writeUiFlag(key: string, v: boolean): void {
  setValue(key, v ? "1" : "0");
}

/** Remembered number, clamped to [min, max]. */
export function useUiNumber(key: string, fallback: number, min: number, max: number): [number, (v: number) => void] {
  const [raw, set] = useUiSetting(key, String(fallback));
  const n = Number(raw);
  const value = Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
  return [value, (v: number) => set(String(Math.min(max, Math.max(min, v))))];
}
