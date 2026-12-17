// Wire protocol between host and clients. JSON text messages, each with `v` and `t`.
// See DESIGN-MULTIPLAYER.md section 5. Guards are hand-written (no schema dependency).
import type { Action, AiDifficulty, PersonalityId, Stance, Tactic, SpellId, TradeOffer } from "../game/types";
import type { GameState } from "../game/types";
import { isEmoteId } from "./emotes";
import type { GameRules } from "../game/rules";
import { MAX_PLAYERS } from "../game/limits";

export const PROTOCOL_VERSION = 1;
export const MAX_MESSAGE_BYTES = 512 * 1024;
export const MAX_MESSAGES_PER_SECOND = 20;
/** Seats at the table (also the maximum number of players) */
export const SEAT_COUNT = MAX_PLAYERS;

export type SeatKind = "human" | "ai" | "open";

/** Public lobby seat (no tokens, no peer ids). */
export interface WireSeat {
  kind: SeatKind;
  name: string;
  race: number;
  personality?: PersonalityId;
  difficulty?: AiDifficulty;
  ready: boolean;
  connected: boolean;
}

/** Public lobby snapshot, owned by the host. */
export interface WireLobby {
  code: string;
  hostName: string;
  seats: WireSeat[];
  difficulty: AiDifficulty;
  started: boolean;
  /** Player id (game index) -> seat index. Empty before the game starts. */
  gameSeats: number[];
  /** Optional on the wire for compatibility with rooms from before table rules existed. */
  rules?: GameRules;
}

export type RejectReason = "full" | "started" | "version" | "closed" | "badName" | "raceTaken" | "badHello";
export type ActionError = "notYourTurn" | "notHost" | "badAction" | "illegal" | "notStarted" | "gameOver" | "rateLimited";

// ------------------------------------------------------------------ client -> host

export type ClientMsg =
  | { v: 1; t: "hello"; name: string; token?: string }
  | { v: 1; t: "seat"; name?: string; race?: number; ready?: boolean }
  | { v: 1; t: "action"; rid: string; action: Action }
  | { v: 1; t: "pong"; ts: number }
  /** The client leaves on purpose: the host hands the seat over at once (no grace period) */
  | { v: 1; t: "leave" }
  // --- app switching (see DESIGN-MULTIPLAYER.md 10e): sent best effort when this tab goes to the background / returns
  /** This tab is hidden: keep my seat (the host shows "đang rời đi" for HOST_AWAY_NOTICE_MS, then keeps the seat for longer) */
  | { v: 1; t: "guestAway" }
  /** This tab is visible again */
  | { v: 1; t: "guestBack" }
  // --- chat ---
  | { v: 1; t: "chat"; text: string }
  // --- emotes ---
  | { v: 1; t: "emote"; id: string };

// ------------------------------------------------------------------ host -> client

export type HostMsg =
  | { v: 1; t: "hostHello"; code: string }
  | { v: 1; t: "welcome"; seat: number; token: string; lobby: WireLobby }
  | { v: 1; t: "reject"; reason: RejectReason }
  | { v: 1; t: "lobby"; lobby: WireLobby }
  /** Full redacted state for one player. Events travel inside `state.events` with `state.eventSeq`. */
  | { v: 1; t: "state"; rev: number; state: GameState }
  | { v: 1; t: "actionAck"; rid: string; ok: boolean; error?: ActionError }
  | { v: 1; t: "notice"; text: string }
  /** ts: host clock when sent; rtt: last measured round-trip for this guest (ms), attached to the next ping */
  | { v: 1; t: "ping"; ts: number; rtt?: number }
  /** code "replaced": another tab took the same seat with the shared token (the old tab must not clear the saved token) */
  | { v: 1; t: "kick"; reason: string; code?: "replaced" }
  | { v: 1; t: "roomClosed"; reason: string }
  // --- chat ---
  /** One chat line, or a system line (msg.kind "system", seat null). Private notices go to one peer only. */
  | { v: 1; t: "chatMsg"; msg: ChatMessage }
  /** The room's recent chat (at most CHAT_HISTORY lines). Replaces what the guest has. */
  | { v: 1; t: "chatHistory"; msgs: ChatMessage[] }
  // --- emotes ---
  | { v: 1; t: "emote"; seat: number; id: string }
  // --- app switching ---
  /**
   * The host's tab is hidden (or its link dropped): guests show "chủ phòng tạm rời đi" and wait, no AI takes over.
   * closing: the page is going away (pagehide): the guests keep the room only HOST_UNLOAD_MAX_MS for a return.
   */
  | { v: 1; t: "hostAway"; closing: boolean }
  /** The host's tab is visible again */
  | { v: 1; t: "hostBack" };

// ------------------------------------------------------------------ encoding

export function encode(msg: ClientMsg | HostMsg): string {
  return JSON.stringify(msg);
}

/** Parses raw text into an object with a string `t`. Returns null for oversize, non-JSON, or wrong shape. */
export function decodeRaw(raw: unknown): Record<string, unknown> | null {
  if (typeof raw !== "string" || raw.length > MAX_MESSAGE_BYTES) return null;
  try {
    const data: unknown = JSON.parse(raw);
    if (!isObj(data) || data.v !== PROTOCOL_VERSION || typeof data.t !== "string") return null;
    return data;
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------ guards

export const isObj = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);
const isInt = (x: unknown, min: number, max: number): x is number =>
  typeof x === "number" && Number.isInteger(x) && x >= min && x <= max;
const isTile = (x: unknown): x is number => isInt(x, 0, 39);
const isPlayerId = (x: unknown): x is number => isInt(x, 0, SEAT_COUNT - 1);
const STANCES: Stance[] = ["shieldwall", "counter", "skirmish"];
const TACTICS: Tactic[] = ["charge", "flank", "barrage"];
// Record over the full union: adding a spell to SpellId without listing it here is a compile error
const SPELLS: Record<SpellId, true> = {
  eagles: true,
  earthquake: true,
  eye: true,
  balrog: true,
  ward: true,
  dragonfire: true,
  empower: true,
  lightning: true,
  invisible: true,
  heal: true,
  hex: true,
  sleep: true,
  teleport: true,
  timeStop: true,
  meteor: true,
  charm: true,
  fog: true,
  shield: true,
};

export function sanitizeName(x: unknown): string | null {
  if (typeof x !== "string") return null;
  // strip control characters, trim, cap length
  const s = x.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 24);
  return s.length > 0 ? s : null;
}

function isTradeOffer(x: unknown): x is TradeOffer {
  if (!isObj(x)) return false;
  const tileList = (v: unknown) => Array.isArray(v) && v.length <= 40 && v.every(isTile);
  return (
    isPlayerId(x.from) &&
    isPlayerId(x.to) &&
    isInt(x.cashFrom, 0, 1e9) &&
    isInt(x.cashTo, 0, 1e9) &&
    tileList(x.tilesFrom) &&
    tileList(x.tilesTo)
  );
}

/**
 * Checks the shape of an Action from a client. Game rules are NOT checked here (the engine does that).
 * Returns false for unknown types and out-of-range fields.
 */
export function isActionShape(a: unknown): a is Action {
  if (!isObj(a) || typeof a.type !== "string") return false;
  switch (a.type) {
    case "roll":
      return true;
    case "buy":
      return a.houses === undefined || isInt(a.houses, 0, 4);
    case "declineBuy":
    case "auctionPass":
    case "payJailFine":
    case "useJailCard":
    case "acceptTrade":
    case "rejectTrade":
    case "endTurn":
    case "scout":
    case "payRent":
    case "duelForRing":
    case "declineRingDuel":
    case "destroyRing":
    case "timeUp":
      return true;
    case "auctionBid":
      return isInt(a.amount, 0, 1e9);
    case "build":
    case "sellHouse":
    case "mortgage":
    case "unmortgage":
      return isTile(a.tile);
    case "proposeTrade":
      return isTradeOffer(a.offer);
    case "recruit":
      return typeof a.unit === "string" && a.unit.length <= 32 && isInt(a.count, 1, 99) && (a.to === "army" || a.to === "garrison");
    case "setStance":
      return STANCES.includes(a.stance as Stance);
    case "invade":
      return TACTICS.includes(a.tactic as Tactic);
    case "cast":
      return (
        SPELLS[a.spell as SpellId] === true &&
        (a.targetPlayer === undefined || isPlayerId(a.targetPlayer)) &&
        (a.targetTile === undefined || isTile(a.targetTile))
      );
    case "ultimate":
      return a.targetPlayer === undefined || isPlayerId(a.targetPlayer);
    default:
      return false;
  }
}

function isWireSeat(x: unknown): x is WireSeat {
  if (!isObj(x)) return false;
  return (
    (x.kind === "human" || x.kind === "ai" || x.kind === "open") &&
    typeof x.name === "string" &&
    isInt(x.race, 0, 4) &&
    typeof x.ready === "boolean" &&
    typeof x.connected === "boolean"
  );
}

export function isWireLobby(x: unknown): x is WireLobby {
  if (!isObj(x)) return false;
  return (
    typeof x.code === "string" &&
    typeof x.hostName === "string" &&
    Array.isArray(x.seats) &&
    x.seats.length === SEAT_COUNT &&
    x.seats.every(isWireSeat) &&
    isInt(x.difficulty, 0, 2) &&
    typeof x.started === "boolean" &&
    Array.isArray(x.gameSeats) &&
    (x.rules === undefined || isObj(x.rules))
  );
}

/** Validates a message received by the host. Returns null for anything malformed. */
export function parseClientMsg(raw: unknown): ClientMsg | null {
  const d = decodeRaw(raw);
  if (!d) return null;
  switch (d.t) {
    case "hello": {
      const name = sanitizeName(d.name);
      if (!name) return null;
      if (d.token !== undefined && (typeof d.token !== "string" || d.token.length > 64)) return null;
      return { v: 1, t: "hello", name, token: d.token as string | undefined };
    }
    case "seat": {
      if (d.name !== undefined && sanitizeName(d.name) === null) return null;
      if (d.race !== undefined && !isInt(d.race, 0, 4)) return null;
      if (d.ready !== undefined && typeof d.ready !== "boolean") return null;
      return {
        v: 1,
        t: "seat",
        name: d.name === undefined ? undefined : sanitizeName(d.name) ?? undefined,
        race: d.race as number | undefined,
        ready: d.ready as boolean | undefined,
      };
    }
    case "action": {
      // the action's shape is checked by the host, which answers a bad one with actionAck badAction
      if (typeof d.rid !== "string" || d.rid.length > 64 || !isObj(d.action)) return null;
      return { v: 1, t: "action", rid: d.rid, action: d.action as unknown as Action };
    }
    case "pong":
      return isInt(d.ts, 0, Number.MAX_SAFE_INTEGER) ? { v: 1, t: "pong", ts: d.ts } : null;
    case "leave":
      return { v: 1, t: "leave" };
    case "guestAway":
      return { v: 1, t: "guestAway" };
    case "guestBack":
      return { v: 1, t: "guestBack" };
    // --- chat ---
    case "chat":
      return typeof d.text === "string" && d.text.length <= CHAT_RAW_MAX ? { v: 1, t: "chat", text: d.text } : null;
    case "emote":
      return isEmoteId(d.id) ? { v: 1, t: "emote", id: d.id } : null;
    default:
      return null;
  }
}

/** Validates a message received by a client. Returns null for anything malformed. */
export function parseHostMsg(raw: unknown): HostMsg | null {
  const d = decodeRaw(raw);
  if (!d) return null;
  switch (d.t) {
    case "hostHello":
      return typeof d.code === "string" ? { v: 1, t: "hostHello", code: d.code } : null;
    case "welcome":
      return isInt(d.seat, 0, SEAT_COUNT - 1) && typeof d.token === "string" && isWireLobby(d.lobby)
        ? { v: 1, t: "welcome", seat: d.seat, token: d.token, lobby: d.lobby }
        : null;
    case "reject":
      return typeof d.reason === "string" ? { v: 1, t: "reject", reason: d.reason as RejectReason } : null;
    case "lobby":
      return isWireLobby(d.lobby) ? { v: 1, t: "lobby", lobby: d.lobby } : null;
    case "state":
      // Structural checks happen in client.ts (validGame-like); here only the envelope.
      return isInt(d.rev, 0, Number.MAX_SAFE_INTEGER) && isObj(d.state)
        ? { v: 1, t: "state", rev: d.rev, state: d.state as unknown as GameState }
        : null;
    case "actionAck":
      return typeof d.rid === "string" && typeof d.ok === "boolean"
        ? { v: 1, t: "actionAck", rid: d.rid, ok: d.ok, error: d.error as ActionError | undefined }
        : null;
    case "notice":
      return typeof d.text === "string" ? { v: 1, t: "notice", text: d.text.slice(0, 200) } : null;
    case "ping":
      if (!isInt(d.ts, 0, Number.MAX_SAFE_INTEGER)) return null;
      if (d.rtt !== undefined && !isInt(d.rtt, 0, 3_600_000)) return null;
      return { v: 1, t: "ping", ts: d.ts, rtt: d.rtt as number | undefined };
    case "kick":
      return {
        v: 1,
        t: "kick",
        reason: typeof d.reason === "string" ? d.reason : "",
        code: d.code === "replaced" ? "replaced" : undefined,
      };
    case "roomClosed":
      return { v: 1, t: "roomClosed", reason: typeof d.reason === "string" ? d.reason : "" };
    // --- chat ---
    case "chatMsg": {
      const msg = parseChatMsg(d.msg);
      return msg ? { v: 1, t: "chatMsg", msg } : null;
    }
    case "chatHistory": {
      if (!Array.isArray(d.msgs) || d.msgs.length > CHAT_HISTORY) return null;
      const msgs = d.msgs.map(parseChatMsg).filter((m): m is ChatMessage => m !== null);
      return { v: 1, t: "chatHistory", msgs };
    }
    case "emote":
      return isPlayerId(d.seat) && isEmoteId(d.id) ? { v: 1, t: "emote", seat: d.seat, id: d.id } : null;
    case "hostAway":
      return { v: 1, t: "hostAway", closing: d.closing === true };
    case "hostBack":
      return { v: 1, t: "hostBack" };
    default:
      return null;
  }
}

// --- chat ---

/** Longest chat line after cleaning (the host refuses longer ones). */
export const CHAT_MAX_CHARS = 300;
/** Lines the host keeps and sends to a guest on join or reclaim. */
export const CHAT_HISTORY = 100;
/** Minimum gap between two lines of one seat, in ms. */
export const CHAT_MIN_GAP_MS = 700;
/** Lines per seat per minute. */
export const CHAT_PER_MINUTE = 20;
/** Raw text above this length is not even cleaned (a guard against huge strings). */
const CHAT_RAW_MAX = 2000;

/** One line of the room chat. `seat` is null for system lines (kind "system"). `ts` is the host's clock (ms). */
export interface ChatMessage {
  id: number;
  seat: number | null;
  name: string;
  text: string;
  ts: number;
  kind: "chat" | "system";
}

export type ChatCleanResult = { ok: true; text: string } | { ok: false; reason: "empty" | "tooLong" };

/**
 * Cleans a chat line: tabs and line breaks become spaces, control, zero-width and bidi-override characters are
 * removed, runs of whitespace collapse to one space, and the result is trimmed. Empty and over-long lines are refused.
 */
export function cleanChatText(raw: string): ChatCleanResult {
  const s = raw
    .replace(/[\t\n\r\v\f\u0085\u2028\u2029]/g, " ")
    // C0/C1 controls, zero-width marks, bidi embeddings and isolates (U+202A..U+206F), BOM, interlinear marks
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff\ufff9-\ufffb]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (s.length === 0) return { ok: false, reason: "empty" };
  if (s.length > CHAT_MAX_CHARS) return { ok: false, reason: "tooLong" };
  return { ok: true, text: s };
}

/** Validates one chat message from the wire. Null when a field is missing or wrong. */
export function parseChatMsg(x: unknown): ChatMessage | null {
  if (!isObj(x)) return null;
  const { id, seat, name, text, ts, kind } = x;
  if (!isInt(id, 0, Number.MAX_SAFE_INTEGER)) return null;
  if (seat !== null && !isPlayerId(seat)) return null;
  if (typeof name !== "string" || typeof text !== "string") return null;
  if (!isInt(ts, 0, Number.MAX_SAFE_INTEGER)) return null;
  if (kind !== "chat" && kind !== "system") return null;
  return { id, seat, name: name.slice(0, 40), text: text.slice(0, CHAT_MAX_CHARS), ts, kind };
}
