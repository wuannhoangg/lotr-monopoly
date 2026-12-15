// Host side of a network game. The host runs the engine with its own RNG, validates which seat may act,
// runs AI seats, and sends each peer a redacted copy of the state. See DESIGN-MULTIPLAYER.md sections 5-10.
// One NetHost per room. It is an instance (not module state) so tests can run a host and clients side by side.
import { applyAction, createGame } from "../game/engine";
import { actorOf, nextAiAction } from "../game/ai";
import type { Action, AiDifficulty, GameState, PersonalityId, Rng } from "../game/types";
import type { Transport, TransportRoom } from "./transport";
import {
  encode,
  decodeRaw,
  isActionShape,
  parseClientMsg,
  SEAT_COUNT,
  type ActionError,
  type ClientMsg,
  type SeatKind,
  type WireLobby,
  type WireSeat,
} from "./protocol";
import { redactState } from "./redact";
import { generateRoomCode } from "./code";
import { NET_TEXT } from "./text";
import type { LobbySeat, LobbyView } from "./lobbyTypes";
import { DEFAULT_TIMING, type GameSink, type NetTiming } from "./session";

/** Race ids 0..4 (see src/game/buffs.ts RACE_ID). */
const RACE_COUNT = 5;
/** Messages per peer per second before extra ones are dropped (protocol.ts MAX_MESSAGES_PER_SECOND) */
const RATE_LIMIT = 20;

interface HostSeat {
  kind: SeatKind;
  name: string;
  race: number;
  personality?: PersonalityId;
  difficulty?: AiDifficulty;
  ready: boolean;
  connected: boolean;
  peerId: string | null;
  token: string | null;
}

export interface HostOptions {
  view: (patch: Partial<LobbyView>) => void;
  sink: GameSink;
  transport: Transport;
  name: string;
  rng?: Rng;
  timing?: Partial<NetTiming>;
  /** Room code to use; a random one is generated when omitted */
  code?: string;
}

export class NetHost {
  readonly code: string;
  private readonly room: TransportRoom;
  private readonly seats: HostSeat[];
  private difficulty: AiDifficulty = 1;
  private started = false;
  private game: GameState | null = null;
  /** Player id (game index) -> seat index */
  private gameSeats: number[] = [];
  private rev = 0;
  private readonly rng: Rng;
  private readonly view: (patch: Partial<LobbyView>) => void;
  private readonly sink: GameSink;
  private readonly timing: NetTiming;
  private readonly unsubs: (() => void)[] = [];
  private readonly graceTimers = new Map<number, ReturnType<typeof setTimeout>>();
  private aiTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private readonly rate = new Map<string, { n: number; windowStart: number }>();
  private closed = false;

  private constructor(room: TransportRoom, code: string, opts: HostOptions, hostName: string) {
    this.room = room;
    this.code = code;
    this.view = opts.view;
    this.sink = opts.sink;
    this.rng = opts.rng ?? Math.random;
    this.timing = { ...DEFAULT_TIMING, ...opts.timing };
    this.seats = Array.from({ length: SEAT_COUNT }, (_, i) => ({
      kind: "open" as SeatKind,
      name: `Ghế ${i + 1}`,
      race: i % RACE_COUNT,
      ready: false,
      connected: false,
      peerId: null,
      token: null,
    }));
    this.seats[0] = {
      kind: "human",
      name: hostName,
      race: 0,
      ready: true,
      connected: true,
      peerId: room.selfId,
      token: null,
    };
  }

  /** Opens a room as host. Resolves once the room is joined and the lobby is published. */
  static async open(opts: HostOptions): Promise<NetHost> {
    const code = opts.code ?? generateRoomCode();
    let room: TransportRoom;
    try {
      room = await opts.transport.join(code);
    } catch {
      throw new Error(NET_TEXT.noTransport);
    }
    const h = new NetHost(room, code, opts, opts.name);
    h.unsubs.push(room.onMessage((from, raw) => h.onMessage(from, raw)));
    h.unsubs.push(room.onPeerJoin((peer) => h.onPeerJoin(peer)));
    h.unsubs.push(room.onPeerLeave((peer) => h.onPeerLeave(peer)));
    h.pingTimer = setInterval(() => h.pingAll(), h.timing.pingMs);
    h.sink.setDispatch((a) => h.submit(a));
    h.view({
      status: "lobby",
      role: "host",
      roomCode: code,
      error: null,
      notice: null,
      mySeat: 0,
      hostName: opts.name,
      gameSeats: [],
    });
    h.publishLobby();
    return h;
  }

  get active(): boolean {
    return !this.closed;
  }

  /** Closes the room: every client is told, the transport is left, timers stop. */
  async close(reason: string = NET_TEXT.hostLeft): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    for (const seat of this.seats) {
      if (seat.kind === "human" && seat.peerId && seat.peerId !== this.room.selfId) {
        this.room.send(seat.peerId, encode({ v: 1, t: "roomClosed", reason }));
      }
    }
    if (this.aiTimer) clearTimeout(this.aiTimer);
    if (this.pingTimer) clearInterval(this.pingTimer);
    for (const t of this.graceTimers.values()) clearTimeout(t);
    this.graceTimers.clear();
    this.unsubs.forEach((u) => u());
    await this.room.leave().catch(() => {});
    this.sink.reset();
  }

  // ---------------------------------------------------------------- lobby actions (host UI)

  /** Sets a seat to "open" or "ai". Human seats must be kicked first. Returns an error text, or null. */
  setSeat(i: number, patch: { kind?: "open" | "ai"; personality?: PersonalityId; difficulty?: AiDifficulty }): string | null {
    if (this.closed) return NET_TEXT.noTransport;
    if (this.started) return NET_TEXT.started;
    if (!isSeatIndex(i) || i === 0) return NET_TEXT.illegal;
    const seat = this.seats[i];
    if (seat.kind === "human") return NET_TEXT.seatBusy;
    if (patch.kind) {
      seat.kind = patch.kind;
      if (patch.kind === "ai") {
        seat.name = `Máy ${i + 1}`;
        seat.race = this.freeRace(i);
        seat.ready = true;
        seat.connected = false;
      } else {
        seat.name = `Ghế ${i + 1}`;
        seat.personality = undefined;
        seat.difficulty = undefined;
        seat.ready = false;
      }
    }
    if (seat.kind === "ai") {
      if (patch.personality !== undefined) seat.personality = patch.personality;
      if (patch.difficulty !== undefined) seat.difficulty = patch.difficulty;
    }
    this.publishLobby();
    return null;
  }

  /** Default AI difficulty for AI seats without their own setting. */
  setDifficulty(d: AiDifficulty): void {
    if (this.closed || this.started) return;
    this.difficulty = d;
    this.publishLobby();
  }

  /** The host's own name and race. */
  setOwn(patch: { name?: string; race?: number }): string | null {
    if (this.closed) return NET_TEXT.noTransport;
    if (this.started) return NET_TEXT.started;
    const seat = this.seats[0];
    if (patch.race !== undefined) {
      if (!isRace(patch.race)) return NET_TEXT.illegal;
      if (!this.raceFree(patch.race, 0)) return NET_TEXT.raceTaken;
      seat.race = patch.race;
    }
    if (patch.name !== undefined) {
      const n = patch.name.trim().slice(0, 24);
      if (!n) return NET_TEXT.badName;
      seat.name = n;
    }
    this.publishLobby();
    return null;
  }

  /** Removes a human from the lobby. The kicked client is told and must leave. */
  kick(i: number): string | null {
    if (this.closed) return NET_TEXT.noTransport;
    if (this.started) return NET_TEXT.started;
    if (!isSeatIndex(i) || i === 0) return NET_TEXT.illegal;
    const seat = this.seats[i];
    if (seat.kind !== "human") return null;
    if (seat.peerId) this.room.send(seat.peerId, encode({ v: 1, t: "kick", reason: NET_TEXT.kicked }));
    this.freeSeat(i);
    this.publishLobby();
    return null;
  }

  /** Starts the game with the filled seats (2 to 4). The host RNG creates the game. */
  start(): string | null {
    if (this.closed) return NET_TEXT.noTransport;
    if (this.started) return NET_TEXT.started;
    const filled = this.seats.map((_, i) => i).filter((i) => this.seats[i].kind !== "open");
    if (filled.length < 2) return NET_TEXT.needTwoPlayers;
    if (filled.some((i) => this.seats[i].kind === "human" && !this.seats[i].ready)) return NET_TEXT.notAllReady;

    const configs = filled.map((i) => {
      const seat = this.seats[i];
      if (seat.kind === "human") return { name: seat.name, isAI: false, race: seat.race };
      return {
        name: seat.name,
        isAI: true,
        race: seat.race,
        ai: { personality: seat.personality, difficulty: seat.difficulty ?? this.difficulty },
      };
    });
    const game = createGame(configs, this.rng);
    this.game = game;
    this.gameSeats = filled;
    this.started = true;
    this.rev = 0;
    this.sink.setMode("host");
    this.sink.start(
      redactState(game, this.gameSeats.indexOf(0)),
      filled.map((i) => this.seats[i].race),
    );
    for (let i = 1; i < SEAT_COUNT; i++) {
      const seat = this.seats[i];
      if (seat.kind === "human" && seat.connected && seat.peerId) {
        this.room.send(seat.peerId, encode({ v: 1, t: "state", rev: 0, state: redactState(game, this.gameSeats.indexOf(i)) }));
      }
    }
    this.view({ status: "playing", gameSeats: [...this.gameSeats], notice: null });
    this.publishLobby();
    this.scheduleAi(0);
    return null;
  }

  /** The host's own action (store.dispatch in host mode). Refusals go to the view as a notice. */
  submit(action: Action): void {
    if (this.closed) return;
    const res = this.applyFromSeat(0, action);
    if (!res.ok) this.view({ notice: actionText(res.error) });
  }

  // ---------------------------------------------------------------- peers

  private onPeerJoin(peer: string): void {
    // announce the host to the newcomer; the client answers with hello
    this.room.send(peer, encode({ v: 1, t: "hostHello", code: this.code }));
  }

  private onPeerLeave(peer: string): void {
    this.dropPeer(peer, false);
  }

  /** A human's connection ended. In the lobby the seat is freed. In a game the grace period starts (or AI at once). */
  private dropPeer(peer: string, intentional: boolean): void {
    if (this.closed) return;
    const i = this.seatOfPeer(peer);
    if (i < 0) return;
    const seat = this.seats[i];
    if (!this.started) {
      const name = seat.name;
      this.freeSeat(i);
      this.publishLobby();
      this.notifyAll(NET_TEXT.peerLeft(name));
      return;
    }
    seat.connected = false;
    seat.peerId = null;
    if (intentional) {
      this.graceExpired(i);
      return;
    }
    this.notifyAll(NET_TEXT.peerLost(seat.name));
    const timer = setTimeout(() => this.graceExpired(i), this.timing.graceMs);
    this.graceTimers.set(i, timer);
    this.publishLobby();
  }

  private graceExpired(i: number): void {
    if (this.closed) return;
    this.graceTimers.delete(i);
    const seat = this.seats[i];
    if (seat.connected) return;
    seat.kind = "ai";
    seat.token = null;
    seat.ready = true;
    const pid = this.gameSeats.indexOf(i);
    if (this.game && pid >= 0) this.game.players[pid].isAI = true;
    this.notifyAll(NET_TEXT.peerAi(seat.name));
    if (this.game) {
      this.sink.apply(redactState(this.game, this.gameSeats.indexOf(0)));
      this.broadcastState();
    }
    this.publishLobby();
    this.scheduleAi(this.timing.aiDelayMs);
  }

  private onMessage(from: string, raw: unknown): void {
    if (this.closed) return;
    if (!this.allowMessage(from)) {
      // over the rate limit: an action still gets an answer, so the client never waits forever
      const d = decodeRaw(raw);
      if (d && d.t === "action" && typeof d.rid === "string") {
        this.room.send(from, encode({ v: 1, t: "actionAck", rid: d.rid, ok: false, error: "rateLimited" }));
      }
      return;
    }
    const msg = parseClientMsg(raw);
    if (!msg) return;
    if (msg.t === "hello") {
      this.onHello(from, msg);
      return;
    }
    const i = this.seatOfPeer(from);
    if (i < 0) return; // not joined: ignore everything else
    switch (msg.t) {
      case "seat":
        this.onSeat(i, msg);
        break;
      case "action":
        this.onAction(i, from, msg.rid, msg.action);
        break;
      case "leave":
        this.dropPeer(from, true);
        break;
      case "pong":
        break;
    }
  }

  private onHello(peer: string, msg: Extract<ClientMsg, { t: "hello" }>): void {
    // a repeated hello (the guest resends until welcomed) from a peer already seated: answer again, seat nothing new
    const already = this.seats.findIndex((seat) => seat.kind === "human" && seat.connected && seat.peerId === peer);
    if (already >= 0) {
      const seat = this.seats[already];
      this.room.send(peer, encode({ v: 1, t: "welcome", seat: already, token: seat.token!, lobby: this.publicLobby() }));
      return;
    }
    // reconnect: a known token whose seat is in its grace period gets the seat back
    // only a seat that is waiting in its grace period can be reclaimed; a live seat never changes hands
    if (msg.token) {
      const i = this.seats.findIndex((seat) => seat.token === msg.token && seat.kind === "human" && !seat.connected);
      if (i >= 0) {
        const seat = this.seats[i];
        const timer = this.graceTimers.get(i);
        if (timer) {
          clearTimeout(timer);
          this.graceTimers.delete(i);
        }
        seat.connected = true;
        seat.peerId = peer;
        this.room.send(peer, encode({ v: 1, t: "welcome", seat: i, token: seat.token!, lobby: this.publicLobby() }));
        if (this.started && this.game) {
          // events are cleared: the rejoining seat gets the position, not a replay of the last action's FX and stats
          const snap = { ...redactState(this.game, this.gameSeats.indexOf(i)), events: [] };
          this.room.send(peer, encode({ v: 1, t: "state", rev: this.rev, state: snap }));
        }
        this.notifyAll(NET_TEXT.peerBack(seat.name), peer);
        this.publishLobby();
        return;
      }
    }
    if (this.started) {
      this.room.send(peer, encode({ v: 1, t: "reject", reason: "started" }));
      return;
    }
    const i = this.seats.findIndex((seat, k) => k > 0 && seat.kind === "open");
    if (i < 0) {
      this.room.send(peer, encode({ v: 1, t: "reject", reason: "full" }));
      return;
    }
    const seat = this.seats[i];
    seat.kind = "human";
    seat.name = msg.name;
    seat.race = this.freeRace(i);
    seat.ready = false;
    seat.connected = true;
    seat.peerId = peer;
    seat.token = randomToken();
    this.room.send(peer, encode({ v: 1, t: "welcome", seat: i, token: seat.token, lobby: this.publicLobby() }));
    this.notifyAll(`${seat.name} đã vào phòng.`, peer);
    this.publishLobby();
  }

  private onSeat(i: number, msg: Extract<ClientMsg, { t: "seat" }>): void {
    if (this.started) return;
    const seat = this.seats[i];
    if (msg.race !== undefined && msg.race !== seat.race) {
      if (!this.raceFree(msg.race, i)) {
        if (seat.peerId) this.room.send(seat.peerId, encode({ v: 1, t: "notice", text: NET_TEXT.raceTaken }));
      } else {
        seat.race = msg.race;
      }
    }
    if (msg.name !== undefined) seat.name = msg.name;
    if (msg.ready !== undefined) seat.ready = msg.ready;
    this.publishLobby();
  }

  private onAction(seat: number, peer: string, rid: string, action: unknown): void {
    if (!isActionShape(action)) {
      this.room.send(peer, encode({ v: 1, t: "actionAck", rid, ok: false, error: "badAction" }));
      return;
    }
    const res = this.applyFromSeat(seat, action);
    this.room.send(
      peer,
      encode(res.ok ? { v: 1, t: "actionAck", rid, ok: true } : { v: 1, t: "actionAck", rid, ok: false, error: res.error }),
    );
  }

  // ---------------------------------------------------------------- game core

  /**
   * The one place where a human action changes the game. Checks: the game runs, the actor is a human,
   * and the sending seat is that human's seat. Then the engine runs with the host RNG.
   */
  private applyFromSeat(seat: number, action: Action): { ok: true } | { ok: false; error: ActionError } {
    const g = this.game;
    if (!this.started || !g) return { ok: false, error: "notStarted" };
    if (g.phase === "gameover") return { ok: false, error: "gameOver" };
    if (!isActionShape(action)) return { ok: false, error: "badAction" };
    const actor = actorOf(g);
    if (actor.isAI || this.gameSeats[actor.id] !== seat) return { ok: false, error: "notYourTurn" };
    if (action.type === "proposeTrade" && action.offer.from !== actor.id) return { ok: false, error: "illegal" };
    let next: GameState;
    try {
      next = applyAction(g, action, this.rng);
    } catch {
      return { ok: false, error: "illegal" };
    }
    if (!changed(g, next)) return { ok: false, error: "illegal" };
    this.commit(next);
    return { ok: true };
  }

  private commit(next: GameState): void {
    this.game = next;
    this.rev += 1;
    this.sink.apply(redactState(next, this.gameSeats.indexOf(0)));
    this.broadcastState();
    this.scheduleAi(this.timing.aiDelayMs);
  }

  /** AI seats act on the host only, one step at a time, waiting for the host's FX to finish. */
  private scheduleAi(delay: number): void {
    if (this.closed || !this.game || this.game.phase === "gameover") return;
    if (this.aiTimer) clearTimeout(this.aiTimer);
    this.aiTimer = setTimeout(() => this.stepAi(), delay);
  }

  private stepAi(): void {
    this.aiTimer = null;
    const g = this.game;
    if (this.closed || !g || g.phase === "gameover") return;
    if (!actorOf(g).isAI) return;
    if (this.sink.fxBusy()) {
      this.scheduleAi(this.timing.fxWaitMs);
      return;
    }
    const picked = nextAiAction(g, this.rng);
    let next = picked ? tryApply(g, picked, this.rng) : null;
    if (!next || !changed(g, next)) {
      // the engine refused the AI's choice: a plain safe step keeps the table moving instead of stalling it
      const safe = safeAiStep(g);
      next = safe ? tryApply(g, safe, this.rng) : null;
    }
    if (!next || !changed(g, next)) return;
    this.commit(next);
  }

  private broadcastState(): void {
    if (!this.game) return;
    for (let i = 1; i < SEAT_COUNT; i++) {
      const seat = this.seats[i];
      if (seat.kind !== "human" || !seat.connected || !seat.peerId) continue;
      this.room.send(seat.peerId, encode({ v: 1, t: "state", rev: this.rev, state: redactState(this.game, this.gameSeats.indexOf(i)) }));
    }
  }

  private pingAll(): void {
    for (let i = 1; i < SEAT_COUNT; i++) {
      const seat = this.seats[i];
      if (seat.kind === "human" && seat.connected && seat.peerId) {
        this.room.send(seat.peerId, encode({ v: 1, t: "ping", ts: Date.now() }));
      }
    }
  }

  // ---------------------------------------------------------------- lobby publishing

  private publicLobby(): WireLobby {
    return {
      code: this.code,
      hostName: this.seats[0].name,
      seats: this.seats.map(toWireSeat),
      difficulty: this.difficulty,
      started: this.started,
      gameSeats: [...this.gameSeats],
    };
  }

  /** Sends the lobby to every connected human and updates the host's own view. */
  private publishLobby(): void {
    if (this.closed) return;
    const lobby = this.publicLobby();
    for (let i = 1; i < SEAT_COUNT; i++) {
      const seat = this.seats[i];
      if (seat.kind === "human" && seat.connected && seat.peerId) {
        this.room.send(seat.peerId, encode({ v: 1, t: "lobby", lobby }));
      }
    }
    const seats: LobbySeat[] = this.seats.map((seat) => ({ ...toWireSeat(seat), peerId: seat.peerId ?? undefined }));
    this.view({
      seats,
      settings: { difficulty: this.difficulty },
      hostName: lobby.hostName,
      gameSeats: [...this.gameSeats],
      status: this.started ? "playing" : "lobby",
    });
  }

  private notifyAll(text: string, except?: string): void {
    for (let i = 1; i < SEAT_COUNT; i++) {
      const seat = this.seats[i];
      if (seat.kind === "human" && seat.connected && seat.peerId && seat.peerId !== except) {
        this.room.send(seat.peerId, encode({ v: 1, t: "notice", text }));
      }
    }
    this.view({ notice: text });
  }

  // ---------------------------------------------------------------- small helpers

  private seatOfPeer(peer: string): number {
    return this.seats.findIndex((seat) => seat.kind === "human" && seat.peerId === peer);
  }

  private freeSeat(i: number): void {
    const seat = this.seats[i];
    seat.kind = "open";
    seat.name = `Ghế ${i + 1}`;
    seat.ready = false;
    seat.connected = false;
    seat.peerId = null;
    seat.token = null;
  }

  /** A race is taken only by a seat that has a human or an AI in it. Open seats keep a default race and do not count. */
  private raceFree(race: number, exceptSeat: number): boolean {
    return this.seats.every((seat, i) => i === exceptSeat || seat.kind === "open" || seat.race !== race);
  }

  private freeRace(exceptSeat: number): number {
    for (let r = 0; r < RACE_COUNT; r++) if (this.raceFree(r, exceptSeat)) return r;
    return 0;
  }

  /** Per-peer rate limit. Extra messages are dropped. */
  private allowMessage(peer: string): boolean {
    const now = Date.now();
    const r = this.rate.get(peer);
    if (!r || now - r.windowStart >= 1000) {
      this.rate.set(peer, { n: 1, windowStart: now });
      return true;
    }
    r.n += 1;
    return r.n <= RATE_LIMIT;
  }
}

// ------------------------------------------------------------------ module helpers

function toWireSeat(seat: HostSeat): WireSeat {
  return {
    kind: seat.kind,
    name: seat.name,
    race: seat.race,
    personality: seat.personality,
    difficulty: seat.difficulty,
    ready: seat.ready,
    connected: seat.connected,
  };
}

function isSeatIndex(i: number): boolean {
  return Number.isInteger(i) && i >= 0 && i < SEAT_COUNT;
}

function isRace(r: number): boolean {
  return Number.isInteger(r) && r >= 0 && r < RACE_COUNT;
}

/** True when the engine produced a different state (an illegal action returns an identical copy). */
function changed(a: GameState, b: GameState): boolean {
  return a !== b && JSON.stringify(a) !== JSON.stringify(b);
}

function actionText(error: ActionError): string {
  return error === "notYourTurn" ? NET_TEXT.notYourTurn : NET_TEXT.illegal;
}

function randomToken(): string {
  const bytes = new Uint8Array(8);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** applyAction that reports a refused action as null instead of throwing. */
function tryApply(g: GameState, action: Action, rng: () => number): GameState | null {
  try {
    return applyAction(g, action, rng);
  } catch {
    return null;
  }
}

/** The plain action that always moves a table on: settle the pending decision, else roll or end the turn. */
export function safeAiStep(g: GameState): Action | null {
  switch (g.pending?.type) {
    case "buy":
      return { type: "declineBuy" };
    case "siege":
      return { type: "payRent" };
    case "auction":
      return { type: "auctionPass" };
    case "ringDuel":
      return { type: "declineRingDuel" };
    case undefined:
      return g.phase === "roll" ? { type: "roll" } : { type: "endTurn" };
    default:
      return null;
  }
}
