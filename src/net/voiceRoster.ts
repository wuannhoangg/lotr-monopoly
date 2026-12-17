// Voice chat: the wire messages and the pure roster logic (who calls whom). No browser APIs in this file, so
// scripts/voice-roster-test.ts can run it under node. The engine is src/net/voice.ts. See DESIGN-MULTIPLAYER.md, voice section.
//
// Topology: full mesh of PeerJS media calls among the seated humans (at most 6 seats, so at most 15 calls:
// 6*5/2; each peer holds at most 5 calls). The host owns the roster: it knows every seat's PeerJS id and which
// players have joined voice, and it sends the roster to the guests. Initiator rule: the LOWER seat calls the
// HIGHER seat, so no pair ever calls twice.
import type { LobbySeat } from "./lobbyTypes";
import { MAX_PLAYERS } from "../game/limits";

/** One seated human as the host sees it. `voice` is true when that player has joined voice (listen-only counts). */
export interface VoiceSeatInfo {
  seat: number;
  peerId: string;
  voice: boolean;
}

/** Messages on the room's data channels. Guest -> host: `voice`. Host -> guests: `voiceRoster`. */
export type VoiceWire =
  | { v: 1; t: "voiceRoster"; seats: VoiceSeatInfo[] }
  | { v: 1; t: "voice"; on: boolean };

/** The PeerJS id is a short random string; anything longer is not one. */
const MAX_PEER_ID = 64;
/** A roster has at most one entry per seat (MAX_PLAYERS = 6). Anything bigger is not from this protocol. */
const MAX_ROSTER = MAX_PLAYERS;

export function encodeVoice(msg: VoiceWire): string {
  return JSON.stringify(msg);
}

/** Validates a raw message from a data channel. Returns null for anything that is not a voice message. */
export function parseVoiceWire(raw: unknown): VoiceWire | null {
  if (typeof raw !== "string" || raw.length > 4096) return null;
  let d: unknown;
  try {
    d = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof d !== "object" || d === null || Array.isArray(d)) return null;
  const o = d as Record<string, unknown>;
  if (o.v !== 1) return null;
  if (o.t === "voice") {
    return typeof o.on === "boolean" ? { v: 1, t: "voice", on: o.on } : null;
  }
  if (o.t === "voiceRoster") {
    if (!Array.isArray(o.seats) || o.seats.length > MAX_ROSTER) return null;
    const seats: VoiceSeatInfo[] = [];
    for (const x of o.seats as unknown[]) {
      if (typeof x !== "object" || x === null) return null;
      const e = x as Record<string, unknown>;
      const ok =
        typeof e.seat === "number" &&
        Number.isInteger(e.seat) &&
        e.seat >= 0 &&
        e.seat < MAX_ROSTER &&
        typeof e.peerId === "string" &&
        e.peerId.length > 0 &&
        e.peerId.length <= MAX_PEER_ID &&
        typeof e.voice === "boolean";
      if (!ok) return null;
      seats.push({ seat: e.seat as number, peerId: e.peerId as string, voice: e.voice as boolean });
    }
    return { v: 1, t: "voiceRoster", seats };
  }
  return null;
}

/**
 * The roster as the host builds it: every seated human with a PeerJS id (the host included).
 * `joinedPeers` holds the guests that said they joined voice; `selfJoined` is the host's own state.
 */
export function buildRoster(
  seats: readonly LobbySeat[],
  selfPeer: string,
  selfJoined: boolean,
  joinedPeers: ReadonlySet<string>,
): VoiceSeatInfo[] {
  const out: VoiceSeatInfo[] = [];
  seats.forEach((s, i) => {
    if (s.kind !== "human" || !s.peerId) return;
    out.push({ seat: i, peerId: s.peerId, voice: s.peerId === selfPeer ? selfJoined : joinedPeers.has(s.peerId) });
  });
  return out;
}

export interface CallPlan {
  /** Peers I dial (they sit in a higher seat than me) */
  callTo: string[];
  /** Peers allowed to call me (they sit in a lower seat). Any other incoming call is refused. */
  acceptFrom: string[];
}

/**
 * What this peer does with the roster. Nothing is planned unless my own roster entry says I joined voice:
 * the host's roster is the one authority, so both sides of a pair agree on when a call is allowed.
 */
export function planCalls(myPeer: string, roster: readonly VoiceSeatInfo[]): CallPlan {
  const plan: CallPlan = { callTo: [], acceptFrom: [] };
  const me = roster.find((e) => e.peerId === myPeer);
  if (!me || !me.voice) return plan;
  for (const e of roster) {
    if (e.peerId === myPeer || !e.voice || e.seat === me.seat) continue;
    if (e.seat > me.seat) plan.callTo.push(e.peerId);
    else plan.acceptFrom.push(e.peerId);
  }
  return plan;
}
