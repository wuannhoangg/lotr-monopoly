// Voice roster logic (who calls whom, listen-only, rejoin) without a browser.
// Usage: npx tsx scripts/voice-roster-test.ts     (exit code 1 on any failure)
//
// Covers: wire guards (valid and malformed messages), the host's roster built from the lobby seats, the call rule
// for every combination of seats and joined flags (exactly one call per joined pair, lower seat dials), a player
// who is listen-only (joined, no microphone: the rule is the same), a player who leaves voice, and a player who
// reloads (new PeerJS id) and rejoins.
import assert from "node:assert/strict";
import { buildRoster, parseVoiceWire, planCalls, encodeVoice, type VoiceSeatInfo } from "../src/net/voiceRoster";
import type { LobbySeat } from "../src/net/lobbyTypes";

let passed = 0;
const failed: string[] = [];

function check(name: string, fn: () => void): void {
  try {
    fn();
    passed++;
    console.log(`  ok   ${name}`);
  } catch (e) {
    failed.push(name);
    console.log(`  FAIL ${name}\n       ${(e as Error).message.split("\n").slice(0, 6).join("\n       ")}`);
  }
}

const human = (peerId: string | undefined, name = "P"): LobbySeat => ({
  kind: "human",
  name,
  race: 0,
  ready: true,
  connected: true,
  peerId,
});
const open: LobbySeat = { kind: "open", name: "Ghế", race: 0, ready: false, connected: false };
const ai: LobbySeat = { kind: "ai", name: "Máy", race: 1, ready: true, connected: false };

/** Ordered edges of the mesh: "fromSeat->toSeat" for every call the roster implies (the dialler is the first). */
function edgesOf(roster: VoiceSeatInfo[]): string[] {
  const out: string[] = [];
  for (const me of roster) {
    for (const peer of planCalls(me.peerId, roster).callTo) {
      const other = roster.find((e) => e.peerId === peer)!;
      out.push(`${me.seat}->${other.seat}`);
    }
  }
  return out.sort();
}

/** The unordered pairs that should be connected: every pair of joined players. */
function expectedPairs(roster: VoiceSeatInfo[]): string[] {
  const joined = roster.filter((e) => e.voice);
  const out: string[] = [];
  for (const a of joined) for (const b of joined) if (a.seat < b.seat) out.push(`${a.seat}->${b.seat}`);
  return out.sort();
}

console.log("voice roster");

check("wire: voice flag and roster parse (seats 0..5 accepted)", () => {
  assert.deepEqual(parseVoiceWire(encodeVoice({ v: 1, t: "voice", on: true })), { v: 1, t: "voice", on: true });
  const r = { v: 1 as const, t: "voiceRoster" as const, seats: [{ seat: 0, peerId: "lotrmm1-ABCDE", voice: true }] };
  assert.deepEqual(parseVoiceWire(encodeVoice(r)), r);
  const r6 = {
    v: 1 as const,
    t: "voiceRoster" as const,
    seats: Array.from({ length: 6 }, (_, seat) => ({ seat, peerId: `p${seat}`, voice: true })),
  };
  assert.deepEqual(parseVoiceWire(encodeVoice(r6)), r6, "6 seats are part of the protocol");
});

check("wire: malformed messages are dropped (no throw)", () => {
  const bad: unknown[] = [
    null,
    42,
    "not json",
    "[]",
    JSON.stringify({ v: 2, t: "voice", on: true }),
    JSON.stringify({ v: 1, t: "voice", on: "yes" }),
    JSON.stringify({ v: 1, t: "voiceRoster", seats: "x" }),
    JSON.stringify({ v: 1, t: "voiceRoster", seats: [{ seat: 6, peerId: "a", voice: true }] }),
    JSON.stringify({ v: 1, t: "voiceRoster", seats: [{ seat: -1, peerId: "a", voice: true }] }),
    JSON.stringify({ v: 1, t: "voiceRoster", seats: [{ seat: 1.5, peerId: "a", voice: true }] }),
    JSON.stringify({ v: 1, t: "voiceRoster", seats: [{ seat: 1, peerId: "", voice: true }] }),
    JSON.stringify({ v: 1, t: "voiceRoster", seats: [{ seat: 1, peerId: "x".repeat(65), voice: true }] }),
    JSON.stringify({ v: 1, t: "voiceRoster", seats: [{ seat: 1, peerId: "a", voice: 1 }] }),
    JSON.stringify({ v: 1, t: "voiceRoster", seats: [0, 1, 2, 3, 0] }),
    JSON.stringify({ v: 1, t: "state", rev: 1 }),
    "x".repeat(5000),
  ];
  for (const b of bad) assert.equal(parseVoiceWire(b), null, `should reject ${String(b).slice(0, 60)}`);
});

check("roster: host builds it from the seats (AI and open seats skipped, host flag from its own state)", () => {
  const seats: LobbySeat[] = [human("HOST", "Host"), human("A", "A"), ai, open];
  const joined = new Set(["A"]);
  assert.deepEqual(buildRoster(seats, "HOST", false, joined), [
    { seat: 0, peerId: "HOST", voice: false },
    { seat: 1, peerId: "A", voice: true },
  ]);
  assert.deepEqual(buildRoster(seats, "HOST", true, new Set()), [
    { seat: 0, peerId: "HOST", voice: true },
    { seat: 1, peerId: "A", voice: false },
  ]);
});

check("roster: a seat without a PeerJS id (lost link in its grace period) is not listed", () => {
  const roster = buildRoster([human("HOST"), human(undefined)], "HOST", true, new Set());
  assert.deepEqual(roster.map((e) => e.seat), [0]);
});

check("calls: nothing is planned for a player who is not joined", () => {
  const roster: VoiceSeatInfo[] = [
    { seat: 0, peerId: "H", voice: true },
    { seat: 1, peerId: "A", voice: false },
  ];
  assert.deepEqual(planCalls("A", roster), { callTo: [], acceptFrom: [] });
  // the host's roster says I am not joined: I wait for the host's answer before dialling anyone
  const roster2: VoiceSeatInfo[] = [
    { seat: 0, peerId: "H", voice: true },
    { seat: 1, peerId: "A", voice: false },
    { seat: 2, peerId: "B", voice: true },
  ];
  assert.deepEqual(planCalls("A", roster2), { callTo: [], acceptFrom: [] });
});

check("calls: the lower seat dials, the higher seat accepts (3 joined)", () => {
  const roster: VoiceSeatInfo[] = [
    { seat: 0, peerId: "H", voice: true },
    { seat: 1, peerId: "A", voice: true },
    { seat: 2, peerId: "B", voice: true },
  ];
  assert.deepEqual(planCalls("H", roster), { callTo: ["A", "B"], acceptFrom: [] });
  assert.deepEqual(planCalls("A", roster), { callTo: ["B"], acceptFrom: ["H"] });
  assert.deepEqual(planCalls("B", roster), { callTo: [], acceptFrom: ["H", "A"] });
  assert.deepEqual(edgesOf(roster), ["0->1", "0->2", "1->2"]);
});

check("calls: six joined players make 15 calls (full mesh), each peer dials higher seats", () => {
  const roster: VoiceSeatInfo[] = Array.from({ length: 6 }, (_, seat) => ({ seat, peerId: `p${seat}`, voice: true }));
  const edges = edgesOf(roster);
  assert.equal(edges.length, 15, "6 players -> 6*5/2 = 15 calls");
  assert.deepEqual(edges, expectedPairs(roster));
  assert.equal(planCalls("p0", roster).callTo.length, 5);
  assert.equal(planCalls("p5", roster).acceptFrom.length, 5);
  assert.equal(planCalls("p2", roster).callTo.length, 3);
  assert.equal(planCalls("p2", roster).acceptFrom.length, 2);
});

check("calls: exactly one call per joined pair, for every seat set and joined combination (6 seats, 4^6 x 2^6)", () => {
  // every assignment of seats 0..5 to {absent, AI, human-without-id, human} and every joined flag
  const kinds = ["none", "ai", "noid", "human"] as const;
  let configs = 0;
  for (let k = 0; k < 4 ** 6; k++) {
    const pick = [0, 1, 2, 3, 4, 5].map((i) => kinds[Math.floor(k / 4 ** i) % 4]);
    for (let j = 0; j < 2 ** 6; j++) {
      const roster: VoiceSeatInfo[] = [];
      pick.forEach((kind, seat) => {
        if (kind !== "human") return;
        roster.push({ seat, peerId: `p${seat}`, voice: ((j >> seat) & 1) === 1 });
      });
      if (roster.length === 0) continue;
      configs++;
      assert.deepEqual(edgesOf(roster), expectedPairs(roster), `roster ${JSON.stringify(roster)}`);
      // a player who is not joined never dials or accepts
      for (const e of roster) {
        if (e.voice) continue;
        assert.deepEqual(planCalls(e.peerId, roster), { callTo: [], acceptFrom: [] });
      }
      // what I accept is exactly what the other side dials
      for (const me of roster) {
        for (const peer of planCalls(me.peerId, roster).acceptFrom) {
          const other = roster.find((e) => e.peerId === peer)!;
          assert.ok(planCalls(other.peerId, roster).callTo.includes(me.peerId), "accepted peer must dial me");
        }
      }
    }
  }
  assert.ok(configs > 100, `checked ${configs} configurations`);
});

check("listen-only: a joined player with no microphone is in the mesh both ways", () => {
  // the listen-only player sends a silent track: the roster only sees "joined", so it dials and accepts like the rest
  const roster: VoiceSeatInfo[] = [
    { seat: 0, peerId: "H", voice: true },
    { seat: 1, peerId: "L", voice: true }, // listen-only
    { seat: 2, peerId: "B", voice: true },
  ];
  assert.ok(planCalls("L", roster).acceptFrom.includes("H"), "listener accepts the host's call (it hears the host)");
  assert.ok(planCalls("H", roster).callTo.includes("L"), "host dials the listener");
  assert.ok(planCalls("L", roster).callTo.includes("B"), "listener dials the higher seat");
});

check("leave: a player who leaves voice drops out of every other player's plan", () => {
  const before: VoiceSeatInfo[] = [
    { seat: 0, peerId: "H", voice: true },
    { seat: 1, peerId: "A", voice: true },
    { seat: 2, peerId: "B", voice: true },
  ];
  const after = before.map((e) => (e.seat === 1 ? { ...e, voice: false } : e));
  assert.deepEqual(edgesOf(after), ["0->2"]);
  assert.deepEqual(planCalls("B", after).acceptFrom, ["H"]);
});

check("reload and rejoin: the new PeerJS id is dialled, the old one is gone", () => {
  let roster: VoiceSeatInfo[] = [
    { seat: 0, peerId: "H", voice: true },
    { seat: 1, peerId: "A", voice: true },
    { seat: 2, peerId: "B", voice: true },
  ];
  // B reloads: its seat loses the id (link dropped), then comes back with a new id and joins voice again
  roster = roster.filter((e) => e.seat !== 2);
  assert.deepEqual(edgesOf(roster), ["0->1"]);
  roster.push({ seat: 2, peerId: "B2", voice: true });
  roster.sort((a, b) => a.seat - b.seat);
  assert.deepEqual(edgesOf(roster), ["0->1", "0->2", "1->2"]);
  assert.ok(!planCalls("A", roster).callTo.includes("B"), "the old id is never dialled again");
  assert.ok(planCalls("A", roster).callTo.includes("B2"), "the new id is dialled");
});

check("host reload: the roster is empty on the guests until the host is back, then the mesh returns", () => {
  const roster: VoiceSeatInfo[] = [
    { seat: 0, peerId: "H", voice: true },
    { seat: 1, peerId: "A", voice: true },
  ];
  // guest side while the host is away: no roster at all, so nothing is planned
  assert.deepEqual(planCalls("A", []), { callTo: [], acceptFrom: [] });
  // the restored host says A is joined again (its own flag is on from the auto-rejoin)
  assert.deepEqual(edgesOf(roster), ["0->1"]);
});

console.log(`\n${passed}/${passed + failed.length} checks passed`);
process.exit(failed.length > 0 ? 1 : 0);
