// Public lobby API for the UI (menu, lobby screen, HUD gating). Documented in src/net/API.md.
// This file binds the net sessions (host.ts / client.ts) to the real game store.
import { create } from "zustand";
import { useStore, type NetMode } from "../store";
import { actorOf } from "../game/ai";
import type { GameState } from "../game/types";
import { createTrysteroTransport } from "./transports/trystero";
import { createPeerJsTransport } from "./transports/peerjs";
import { RoomIdTakenError, type Transport, type TransportRoom } from "./transport";
import { NetHost } from "./host";
import { JOIN_CANCELLED, NetClient } from "./client";
import { forbiddenRoomCodeChars, generateRoomCode, isValidRoomCode, normalizeRoomCode } from "./code";
import {
  clearHostSnapshot,
  loadAnyRejoin,
  loadHostSnapshot,
  saveHostSnapshot,
  type GameSink,
  type HostSnapshot,
} from "./session";
import { NET_TEXT } from "./text";
import type { ChatEvent, LobbyView } from "./lobbyTypes";
import { LINK_OK } from "./lobbyTypes";
import { DEFAULT_RULES, normalizeRules, type GameRules } from "../game/rules";
// --- chat ---
import { CHAT_HISTORY, type ChatMessage } from "./protocol";
// --- app switching ---
import { isTouchDevice, setDevMute, setScreenWake, startBrowserLifecycle } from "./lifecycle";

export type { LobbySeat, LobbySettings, LobbyStatus, LobbyRole, LobbyView, SeatKind } from "./lobbyTypes";
export type { ChatMessage };
export { formatRoomCode, forbiddenRoomCodeChars, generateRoomCode, isValidRoomCode, joinHash, normalizeRoomCode, parseJoinHash } from "./code";
export type { NetMode };

export interface LobbyStore extends LobbyView {
  /** Opens a room with this browser as host (seat 0). Errors go to `error`. */
  createRoom: (name: string) => Promise<void>;
  /** Joins by room code (any case, dashes and spaces are ignored). Resolves when seated, or sets `error`. */
  joinRoom: (code: string, name: string) => Promise<void>;
  /** Cancels a join in progress (the player pressed Hủy). Back to idle with no error. */
  cancelJoin: () => void;
  /** Leaves the room (host: closes it for everyone). Back to idle. */
  leaveRoom: () => Promise<void>;
  /** My name and/or race in the lobby (host: own seat; client: sent to the host). */
  setMySeatInfo: (patch: { name?: string; race?: number }) => void;
  /** Host only: set a seat to "open" or "ai" (with optional personality and difficulty for AI). */
  hostSetSeat: (i: number, patch: { kind: "open" | "ai"; personality?: import("../game/types").PersonalityId; difficulty?: import("../game/types").AiDifficulty }) => void;
  /** Host only: remove a human from the lobby. */
  hostKick: (i: number) => void;
  /** Client: mark me ready (the host is always ready). */
  setReady: (ready: boolean) => void;
  /** Host only: start the game with the filled seats (2 to 6). Errors go to `notice`. */
  hostStart: () => void;
  /** Host only: default AI difficulty for AI seats. */
  hostSetDifficulty: (d: import("../game/types").AiDifficulty) => void;
  /** Host only: publish the table rules to every guest. */
  setRules: (rules: GameRules) => void;
  /** Host only: apply an action on behalf of a player (turn clock bridge). */
  hostApplyFor: (playerId: number, action: import("../game/types").Action) => boolean;
  /** Clears `notice` after the UI has shown it. */
  dismissNotice: () => void;
  /** Back to idle after "closed" or "error". */
  clearError: () => void;
  // --- chat ---
  /** Room chat, oldest first (at most CHAT_HISTORY lines). Cleared when the room is left or closed. */
  chat: ChatMessage[];
  /** Lines that arrived while the chat was not visible. Own lines do not count. markChatRead() resets it. */
  chatUnread: number;
  /**
   * Sends a chat line (the host applies it to its own room at once). Refusals come back as chat lines.
   * False when the line could not be sent (not welcomed by the host yet, or no room): the caller keeps the text.
   */
  sendChat: (text: string) => boolean;
  /** The chat is on screen: the unread count goes to 0. */
  markChatRead: () => void;
  /** Guest: "Thử lại" on the link banner. Repairs the link now and says hello again (reclaims the seat). */
  retryLink: () => void;
}

const idleView: LobbyView = {
  status: "idle",
  role: null,
  roomCode: null,
  error: null,
  notice: null,
  mySeat: null,
  seats: [],
  settings: { difficulty: 1, rules: DEFAULT_RULES },
  hostName: "",
  gameSeats: [],
  link: LINK_OK,
  awaySeats: [],
};

// --- chat --- chat state of a room that is not open (what a left or closed room resets to)
const CHAT_EMPTY = { chat: [] as ChatMessage[], chatUnread: 0 };

/** Room creation tries this many codes when the broker says a code is taken. */
const MAX_ROOM_CODE_TRIES = 5;

/**
 * Default: PeerJS. `?net=trystero` in the URL (or localStorage "mm.net" = "trystero") selects the Nostr fallback.
 * Storage or location can be blocked (private window): then the default applies.
 */
function defaultTransport(): Transport {
  let choice: string | null = null;
  try {
    choice = new URLSearchParams(globalThis.location?.search ?? "").get("net") ?? globalThis.localStorage?.getItem("mm.net") ?? null;
  } catch {
    choice = null;
  }
  return choice === "trystero" ? createTrysteroTransport() : createPeerJsTransport();
}

let transport: Transport = defaultTransport();
let host: NetHost | null = null;
let client: NetClient | null = null;

/** Test or debug hook: replace the transport (the default is PeerJS, see defaultTransport). */
export function setTransport(t: Transport): void {
  transport = t;
}

/** The live transport room of this browser (host or guest), or null outside a room. For voice calls and tools. */
export function currentTransportRoom(): TransportRoom | null {
  return host?.transportRoom ?? client?.transportRoom ?? null;
}

/** Saves the host's room in this tab (sessionStorage) after every change; null clears it. */
function persistHost(snap: HostSnapshot | null): void {
  if (snap) saveHostSnapshot(snap);
  else clearHostSnapshot();
}

const RESUME_TIMEOUT_MS = 20_000;
const RESUME_RETRY_MS = 1_500;
let resuming = false;

/** What this tab can resume after a reload: a host room, or a guest seat (rejoined with its token). */
export function savedRoomHint(): { role: "host" | "guest"; code: string } | null {
  const h = loadHostSnapshot();
  if (h) return { role: "host", code: h.code };
  const g = loadAnyRejoin();
  return g ? { role: "guest", code: g.code } : null;
}

/**
 * Re-opens this tab's saved host room after a reload: same code, same seats, same game. Guests reclaim their
 * seats by token when they reconnect. The old page may still hold the id for a moment, so the open is retried
 * for RESUME_TIMEOUT_MS. If it still fails, the saved room is dropped and the closed screen says why.
 */
export async function resumeSavedHost(): Promise<void> {
  const snap = loadHostSnapshot();
  if (!snap || host || client || resuming) return;
  resuming = true;
  useLobby.setState({ ...idleView, status: "creating", role: "host", roomCode: snap.code });
  const deadline = Date.now() + RESUME_TIMEOUT_MS;
  try {
    for (;;) {
      try {
        host = await NetHost.open({ view, sink, transport, name: snap.hostName, code: snap.code, restore: snap, persist: persistHost, onChat: applyChat });
        return;
      } catch (e) {
        if (Date.now() >= deadline) throw new Error(e instanceof RoomIdTakenError ? NET_TEXT.resumeFailed(snap.code) : messageOf(e));
        await new Promise((r) => setTimeout(r, RESUME_RETRY_MS));
      }
    }
  } catch (e) {
    clearHostSnapshot();
    sink.reset();
    useLobby.setState({ ...idleView, status: "closed", error: messageOf(e) });
  } finally {
    resuming = false;
  }
}

/**
 * Opens a room under a fresh code. When the broker reports the code as taken, another code is tried
 * (up to MAX_ROOM_CODE_TRIES). Any other failure is final.
 */
async function openHostWithFreshCode(name: string): Promise<NetHost> {
  for (let attempt = 1; attempt <= MAX_ROOM_CODE_TRIES; attempt++) {
    try {
      return await NetHost.open({ view, sink, transport, name, code: generateRoomCode(), persist: persistHost, onChat: applyChat });
    } catch (e) {
      if (!(e instanceof RoomIdTakenError)) throw e;
    }
  }
  throw new Error(NET_TEXT.noTransport);
}

// --- chat --- a closed room forgets its chat; --- app switching --- and its link state
const view = (patch: Partial<LobbyView>) =>
  useLobby.setState(patch.status === "closed" ? { ...patch, ...CHAT_EMPTY, link: LINK_OK, awaySeats: [] } : patch);

/** The game store as seen by the net sessions. */
const sink: GameSink = {
  setMode: (mode) => useStore.getState().setNetMode(mode),
  start: (game, pieces) => useStore.getState().netStart(game, pieces),
  apply: (game) => useStore.getState().netApply(game),
  fxBusy: () => useStore.getState().fxBusy,
  setDispatch: (fn) => useStore.getState().setNetDispatch(fn),
  reset: () => {
    const st = useStore.getState();
    st.setNetDispatch(null);
    st.setNetMode("local");
    st.leaveToMenu();
  },
};

let joinInFlight: Promise<void> | null = null;
/** Cancels the join attempt in progress (see cancelJoin) */
let joinAbort: AbortController | null = null;
let joinInFlightCode: string | null = null;

async function doJoin(c: string, name: string): Promise<void> {
  const st = useLobby.getState();
  if (st.role === "client" && st.roomCode === c && (st.status === "lobby" || st.status === "playing")) return;
  if (!isValidRoomCode(c)) {
    const bad = forbiddenRoomCodeChars(c);
    useLobby.setState({ status: "error", error: bad.length > 0 ? NET_TEXT.forbiddenChars(bad) : NET_TEXT.invalidCode });
    return;
  }
  await st.leaveRoom();
  useLobby.setState({ status: "joining", error: null, notice: null, roomCode: c, role: "client" });
  const ctrl = new AbortController();
  joinAbort = ctrl;
  try {
    client = await NetClient.open({
      view,
      sink,
      transport,
      code: c,
      name: name.trim().slice(0, 24) || "Người chơi",
      signal: ctrl.signal,
      onChat: applyChat,
    });
  } catch (e) {
    if (e instanceof Error && e.message === JOIN_CANCELLED) {
      useLobby.setState({ status: "idle", error: null, roomCode: null, role: null });
    } else {
      // a saved seat token is kept until it expires (a later retry may still reclaim the seat); the host's
      // reject (failJoin) or a completed game clears it
      useLobby.setState({ status: "error", error: messageOf(e), roomCode: null, role: null });
    }
  } finally {
    if (joinAbort === ctrl) joinAbort = null;
  }
}

export const useLobby = create<LobbyStore>((set, get) => ({
  ...idleView,
  ...CHAT_EMPTY,

  createRoom: async (name) => {
    await get().leaveRoom();
    set({ status: "creating", error: null, notice: null, role: "host" });
    try {
      host = await openHostWithFreshCode(name.trim().slice(0, 24) || "Chủ phòng");
    } catch (e) {
      set({ status: "error", error: messageOf(e), role: null });
    }
  },

  joinRoom: (code, name) => {
    // a repeated join for the same code (the join screen can fire twice, e.g. React StrictMode effects)
    // must not join the same Trystero room twice: it throws "already joined", so the first join is reused
    const c = normalizeRoomCode(code);
    if (joinInFlight && joinInFlightCode === c) return joinInFlight;
    const p = doJoin(c, name);
    joinInFlight = p;
    joinInFlightCode = c;
    void p.finally(() => {
      if (joinInFlight === p) {
        joinInFlight = null;
        joinInFlightCode = null;
      }
    });
    return p;
  },

  cancelJoin: () => {
    joinAbort?.abort();
  },

  leaveRoom: async () => {
    const h = host;
    const c = client;
    host = null;
    client = null;
    // The seats go at once: a screen still drawing the room must not read seats while the room closes
    set({ ...idleView, ...CHAT_EMPTY });
    if (h) await h.close();
    if (c) await c.leave();
    // whatever happened, the game store goes back to local so a new game is never blocked
    sink.reset();
    set({ ...idleView, ...CHAT_EMPTY });
  },

  setMySeatInfo: (patch) => {
    if (host) {
      const err = host.setOwn(patch);
      if (err) set({ notice: err });
    } else if (client) {
      client.setSeat(patch);
    }
  },

  hostSetSeat: (i, patch) => {
    const err = host ? host.setSeat(i, patch) : NET_TEXT.notHost;
    if (err) set({ notice: err });
  },

  hostKick: (i) => {
    const err = host ? host.kick(i) : NET_TEXT.notHost;
    if (err) set({ notice: err });
  },

  setReady: (ready) => {
    client?.setSeat({ ready });
  },

  hostStart: () => {
    const err = host ? host.start() : NET_TEXT.notHost;
    if (err) set({ notice: err });
  },

  hostSetDifficulty: (d) => host?.setDifficulty(d),

  setRules: (rules) => {
    const err = host ? host.setRules(normalizeRules(rules)) : NET_TEXT.notHost;
    if (err) set({ notice: err });
  },

  hostApplyFor: (playerId, action) => host?.applyFor(playerId, action) ?? false,

  dismissNotice: () => set({ notice: null }),

  clearError: () => set({ ...idleView, ...CHAT_EMPTY }),

  // --- chat ---
  sendChat: (text) => {
    if (host) return host.sendChat(text);
    return client?.sendChat(text) ?? false;
  },

  markChatRead: () => set({ chatUnread: 0 }),

  retryLink: () => client?.retryNow(),
}));

// --- app switching (DESIGN-MULTIPLAYER.md 10e) ---
// A hidden or frozen tab tells the peers (best effort) and, when it runs again, repairs its link. An online event
// repairs the link too (the phone came back onto the network).
startBrowserLifecycle({
  onHidden: () => {
    host?.onAway();
    client?.onAway();
  },
  // a host that is closing its page says so: its guests keep the room only HOST_UNLOAD_MAX_MS (best effort, see session.ts).
  // A guest that is closing cancels its away window (guestBack): the seat is kept for the normal grace, not 180 s.
  onUnload: () => {
    host?.onAway(true);
    client?.onUnload();
  },
  onResume: () => {
    host?.onResume();
    client?.onResume();
  },
  onOnline: () => {
    host?.onResume();
    client?.retryNow();
  },
});

// The screen stays on while a room is open on a touch device (feature-detected; see lifecycle.ts)
const TOUCH = isTouchDevice();
let wakeOn = false;
useLobby.subscribe((s) => {
  const want = TOUCH && s.role !== null && (s.status === "lobby" || s.status === "playing");
  if (want !== wakeOn) {
    wakeOn = want;
    setScreenWake(want);
  }
});

// --- chat ---
/**
 * A line from a net session. A history replaces the list and is not unread (a reload brings the old lines back).
 * A new line counts as unread unless it came from my own seat.
 */
function applyChat(ev: ChatEvent): void {
  if (ev.type === "history") {
    useLobby.setState({ chat: ev.msgs.slice(-CHAT_HISTORY) });
    return;
  }
  useLobby.setState((s) => ({
    chat: [...s.chat, ev.msg].slice(-CHAT_HISTORY),
    chatUnread: s.chatUnread + (ev.msg.seat !== null && ev.msg.seat === s.mySeat ? 0 : 1),
  }));
}

function messageOf(e: unknown): string {
  return e instanceof Error && e.message ? e.message : NET_TEXT.noTransport;
}

// ------------------------------------------------------------------ HUD gating

/** My player id in the current network game (game index), or null when I am not seated in a game. */
export function mySeatId(): number | null {
  const { mySeat, gameSeats } = useLobby.getState();
  if (mySeat === null) return null;
  const pid = gameSeats.indexOf(mySeat);
  return pid >= 0 ? pid : null;
}

/** True when the local player may act now: local games always, network games only on my turn. */
export function canIAct(): boolean {
  const { game, mode } = useStore.getState();
  return canActIn(game, mode, mySeatId());
}

function canActIn(game: GameState | null, mode: NetMode, me: number | null): boolean {
  if (!game || game.phase === "gameover") return false;
  if (mode === "local") return true;
  if (me === null) return false;
  const actor = actorOf(game);
  return !actor.isAI && actor.id === me;
}

/** Reactive version of canIAct/mySeatId for components. */
export function useNetGame(): { mode: NetMode; myPlayerId: number | null; canAct: boolean } {
  const mode = useStore((s) => s.mode);
  const game = useStore((s) => s.game);
  const mySeat = useLobby((s) => s.mySeat);
  const gameSeats = useLobby((s) => s.gameSeats);
  const me = mySeat !== null && gameSeats.indexOf(mySeat) >= 0 ? gameSeats.indexOf(mySeat) : null;
  return { mode, myPlayerId: me, canAct: canActIn(game, mode, me) };
}

// DEV only: lets the browser test (_tools/net-e2e.mjs) read connection status next to window.__mm.
// The app-switching hooks (dev only): break the signalling link or the data links of this tab, as a frozen tab would.
if (import.meta.env.DEV) {
  const roomPeer = () => currentTransportRoom()?.peer;
  (globalThis as unknown as { __mmNet: unknown }).__mmNet = {
    lobby: useLobby,
    dev: {
      /** The broker socket closes (the peer stays alive and can reconnect with its id) */
      dropBroker: () => roomPeer()?.disconnect(),
      /** The peer is destroyed (the id is forfeited: the room must be rebuilt under the same id) */
      destroyPeer: () => roomPeer()?.destroy(),
      /** Every data connection of this tab is closed (the link is gone, the peer is not) */
      dropLinks: () => {
        const p = roomPeer() as unknown as { connections?: Record<string, { close(): void }[]> } | undefined;
        for (const list of Object.values(p?.connections ?? {})) for (const c of list) c.close();
      },
      /** Muted: nothing in or out and no host pings, as a frozen page (the test sends the hint first, via hide or a visibility change) */
      mute: (on: boolean) => setDevMute(on),
      /** This tab is hidden, the lifecycle handlers run as in a real background switch */
      hide: () => {
        host?.onAway();
        client?.onAway();
      },
    },
  };
}
