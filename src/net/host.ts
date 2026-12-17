// Host side of a network game. The host runs the engine with its own RNG, validates which seat may act,
// runs AI seats, and sends each peer a redacted copy of the state. See DESIGN-MULTIPLAYER.md sections 5-10.
// One NetHost per room. It is an instance (not module state) so tests can run a host and clients side by side.
import { actionChangedState, applyAction, createGame } from "../game/engine";
import { actorOf, nextAiAction } from "../game/ai";
import type { Action, AiDifficulty, GameState, PersonalityId, Rng } from "../game/types";
import { DEFAULT_RULES, normalizeRules, type GameRules } from "../game/rules";
import { RoomIdTakenError, type Transport, type TransportRoom } from "./transport";
import {
  encode,
  decodeRaw,
  isActionShape,
  parseClientMsg,
  SEAT_COUNT,
  // --- chat ---
  cleanChatText,
  parseChatMsg,
  CHAT_HISTORY,
  CHAT_MIN_GAP_MS,
  CHAT_PER_MINUTE,
  type ChatMessage,
  type ActionError,
  type ClientMsg,
  type SeatKind,
  type WireLobby,
  type WireSeat,
} from "./protocol";
import { redactState } from "./redact";
import { generateRoomCode } from "./code";
import { NET_TEXT } from "./text";
import type { AwaySeat, ChatEvent, LobbySeat, LobbyView } from "./lobbyTypes";
import { LINK_OK } from "./lobbyTypes";
import { DEFAULT_TIMING, LINK_BACK_CHIP_MS, type GameSink, type HostSnapshot, type NetTiming } from "./session";
import { awayPhase, devMuted, peerLost, seatHoldMs } from "./lifecycle";
import { canEmitEmote, isEmoteId, registerEmoteSender, showEmote, unregisterEmoteSender } from "./emotes";
import { MAX_PLAYERS, MIN_PLAYERS } from "../game/limits";
import { teamModeLabel, teamModeSupported } from "../game/teams";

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
  /** Saves the room after every change; null when the room is closed (reload recovery, see lobbyStore) */
  persist?: (snap: HostSnapshot | null) => void;
  /** Re-opens a saved room under its code: seats, tokens, lobby settings and the game come back */
  restore?: HostSnapshot;
  // --- chat ---
  /** Chat lines for this tab's UI: the history once on open, then each new line (its own lines included) */
  onChat?: (ev: ChatEvent) => void;
}

export class NetHost {
  readonly code: string;
  private readonly room: TransportRoom;
  private readonly seats: HostSeat[];
  private difficulty: AiDifficulty = 1;
  private rules: GameRules = DEFAULT_RULES;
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
  /** Last time each peer sent anything (pong answers every ping). A seat silent for LIVENESS_MS is dropped. */
  private readonly heardAt = new Map<string, number>();
  private aiTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private readonly rate = new Map<string, { n: number; windowStart: number }>();
  private closed = false;
  private readonly persistFn: ((snap: HostSnapshot | null) => void) | undefined;
  // --- chat ---
  private readonly chatLog: ChatMessage[] = [];
  private chatSeq = 0;
  /** Accepted chat times per seat (the last minute), for the rate limit */
  private readonly chatTimes = new Map<number, number[]>();
  private readonly onChatFn: ((ev: ChatEvent) => void) | undefined;
  // --- app switching ---
  /** Guest seats whose tab said it is away (guestAway): since when, and until when the seat is kept while silent */
  private readonly awayBySeat = new Map<number, { since: number; until: number }>();
  private awayKey = "";
  private linkTimer: ReturnType<typeof setTimeout> | null = null;
  /**
   * Peers whose seat was taken over by another tab with the same saved token. They were sent a "replaced" kick;
   * anything they still send (an old hello after a freeze) is answered with the kick again, never with the seat.
   */
  private readonly stalePeers = new Set<string>();
  /** Last measured round-trip (ms) per peer, from pong answers; sent back to that guest in its next ping. */
  private readonly rttByPeer = new Map<string, number>();
  private readonly emoteAt = new Map<number, number>();
  private readonly botEmoteAt = new Map<number, number>();

  private constructor(room: TransportRoom, code: string, opts: HostOptions, hostName: string) {
    this.room = room;
    this.code = code;
    this.view = opts.view;
    this.sink = opts.sink;
    this.persistFn = opts.persist;
    this.onChatFn = opts.onChat;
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
    if (opts.restore) this.applySnapshot(opts.restore);
  }

  /** Opens a room as host. Resolves once the room is joined and the lobby is published. With `restore`, the saved room comes back under its code. */
  static async open(opts: HostOptions): Promise<NetHost> {
    const code = opts.restore?.code ?? opts.code ?? generateRoomCode();
    let room: TransportRoom;
    try {
      room = await opts.transport.join(code, "host");
    } catch (e) {
      // a taken id is the caller's cue to pick another code (lobbyStore retries)
      if (e instanceof RoomIdTakenError) throw e;
      throw new Error(NET_TEXT.noTransport);
    }
    const h = new NetHost(room, code, opts, opts.name);
    h.unsubs.push(room.onMessage((from, raw) => h.onMessage(from, raw)));
    h.unsubs.push(room.onPeerJoin((peer) => h.onPeerJoin(peer)));
    h.unsubs.push(room.onPeerLeave((peer) => h.onPeerLeave(peer)));
    if (room.onBroker) h.unsubs.push(room.onBroker((up) => h.onBroker(up)));
    h.pingTimer = setInterval(() => h.pingAll(), h.timing.pingMs);
    h.sink.setDispatch((a) => h.submit(a));
    registerEmoteSender(h, 0, (id) => h.sendEmote(id));
    if (opts.restore) h.resumeRestored();
    // --- chat --- the UI gets the history once (a restored room includes its "back" line)
    h.onChatFn?.({ type: "history", msgs: [...h.chatLog] });
    // no status here: publishLobby sets status together with the seats (a "lobby" status with no seats crashes the lobby screen)
    h.view({
      role: "host",
      roomCode: code,
      error: null,
      notice: null,
      mySeat: 0,
      hostName: h.seats[0].name,
      gameSeats: [],
    });
    h.publishLobby();
    return h;
  }

  get active(): boolean {
    return !this.closed;
  }

  /** The transport room (for voice calls later: its `peer` is set on PeerJS). */
  get transportRoom(): TransportRoom {
    return this.room;
  }

  /** Closes the room: every client is told, the transport is left, timers stop. */
  async close(reason: string = NET_TEXT.hostLeft): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    this.persistFn?.(null);
    for (const seat of this.seats) {
      if (seat.kind === "human" && seat.peerId && seat.peerId !== this.room.selfId) {
        this.room.send(seat.peerId, encode({ v: 1, t: "roomClosed", reason }));
      }
    }
    if (this.aiTimer) clearTimeout(this.aiTimer);
    if (this.pingTimer) clearInterval(this.pingTimer);
    if (this.linkTimer) clearTimeout(this.linkTimer);
    this.linkTimer = null;
    for (const t of this.graceTimers.values()) clearTimeout(t);
    this.graceTimers.clear();
    this.unsubs.forEach((u) => u());
    unregisterEmoteSender(this);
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

  /** Changes the table rules before the game starts and republishes the lobby snapshot. */
  setRules(rules: GameRules): string | null {
    if (this.closed) return NET_TEXT.noTransport;
    if (this.started) return NET_TEXT.started;
    this.rules = normalizeRules(rules);
    this.publishLobby();
    return null;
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
    this.systemLine(NET_TEXT.peerLeft(seat.name));
    this.freeSeat(i);
    this.publishLobby();
    return null;
  }

  /** Starts the game with the filled seats (2 to 6). The host RNG creates the game. */
  start(): string | null {
    if (this.closed) return NET_TEXT.noTransport;
    if (this.started) return NET_TEXT.started;
    const filled = this.seats.map((_, i) => i).filter((i) => this.seats[i].kind !== "open");
    if (filled.length < MIN_PLAYERS || filled.length > MAX_PLAYERS) return NET_TEXT.needTwoPlayers;
    // a seat held in its lobby grace period (guest's connection lost) blocks the start until it is back or freed
    if (filled.some((i) => this.seats[i].kind === "human" && (!this.seats[i].ready || !this.seats[i].connected)))
      return NET_TEXT.notAllReady;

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
    const teamsDisabled = this.rules.teams && !teamModeSupported(filled.length);
    const gameRules = teamsDisabled ? normalizeRules({ ...this.rules, teams: false }) : this.rules;
    const teamRequired = filled.length < 4 ? 4 : 6;
    const teamDisabledText = `${teamModeLabel(filled.length) ?? teamModeLabel(teamRequired) ?? "Luật đội"} cần đủ ${teamRequired} người; đã tắt luật đội cho ván này.`;
    const game = createGame(configs, this.rng, gameRules);
    game.startedAt = Date.now();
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
    if (teamsDisabled) this.view({ notice: teamDisabledText });
    this.publishLobby();
    this.scheduleAi(0);
    return null;
  }

  /** The host's own action (store.dispatch in host mode). Refusals go to the view as a notice. */
  submit(action: Action): void {
    if (this.closed) return;
    // Hết giờ ván do đồng hồ phòng chủ phát ra, áp dụng bất kể đang tới lượt ai.
    if (action.type === "timeUp") {
      const g = this.game;
      if (!this.started || !g || g.phase === "gameover") return;
      let next: GameState;
      try {
        next = applyAction(g, action, this.rng);
      } catch {
        return;
      }
      if (actionChangedState(g, next)) this.commit(next);
      return;
    }
    const res = this.applyFromSeat(0, action);
    if (!res.ok) this.view({ notice: actionText(res.error) });
  }

  /** Applies a host-generated action for a chosen player, used by the turn-clock auto player. */
  applyFor(playerId: number, action: Action): boolean {
    if (this.closed || !Number.isInteger(playerId) || playerId < 0 || playerId >= this.gameSeats.length) return false;
    const res = this.applyFromPlayer(playerId, action);
    if (!res.ok) this.view({ notice: actionText(res.error) });
    return res.ok;
  }

  // ---------------------------------------------------------------- peers

  private onPeerJoin(peer: string): void {
    this.heardAt.set(peer, Date.now());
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
    if (!this.started && intentional) {
      // the guest chose to leave the lobby: the seat is free at once
      const name = seat.name;
      this.freeSeat(i);
      this.publishLobby();
      this.notifyAll(NET_TEXT.peerLeft(name));
      this.systemLine(NET_TEXT.peerLeft(name));
      return;
    }
    seat.connected = false;
    seat.peerId = null;
    if (intentional) {
      this.graceExpired(i);
      return;
    }
    // a lost connection (in the lobby or in a game) keeps the seat for the grace period: a reload or a flaky link comes back
    this.notifyAll(this.awayBySeat.has(i) ? NET_TEXT.guestLost(seat.name) : NET_TEXT.peerLost(seat.name));
    this.startGrace(i);
    this.publishLobby();
  }

  private graceExpired(i: number): void {
    if (this.closed) return;
    this.graceTimers.delete(i);
    this.awayBySeat.delete(i);
    const seat = this.seats[i];
    if (seat.connected) return;
    if (!this.started) {
      // a lobby seat whose guest did not come back: free again
      const name = seat.name;
      this.freeSeat(i);
      this.publishLobby();
      this.notifyAll(NET_TEXT.peerLeft(name));
      this.systemLine(NET_TEXT.peerLeft(name));
      return;
    }
    seat.kind = "ai";
    seat.token = null;
    seat.ready = true;
    const pid = this.gameSeats.indexOf(i);
    if (this.game && pid >= 0) this.game.players[pid].isAI = true;
    this.notifyAll(NET_TEXT.peerAi(seat.name));
    this.systemLine(NET_TEXT.peerAi(seat.name));
    if (this.game) {
      this.sink.apply(redactState(this.game, this.gameSeats.indexOf(0)));
      this.broadcastState();
    }
    this.publishLobby();
    this.scheduleAi(this.timing.aiDelayMs);
  }

  private onMessage(from: string, raw: unknown): void {
    if (this.closed) return;
    this.heardAt.set(from, Date.now());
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
    if (i < 0) {
      if (this.stalePeers.has(from)) {
        // a tab that already lost its seat to a newer tab with the same token: keep it out
        this.room.send(from, encode({ v: 1, t: "kick", reason: NET_TEXT.replaced, code: "replaced" }));
        return;
      }
      // not seated (its seat was dropped while the link lived on): say hello again, so the guest can reclaim it by token
      this.room.send(from, encode({ v: 1, t: "hostHello", code: this.code }));
      return;
    }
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
      case "guestAway":
        this.markAway(i, true);
        break;
      case "guestBack":
        this.markAway(i, false);
        break;
      // --- chat ---
      case "chat":
        this.acceptChat(i, from, msg.text);
        break;
      case "emote":
        this.acceptEmote(i, msg.id);
        break;
      case "pong":
        // ts is the host clock of the ping this guest is answering: the difference is the round-trip
        this.rttByPeer.set(from, Math.max(0, Math.min(60_000, Date.now() - msg.ts)));
        break;
    }
  }

  private onHello(peer: string, msg: Extract<ClientMsg, { t: "hello" }>): void {
    if (this.stalePeers.has(peer)) {
      // a replaced tab that still sends hello: kick it again instead of letting it take the seat back from the new tab
      this.room.send(peer, encode({ v: 1, t: "kick", reason: NET_TEXT.replaced, code: "replaced" }));
      return;
    }
    // a repeated hello (the guest resends until welcomed) from a peer already seated: answer again, seat nothing new
    const already = this.seats.findIndex((seat) => seat.kind === "human" && seat.connected && seat.peerId === peer);
    if (already >= 0) {
      const seat = this.seats[already];
      this.room.send(peer, encode({ v: 1, t: "welcome", seat: already, token: seat.token!, lobby: this.publicLobby() }));
      return;
    }
    // reconnect: a known token gets its seat back. The token is secret and only its own tab has it, so a seat
    // still marked connected to an old peer (the tab reloaded before the old link was noticed) is taken over too.
    if (msg.token) {
      const i = this.seats.findIndex((seat) => seat.token === msg.token && seat.kind === "human");
      if (i >= 0) {
        const seat = this.seats[i];
        // two tabs of the same browser share the localStorage token: the newest tab takes the seat and the old
        // tab is told it was replaced (kicked), so only one tab plays that seat at a time
        const oldPeer = seat.peerId;
        if (oldPeer && oldPeer !== peer) {
          this.stalePeers.add(oldPeer);
          this.room.send(oldPeer, encode({ v: 1, t: "kick", reason: NET_TEXT.replaced, code: "replaced" }));
        }
        this.stalePeers.delete(peer);
        const timer = this.graceTimers.get(i);
        if (timer) {
          clearTimeout(timer);
          this.graceTimers.delete(i);
        }
        seat.connected = true;
        seat.peerId = peer;
        this.awayBySeat.delete(i);
        this.publishAway();
        this.room.send(peer, encode({ v: 1, t: "welcome", seat: i, token: seat.token!, lobby: this.publicLobby() }));
        this.sendChatHistory(peer);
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
    this.stalePeers.delete(peer);
    this.room.send(peer, encode({ v: 1, t: "welcome", seat: i, token: seat.token, lobby: this.publicLobby() }));
    this.sendChatHistory(peer);
    this.notifyAll(`${seat.name} đã vào phòng.`, peer);
    this.systemLine(`${seat.name} đã vào phòng.`);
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
    // timeUp là việc của đồng hồ phòng chủ: khách không được tự kết thúc ván.
    if (!isActionShape(action) || action.type === "timeUp") {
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
    return this.applyFromPlayer(actor.id, action);
  }

  private applyFromPlayer(playerId: number, action: Action): { ok: true } | { ok: false; error: ActionError } {
    const g = this.game;
    if (!this.started || !g) return { ok: false, error: "notStarted" };
    if (g.phase === "gameover") return { ok: false, error: "gameOver" };
    if (!isActionShape(action)) return { ok: false, error: "badAction" };
    const actor = actorOf(g);
    if (actor.id !== playerId || actor.isAI) return { ok: false, error: "notYourTurn" };
    if (action.type === "proposeTrade" && action.offer.from !== actor.id) return { ok: false, error: "illegal" };
    let next: GameState;
    try {
      next = applyAction(g, action, this.rng);
    } catch {
      return { ok: false, error: "illegal" };
    }
    if (!actionChangedState(g, next)) return { ok: false, error: "illegal" };
    this.commit(next);
    return { ok: true };
  }

  private commit(next: GameState): void {
    this.game = next;
    this.rev += 1;
    this.persist();
    this.sink.apply(redactState(next, this.gameSeats.indexOf(0)));
    this.broadcastState();
    this.maybeBotEmote(next);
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
    if (!next || !actionChangedState(g, next)) {
      // the engine refused the AI's choice: a plain safe step keeps the table moving instead of stalling it
      const safe = safeAiStep(g);
      next = safe ? tryApply(g, safe, this.rng) : null;
    }
    if (!next || !actionChangedState(g, next)) return;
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
    if (devMuted()) return; // a muted page (DEV test hook) is frozen: it judges nobody
    const now = Date.now();
    const limit = Math.max(this.timing.livenessMs, this.timing.pingMs * 4);
    for (let i = 1; i < SEAT_COUNT; i++) {
      const seat = this.seats[i];
      if (seat.kind !== "human" || !seat.connected || !seat.peerId) continue;
      // a closed tab whose connection never reported a close: the seat is dropped like a lost link (grace starts).
      // A guest that said guestAway is not counted as lost until its away window has ended.
      if (peerLost(now, this.heardAt.get(seat.peerId) ?? now, this.awayBySeat.get(i)?.until, limit)) {
        this.dropPeer(seat.peerId, false);
        continue;
      }
      const rtt = this.rttByPeer.get(seat.peerId);
      // rtt rides on the next ping so the guest's lobby can show "Độ trễ … ms" (optional field)
      this.room.send(seat.peerId, encode(rtt === undefined ? { v: 1, t: "ping", ts: now } : { v: 1, t: "ping", ts: now, rtt: Math.round(rtt) }));
    }
    this.publishAway();
  }

  // ---------------------------------------------------------------- app switching (DESIGN-MULTIPLAYER.md 10e)

  /**
   * This tab is going to the background (page lifecycle). The guests are told at once, best effort: a frozen page
   * may not get the message out, then the guests' own silence rule applies.
   */
  onAway(closing = false): void {
    if (this.closed) return;
    this.room.send(null, encode({ v: 1, t: "hostAway", closing }));
  }

  /**
   * The page runs again after a freeze or a background period. The link is repaired (TransportRoom.recover), the
   * guests get a fresh silence window (the silence was ours, not theirs), and the guests hear "hostBack".
   */
  onResume(): void {
    if (this.closed) return;
    this.room.recover?.();
    const now = Date.now();
    for (let i = 1; i < SEAT_COUNT; i++) {
      const seat = this.seats[i];
      if (seat.kind === "human" && seat.connected && seat.peerId) this.heardAt.set(seat.peerId, now);
    }
    this.room.send(null, encode({ v: 1, t: "hostBack" }));
    this.pingAll();
    // the AI clock may have been frozen with the page: its step is due again
    if (this.started && this.game) this.scheduleAi(this.timing.aiDelayMs);
  }

  /** The signalling link (broker) went down or came back: the host's own chip says so. */
  private onBroker(up: boolean): void {
    if (this.closed) return;
    if (this.linkTimer) clearTimeout(this.linkTimer);
    this.linkTimer = null;
    if (!up) {
      this.view({ link: { phase: "reconnecting", until: null } });
      return;
    }
    this.view({ link: { phase: "back", until: Date.now() + LINK_BACK_CHIP_MS } });
    this.linkTimer = setTimeout(() => {
      this.linkTimer = null;
      this.view({ link: LINK_OK });
    }, LINK_BACK_CHIP_MS);
  }

  /** A guest said its tab is away (or back). The seat is kept for the away window (guestAwayMaxMs). */
  private markAway(i: number, away: boolean): void {
    if (away) {
      const now = Date.now();
      this.awayBySeat.set(i, { since: now, until: now + this.timing.guestAwayMaxMs });
    } else {
      this.awayBySeat.delete(i);
    }
    this.publishAway();
  }

  /** Host view: the guest seats that are away ("away" for the first hostAwayNoticeMs, then "lost"). Written only on change. */
  private publishAway(): void {
    if (this.closed) return;
    const now = Date.now();
    const list: AwaySeat[] = [];
    for (const [i, a] of this.awayBySeat) {
      if (this.seats[i].kind !== "human" || a.until <= now) continue;
      list.push({ seat: i, phase: awayPhase(now, a.since, this.timing.hostAwayNoticeMs) });
    }
    const key = JSON.stringify(list);
    if (key === this.awayKey) return;
    this.awayKey = key;
    this.view({ awaySeats: list });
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
      rules: this.rules,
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
      settings: { difficulty: this.difficulty, rules: this.rules },
      hostName: lobby.hostName,
      gameSeats: [...this.gameSeats],
      status: this.started ? "playing" : "lobby",
    });
    this.persist();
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

  // ---------------------------------------------------------------- reload recovery

  /** Takes the saved room over. Every human starts disconnected: they reclaim their seats by token. */
  private applySnapshot(s: HostSnapshot): void {
    this.difficulty = s.difficulty;
    this.rules = normalizeRules((s as HostSnapshot & { rules?: unknown }).rules);
    s.seats.forEach((seat, i) => {
      if (i === 0) return; // the host seat is set up in the constructor
      this.seats[i] = {
        kind: seat.kind,
        name: seat.name,
        race: seat.race,
        personality: seat.personality,
        difficulty: seat.difficulty,
        ready: seat.ready,
        connected: false,
        peerId: null,
        token: seat.kind === "human" ? seat.token : null,
      };
    });
    this.seats[0].name = s.hostName;
    this.started = s.started;
    this.gameSeats = [...s.gameSeats];
    this.rev = s.rev;
    this.game = s.game;
    // --- chat ---
    this.chatLog.push(...(s.chat ?? []).map((m) => parseChatMsg(m)).filter((m): m is ChatMessage => m !== null).slice(-CHAT_HISTORY));
    this.chatSeq = Math.max(s.chatSeq ?? 0, ...this.chatLog.map((m) => m.id));
  }

  /** After a reload: a started game goes back into the store, and every human seat gets its grace period. */
  private resumeRestored(): void {
    if (this.started && this.game) {
      this.sink.setMode("host");
      this.sink.start(
        redactState(this.game, this.gameSeats.indexOf(0)),
        this.gameSeats.map((i) => this.seats[i].race),
      );
    }
    for (let i = 1; i < SEAT_COUNT; i++) {
      if (this.seats[i].kind === "human") this.startGrace(i);
    }
    if (this.started) this.scheduleAi(this.timing.aiDelayMs);
    this.systemLine(NET_TEXT.hostBack);
  }

  /** Hands the room state to lobbyStore (saved to sessionStorage there). Called after every change. */
  private persist(): void {
    if (this.closed || !this.persistFn) return;
    const snapshot = {
      v: 1,
      code: this.code,
      hostName: this.seats[0].name,
      difficulty: this.difficulty,
      seats: this.seats.map((s) => ({
        kind: s.kind,
        name: s.name,
        race: s.race,
        personality: s.personality,
        difficulty: s.difficulty,
        ready: s.ready,
        token: s.token,
      })),
      started: this.started,
      gameSeats: [...this.gameSeats],
      rev: this.rev,
      game: this.game,
      rules: this.rules,
      chat: [...this.chatLog],
      chatSeq: this.chatSeq,
    };
    this.persistFn(snapshot as HostSnapshot);
  }

  private startGrace(i: number): void {
    const old = this.graceTimers.get(i);
    if (old) clearTimeout(old);
    // a guest that said guestAway keeps its seat for the rest of its away window, then the normal grace
    const ms = seatHoldMs(Date.now(), this.awayBySeat.get(i)?.until, this.timing.graceMs);
    this.graceTimers.set(
      i,
      setTimeout(() => this.graceExpired(i), ms),
    );
  }

  // ---------------------------------------------------------------- small helpers

  private seatOfPeer(peer: string): number {
    return this.seats.findIndex((seat) => seat.kind === "human" && seat.peerId === peer);
  }

  private freeSeat(i: number): void {
    this.awayBySeat.delete(i);
    const timer = this.graceTimers.get(i);
    if (timer) {
      clearTimeout(timer);
      this.graceTimers.delete(i);
    }
    const seat = this.seats[i];
    seat.kind = "open";
    seat.name = `Ghế ${i + 1}`;
    seat.ready = false;
    seat.connected = false;
    seat.peerId = null;
    seat.token = null;
  }

  /** Races held by filled seats (human or AI), except one seat. Open seats keep a default race and do not count. */
  private takenRaces(exceptSeat: number): Set<number> {
    const taken = new Set<number>();
    this.seats.forEach((seat, i) => {
      if (i !== exceptSeat && seat.kind !== "open") taken.add(seat.race);
    });
    return taken;
  }

  /**
   * A race is free when no other filled seat has it. A duplicate is allowed only once all 5 races are taken
   * (6 players, 5 races): with 5 or fewer filled seats the old unique-race rule still holds.
   */
  private raceFree(race: number, exceptSeat: number): boolean {
    const taken = this.takenRaces(exceptSeat);
    if (!taken.has(race)) return true;
    return taken.size >= RACE_COUNT;
  }

  private freeRace(exceptSeat: number): number {
    const taken = this.takenRaces(exceptSeat);
    for (let r = 0; r < RACE_COUNT; r++) if (!taken.has(r)) return r;
    // all 5 races taken: pick the least used one (duplicates allowed)
    const counts = Array.from({ length: RACE_COUNT }, () => 0);
    this.seats.forEach((seat, i) => {
      if (i !== exceptSeat && seat.kind !== "open" && seat.race >= 0 && seat.race < RACE_COUNT) counts[seat.race]++;
    });
    let best = 0;
    for (let r = 1; r < RACE_COUNT; r++) if (counts[r] < counts[best]) best = r;
    return best;
  }

  // --- chat ---

  /** The host's own chat line: the same checks and broadcast as a guest's line. */
  /** False only when the room is already closed. */
  sendChat(text: string): boolean {
    if (this.closed) return false;
    this.acceptChat(0, null, text);
    return true;
  }

  /**
   * Checks a chat line from a seated peer (peer is null for the host's own seat). Empty lines are ignored, long ones and
   * lines sent too fast get a private system line back. Accepted lines go to everyone, the sender included.
   */
  private acceptChat(seat: number, peer: string | null, raw: string): void {
    const res = cleanChatText(raw);
    if (!res.ok) {
      if (res.reason === "tooLong") this.privateChat(peer, NET_TEXT.chatTooLong);
      return;
    }
    const now = Date.now();
    const recent = (this.chatTimes.get(seat) ?? []).filter((t) => now - t < 60_000);
    const last = recent[recent.length - 1];
    if ((last !== undefined && now - last < CHAT_MIN_GAP_MS) || recent.length >= CHAT_PER_MINUTE) {
      this.chatTimes.set(seat, recent);
      this.privateChat(peer, NET_TEXT.chatRateLimited);
      return;
    }
    recent.push(now);
    this.chatTimes.set(seat, recent);
    this.addChat("chat", seat, this.seats[seat].name, res.text);
  }

  // --- emotes ---
  sendEmote(id: string): boolean {
    if (this.closed) return false;
    return this.acceptEmote(0, id);
  }

  private acceptEmote(seat: number, id: string): boolean {
    if (!isEmoteId(id)) return false;
    const now = Date.now();
    if (!canEmitEmote(this.emoteAt.get(seat), now)) return false;
    this.emoteAt.set(seat, now);
    this.broadcastEmote(seat, id, now);
    return true;
  }

  private broadcastEmote(seat: number, id: string, at: number): void {
    showEmote(seat, id, at);
    for (let i = 1; i < SEAT_COUNT; i++) {
      const s = this.seats[i];
      if (s.kind === "human" && s.connected && s.peerId) this.room.send(s.peerId, encode({ v: 1, t: "emote", seat, id }));
    }
  }

  /** A quiet bot reaction to a large rent event; at most once per bot per 20 seconds. */
  private maybeBotEmote(state: GameState): void {
    const event = state.events.find((item) => item.type === "rent" && item.amount >= 250);
    if (!event || event.type !== "rent") return;
    const seat = this.gameSeats[event.to];
    if (seat === undefined || this.seats[seat]?.kind !== "ai") return;
    const now = Date.now();
    const last = this.botEmoteAt.get(seat);
    if ((last !== undefined && now - last < 20_000) || this.rng() > 0.08) return;
    this.botEmoteAt.set(seat, now);
    const ids = ["rich", "praise", "celebrate", "cool"] as const;
    const id = ids[Math.floor(this.rng() * ids.length)] ?? "rich";
    this.broadcastEmote(seat, id, now);
  }

  /** A system line for everyone in the room (join, leave, AI takeover, host back). */
  private systemLine(text: string): void {
    this.addChat("system", null, NET_TEXT.chatSystem, text);
  }

  /** Keeps a line in the history and sends it to every connected guest and to this tab. */
  private addChat(kind: ChatMessage["kind"], seat: number | null, name: string, text: string): void {
    if (this.closed) return;
    this.chatSeq += 1;
    const msg: ChatMessage = { id: this.chatSeq, seat, name, text, ts: Date.now(), kind };
    this.chatLog.push(msg);
    if (this.chatLog.length > CHAT_HISTORY) this.chatLog.splice(0, this.chatLog.length - CHAT_HISTORY);
    for (let i = 1; i < SEAT_COUNT; i++) {
      const s = this.seats[i];
      if (s.kind === "human" && s.connected && s.peerId) this.room.send(s.peerId, encode({ v: 1, t: "chatMsg", msg }));
    }
    this.onChatFn?.({ type: "msg", msg });
    this.persist();
  }

  /** A system line for one peer only (rate limit, too long). Not kept in the history. The host's own tab gets it locally. */
  private privateChat(peer: string | null, text: string): void {
    const msg: ChatMessage = { id: 0, seat: null, name: NET_TEXT.chatSystem, text, ts: Date.now(), kind: "system" };
    if (peer) this.room.send(peer, encode({ v: 1, t: "chatMsg", msg }));
    else this.onChatFn?.({ type: "msg", msg });
  }

  /** The recent chat for one guest (sent after welcome, so it replaces whatever the guest had). */
  private sendChatHistory(peer: string): void {
    this.room.send(peer, encode({ v: 1, t: "chatHistory", msgs: [...this.chatLog] }));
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

function actionText(error: ActionError): string {
  return error === "notYourTurn" ? NET_TEXT.notYourTurn : NET_TEXT.illegal;
}

function randomToken(): string {
  // 128 bits: the token is kept in localStorage for up to 3 h, so make it long enough to guess-proof
  const bytes = new Uint8Array(16);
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
