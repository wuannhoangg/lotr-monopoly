// Transport abstraction: one room per room code. Messages are text (JSON, see protocol.ts).
// Implementations: transports/peerjs.ts (default: PeerJS broker + WebRTC data), transports/trystero.ts
// (fallback: Nostr signalling + WebRTC) and transports/loopback.ts (tests).
import type { Peer } from "peerjs";

export type Unsub = () => void;

/** The host's room id is already registered on the signalling broker: the host picks another code. */
export class RoomIdTakenError extends Error {
  constructor() {
    super("room id taken");
    this.name = "RoomIdTakenError";
  }
}

/** No host answers under this room code (the guest's join failed fast). The UI text is built by the caller. */
export class RoomNotFoundError extends Error {
  constructor() {
    super("room not found");
    this.name = "RoomNotFoundError";
  }
}

/** "host" creates the room under `roomId`; "guest" joins an existing one. */
export type TransportRole = "host" | "guest";

export interface TransportRoom {
  /** This peer's id in the room (stable while connected). */
  readonly selfId: string;
  /**
   * The raw PeerJS peer, only on the PeerJS transport (for voice calls later). Undefined on other transports.
   * Do not use it for game messages: those go through send/onMessage.
   */
  readonly peer?: Peer;
  /** Sends text to one peer, or to every other peer when `to` is null. Failures are reported via onError. */
  send(to: string | null, data: string): void;
  onMessage(handler: (from: string, data: string) => void): Unsub;
  onPeerJoin(handler: (peerId: string) => void): Unsub;
  onPeerLeave(handler: (peerId: string) => void): Unsub;
  onError(handler: (message: string) => void): Unsub;
  /** Leaves the room and releases connections. Other peers receive onPeerLeave. */
  leave(): Promise<void>;
  // --- app switching (optional: only the PeerJS transport has them; see DESIGN-MULTIPLAYER.md 10e) ---
  /**
   * Brings the link back after a freeze or a dropped signalling socket: reconnects to the broker with the same id,
   * rebuilds the peer when that is impossible, and on a guest dials the host again. Idempotent; safe to call often.
   */
  recover?(): void;
  /** Signalling (broker) link changes: true when connected again, false when lost. */
  onBroker?(handler: (up: boolean) => void): Unsub;
  /** The raw peer was replaced (host: same id; guest: new id). Voice calls must bind to the new peer. */
  onRebuilt?(handler: () => void): Unsub;
}

export interface Transport {
  readonly name: string;
  /**
   * Joins the room `roomId` in the given role. Resolves once the local side can send.
   * Rejects with RoomIdTakenError (host, id taken), RoomNotFoundError (guest, no host) or a plain Error.
   */
  join(roomId: string, role: TransportRole): Promise<TransportRoom>;
}
