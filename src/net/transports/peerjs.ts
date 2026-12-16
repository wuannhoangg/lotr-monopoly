// Default transport: PeerJS (WebRTC data channels; the public PeerJS broker only does signalling).
// Star topology: the host is the hub, guests only talk to the host (the game protocol is host-authoritative).
// Host peer id is "lotrmm1-" + room code; a guest gets a random id and connects to the host id.
// Text frames use the "raw" serializer (strings pass through unchanged, no size wrapper).
// App switching (DESIGN-MULTIPLAYER.md 10e): the broker socket is reconnected with the same id (PeerJS reconnect keeps it),
// a guest dials the host again with backoff, and a peer that cannot be used is rebuilt under the same id.
import { Peer, type DataConnection } from "peerjs";
import { RoomIdTakenError, RoomNotFoundError, type Transport, type TransportRole, type TransportRoom, type Unsub } from "../transport";
import { iceServers } from "../ice";
import { backoffMs, devMuted } from "../lifecycle";

export const PEER_ID_PREFIX = "lotrmm1-";
/** Upper bound for one join (broker, data channel). The caller has its own, shorter budget on top. */
const JOIN_TIMEOUT_MS = 20_000;
/** Time given to in-flight messages (the host's roomClosed) before the connections are torn down. */
const FLUSH_MS = 300;
/** Guest: first wait between dials to the host after its connection dropped (doubles up to REDIAL_MAX_MS). */
const REDIAL_MS = 1_500;
const REDIAL_MAX_MS = 8_000;
/** Guest: a redial that is not open after this long is abandoned and tried again. */
const REDIAL_OPEN_MS = 6_000;
/** Signalling: first wait before a broker reconnect (doubles up to BROKER_RETRY_MAX_MS). */
const BROKER_RETRY_MS = 1_000;
const BROKER_RETRY_MAX_MS = 8_000;
/** After this many failed broker reconnects the peer is destroyed and rebuilt under the same id (the id may be lost). */
const REBUILD_AFTER = 4;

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

/** The fields of a PeerJS error that this file reads (PeerError has more). */
interface PeerErr {
  type?: string;
  message?: string;
}

/**
 * One room on one Peer. For the host it holds every guest connection; for a guest, the single connection to the host.
 * Connections are attached before they open so no message is missed. onPeerJoin fires when a connection opens.
 */
class PeerRoom implements TransportRoom {
  private _selfId: string;
  private _peer: Peer;
  private readonly roomId: string;
  private readonly role: TransportRole;
  private readonly opts: PeerJsOptions;
  private readonly conns = new Map<string, DataConnection>();
  /** Peers whose connection is open and announced (onPeerJoin fired, onPeerLeave still owed). */
  private readonly live = new Set<string>();
  private readonly joinEmitter = new Emitter<[string]>();
  private readonly leaveEmitter = new Emitter<[string]>();
  private readonly messageEmitter = new Emitter<[string, string]>();
  private readonly errorEmitter = new Emitter<[string]>();
  private readonly brokerEmitter = new Emitter<[boolean]>();
  private readonly rebuiltEmitter = new Emitter<[]>();
  private left = false;
  private redial: (() => DataConnection) | null = null;
  private redialTimer: ReturnType<typeof setTimeout> | null = null;
  private redialFails = 0;
  /** The broker link is down (set on "disconnected", cleared on the next "open") */
  private brokerDown = false;
  private brokerTimer: ReturnType<typeof setTimeout> | null = null;
  private brokerFails = 0;
  private rebuildTimer: ReturnType<typeof setTimeout> | null = null;
  private rebuildFails = 0;
  private rebuilding = false;

  constructor(peer: Peer, selfId: string, roomId: string, role: TransportRole, opts: PeerJsOptions) {
    this._peer = peer;
    this._selfId = selfId;
    this.roomId = roomId;
    this.role = role;
    this.opts = opts;
    this.bind(peer);
  }

  get selfId(): string {
    return this._selfId;
  }

  /** The raw PeerJS peer (replaced when the peer is rebuilt: see onRebuilt). */
  get peer(): Peer {
    return this._peer;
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
      // text only: anything else is not from this protocol. A muted page (DEV test hook) hears nothing.
      if (typeof data === "string" && !devMuted()) this.messageEmitter.emit(id, data);
    });
    conn.on("error", (err: Error) => this.errorEmitter.emit(err.message));
    conn.on("close", () => {
      if (this.conns.get(id) !== conn) return; // replaced by a newer connection, or already handled
      this.conns.delete(id);
      if (this.live.delete(id) && !this.left) this.leaveEmitter.emit(id);
      this.scheduleRedial();
    });
  }

  /** Guest only: enables redialing the host after its connection closed. Called once the first join has succeeded. */
  enableRedial(): void {
    this.redial = () => this._peer.connect(PEER_ID_PREFIX + this.roomId, { reliable: true, serialization: "raw" });
  }

  /** Guest only: the host was not reachable for the last dial (peer-unavailable): dial again after a backoff. */
  redialSoon(): void {
    this.scheduleRedial();
  }

  /** Guest only: an open connection to the host exists. */
  private hostLinkOpen(): boolean {
    return this.openConn(PEER_ID_PREFIX + this.roomId) !== undefined;
  }

  /**
   * Guest only: dials the host again after a backoff (the host may be a reloaded page that is not up yet, or the link
   * may have dropped in the background). A dial that does not open in time is closed, which schedules the next one.
   */
  private scheduleRedial(): void {
    if (!this.redial || this.left || this.redialTimer) return;
    const wait = backoffMs(this.redialFails, REDIAL_MS, REDIAL_MAX_MS);
    this.redialFails++;
    this.redialTimer = setTimeout(() => {
      this.redialTimer = null;
      this.dialNow();
    }, wait);
  }

  /** One dial to the host now (no backoff). Waits for the broker when this peer is not connected to it. */
  private dialNow(): void {
    if (this.left || !this.redial || this.hostLinkOpen()) return;
    if (this._peer.destroyed || this._peer.disconnected) {
      this.scheduleRedial(); // the broker link comes back first (onBrokerUp dials at once as well)
      return;
    }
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
      conn.on("open", () => {
        clearTimeout(guard);
        this.redialFails = 0;
      });
    } catch {
      this.scheduleRedial();
    }
  }

  // ---------------------------------------------------------------- app switching

  /** Connection to a peer that is open right now (for the guest: the host). */
  openConn(id: string): DataConnection | undefined {
    const c = this.conns.get(id);
    return c?.open ? c : undefined;
  }

  /**
   * Brings the link back (TransportRoom.recover): reconnects the broker, rebuilds a dead peer, and on a guest dials the
   * host now when no link is open. Idempotent.
   */
  recover(): void {
    if (this.left) return;
    if (this._peer.destroyed) {
      this.rebuild();
      return;
    }
    if (this._peer.disconnected) {
      this.reconnectBroker();
      return;
    }
    if (this.role === "guest" && this.redial && !this.hostLinkOpen()) {
      this.clearRedialTimer();
      this.dialNow();
    }
  }

  onBroker(h: (up: boolean) => void): Unsub {
    return this.brokerEmitter.on((up) => h(up));
  }

  onRebuilt(h: () => void): Unsub {
    return this.rebuiltEmitter.on(() => h());
  }

  /** Listeners of the current peer: connections (host), errors, broker link. Called again for a rebuilt peer. */
  private bind(peer: Peer): void {
    peer.on("connection", (conn) => {
      if (this.role !== "host" || peer !== this._peer || this.left) {
        conn.close();
        return;
      }
      this.attach(conn);
    });
    peer.on("error", (err: PeerErr) => this.onPeerError(peer, err));
    // The broker socket can drop while data channels stay up (or the page was frozen). Reconnect with the same id.
    peer.on("disconnected", () => this.onBrokerDown(peer));
    peer.on("open", () => this.onBrokerUp(peer));
  }

  private onPeerError(peer: Peer, err: PeerErr): void {
    if (peer !== this._peer || this.left) return;
    if (peer.destroyed) {
      // a rebuild that the broker refused (the old id is still held there): try again later
      this.armRebuild();
      return;
    }
    if (err.type === "peer-unavailable") {
      // a redial found no host yet (it is restarting): try again soon, this is not an error for the player
      this.redialSoon();
      return;
    }
    // a refused rebuild (id still held by the broker): PeerJS destroys the peer right after this error, so the broker
    // timer would have nothing to reconnect. Schedule another rebuild under the same id (host) / a fresh id (guest).
    if (err.type === "unavailable-id") {
      this.armRebuild();
      return;
    }
    this.errorEmitter.emit(err.message || String(err.type));
  }

  private onBrokerDown(peer: Peer): void {
    if (peer !== this._peer || this.left || this.brokerDown) return;
    this.brokerDown = true;
    this.brokerEmitter.emit(false);
    this.armBrokerRetry();
  }

  private onBrokerUp(peer: Peer): void {
    if (peer !== this._peer || this.left || !this.brokerDown) return;
    this.brokerDown = false;
    this.brokerFails = 0;
    this.clearBrokerTimer();
    this.brokerEmitter.emit(true);
    // the host is reached through the broker: a guest dials it again at once
    if (this.role === "guest") this.clearRedialTimer();
    if (this.role === "guest") this.dialNow();
  }

  private armBrokerRetry(): void {
    this.clearBrokerTimer();
    const wait = backoffMs(this.brokerFails, BROKER_RETRY_MS, BROKER_RETRY_MAX_MS);
    this.brokerFails++;
    this.brokerTimer = setTimeout(() => {
      this.brokerTimer = null;
      if (this.left) return;
      if (this.brokerFails > REBUILD_AFTER || this._peer.destroyed) {
        this.rebuild();
        return;
      }
      // reconnectBroker arms the next retry: a reconnect that never answers is retried by that timer
      if (this._peer.disconnected) this.reconnectBroker();
    }, wait);
  }

  private reconnectBroker(): void {
    this.clearBrokerTimer();
    if (this._peer.destroyed || !this._peer.disconnected) return;
    try {
      this._peer.reconnect();
    } catch {
      // not reconnectable (destroyed): recover() rebuilds next time
    }
    this.armBrokerRetry();
  }

  /**
   * The peer cannot be used (destroyed, or the broker keeps refusing its id): a new Peer under the same id (host) or
   * a new random id (guest). The old connections are gone: the host drops them into grace (leave), a guest dials again.
   */
  private rebuild(): void {
    if (this.left || this.rebuilding) return;
    this.rebuilding = true;
    this.clearBrokerTimer();
    this.clearRebuildTimer();
    this.clearRedialTimer();
    const old = this._peer;
    const liveIds = [...this.live];
    // the close events of the old connections are ignored (conns no longer holds them); the leave events go out below
    this.conns.clear();
    this.live.clear();
    try {
      if (!old.destroyed) old.destroy();
    } catch {
      // nothing to do: the old peer is gone either way
    }
    for (const id of liveIds) this.leaveEmitter.emit(id);
    const fresh = openPeer(this.roomId, this.role, this.opts);
    this._peer = fresh;
    this.bind(fresh);
    fresh.on("open", (id: string) => {
      if (fresh !== this._peer || this.left) return;
      this._selfId = id;
      this.rebuilding = false;
      this.rebuildFails = 0;
      this.brokerFails = 0;
      this.brokerDown = false;
      this.rebuiltEmitter.emit();
      this.brokerEmitter.emit(true);
      if (this.role === "guest" && this.redial) this.dialNow();
    });
  }

  private armRebuild(): void {
    if (this.rebuildTimer || this.left) return;
    this.rebuilding = false;
    const wait = backoffMs(this.rebuildFails, BROKER_RETRY_MS, BROKER_RETRY_MAX_MS);
    this.rebuildFails++;
    this.rebuildTimer = setTimeout(() => {
      this.rebuildTimer = null;
      this.rebuild();
    }, wait);
  }

  private clearBrokerTimer(): void {
    if (this.brokerTimer) clearTimeout(this.brokerTimer);
    this.brokerTimer = null;
  }

  private clearRedialTimer(): void {
    if (this.redialTimer) clearTimeout(this.redialTimer);
    this.redialTimer = null;
  }

  private clearRebuildTimer(): void {
    if (this.rebuildTimer) clearTimeout(this.rebuildTimer);
    this.rebuildTimer = null;
  }

  // ---------------------------------------------------------------- messages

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
    if (devMuted()) return;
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

  async leave(): Promise<void> {
    if (this.left) return;
    // the listeners of this room are about to be dropped by the caller; no leave events from here on
    if (this.conns.size > 0) await new Promise((r) => setTimeout(r, FLUSH_MS));
    this.left = true;
    this.clearRedialTimer();
    this.clearBrokerTimer();
    this.clearRebuildTimer();
    for (const c of this.conns.values()) c.close();
    this.conns.clear();
    this.live.clear();
    if (!this._peer.destroyed) this._peer.destroy();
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

/** A new Peer: the host registers the room id; a guest gets a random id from the broker. */
function openPeer(roomId: string, role: TransportRole, opts: PeerJsOptions): Peer {
  const options = { config: { iceServers: opts.iceServers ?? iceServers() } };
  return role === "host" ? new Peer(PEER_ID_PREFIX + roomId, options) : new Peer(options);
}

function joinPeer(roomId: string, role: TransportRole, opts: PeerJsOptions): Promise<TransportRoom> {
  return new Promise<TransportRoom>((resolve, reject) => {
    const peer = openPeer(roomId, role, opts);
    let settled = false;
    let created: PeerRoom | null = null;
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
      // a failed join is not a room: its listeners are switched off so nothing rebuilds the peer behind our back
      if (created) void created.leave();
      else if (!peer.destroyed) peer.destroy();
      reject(e);
    };

    // until the join is settled, errors fail it; afterwards the room's own listeners handle the peer
    peer.on("error", (err: PeerErr) => {
      if (settled) return;
      if (err.type === "unavailable-id") fail(new RoomIdTakenError());
      else if (err.type === "peer-unavailable") fail(new RoomNotFoundError());
      else fail(new Error(err.message || String(err.type)));
    });

    peer.on("open", (id: string) => {
      if (settled) return; // a later open is a reconnect: the room handles it
      const r = new PeerRoom(peer, id, roomId, role, opts);
      created = r;
      if (role === "host") {
        finish(r);
        return;
      }
      // guest: one connection, to the host. It is attached before it opens.
      const conn = peer.connect(PEER_ID_PREFIX + roomId, { reliable: true, serialization: "raw" });
      r.attach(conn);
      conn.on("open", () => {
        r.enableRedial();
        finish(r);
      });
      conn.on("error", (err: Error) => fail(new Error(err.message || "connection failed")));
      conn.on("close", () => fail(new Error("connection closed before open")));
    });
  });
}
