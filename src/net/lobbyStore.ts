// Public lobby API for the UI (menu, lobby screen, HUD gating). Documented in src/net/API.md.
// This file binds the net sessions (host.ts / client.ts) to the real game store.
import { create } from "zustand";
import { useStore, type NetMode } from "../store";
import { actorOf } from "../game/ai";
import type { GameState } from "../game/types";
import { createTrysteroTransport } from "./transports/trystero";
import type { Transport } from "./transport";
import { NetHost } from "./host";
import { NetClient } from "./client";
import { forbiddenRoomCodeChars, isValidRoomCode, normalizeRoomCode } from "./code";
import type { GameSink } from "./session";
import { NET_TEXT } from "./text";
import type { LobbyView } from "./lobbyTypes";

export type { LobbySeat, LobbySettings, LobbyStatus, LobbyRole, LobbyView, SeatKind } from "./lobbyTypes";
export { formatRoomCode, forbiddenRoomCodeChars, generateRoomCode, isValidRoomCode, joinHash, normalizeRoomCode, parseJoinHash } from "./code";
export type { NetMode };

export interface LobbyStore extends LobbyView {
  /** Opens a room with this browser as host (seat 0). Errors go to `error`. */
  createRoom: (name: string) => Promise<void>;
  /** Joins by room code (any case, dashes and spaces are ignored). Resolves when seated, or sets `error`. */
  joinRoom: (code: string, name: string) => Promise<void>;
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
  /** Host only: start the game with the filled seats (2 to 4). Errors go to `notice`. */
  hostStart: () => void;
  /** Host only: default AI difficulty for AI seats. */
  hostSetDifficulty: (d: import("../game/types").AiDifficulty) => void;
  /** Clears `notice` after the UI has shown it. */
  dismissNotice: () => void;
  /** Back to idle after "closed" or "error". */
  clearError: () => void;
}

const idleView: LobbyView = {
  status: "idle",
  role: null,
  roomCode: null,
  error: null,
  notice: null,
  mySeat: null,
  seats: [],
  settings: { difficulty: 1 },
  hostName: "",
  gameSeats: [],
};

let transport: Transport = createTrysteroTransport();
let host: NetHost | null = null;
let client: NetClient | null = null;

/** Test or debug hook: replace the transport (the default is Trystero over Nostr). */
export function setTransport(t: Transport): void {
  transport = t;
}

const view = (patch: Partial<LobbyView>) => useLobby.setState(patch);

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
  try {
    client = await NetClient.open({ view, sink, transport, code: c, name: name.trim().slice(0, 24) || "Người chơi" });
  } catch (e) {
    useLobby.setState({ status: "error", error: messageOf(e), roomCode: null, role: null });
  }
}

export const useLobby = create<LobbyStore>((set, get) => ({
  ...idleView,

  createRoom: async (name) => {
    await get().leaveRoom();
    set({ status: "creating", error: null, notice: null, role: "host" });
    try {
      host = await NetHost.open({ view, sink, transport, name: name.trim().slice(0, 24) || "Chủ phòng" });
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

  leaveRoom: async () => {
    const h = host;
    const c = client;
    host = null;
    client = null;
    if (h) await h.close();
    if (c) await c.leave();
    // whatever happened, the game store goes back to local so a new game is never blocked
    sink.reset();
    set({ ...idleView });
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

  dismissNotice: () => set({ notice: null }),

  clearError: () => set({ ...idleView }),
}));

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
if (import.meta.env.DEV) {
  (globalThis as unknown as { __mmNet: unknown }).__mmNet = { lobby: useLobby };
}
