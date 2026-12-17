// Client side of a network game. Sends actions to the host and shows the redacted state the host sends back.
// The client never runs the engine. See DESIGN-MULTIPLAYER.md sections 5, 6, 8 and 10.
// One NetClient per joined room (an instance, so tests can run several clients in one process).
import type { Action, GameState } from "../game/types";
import { RoomNotFoundError, type Transport, type TransportRoom } from "./transport";
import { encode, parseHostMsg, type HostMsg, type WireLobby } from "./protocol";
import { actionErrorText, NET_TEXT, rejectText } from "./text";
import type { ChatEvent, LinkInfo, LobbySeat, LobbyView } from "./lobbyTypes";
import { LINK_OK } from "./lobbyTypes";
import { clearRejoin, clearSessionRejoin, DEFAULT_TIMING, LINK_BACK_CHIP_MS, loadRejoin, saveRejoin, type GameSink, type NetTiming } from "./session";
import { hostPhase, RetryClock, type HostWatchLimits } from "./lifecycle";
import { registerEmoteSender, showEmote, unregisterEmoteSender } from "./emotes";
import { DEFAULT_RULES, normalizeRules } from "../game/rules";
import { MAX_PLAYERS, MIN_PLAYERS } from "../game/limits";

export interface ClientOptions {
  view: (patch: Partial<LobbyView>) => void;
  sink: GameSink;
  transport: Transport;
  code: string;
  name: string;
  timing?: Partial<NetTiming>;
  /** Aborting it cancels the join at once (the player pressed Hủy); a room joined late is left */
  signal?: AbortSignal;
  // --- chat ---
  /** Chat lines for this tab's UI: the history after each welcome, then each new line */
  onChat?: (ev: ChatEvent) => void;
}

// One attempt covers the whole budget: a rejoin did not help when the room join stalled on a cold page.
// A stalled attempt is torn down after this, and the room is joined again with the rest of the budget.
// 10 s + the rest: a slow 4G handshake or broker answer is not cut short while the whole budget is 20 s.
const FIRST_ATTEMPT_MS = 10_000;
const ATTEMPT_EXPIRED = "__attempt_expired__";
/** Error message of a join that the player cancelled (not shown to the player) */
export const JOIN_CANCELLED = "__join_cancelled__";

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
  private clearedOnGameOver = false;
  private lastPing: number | undefined;
  private joinTimer: ReturnType<typeof setTimeout> | null = null;
  private joinWaiter: { resolve: () => void; reject: (e: Error) => void } | null = null;
  private closed = false;
  // --- chat ---
  private readonly onChatFn: ((ev: ChatEvent) => void) | undefined;
  // --- app switching (DESIGN-MULTIPLAYER.md 10e) ---
  /** When the host first looked away (hostAway, link loss, silence); null while the host is fine */
  private awaySince: number | null = null;
  /** The host said hostAway itself: only hostBack or a new hostHello clears that (pings do not, see onMessage) */
  private awayExplicit = false;
  /** The explicit hostAway said the host page is closing: the short window applies (hostUnloadMaxMs) */
  private awayClosing = false;
  private link: LinkInfo = LINK_OK;
  private readonly retry: RetryClock;

  private constructor(room: TransportRoom, opts: ClientOptions) {
    this.onChatFn = opts.onChat;
    this.room = room;
    this.code = opts.code;
    this.name = opts.name;
    this.view = opts.view;
    this.sink = opts.sink;
    this.timing = { ...DEFAULT_TIMING, ...opts.timing };
    this.token = loadRejoin(opts.code) ?? null;
    this.retry = new RetryClock(this.timing.retryMs, this.timing.retryMaxMs);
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
      if (opts.signal?.aborted) throw new Error(JOIN_CANCELLED);
      const left = timing.joinTimeoutMs - (Date.now() - started);
      // the whole budget went by without the host's welcome: the direct WebRTC path did not come up
      if (left <= 0) throw new Error(NET_TEXT.directFailed);
      const ms = attempt === 0 ? Math.min(left, FIRST_ATTEMPT_MS) : left;
      const c = await NetClient.cancellableAttempt(opts, ms);
      if (c) return c;
    }
  }

  /** One attempt, cut short by the signal. On cancel, a room that is joined later is left at once. */
  private static cancellableAttempt(opts: ClientOptions, ms: number): Promise<NetClient | null> {
    const attempt = NetClient.attempt(opts, ms);
    const sig = opts.signal;
    if (!sig) return attempt;
    return new Promise<NetClient | null>((resolve, reject) => {
      const onAbort = () => {
        reject(new Error(JOIN_CANCELLED));
        attempt.then((c) => c?.leave()).catch(() => {});
      };
      sig.addEventListener("abort", onAbort, { once: true });
      attempt.then(
        (c) => {
          sig.removeEventListener("abort", onAbort);
          resolve(c);
        },
        (e) => {
          sig.removeEventListener("abort", onAbort);
          reject(e);
        },
      );
    });
  }

  /** One join attempt: the room, then the host's welcome, within `ms`. Null when the attempt ran out of time. */
  private static async attempt(opts: ClientOptions, ms: number): Promise<NetClient | null> {
    const joining = opts.transport.join(opts.code, "guest");
    joining.catch(() => {});
    let timer: ReturnType<typeof setTimeout> | undefined;
    const roomTimeout = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), ms);
    });
    let room: TransportRoom | null;
    try {
      room = await Promise.race([joining, roomTimeout]);
    } catch (e) {
      // no host under this code: a fast, specific answer (PeerJS peer-unavailable)
      if (e instanceof RoomNotFoundError) throw new Error(NET_TEXT.noRoom(opts.code));
      // any other transport failure (ICE/negotiation failed, connection closed before open, broker timeout):
      // the room code may be fine, the direct connection could not be set up
      throw new Error(NET_TEXT.directFailed);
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
    c.watchdog = setInterval(() => c.checkHost(), 1000);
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

  /** The transport room (for voice calls later: its `peer` is set on PeerJS). */
  get transportRoom(): TransportRoom {
    return this.room;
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

  // --- chat ---
  /** Sends a chat line to the host, which checks it and sends it to everyone (this tab included). */
  /** False when the line was not sent: no welcome from the host yet, or the link to the host is gone. */
  sendChat(text: string): boolean {
    if (this.closed || !this.welcomed) return false;
    if (!this.hostPeer) {
      this.view({ notice: NET_TEXT.hostLost });
      return false;
    }
    this.room.send(this.hostPeer, encode({ v: 1, t: "chat", text }));
    return true;
  }

  /** Sends a fixed emote to the host; the host validates and relays it. */
  sendEmote(id: string): boolean {
    if (this.closed || !this.welcomed) return false;
    if (!this.hostPeer) {
      this.view({ notice: NET_TEXT.hostLost });
      return false;
    }
    this.room.send(this.hostPeer, encode({ v: 1, t: "emote", id }));
    return true;
  }

  /** Leaves the room on purpose. In a game the host hands the seat to an AI at once. Clears the rejoin token. */
  async leave(): Promise<void> {
    if (this.closed) return;
    if (this.hostPeer) this.room.send(this.hostPeer, encode({ v: 1, t: "leave" }));
    clearRejoin(this.code);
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
      this.backFromAway(this.lastHostAt);
      this.sendHello();
      return;
    }
    // welcome and reject only ever come from the host: they may arrive before hostHello was seen (subscription race)
    if ((msg.t === "welcome" || msg.t === "reject") && this.hostPeer === null) this.hostPeer = from;
    if (from !== this.hostPeer) return;
    const now = Date.now();
    this.lastHostAt = now;
    if (msg.t === "hostAway") {
      // the host's page is going to the background: the calm notice starts (the game waits, nobody takes the host's seat)
      this.awaySince = this.awaySince ?? now;
      this.awayExplicit = true;
      this.awayClosing = msg.closing;
      this.checkHost();
      return;
    }
    // A word from the host clears an absence that came from silence or a lost link. An explicit hostAway is cleared
    // by hostBack only: a host that is leaving may still answer for a moment, and welcome only answers my own hello.
    if (msg.t === "hostBack" || (!this.awayExplicit && msg.t !== "welcome")) this.backFromAway(now);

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
        registerEmoteSender(this, msg.seat, (id) => this.sendEmote(id));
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
        // the host measured our last pong and attached the RTT (ms) to this ping
        if (msg.rtt !== undefined && msg.rtt !== this.lastPing) {
          this.lastPing = msg.rtt;
          this.view({ ping: msg.rtt });
        }
        break;
      case "kick":
        // "replaced": a newer tab took this seat with the shared token. It owns the saved token now: only clear
        // this tab's sessionStorage copy, never localStorage.
        this.closeWith("closed", msg.reason || NET_TEXT.kicked, msg.code === "replaced");
        break;
      case "roomClosed":
        this.closeWith("closed", msg.reason || NET_TEXT.closed);
        break;
      // --- chat ---
      case "chatMsg":
        this.onChatFn?.({ type: "msg", msg: msg.msg });
        break;
      case "chatHistory":
        this.onChatFn?.({ type: "history", msgs: msg.msgs });
        break;
      case "emote":
        showEmote(msg.seat, msg.id);
        break;
    }
  }

  private applyLobby(lobby: WireLobby, mySeat?: number): void {
    const seats: LobbySeat[] = lobby.seats.map((seat) => ({ ...seat }));
    const patch: Partial<LobbyView> = {
      seats,
      settings: { difficulty: lobby.difficulty, rules: normalizeRules(lobby.rules ?? DEFAULT_RULES) },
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
    // the game is over: the saved seat token is no longer useful, clean it from localStorage now
    if (state.phase === "gameover" && !this.clearedOnGameOver) {
      this.clearedOnGameOver = true;
      clearRejoin(this.code);
    }
  }

  // ---------------------------------------------------------------- liveness and app switching (DESIGN-MULTIPLAYER.md 10e)

  private onPeerLeave(peer: string): void {
    if (peer !== this.hostPeer) return;
    this.hostPeer = null;
    // Lobby and game alike: the transport redials the host, and a reloaded or resumed host answers hostHello. The host
    // is away from now on: a calm notice for hostAwayNoticeMs, then retries until hostBackMs (see checkHost).
    if (this.awaySince === null) this.awaySince = Date.now();
    this.checkHost();
  }

  /**
   * Once a second (and on every away event). Decides from timestamps, so a throttled timer only runs late:
   * ok, away (calm notice with countdown), lost (notice over, still retried), or closed (hostBackMs passed).
   */
  private checkHost(): void {
    if (this.closed) return;
    if (this.hostPeer === null && this.awaySince === null) return; // not joined yet
    const now = Date.now();
    const v = hostPhase(now, { lastHeardAt: this.lastHostAt, awaySince: this.awaySince }, this.limits());
    if (v.phase === "closed") {
      this.closeWith("closed", this.hostPeer === null ? NET_TEXT.hostLeft : NET_TEXT.hostSilent);
      return;
    }
    if (v.phase === "ok") {
      this.retry.reset();
      if (this.link.phase === "away" || this.link.phase === "lost") this.setLink({ phase: "back", until: now + LINK_BACK_CHIP_MS });
      else if (this.link.phase === "back" && now >= (this.link.until ?? now)) this.setLink(LINK_OK);
      return;
    }
    // silence is an absence too: its start is kept, so the next word from the host clears it
    if (this.awaySince === null) this.awaySince = this.lastHostAt + this.timing.hostSilentMs;
    if (v.phase === "away") {
      // since: when the absence began (noticeEndsAt = since + the notice window of this mode)
      const noticeMs = this.awayClosing ? this.timing.hostUnloadMaxMs : this.timing.hostAwayNoticeMs;
      const since = v.noticeEndsAt !== null ? v.noticeEndsAt - noticeMs : now;
      this.setLink({ phase: "away", until: v.noticeEndsAt, since });
    } else {
      this.setLink({ phase: "lost", until: null });
    }
    // keep repairing the link while the host is away or lost: a dial, then hello (it reclaims the seat when the host
    // dropped it). Due on a timestamp, so the attempts are spaced by the backoff even when the timer is throttled.
    if (this.retry.due(now)) {
      this.retry.attempted(now);
      this.room.recover?.();
      this.sendHello();
    }
  }

  private limits(): HostWatchLimits {
    // a host that says it is closing gets the short window, and its notice lasts that whole window
    if (this.awayClosing) return { silentMs: this.timing.hostSilentMs, noticeMs: this.timing.hostUnloadMaxMs, maxMs: this.timing.hostUnloadMaxMs };
    return { silentMs: this.timing.hostSilentMs, noticeMs: this.timing.hostAwayNoticeMs, maxMs: this.timing.hostBackMs };
  }

  /** The host is here again: the "back" chip shows for LINK_BACK_CHIP_MS and the retries stop. */
  private backFromAway(now: number): void {
    const wasAway = this.awaySince !== null;
    this.awaySince = null;
    this.awayExplicit = false;
    this.awayClosing = false;
    if (!wasAway) return;
    this.retry.reset();
    this.setLink({ phase: "back", until: now + LINK_BACK_CHIP_MS });
  }

  private setLink(link: LinkInfo): void {
    if (this.link.phase === link.phase && this.link.until === link.until && this.link.since === link.since) return;
    this.link = link;
    this.view({ link });
  }

  /** This tab is going to the background: the host keeps my seat for the away window (best effort). */
  onAway(): void {
    if (this.closed || !this.hostPeer) return;
    this.room.send(this.hostPeer, encode({ v: 1, t: "guestAway" }));
  }

  /**
   * This tab is closing or navigating away (pagehide): cancel a preceding guestAway (browsers fire visibilitychange
   * hidden before the tab closes too), so the host keeps the seat only for the normal grace window, not the whole
   * away window. A reload rejoins with its token inside that grace. Best effort.
   */
  onUnload(): void {
    if (this.closed || !this.hostPeer) return;
    this.room.send(this.hostPeer, encode({ v: 1, t: "guestBack" }));
  }

  /**
   * This tab runs again after a freeze or a background period. My silence was not the host's: the clock restarts, the
   * link is repaired, the host hears guestBack, and hello reclaims my seat if the host dropped it.
   */
  onResume(): void {
    if (this.closed) return;
    const now = Date.now();
    this.lastHostAt = now;
    // no host link: the notice restarts from now (the window is not charged with my own freeze)
    this.awaySince = this.hostPeer === null ? now : null;
    this.awayExplicit = false;
    this.retry.reset();
    this.room.recover?.();
    if (this.hostPeer) this.room.send(this.hostPeer, encode({ v: 1, t: "guestBack" }));
    this.sendHello();
    this.checkHost();
  }

  /** The player pressed "Thử lại": repair the link now, not at the next backoff. */
  retryNow(): void {
    if (this.closed) return;
    this.retry.reset();
    this.room.recover?.();
    this.sendHello();
    this.checkHost();
  }

  // ---------------------------------------------------------------- end of session

  private failJoin(text: string): void {
    const waiter = this.joinWaiter;
    this.joinWaiter = null;
    clearRejoin(this.code); // refused by the host: the saved seat is not valid any more
    void this.teardown();
    waiter?.reject(new Error(text));
  }

  /**
   * Ends the session with a status the UI can show ("closed" or "error").
   * keepSaved: only this tab's copy goes (the "replaced" kick: the newer tab owns the localStorage token).
   */
  private closeWith(status: "closed" | "error", text: string, keepSaved = false): void {
    if (this.closed) return;
    // the room is over for this guest: a saved seat must not be resumed any more
    if (keepSaved) clearSessionRejoin();
    else clearRejoin(this.code);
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
    this.unsubs.forEach((u) => u());
    unregisterEmoteSender(this);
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
    g.players.length >= MIN_PLAYERS &&
    g.players.length <= MAX_PLAYERS &&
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
