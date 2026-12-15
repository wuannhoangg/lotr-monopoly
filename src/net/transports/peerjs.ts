// Default transport: PeerJS (WebRTC data channels; the public PeerJS broker only does signalling).
// Star topology: the host is the hub, guests only talk to the host (the game protocol is host-authoritative).
// Host peer id is "lotrmm1-" + room code; a guest gets a random id and connects to the host id.
// Text frames use the "raw" serializer (strings pass through unchanged, no size wrapper).
// See DESIGN-MULTIPLAYER.md, "PeerJS transport".
import { Peer, type DataConnection } from "peerjs";
import { RoomIdTakenError, RoomNotFoundError, type Transport, type TransportRole, type TransportRoom, type Unsub } from "../transport";
import { iceServers } from "../ice";

export const PEER_ID_PREFIX = "lotrmm1-";
/** Upper bound for one join (broker, data channel). The caller has its own, shorter budget on top. */
const JOIN_TIMEOUT_MS = 20_000;
/** Time given to in-flight messages (the host's roomClosed) before the connections are torn down. */
const FLUSH_MS = 300;
/** Guest: wait between dials to the host after its connection dropped. */
const REDIAL_MS = 1_500;
/** Guest: a redial that is not open after this long is abandoned and tried again. */
const REDIAL_OPEN_MS = 6_000;

type Handler<T extends unknown[]> = (...args: T) => void;

class Emitter<T extends unknown[]> {
  private readonly hs = new Set<Handler<T>>();
  on(h: Handler<T>): Unsub {
    this.hs.add(h);
    return () => this.hs.delete(h);
  }
  emit(...args: T): void {
    for (const h of [...this.hs]) h(...args);
  }
}

/**
 * One room on one Peer. For the host it holds every guest connection; for a guest, the single connection to the host.
 * Connections are attached before they open so no message is missed. onPeerJoin fires when a connection opens.
 */
class PeerRoom implements TransportRoom {
  readonly selfId: string;
  readonly peer: Peer;
  private readonly conns = new Map<string, DataConnection>();
  /** Peers whose connection is open and announced (onPeerJoin fired, onPeerLeave still owed). */
  private readonly live = new Set<string>();
  private readonly joinEmitter = new Emitter<[string]>();
  private readonly leaveEmitter = new Emitter<[string]>();
  private readonly messageEmitter = new Emitter<[string, string]>();
  private readonly errorEmitter = new Emitter<[string]>();
  private left = false;
  private redial: (() => DataConnection) | null = null;
  private redialTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(peer: Peer, selfId: string) {
    this.peer = peer;
    this.selfId = selfId;
  }

  /** Wires one connection. Safe to call before it opens. */
  attach(conn: DataConnection): void {
    const id = conn.peer;
    const prev = this.conns.get(id);
    if (prev && prev !== conn) prev.close();
    this.conns.set(id, conn);
    const onOpen = () => {
      if (this.left || this.live.has(id) || this.conns.get(id) !== conn) return;
      this.live.add(id);
      this.joinEmitter.emit(id);
    };
    conn.on("open", onOpen);
    if (conn.open) onOpen();
    conn.on("data", (data: unknown) => {
      // text only: anything else is not from this protocol
      if (typeof data === "string") this.messageEmitter.emit(id, data);
    });
    conn.on("error", (err: Error) => this.errorEmitter.emit(err.message));
    conn.on("close", () => {
      if (this.conns.get(id) !== conn) return; // replaced by a newer connection, or already handled
      this.conns.delete(id);
      if (this.live.delete(id) && !this.left) this.leaveEmitter.emit(id);
      this.scheduleRedial();
    });
  }

  /** Guest only: enables redialing the host after its connection closed. Called once the join has succeeded. */
  enableRedial(dial: () => DataConnection): void {
    this.redial = dial;
  }

  /** Guest only: the host was not reachable for the last dial (peer-unavailable): dial again after REDIAL_MS. */
  redialSoon(): void {
    this.scheduleRedial();
  }

  /**
   * Guest only: dials the host again after REDIAL_MS (the host may be a reloaded page that is not up yet).
   * A dial that does not open in time is closed, which schedules the next one.
   */
  private scheduleRedial(): void {
    if (!this.redial || this.left || this.redialTimer) return;
    this.redialTimer = setTimeout(() => {
      this.redialTimer = null;
      if (this.left || !this.redial) return;
      try {
        const conn = this.redial();
        this.attach(conn);
        const guard = setTimeout(() => {
          if (!conn.open) {
            // close() on a connection that never opened emits no "close" event, so the next dial is scheduled here
            conn.close();
            this.scheduleRedial();
          }
        }, REDIAL_OPEN_MS);
        conn.on("open", () => clearTimeout(guard));
      } catch {
        this.scheduleRedial();
      }
    }, REDIAL_MS);
  }

  /** Connection to a peer that is open right now (for the guest: the host). */
  openConn(id: string): DataConnection | undefined {
    const c = this.conns.get(id);
    return c?.open ? c : undefined;
  }

  send(to: string | null, data: string): void {
    if (this.left) return;
    if (to !== null) {
      const c = this.openConn(to);
      if (!c) return; // gone: the caller learns it from onPeerLeave
      this.sendOn(c, data);
      return;
    }
    for (const c of this.conns.values()) if (c.open) this.sendOn(c, data);
  }

  private sendOn(c: DataConnection, data: string): void {
    try {
      c.send(data);
    } catch (e) {
      this.errorEmitter.emit((e as Error).message || "send failed");
    }
  }

  onMessage(h: (from: string, data: string) => void): Unsub {
    return this.messageEmitter.on((f, d) => h(f, d));
  }

  /** Like trystero's replay option: peers already open are reported once, asynchronously. */
  onPeerJoin(h: (peerId: string) => void): Unsub {
    const unsub = this.joinEmitter.on((p) => h(p));
    for (const id of [...this.live]) queueMicrotask(() => h(id));
    return unsub;
  }

  onPeerLeave(h: (peerId: string) => void): Unsub {
    return this.leaveEmitter.on((p) => h(p));
  }

  onError(h: (message: string) => void): Unsub {
    return this.errorEmitter.on((m) => h(m));
  }

  /** Reports a transport error to the listeners (used by the Peer's own error events after the join). */
  reportError(message: string): void {
    this.errorEmitter.emit(message);
  }

  async leave(): Promise<void> {
    if (this.left) return;
    // the listeners of this room are about to be dropped by the caller; no leave events from here on
    if (this.conns.size > 0) await new Promise((r) => setTimeout(r, FLUSH_MS));
    this.left = true;
    if (this.redialTimer) clearTimeout(this.redialTimer);
    this.redialTimer = null;
    for (const c of this.conns.values()) c.close();
    this.conns.clear();
    this.live.clear();
    if (!this.peer.destroyed) this.peer.destroy();
  }
}

export interface PeerJsOptions {
  /** Overrides the ICE servers (default: iceServers() from ice.ts) */
  iceServers?: RTCIceServer[];
}

export function createPeerJsTransport(opts: PeerJsOptions = {}): Transport {
  return {
    name: "peerjs",
    join(roomId: string, role: TransportRole): Promise<TransportRoom> {
      return joinPeer(roomId, role, opts);
    },
  };
}

function joinPeer(roomId: string, role: TransportRole, opts: PeerJsOptions): Promise<TransportRoom> {
  return new Promise<TransportRoom>((resolve, reject) => {
    const options = { config: { iceServers: opts.iceServers ?? iceServers() } };
    // the host registers the room id; a guest gets a random id from the broker
    const peer = role === "host" ? new Peer(PEER_ID_PREFIX + roomId, options) : new Peer(options);
    let room: PeerRoom | null = null;
    let settled = false;
    const timer = setTimeout(() => fail(new Error("peer join timeout")), JOIN_TIMEOUT_MS);

    const finish = (r: PeerRoom) => {
      settled = true;
      clearTimeout(timer);
      resolve(r);
    };
    const fail = (e: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (!peer.destroyed) peer.destroy();
      reject(e);
    };

    peer.on("error", (err) => {
      if (!settled) {
        if (err.type === "unavailable-id") fail(new RoomIdTakenError());
        else if (err.type === "peer-unavailable") fail(new RoomNotFoundError());
        else fail(new Error(err.message || String(err.type)));
        return;
      }
      // a redial found no host yet (it is restarting): try again soon, this is not an error for the player
      if (err.type === "peer-unavailable") {
        room?.redialSoon();
        return;
      }
      room?.reportError(err.message || String(err.type));
    });

    // The broker socket can drop while data channels stay up. Reconnect so new guests can still find the host.
    peer.on("disconnected", () => {
      setTimeout(() => {
        if (!peer.destroyed && peer.disconnected) peer.reconnect();
      }, 2000);
    });

    peer.on("open", (id: string) => {
      if (role === "host") {
        const r = new PeerRoom(peer, id);
        peer.on("connection", (conn) => r.attach(conn));
        room = r;
        finish(r);
        return;
      }
      // guest: one connection, to the host. It is attached before it opens.
      const r = new PeerRoom(peer, id);
      room = r;
      const dial = () => peer.connect(PEER_ID_PREFIX + roomId, { reliable: true, serialization: "raw" });
      const conn = dial();
      r.attach(conn);
      conn.on("open", () => {
        r.enableRedial(dial);
        finish(r);
      });
      conn.on("error", (err: Error) => fail(new Error(err.message || "connection failed")));
      conn.on("close", () => fail(new Error("connection closed before open")));
    });
  });
}
