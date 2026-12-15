// Shared contracts for host.ts and client.ts: the game sink (how a net session drives the game store),
// timing constants (injectable so tests run fast), and the per-tab rejoin token.
import type { GameState, Action } from "../game/types";

/** What a network session needs from the game store. lobbyStore.ts binds it to the real store; tests use a fake. */
export interface GameSink {
  /** Sets the store mode: "host" | "client" (network) or "local" (after leaving). */
  setMode(mode: "local" | "host" | "client"): void;
  /** Installs the first state of a network game. */
  start(game: GameState, pieces: number[]): void;
  /** Replaces the state with a newer one (no autosave, no AI). */
  apply(game: GameState): void;
  /** True while the local FX director is playing a cinematic (the host's AI waits for it). */
  fxBusy(): boolean;
  /** Where dispatch() sends actions: host applies locally, client sends to the host. null = none. */
  setDispatch(fn: ((a: Action) => void) | null): void;
  /** Back to the start screen: game cleared, mode local, dispatch null. */
  reset(): void;
}

export interface NetTiming {
  /** How long a dropped human's seat is kept before an AI takes it over (design: 30 s) */
  graceMs: number;
  /** Delay before each AI step (the local game uses 700 ms) */
  aiDelayMs: number;
  /** Wait between checks while FX is busy */
  fxWaitMs: number;
  /** Host ping interval; clients drop the room after 10 s without one */
  pingMs: number;
  /** Client: how long to wait for the host to answer hello */
  joinTimeoutMs: number;
  /** Client: how long to wait for the host to come back after it dropped */
  hostBackMs: number;
  /** Client: silence from the host (ms) that closes the room */
  hostSilentMs: number;
}

export const DEFAULT_TIMING: NetTiming = {
  graceMs: 30_000,
  aiDelayMs: 700,
  fxWaitMs: 250,
  pingMs: 3_000,
  joinTimeoutMs: 40_000,
  hostBackMs: 30_000,
  hostSilentMs: 10_000,
};

// ------------------------------------------------------------------ rejoin token (sessionStorage, per tab)

const TOKEN_KEY = "middle-earth-monopoly:net-session-v1";

export function loadRejoin(code: string): string | undefined {
  try {
    const raw = globalThis.sessionStorage?.getItem(TOKEN_KEY);
    if (!raw) return undefined;
    const d = JSON.parse(raw) as { code?: unknown; token?: unknown };
    return d.code === code && typeof d.token === "string" ? d.token : undefined;
  } catch {
    return undefined; // storage blocked: the rejoin simply does not happen
  }
}

export function saveRejoin(code: string, token: string): void {
  try {
    globalThis.sessionStorage?.setItem(TOKEN_KEY, JSON.stringify({ code, token }));
  } catch {
    // nothing to do
  }
}

export function clearRejoin(): void {
  try {
    globalThis.sessionStorage?.removeItem(TOKEN_KEY);
  } catch {
    // nothing to do
  }
}
