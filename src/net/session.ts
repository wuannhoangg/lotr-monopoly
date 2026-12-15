// Shared contracts for host.ts and client.ts: the game sink (how a net session drives the game store),
// timing constants (injectable so tests run fast), the per-tab rejoin token (guest) and the saved room (host).
// Both live in sessionStorage: they belong to one tab and survive a reload of that tab, not a new tab or a restart.
import type { GameState, Action, AiDifficulty, PersonalityId } from "../game/types";
import type { ChatMessage, SeatKind } from "./protocol";
import { isValidRoomCode } from "./code";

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
  /** How long a dropped human's seat is kept (lobby and game) before it is freed (lobby) or an AI takes over (game) */
  graceMs: number;
  /** Delay before each AI step (the local game uses 700 ms) */
  aiDelayMs: number;
  /** Wait between checks while FX is busy */
  fxWaitMs: number;
  /** Host ping interval; clients drop the room after 10 s without one */
  pingMs: number;
  /** Client: how long the whole join (room, hello, welcome) may take */
  joinTimeoutMs: number;
  /**
   * Client: how long the room is kept while the host is away or unreachable (auto-retry all the time), then the room
   * closes. Before this, the host's absence is only a calm notice (see hostAwayNoticeMs).
   */
  hostBackMs: number;
  /** Client: silence from the host (ms) after which the host counts as away (a calm notice starts) */
  hostSilentMs: number;
  /** Client: for this long after the host went away the guest shows only a calm "tạm rời đi" notice (HOST_AWAY_NOTICE_MS) */
  hostAwayNoticeMs: number;
  /** Client: the room is kept this long when the host said it is closing its page (HOST_UNLOAD_MAX_MS) */
  hostUnloadMaxMs: number;
  /** Host: a seated peer silent for this long is treated as lost (a peer that said guestAway gets guestAwayMaxMs instead) */
  livenessMs: number;
  /** Host: how long the seat of a guest that said guestAway is kept while it is silent (AWAY_MAX_MS) */
  guestAwayMaxMs: number;
  /** Client: first wait between two tries to repair the link while the host is away or lost (doubles up to retryMaxMs) */
  retryMs: number;
  retryMaxMs: number;
}

/** Guests show a calm "Chủ phòng tạm rời đi" notice (with a countdown) for this long; the game just waits. */
export const HOST_AWAY_NOTICE_MS = 60_000;
/** Longest absence that is survived: the seat (host side) or the room (guest side) is kept this long, with auto-retry. */
export const AWAY_MAX_MS = 180_000;
/** The "back" chip ("Đã kết nối lại") stays this long after a return. */
export const LINK_BACK_CHIP_MS = 3_000;
/**
 * The host said it is closing its page (pagehide, a reload or a closed tab): the room is kept this long for a return
 * (the old reload window). A closed tab is then reported in about this time; a frozen one gets the full window.
 */
export const HOST_UNLOAD_MAX_MS = 15_000;

export const DEFAULT_TIMING: NetTiming = {
  graceMs: 30_000,
  aiDelayMs: 700,
  fxWaitMs: 250,
  pingMs: 3_000,
  joinTimeoutMs: 12_000,
  // a host reload is recoverable (the saved room comes back under the same id); a closed tab is not.
  // The room is kept AWAY_MAX_MS (3 min) while the host is away: see DESIGN-MULTIPLAYER.md 10e.
  hostBackMs: AWAY_MAX_MS,
  hostSilentMs: 10_000,
  hostAwayNoticeMs: HOST_AWAY_NOTICE_MS,
  hostUnloadMaxMs: HOST_UNLOAD_MAX_MS,
  livenessMs: 12_000,
  guestAwayMaxMs: AWAY_MAX_MS,
  retryMs: 1_500,
  retryMaxMs: 8_000,
};

// ------------------------------------------------------------------ guest: rejoin token (sessionStorage, per tab)

const TOKEN_KEY = "middle-earth-monopoly:net-session-v1";
const HOST_KEY = "middle-earth-monopoly:net-host-v1";

interface RejoinRecord {
  code: string;
  token: string;
}

function readRejoin(): RejoinRecord | undefined {
  try {
    const raw = globalThis.sessionStorage?.getItem(TOKEN_KEY);
    if (!raw) return undefined;
    const d = JSON.parse(raw) as { code?: unknown; token?: unknown };
    return typeof d.code === "string" && typeof d.token === "string" ? { code: d.code, token: d.token } : undefined;
  } catch {
    return undefined;
  }
}

export function loadRejoin(code: string): string | undefined {
  const r = readRejoin();
  return r && r.code === code ? r.token : undefined;
}

/** The saved guest room of this tab, whatever its code (for resuming after a reload). */
export function loadAnyRejoin(): { code: string } | undefined {
  const r = readRejoin();
  return r && isValidRoomCode(r.code) ? { code: r.code } : undefined;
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

// ------------------------------------------------------------------ host: saved room (sessionStorage, per tab)

/** One seat as the host keeps it. Tokens are secret: they are never sent to other peers. */
export interface HostSnapshotSeat {
  kind: SeatKind;
  name: string;
  race: number;
  personality?: PersonalityId;
  difficulty?: AiDifficulty;
  ready: boolean;
  token: string | null;
}

/** Everything a host needs to re-open its room after a reload (same code, same seats, same game). */
export interface HostSnapshot {
  v: 1;
  code: string;
  hostName: string;
  difficulty: AiDifficulty;
  seats: HostSnapshotSeat[];
  started: boolean;
  gameSeats: number[];
  rev: number;
  /** The engine state, when the game has started (the host has the full state; nothing is redacted here) */
  game: GameState | null;
  // --- chat --- (optional: snapshots saved before chat existed still load)
  chat?: ChatMessage[];
  chatSeq?: number;
}

export function saveHostSnapshot(snap: HostSnapshot): void {
  try {
    globalThis.sessionStorage?.setItem(HOST_KEY, JSON.stringify(snap));
  } catch {
    // quota or blocked storage: the room simply cannot be restored after a reload
  }
}

/** The saved host room, or undefined when none or when the saved data does not check out. */
export function loadHostSnapshot(): HostSnapshot | undefined {
  try {
    const raw = globalThis.sessionStorage?.getItem(HOST_KEY);
    if (!raw) return undefined;
    const d = JSON.parse(raw) as Partial<HostSnapshot>;
    const ok =
      d.v === 1 &&
      typeof d.code === "string" &&
      isValidRoomCode(d.code) &&
      typeof d.hostName === "string" &&
      Array.isArray(d.seats) &&
      d.seats.length === 4 &&
      Array.isArray(d.gameSeats) &&
      typeof d.started === "boolean" &&
      (!d.started || (typeof d.game === "object" && d.game !== null));
    return ok ? (d as HostSnapshot) : undefined;
  } catch {
    return undefined;
  }
}

export function clearHostSnapshot(): void {
  try {
    globalThis.sessionStorage?.removeItem(HOST_KEY);
  } catch {
    // nothing to do
  }
}
