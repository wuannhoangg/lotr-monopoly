// Client side of a network game. Sends actions to the host and shows the redacted state the host sends back.
// The client never runs the engine. See DESIGN-MULTIPLAYER.md sections 5, 6, 8 and 10.
// One NetClient per joined room (an instance, so tests can run several clients in one process).
import type { Action, GameState } from "../game/types";
import type { Transport, TransportRoom } from "./transport";
import { encode, parseHostMsg, type HostMsg, type WireLobby } from "./protocol";
import { actionErrorText, NET_TEXT, rejectText } from "./text";
import type { LobbySeat, LobbyView } from "./lobbyTypes";
import { clearRejoin, DEFAULT_TIMING, loadRejoin, saveRejoin, type GameSink, type NetTiming } from "./session";

export interface ClientOptions {
  view: (patch: Partial<LobbyView>) => void;
  sink: GameSink;
  transport: Transport;
  code: string;
  name: string;
  timing?: Partial<NetTiming>;
}

// One attempt covers the whole budget: a rejoin did not help when the room join stalled on a cold page.
const FIRST_ATTEMPT_MS = 40_000;
const ATTEMPT_EXPIRED = "__attempt_expired__";

export class NetClient {
  private readonly room: TransportRoom;
  private readonly code: string;
  private readonly name: string;
  private readonly view: (patch: Partial<LobbyView>) => void;
  private readonly sink: GameSink;
  private readonly timing: NetTiming;
  private hostPeer: string | null = null;
  private token: string | null;
  private started = false;
  private lastHostAt = Date.now();
  private readonly unsubs: (() => void)[] = [];
  private watchdog: ReturnType<typeof setInterval> | null = null;
  private helloTimer: ReturnType<typeof setInterval> | null = null;
  private welcomed = false;
  private joinTimer: ReturnType<typeof setTimeout> | null = null;
  private hostBackTimer: ReturnType<typeof setTimeout> | null = null;
  private joinWaiter: { resolve: () => void; reject: (e: Error) => void } | null = null;
  private closed = false;

  private constructor(room: TransportRoom, opts: ClientOptions) {
    this.room = room;
    this.code = opts.code;
    this.name = opts.name;
    this.view = opts.view;
    this.sink = opts.sink;
    this.timing = { ...DEFAULT_TIMING, ...opts.timing };
    this.token = loadRejoin(opts.code) ?? null;
  }

  /**
   * Joins the room. Resolves when the host has seated us; rejects with a Vietnamese message.
   * One budget (joinTimeoutMs) covers all attempts. An attempt that gets no welcome in time is torn down and
   * the room is joined again: a cold page can miss the host's announcement, and a fresh join finds it.
   */
  static async open(opts: ClientOptions): Promise<NetClient> {
    const timing = { ...DEFAULT_TIMING, ...opts.timing };
    const started = Date.now();
    for (let attempt = 0; ; attempt++) {
      const left = timing.joinTimeoutMs - (Date.now() - started);
      if (left <= 0) throw new Error(NET_TEXT.noRoom(opts.code));
      const ms = attempt === 0 ? Math.min(left, FIRST_ATTEMPT_MS) : left;
      const c = await NetClient.attempt(opts, ms);
      if (c) return c;
    }
  }

  /** One join attempt: the room, then the host's welcome, within `ms`. Null when the attempt ran out of time. */
  private static async attempt(opts: ClientOptions, ms: number): Promise<NetClient | null> {
    const joining = opts.transport.join(opts.code);
    joining.catch(() => {});
    let timer: ReturnType<typeof setTimeout> | undefined;
    const roomTimeout = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), ms);
    });
    let room: TransportRoom | null;
    try {
      room = await Promise.race([joining, roomTimeout]);
    } catch {
      throw new Error(NET_TEXT.noTransport);
    } finally {
      clearTimeout(timer);
    }
    if (!room) {
      // a room that arrives late is left at once: nobody waits for it
      joining.then((r) => r.leave()).catch(() => {});
      return null;
    }
    const c = new NetClient(room, opts);
    c.unsubs.push(room.onMessage((from, raw) => c.onMessage(from, raw)));
    c.unsubs.push(room.onPeerLeave((peer) => c.onPeerLeave(peer)));
    c.watchdog = setInterval(() => c.checkHost(), 2000);
    // hello can be lost while the WebRTC channel settles: resend every 1.5 s until welcomed
    c.helloTimer = setInterval(() => {
      if (!c.welcomed) c.sendHello();
    }, 1500);
    c.sink.setMode("client");
    c.sink.setDispatch((a) => c.submit(a));
    try {
      await new Promise<void>((resolve, reject) => {
        c.joinWaiter = { resolve, reject };
        c.joinTimer = setTimeout(() => {
          c.joinTimer = null;
          const w = c.joinWaiter;
          c.joinWaiter = null;
          w?.reject(new Error(ATTEMPT_EXPIRED));
        }, ms);
      });
      return c;
    } catch (e) {
      if ((e as Error).message !== ATTEMPT_EXPIRED) throw e; // a refusal from the host: final
      await c.teardown();
      return null;
    }
  }

  get active(): boolean {
    return !this.closed;
  }

  /** Hello goes to the host; until the host is known it goes to every peer (the host is the only one that answers). */
  private sendHello(): void {
    if (this.closed) return;
    const msg = encode({ v: 1, t: "hello", name: this.name, token: this.token ?? undefined });
    this.room.send(this.hostPeer, msg);
  }

  /** Sends an action to the host. The host answers with actionAck; a refusal shows as a notice. */
  submit(action: Action): void {
    if (this.closed || !this.started) return;
    if (!this.hostPeer) {
      this.view({ notice: NET_TEXT.hostLost });
      return;
    }
    this.room.send(this.hostPeer, encode({ v: 1, t: "action", rid: randomId(), action }));
  }

  /** Changes my name, race or ready flag in the lobby. The host confirms with a new lobby message. */
  setSeat(patch: { name?: string; race?: number; ready?: boolean }): void {
    if (this.closed || !this.hostPeer || this.started) return;
    this.room.send(this.hostPeer, encode({ v: 1, t: "seat", ...patch }));
  }

  /** Leaves the room on purpose. In a game the host hands the seat to an AI at once. Clears the rejoin token. */
  async leave(): Promise<void> {
    if (this.closed) return;
    if (this.hostPeer) this.room.send(this.hostPeer, encode({ v: 1, t: "leave" }));
    clearRejoin();
    await this.teardown();
  }

  // ---------------------------------------------------------------- incoming

  private onMessage(from: string, raw: unknown): void {
    if (this.closed) return;
    const msg: HostMsg | null = parseHostMsg(raw);
    if (!msg) return;

    // Until we know the host, only its hostHello counts. We answer with hello (name and rejoin token).
    if (msg.t === "hostHello") {
      if (msg.code !== this.code) return;
      if (this.hostPeer !== null && this.hostPeer !== from) return;
      this.hostPeer = from;
      this.lastHostAt = Date.now();
      if (this.hostBackTimer) {
        clearTimeout(this.hostBackTimer);
        this.hostBackTimer = null;
        this.view({ notice: null });
      }
      this.sendHello();
      return;
    }
    // welcome and reject only ever come from the host: they may arrive before hostHello was seen (subscription race)
    if ((msg.t === "welcome" || msg.t === "reject") && this.hostPeer === null) this.hostPeer = from;
    if (from !== this.hostPeer) return;
    this.lastHostAt = Date.now();

    switch (msg.t) {
      case "welcome":
        this.welcomed = true;
        if (this.helloTimer) {
          clearInterval(this.helloTimer);
          this.helloTimer = null;
        }
        this.token = msg.token;
        saveRejoin(this.code, msg.token);
        if (this.joinTimer) {
          clearTimeout(this.joinTimer);
          this.joinTimer = null;
        }
        this.applyLobby(msg.lobby, msg.seat);
        // status must leave "joining" here, or the join screen stays busy and the lobby never shows
        this.view({ status: this.started ? "playing" : "lobby", role: "client", roomCode: this.code, error: null, mySeat: msg.seat });
        this.joinWaiter?.resolve();
        this.joinWaiter = null;
        break;
      case "reject":
        if (this.joinWaiter) this.failJoin(rejectText(msg.reason));
        else this.closeWith("error", rejectText(msg.reason));
        break;
      case "lobby":
        this.applyLobby(msg.lobby);
        break;
      case "state":
        this.receiveState(msg.state);
        break;
      case "actionAck":
        if (!msg.ok) this.view({ notice: actionErrorText(msg.error) });
        break;
      case "notice":
        this.view({ notice: msg.text });
        break;
      case "ping":
        this.room.send(from, encode({ v: 1, t: "pong", ts: msg.ts }));
        break;
      case "kick":
        this.closeWith("closed", msg.reason || NET_TEXT.kicked);
        break;
      case "roomClosed":
        this.closeWith("closed", msg.reason || NET_TEXT.closed);
        break;
    }
  }

  private applyLobby(lobby: WireLobby, mySeat?: number): void {
    const seats: LobbySeat[] = lobby.seats.map((seat) => ({ ...seat }));
    const patch: Partial<LobbyView> = {
      seats,
      settings: { difficulty: lobby.difficulty },
      hostName: lobby.hostName,
      gameSeats: [...lobby.gameSeats],
    };
    if (mySeat !== undefined) patch.mySeat = mySeat;
    if (lobby.started && !this.started) patch.status = "playing";
    this.view(patch);
  }

  private receiveState(state: unknown): void {
    if (!isGameLike(state)) return;
    if (!this.started) {
      this.started = true;
      this.sink.start(state, state.players.map((p) => p.race));
      this.view({ status: "playing", notice: null });
    } else {
      this.sink.apply(state);
    }
  }

  // ---------------------------------------------------------------- liveness

  private onPeerLeave(peer: string): void {
    if (peer !== this.hostPeer) return;
    this.hostPeer = null;
    if (!this.started) {
      // In the lobby a gone host means a closed room; nothing to wait for.
      this.closeWith("closed", NET_TEXT.hostLeft);
      return;
    }
    this.view({ notice: NET_TEXT.hostLost });
    this.hostBackTimer = setTimeout(() => {
      this.hostBackTimer = null;
      this.closeWith("closed", NET_TEXT.hostLeft);
    }, this.timing.hostBackMs);
  }

  private checkHost(): void {
    if (this.closed || !this.hostPeer) return;
    if (Date.now() - this.lastHostAt > this.timing.hostSilentMs) {
      this.closeWith("closed", NET_TEXT.hostSilent);
    }
  }

  // ---------------------------------------------------------------- end of session

  private failJoin(text: string): void {
    const waiter = this.joinWaiter;
    this.joinWaiter = null;
    void this.teardown();
    waiter?.reject(new Error(text));
  }

  /** Ends the session with a status the UI can show ("closed" or "error"). */
  private closeWith(status: "closed" | "error", text: string): void {
    if (this.closed) return;
    void this.teardown();
    this.view({ status, error: text, notice: null, role: null, mySeat: null, roomCode: null, seats: [], gameSeats: [] });
  }

  private async teardown(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    if (this.watchdog) clearInterval(this.watchdog);
    if (this.helloTimer) clearInterval(this.helloTimer);
    this.helloTimer = null;
    if (this.joinTimer) clearTimeout(this.joinTimer);
    if (this.hostBackTimer) clearTimeout(this.hostBackTimer);
    this.unsubs.forEach((u) => u());
    this.sink.setDispatch(null);
    this.sink.reset();
    await this.room.leave().catch(() => {});
  }
}


/** Light structural check of a state from the host (the engine is not run here). */
function isGameLike(x: unknown): x is GameState {
  if (typeof x !== "object" || x === null) return false;
  const g = x as Partial<GameState>;
  return (
    Array.isArray(g.players) &&
    g.players.length >= 2 &&
    g.players.length <= 4 &&
    Array.isArray(g.tiles) &&
    g.tiles.length === 40 &&
    typeof g.phase === "string" &&
    Array.isArray(g.events) &&
    typeof g.eventSeq === "number"
  );
}

function randomId(): string {
  const bytes = new Uint8Array(6);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}
