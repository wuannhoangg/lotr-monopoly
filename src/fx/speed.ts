// FX speed: how fast movement and cinematics play. Chosen in Settings: Chậm 0.4x · Thường 0.6x (default) · Nhanh 1x ·
// Rất nhanh 1.6x · Tắt (no cinematics, toasts only, pieces teleport-hop). Thường is the old "Chậm" tier (full cinematics,
// same caps); the old 1x/1.6x/2.5x presets moved one rank up. The choice persists in localStorage (wrapped:
// storage may be blocked). Movement hops and cinematic durations divide by the multiplier (see moveDur / hopSeconds).
import { useSyncExternalStore } from "react";
import type { GameEvent, GameState } from "../game/types";

export type FxSpeedSetting = "slow" | "normal" | "fast" | "vfast" | "off";
/** Cinematic tier used by the FX director for caps: 0 off, 1 fast (>= 1.6x), 2 normal (>= 1x), 3 slow (< 1x: Chậm and Thường). */
export type FxSpeedLevel = 0 | 1 | 2 | 3;

export const SPEED_OPTIONS: readonly { id: FxSpeedSetting; label: string; mult: number }[] = [
  { id: "slow", label: "Chậm", mult: 0.4 },
  { id: "normal", label: "Thường", mult: 0.6 },
  { id: "fast", label: "Nhanh", mult: 1 },
  { id: "vfast", label: "Rất nhanh", mult: 1.6 },
  { id: "off", label: "Tắt", mult: 0 },
];

/** Speed multiplier per setting (0 = off). */
export const SPEED_MULT: Record<FxSpeedSetting, number> = {
  slow: 0.4,
  normal: 0.6,
  fast: 1,
  vfast: 1.6,
  off: 0,
};

/** Coarse tier per cinematic level (kept for code that still indexes by level). */
export const SPEED_FACTOR: Record<FxSpeedLevel, number> = { 0: 0, 1: 1.6, 2: 1, 3: 0.6 };

/** Seconds for one tile hop at 1x. Tile hop default ~0.25 s at "Thường". */
const BASE_HOP_S = 0.25;
/** Hop duration when speed is off (pieces still need a short move so the game state reads in order). */
const OFF_HOP_S = 0.04;

// v3: presets moved one rank (Thường is 0.6x now); a v2 choice would otherwise map to a different speed
const KEY = "middle-earth-monopoly:fxspeed-v3";
const DEFAULT: FxSpeedSetting = "normal";
const listeners = new Set<() => void>();

function isSetting(v: unknown): v is FxSpeedSetting {
  return typeof v === "string" && v in SPEED_MULT;
}

function load(): FxSpeedSetting {
  try {
    const v = globalThis.localStorage?.getItem(KEY);
    if (isSetting(v)) return v;
  } catch {
    // storage blocked: default
  }
  return DEFAULT;
}

let setting: FxSpeedSetting = load();

/** Current choice. */
export function getFxSpeed(): FxSpeedSetting {
  return setting;
}

/** Set the choice and persist it. */
export function setFxSpeed(s: FxSpeedSetting): void {
  if (!isSetting(s) || s === setting) return;
  setting = s;
  try {
    globalThis.localStorage?.setItem(KEY, s);
  } catch {
    // storage blocked: the choice lasts for this session only
  }
  listeners.forEach((fn) => fn());
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** React hook: the current setting, re-rendering on change. */
export function useFxSpeed(): FxSpeedSetting {
  return useSyncExternalStore(subscribe, getFxSpeed, getFxSpeed);
}

/** Current multiplier (0 when off). Read this from any animation that should follow the speed setting. */
export function speedMultiplier(): number {
  return SPEED_MULT[setting];
}

/** Scales a base duration (seconds at 1x) by the speed setting. Off returns a short fixed time. */
export function moveDur(base: number): number {
  const m = speedMultiplier();
  return m === 0 ? Math.min(base, OFF_HOP_S) : base / m;
}

/** Effective cinematic tier for one event (the director uses it for caps; the duration itself uses speedMultiplier). */
export function speedFor(_humanInvolved: boolean): FxSpeedLevel {
  const m = speedMultiplier();
  if (m === 0) return 0;
  if (m >= 1.6) return 1;
  if (m >= 1) return 2;
  return 3;
}

/** Player ids named by an event (tiles resolve to their owner). Used to decide whether the local human is involved. */
function idsOf(ev: GameEvent, g: GameState | null): number[] {
  const out: number[] = [];
  const add = (v: unknown) => {
    if (typeof v === "number") out.push(v);
  };
  const tileOwner = (t: unknown) => {
    if (typeof t === "number" && g) add(g.tiles[t]?.owner);
  };
  switch (ev.type) {
    case "move":
      add(ev.player);
      break;
    case "battle":
      add(ev.result.attacker);
      add(ev.result.defender);
      tileOwner(ev.result.tile);
      break;
    case "nazgul":
      add(ev.attacked);
      break;
    case "ring":
      add(ev.holder);
      break;
    case "ringDuel":
      add(ev.challenger);
      add(ev.bearer);
      add(ev.winner);
      break;
    default: {
      const rec = ev as unknown as Record<string, unknown>;
      for (const k of ["player", "from", "to", "creditor", "bearer", "targetPlayer", "owner"]) add(rec[k]);
      tileOwner(rec.tile);
      tileOwner(rec.targetTile);
    }
  }
  return out;
}

/** True when a human player is named by the event (or owns the tile it happens on). */
export function involvesHuman(ev: GameEvent, g: GameState | null): boolean {
  if (!g) return false;
  const humans = new Set(g.players.filter((p) => !p.isAI).map((p) => p.id));
  return idsOf(ev, g).some((id) => humans.has(id));
}

/** Seconds per tile hop for a mover (Piece.tsx animates with it; the director waits with it). Same for everyone. */
export function hopSeconds(_human: boolean): number {
  const m = speedMultiplier();
  return m === 0 ? OFF_HOP_S : BASE_HOP_S / m;
}

/** Base seconds for the dice toss + two bounces to settle on their rolled faces. */
export const DICE_SETTLE_BASE_S = 1.65;
/** Real seconds to hold and display the settled dice result before the piece begins moving. */
export const DICE_READ_HOLD_S = 1.0;

/** Total real-time delay (seconds) from roll start until the hero piece starts hopping. */
export function dicePreMoveDelay(): number {
  const mult = speedMultiplier();
  if (mult === 0) return 0.55; // FX off: brief pause so rolled dice can still be read
  return DICE_SETTLE_BASE_S / mult + DICE_READ_HOLD_S;
}
