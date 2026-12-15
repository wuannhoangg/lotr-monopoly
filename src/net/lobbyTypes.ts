// Types shared by lobbyStore (UI-facing), host.ts and client.ts. No runtime imports (avoids import cycles).
import type { AiDifficulty, PersonalityId } from "../game/types";
import type { ChatMessage, SeatKind } from "./protocol";

export type { SeatKind };

export type LobbyStatus = "idle" | "creating" | "joining" | "lobby" | "playing" | "closed" | "error";
export type LobbyRole = "host" | "client" | null;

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
  /** My seat index in the lobby (0..3), or null */
  mySeat: number | null;
  seats: LobbySeat[];
  settings: LobbySettings;
  hostName: string;
  /** Player id (game index) -> seat index. Set when the game starts. */
  gameSeats: number[];
  /** Round-trip ms to the host (client only, from ping/pong) */
  ping?: number;
}

// --- chat ---
/** Chat events from a net session to lobbyStore: a history replaces the list, a line is appended. */
export type ChatEvent = { type: "history"; msgs: ChatMessage[] } | { type: "msg"; msg: ChatMessage };
