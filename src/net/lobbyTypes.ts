// Types shared by lobbyStore (UI-facing), host.ts and client.ts. No runtime imports (avoids import cycles).
import type { AiDifficulty, PersonalityId } from "../game/types";
import type { GameRules } from "../game/rules";
import type { ChatMessage, SeatKind } from "./protocol";

export type { SeatKind };

export type LobbyStatus = "idle" | "creating" | "joining" | "lobby" | "playing" | "closed" | "error";
export type LobbyRole = "host" | "client" | null;

/**
 * This tab's link state, for the status chip (ui/NetStatus.tsx). Guest: "away" = the host is away (calm notice, the
 * countdown ends at `until`), "lost" = the notice is over and the room is still kept (retrying), "back" = it came back.
 * Host: "reconnecting" = the signalling link is down, "back" = it came back. "ok" shows nothing.
 */
export type LinkPhase = "ok" | "away" | "lost" | "reconnecting" | "back";
export interface LinkInfo {
  phase: LinkPhase;
  /** epoch ms when the phase ends (countdown), or null */
  until: number | null;
  /** Guest "away": epoch ms when the host was first seen as away (used for the "Rời phòng" escape after ~25 s) */
  since?: number | null;
}
export const LINK_OK: LinkInfo = { phase: "ok", until: null };

/** A guest seat whose tab is hidden or unreachable: "away" for the first minute, then "lost" (seat still kept). */
export interface AwaySeat {
  seat: number;
  phase: "away" | "lost";
}

/** One seat as the UI sees it. `peerId` is only filled on the host. */
export interface LobbySeat {
  kind: SeatKind;
  name: string;
  race: number;
  personality?: PersonalityId;
  difficulty?: AiDifficulty;
  ready: boolean;
  connected: boolean;
  peerId?: string;
}

export interface LobbySettings {
  difficulty: AiDifficulty;
  /** Host-owned table rules, copied from the lobby snapshot for guests. */
  rules: GameRules;
  /** Host only; never sent to clients (it would let them predict dice). Used by tests. */
  seed?: number;
}

export interface LobbyView {
  status: LobbyStatus;
  role: LobbyRole;
  roomCode: string | null;
  /** Fatal or status message (status "error" or "closed") */
  error: string | null;
  /** Transient message, e.g. an action was refused. The UI shows it and calls dismissNotice(). */
  notice: string | null;
  /** My seat index in the lobby (0..5), or null */
  mySeat: number | null;
  seats: LobbySeat[];
  settings: LobbySettings;
  hostName: string;
  /** Player id (game index) -> seat index. Set when the game starts. */
  gameSeats: number[];
  /** Round-trip ms to the host (client only, from ping/pong) */
  ping?: number;
  // --- app switching ---
  /** My link to the host (guest) or my signalling link (host). See LinkPhase. */
  link: LinkInfo;
  /** Host only: guest seats that said they are away, or lost (seat kept) */
  awaySeats: AwaySeat[];
}

// --- chat ---
/** Chat events from a net session to lobbyStore: a history replaces the list, a line is appended. */
export type ChatEvent = { type: "history"; msgs: ChatMessage[] } | { type: "msg"; msg: ChatMessage };
