// In-memory transport for unit tests and same-process simulation. Delivery is asynchronous (microtask)
// so the code under test sees the same ordering rules as a real network: no re-entrant calls.
import type { Transport, TransportRoom, Unsub } from "../transport";

type Handler<T extends unknown[]> = (...args: T) => void;

class Emitter<T extends unknown[]> {
  private hs = new Set<Handler<T>>();
  on(h: Handler<T>): Unsub {
    this.hs.add(h);
    return () => this.hs.delete(h);
  }
  emit(...args: T) {
    for (const h of [...this.hs]) h(...args);
  }
}

/** A network: a set of rooms. Several transports sharing one network see each other. */
export class LoopbackNetwork {
  private rooms = new Map<string, Map<string, LoopbackRoom>>();
  private nextId = 1;
  /** Message log for debugging tests: [from, to|null, data] */
  readonly log: [string, string | null, string][] = [];

  join(roomId: string): LoopbackRoom {
    const id = `peer${this.nextId++}`;
    const room = new LoopbackRoom(this, roomId, id);
    let peers = this.rooms.get(roomId);
    if (!peers) this.rooms.set(roomId, (peers = new Map()));
    // existing peers learn about the newcomer (the newcomer replays existing peers in onPeerJoin)
    for (const other of peers.values()) queueMicrotask(() => other.joinEmitter.emit(id));
    peers.set(id, room);
    return room;
  }

  /** Removes a peer from its room and tells the others (used by leave() and by tests that drop a peer). */
  remove(room: LoopbackRoom) {
    const peers = this.rooms.get(room.roomId);
    if (!peers || !peers.delete(room.selfId)) return;
    for (const other of peers.values()) queueMicrotask(() => other.leaveEmitter.emit(room.selfId));
    if (peers.size === 0) this.rooms.delete(room.roomId);
  }

  peersOf(roomId: string, exceptId: string): string[] {
    return [...(this.rooms.get(roomId)?.keys() ?? [])].filter((id) => id !== exceptId);
  }

  deliver(from: LoopbackRoom, to: string | null, data: string) {
    const peers = this.rooms.get(from.roomId);
    if (!peers) return;
    this.log.push([from.selfId, to, data]);
    for (const [id, other] of peers) {
      if (id === from.selfId) continue;
      if (to !== null && id !== to) continue;
      queueMicrotask(() => other.messageEmitter.emit(from.selfId, data));
    }
  }
}

export class LoopbackRoom implements TransportRoom {
  readonly joinEmitter = new Emitter<[string]>();
  readonly leaveEmitter = new Emitter<[string]>();
  readonly messageEmitter = new Emitter<[string, string]>();
  readonly errorEmitter = new Emitter<[string]>();
  private open = true;

  private readonly net: LoopbackNetwork;
  readonly roomId: string;
  readonly selfId: string;

  constructor(net: LoopbackNetwork, roomId: string, selfId: string) {
    this.net = net;
    this.roomId = roomId;
    this.selfId = selfId;
  }

  send(to: string | null, data: string): void {
    if (!this.open) return;
    this.net.deliver(this, to, data);
  }
  onMessage(h: (from: string, data: string) => void): Unsub {
    return this.messageEmitter.on((f, d) => h(f, d));
  }
  /** Like trystero's replay option: already-present peers are reported once, asynchronously. */
  onPeerJoin(h: (peerId: string) => void): Unsub {
    const unsub = this.joinEmitter.on((p) => h(p));
    for (const other of this.net.peersOf(this.roomId, this.selfId)) queueMicrotask(() => h(other));
    return unsub;
  }
  onPeerLeave(h: (peerId: string) => void): Unsub {
    return this.leaveEmitter.on((p) => h(p));
  }
  onError(h: (message: string) => void): Unsub {
    return this.errorEmitter.on((m) => h(m));
  }
  async leave(): Promise<void> {
    if (!this.open) return;
    this.open = false;
    this.net.remove(this);
  }
  /** Test helper: simulates an abrupt drop (same effect as leave for the other peers). */
  drop(): void {
    void this.leave();
  }
}

/** Transport bound to a network. Pass one shared LoopbackNetwork to every peer of a test. */
export function createLoopbackTransport(net: LoopbackNetwork = new LoopbackNetwork()): Transport {
  return {
    name: "loopback",
    async join(roomId: string) {
      return net.join(roomId);
    },
  };
}
