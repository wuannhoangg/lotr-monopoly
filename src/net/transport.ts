// Transport abstraction: one room per room code. Messages are text (JSON, see protocol.ts).
// Implementations: transports/trystero.ts (WebRTC, Nostr signalling) and transports/loopback.ts (tests).

export type Unsub = () => void;

export interface TransportRoom {
  /** This peer's id in the room (stable while connected). */
  readonly selfId: string;
  /** Sends text to one peer, or to every other peer when `to` is null. Failures are reported via onError. */
  send(to: string | null, data: string): void;
  onMessage(handler: (from: string, data: string) => void): Unsub;
  onPeerJoin(handler: (peerId: string) => void): Unsub;
  onPeerLeave(handler: (peerId: string) => void): Unsub;
  onError(handler: (message: string) => void): Unsub;
  /** Leaves the room and releases connections. Other peers receive onPeerLeave. */
  leave(): Promise<void>;
}

export interface Transport {
  readonly name: string;
  /** Joins the room `roomId`. Resolves once the local side can send. Rejects if the transport cannot start. */
  join(roomId: string): Promise<TransportRoom>;
}
