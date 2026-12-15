// Network logic tests through the in-memory transport (no browser).
// Usage: npx tsx scripts/net-loopback.ts     (exit code 1 on any failure)
//
// Covers: room codes, protocol guards, redaction on random play, a full 4-human game where every peer
// acts from its own redacted view, out-of-turn and malformed actions, a full table, lobby leave, kick,
// AI seats, host close, and the grace period (drop -> AI takes over; reconnect inside the grace period).
import assert from "node:assert/strict";
import { createGame, applyAction } from "../src/game/engine";
import { actorOf, nextAiAction } from "../src/game/ai";
import type { Action, GameState, Rng } from "../src/game/types";
import { LoopbackNetwork, type LoopbackRoom } from "../src/net/transports/loopback";
import type { Transport } from "../src/net/transport";
import { NetHost, safeAiStep } from "../src/net/host";
import { NetClient } from "../src/net/client";
import type { GameSink, NetTiming } from "../src/net/session";
import { generateRoomCode, isValidRoomCode, normalizeRoomCode, forbiddenRoomCodeChars, parseJoinHash } from "../src/net/code";
import { parseClientMsg, parseHostMsg, isActionShape } from "../src/net/protocol";
import { redactState } from "../src/net/redact";
import { NET_TEXT } from "../src/net/text";
import type { LobbyView } from "../src/net/lobbyTypes";

// ------------------------------------------------------------------ harness

let passed = 0;
const failed: string[] = [];

async function check(name: string, fn: () => void | Promise<void>): Promise<void> {
  try {
    await fn();
    passed++;
    console.log(`ok   ${name}`);
  } catch (e) {
    failed.push(name);
    console.log(`FAIL ${name}\n     ${(e as Error).message.split("\n").slice(0, 6).join("\n     ")}`);
  }
}

/** mulberry32 (same generator as scripts/simulate.ts) */
function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

async function waitFor(cond: () => boolean, ms: number, what: string): Promise<void> {
  const t0 = Date.now();
  while (!cond()) {
    if (Date.now() - t0 > ms) throw new Error(`timeout waiting for: ${what}`);
    await sleep(5);
  }
}

const FAST: Partial<NetTiming> = {
  graceMs: 300,
  aiDelayMs: 1,
  fxWaitMs: 1,
  pingMs: 60_000,
  joinTimeoutMs: 2_000,
  hostBackMs: 500,
  hostSilentMs: 60_000,
};

/** One simulated browser tab: its lobby view, its game view, and its sink into a fake game store. */
class Peer {
  readonly label: string;
  /** Seat index this tab sits in (host = 0). With all seats human, it is also the player id. */
  seatIndex: number;
  host: NetHost | null = null;
  client: NetClient | null = null;
  room: LoopbackRoom | null = null;
  view: Partial<LobbyView> = {};
  game: GameState | null = null;
  mode: "local" | "host" | "client" = "local";
  dispatch: ((a: Action) => void) | null = null;
  notices: string[] = [];
  /** Every state this tab received, for the convergence checks */
  history: GameState[] = [];
  /** When set, this tab plays its own turns from its redacted view */
  rng: Rng | null = null;
  sent = 0;
  refused = 0;
  afterRefusal = false;
  /** The view key this tab already answered (one answer per view, reset on refusal) */
  private answeredKey = "";
  readonly sink: GameSink;

  constructor(label: string, seatIndex: number) {
    this.label = label;
    this.seatIndex = seatIndex;
    this.sink = {
      setMode: (m) => (this.mode = m),
      start: (g) => this.receive(g),
      apply: (g) => this.receive(g),
      fxBusy: () => false,
      setDispatch: (fn) => (this.dispatch = fn),
      reset: () => {
        this.game = null;
        this.mode = "local";
        this.dispatch = null;
      },
    };
  }

  /** Lobby view sink. A refused action comes back as a notice, and the tab may try again. */
  readonly viewFn = (patch: Partial<LobbyView>) => {
    Object.assign(this.view, patch);
    if (patch.notice) {
      this.notices.push(patch.notice);
      if (patch.notice !== NET_TEXT.hostLost) {
        // a refused action produces no new state, so the driver must try again by itself (capped)
        this.refused++;
        this.answeredKey = "";
        this.afterRefusal = true;
        if (this.refused < 300) setTimeout(() => this.play(), 0);
      }
    }
  };

  private receive(g: GameState) {
    const prev = this.game;
    if (prev) {
      if (g.eventSeq < prev.eventSeq) throw new Error(`${this.label}: eventSeq went backwards`);
      if (g.events.length === 0 && g.eventSeq !== prev.eventSeq) throw new Error(`${this.label}: eventSeq moved with no events`);
    }
    this.game = g;
    this.history.push(g);
    setTimeout(() => this.play(), 0);
  }

  /** Plays my turn from my own redacted view. The policy sees every human as AI so it decides for the actor. */
  play(): void {
    const g = this.game;
    if (!this.rng || !g || !this.dispatch || g.phase === "gameover") return;
    const actor = actorOf(g);
    if (actor.isAI || actor.id !== this.seatIndex) return;
    const key = `${g.logSeq}|${g.eventSeq}|${g.current}|${g.phase}|${g.pending?.type ?? ""}|${g.trade ? 1 : 0}`;
    if (key === this.answeredKey) return;
    this.answeredKey = key;
    const asAi: GameState = { ...g, players: g.players.map((p) => ({ ...p, isAI: true })) };
    // after a refusal the driver plays the plain safe step (the AI's own choice was refused)
    const action = this.afterRefusal ? safeAiStep(g) : nextAiAction(asAi, this.rng);
    this.afterRefusal = false;
    if (!action) return;
    this.sent++;
    // a human needs a moment; this also keeps the driver under the host's rate limit (20 messages per second)
    const send = this.dispatch;
    setTimeout(() => send(action), 60);
  }
}

/** Transport that records the loopback room each tab joins, so a test can drop exactly that tab. */
function recordingTransport(net: LoopbackNetwork, peer: Peer): Transport {
  return {
    name: "loopback",
    async join(roomId: string) {
      const room = net.join(roomId);
      peer.room = room;
      return room;
    },
  };
}

/** A host and n clients on one loopback network. Clients are seated in join order (host = seat 0). */
async function table(n: number, seed: number, timing: Partial<NetTiming> = {}) {
  const net = new LoopbackNetwork();
  const code = generateRoomCode(mulberry32(seed));
  const hostPeer = new Peer("host", 0);
  hostPeer.host = await NetHost.open({
    view: hostPeer.viewFn,
    sink: hostPeer.sink,
    transport: recordingTransport(net, hostPeer),
    name: "Chủ",
    rng: mulberry32(seed + 1),
    timing: { ...FAST, ...timing },
    code,
  });
  const peers: Peer[] = [hostPeer];
  for (let i = 1; i <= n; i++) {
    const p = new Peer(`client${i}`, i);
    p.client = await NetClient.open({
      view: p.viewFn,
      sink: p.sink,
      transport: recordingTransport(net, p),
      code,
      name: `Bạn ${i}`,
      timing: { ...FAST, ...timing },
    });
    peers.push(p);
  }
  return { net, code, peers, host: hostPeer };
}

/** Public facts that every tab must agree on (hidden parts differ per viewer by design). */
function publicKey(g: GameState): string {
  return JSON.stringify({
    turn: g.turnNumber,
    phase: g.phase,
    current: g.current,
    eventSeq: g.eventSeq,
    players: g.players.map((p) => [p.id, p.cash, p.position, p.isAI, p.bankrupt, p.race]),
    owners: g.tiles.map((t) => [t.owner, t.houses, t.mortgaged]),
  });
}

/** Tile stances stay hidden unless the viewer owns the tile or is scouting it. Deck order stays hidden. */
function assertRedacted(g: GameState, viewer: number | null, label: string) {
  g.tiles.forEach((t, i) => {
    if (viewer !== null && t.owner === viewer) return;
    const scouted = g.pending?.type === "siege" && g.pending.scouted !== null && viewer === g.current && g.pending.tile === i;
    if (scouted) return;
    assert.equal(t.stance, "shieldwall", `${label}: tile ${i} stance leaked`);
  });
  assert.ok(g.chanceDeck.every((x) => x === 0), `${label}: chance deck order leaked`);
  assert.ok(g.communityDeck.every((x) => x === 0), `${label}: community deck order leaked`);
}

// ------------------------------------------------------------------ 1. pure helpers and guards

await check("room codes: generate, normalize, validate", () => {
  const rng = mulberry32(7);
  for (let i = 0; i < 500; i++) {
    const c = generateRoomCode(rng);
    assert.equal(c.length, 5);
    assert.ok(isValidRoomCode(c), c);
    assert.ok(!/[0OI1L]/.test(c), c);
  }
  assert.equal(normalizeRoomCode(" k7q-x2 "), "K7QX2");
  assert.equal(isValidRoomCode("K7QX2"), true);
  assert.equal(isValidRoomCode("K7QO2"), false);
  assert.equal(isValidRoomCode("K7QX"), false);
  assert.deepEqual(forbiddenRoomCodeChars("K0LX1"), ["0", "L", "1"]);
  assert.equal(parseJoinHash("#join=k7q-x2"), "K7QX2");
  assert.equal(parseJoinHash("#other"), null);
});

await check("protocol guards reject malformed input without throwing", () => {
  assert.equal(parseClientMsg("not json"), null);
  assert.equal(parseClientMsg(JSON.stringify({ v: 1, t: "hello", name: "   " })), null);
  assert.equal(parseClientMsg(JSON.stringify({ v: 2, t: "hello", name: "x" })), null, "wrong version");
  // shape checks of actions happen in the host, which answers badAction (see the full-game test)
  assert.equal(isActionShape({ type: "build", tile: 99 }), false);
  assert.equal(isActionShape({ type: "teleport" }), false);
  assert.equal(parseClientMsg(JSON.stringify({ v: 1, t: "action", rid: "a" })), null, "action needs a body");
  assert.ok(parseClientMsg(JSON.stringify({ v: 1, t: "action", rid: "a", action: { type: "build", tile: 3 } })));
  assert.equal(parseHostMsg(JSON.stringify({ v: 1, t: "reject" })), null);
  assert.equal(parseHostMsg("x".repeat(600 * 1024)), null, "oversize message");
  assert.equal(isActionShape({ type: "auctionBid", amount: 1.5 }), false);
  assert.equal(
    isActionShape({ type: "proposeTrade", offer: { from: 0, to: 1, cashFrom: 0, cashTo: 0, tilesFrom: [99], tilesTo: [] } }),
    false,
  );
});

await check("redaction hides stances and deck order for every viewer (random play)", () => {
  const rng = mulberry32(42);
  let g = createGame(
    [
      { name: "A", isAI: true },
      { name: "B", isAI: true },
      { name: "C", isAI: true },
    ],
    rng,
  );
  let steps = 0;
  for (let i = 0; i < 800 && g.phase !== "gameover"; i++) {
    const a = nextAiAction(g, rng);
    if (!a) break;
    const next = applyAction(g, a, rng);
    if (JSON.stringify(next) === JSON.stringify(g)) break;
    g = next;
    steps++;
    for (let v = 0; v < g.players.length; v++) assertRedacted(redactState(g, v), v, `step ${steps} viewer ${v}`);
    assertRedacted(redactState(g, null), null, `step ${steps} spectator`);
  }
  assert.ok(steps > 20, `only ${steps} steps`);
});

// ------------------------------------------------------------------ 2. full game, four humans

await check("full game: 4 humans act from their own views, every tab converges", async () => {
  const { peers, net } = await table(3, 11);
  const [h, c1, c2, c3] = peers;
  assert.equal(h.view.status, "lobby");
  assert.equal(c1.view.mySeat, 1);
  assert.equal(c3.view.mySeat, 3);

  // a race already held by the host is refused; the seat keeps its race
  const before = h.view.seats?.[1]?.race;
  c1.client!.setSeat({ race: 0 });
  await sleep(10);
  assert.equal(h.view.seats?.[1]?.race, before, "taken race must be refused");
  assert.ok(c1.notices.includes(NET_TEXT.raceTaken), "client is told the race is taken");

  c1.client!.setSeat({ ready: true });
  c2.client!.setSeat({ ready: true });
  c3.client!.setSeat({ ready: true });
  await sleep(10);
  assert.equal(h.host!.start(), null, "start with 4 humans");
  await waitFor(() => peers.every((p) => p.game !== null), 2000, "start state on every tab");
  assert.deepEqual(
    h.game!.players.map((p) => p.id),
    [0, 1, 2, 3],
  );
  assert.equal(c3.mode, "client");
  assert.equal(h.mode, "host");

  // out-of-turn while the game is live: a seat that is not the actor sends endTurn; the host refuses it
  const firstActor = actorOf(h.game!).id;
  const outsider = [c1, c2, c3].find((p) => p.seatIndex !== firstActor)!;
  const noticesBeforeOutsider = outsider.notices.length;
  outsider.client!.submit({ type: "endTurn" });
  await waitFor(() => outsider.notices.length > noticesBeforeOutsider, 500, "refusal notice");
  assert.equal(outsider.notices[noticesBeforeOutsider], NET_TEXT.notYourTurn);

  peers.forEach((p, i) => (p.rng = mulberry32(100 + i)));
  peers.forEach((p) => p.play());

  const t0 = Date.now();
  let sizeMax = 0;
  let sizeSum = 0;
  let sizeN = 0;
  const totalSent = () => peers.reduce((n, p) => n + p.sent, 0);
  let lastTurnChange = Date.now();
  let lastTurn = -1;
  while (Date.now() - t0 < 90_000 && h.game!.phase !== "gameover" && totalSent() < 4000) {
    await sleep(2);
    if (h.game!.logSeq !== lastTurn) {
      lastTurn = h.game!.logSeq;
      lastTurnChange = Date.now();
    }
    // stalled: nothing changed for 3 seconds
    if (Date.now() - lastTurnChange > 3000) break;
    const bytes = JSON.stringify(h.game).length;
    sizeMax = Math.max(sizeMax, bytes);
    sizeSum += bytes;
    sizeN++;
    const keys = new Set(peers.map((p) => publicKey(p.game!)));
    assert.equal(keys.size, 1, "tabs disagree on the public state");
  }
  const refused = peers.reduce((n, p) => n + p.refused, 0);
  console.log(
    `     actions sent ${totalSent()}, refused ${refused}, turn ${h.game!.turnNumber}, phase ${h.game!.phase}, ` +
      `state bytes avg ${Math.round(sizeSum / Math.max(1, sizeN))} max ${sizeMax}`,
  );
  assert.ok(totalSent() >= 60, `only ${totalSent()} actions`);
  const dump = () => {
    const g = h.game!;
    const actor = actorOf(g);
    return `actorCash ${actor.cash} actorInJail ${actor.inJail} ` + `actor seat ${actor.id} phase ${g.phase} pending ${g.pending?.type} trade ${!!g.trade} turn ${g.turnNumber} ` +
      `sent ${peers.map((p) => p.sent).join("/")} refused ${peers.map((p) => p.refused).join("/")} ` +
      `lastNotices ${peers.map((p) => p.notices.slice(-1)[0] ?? "-").join(" | ")} ` +
      `logTail ${JSON.stringify(g.log.slice(-2))}`;
  };
  assert.ok(h.game!.turnNumber > 5, "game moved on: " + dump());
  assert.ok(refused <= totalSent() * 0.05, `too many refused actions: ${refused}`);

  await sleep(20);
  for (const p of peers) {
    assert.equal(p.game!.phase, h.game!.phase, `${p.label} phase`);
    assertRedacted(p.game!, p.seatIndex, `${p.label} final`);
    let prev = -1;
    for (const g of p.history) {
      assert.ok(g.eventSeq >= prev, `${p.label} eventSeq order`);
      prev = g.eventSeq;
    }
  }
  // every non-empty event batch reached every tab (same cinematic triggers on each screen)
  const batches = (p: Peer) => new Set(p.history.filter((g) => g.events.length > 0).map((g) => g.eventSeq)).size;
  for (const p of peers.slice(1)) assert.equal(batches(p), batches(h), `${p.label} event batches`);


  // malformed action from the host's own UI: refused before it reaches the engine
  const hostNotices = h.notices.length;
  h.host!.submit({ type: "teleport" } as unknown as Action);
  assert.ok(h.notices.length > hostNotices, "malformed action refused");

  await h.host!.close();
  await Promise.all([c1, c2, c3].map((p) => p.client!.leave()));
  void net;
});

// ------------------------------------------------------------------ 3. lobby rules

await check("lobby: full table refuses a fifth player; leave frees the seat; kick", async () => {
  const { peers, net, code } = await table(3, 21);
  const [h, , , c3] = peers;
  const late = new Peer("late", 4);
  let lateErr = "";
  await NetClient.open({ view: late.viewFn, sink: late.sink, transport: recordingTransport(net, late), code, name: "Muộn", timing: FAST }).catch(
    (e: Error) => (lateErr = e.message),
  );
  assert.equal(lateErr, NET_TEXT.full);

  // the third client leaves in the lobby: its seat opens again
  await c3.client!.leave();
  await waitFor(() => h.view.seats?.[3]?.kind === "open", 1000, "seat freed on leave");

  // a newcomer takes the free seat, then the host kicks it
  const newcomer = new Peer("newcomer", 3);
  newcomer.client = await NetClient.open({
    view: newcomer.viewFn,
    sink: newcomer.sink,
    transport: recordingTransport(net, newcomer),
    code,
    name: "Mới",
    timing: FAST,
  });
  await waitFor(() => h.view.seats?.[3]?.kind === "human", 1000, "newcomer seated");
  assert.equal(h.host!.kick(3), null);
  await waitFor(() => newcomer.view.status === "closed", 1000, "kick closes the client");
  assert.equal(newcomer.view.error, NET_TEXT.kicked);
  await h.host!.close();
});

await check("lobby: seat rules, ready gate, host name rules", async () => {
  const { peers, host } = await table(2, 23);
  const [h, c1, c2] = peers;
  assert.equal(h.host!.setSeat(1, { kind: "ai" }), NET_TEXT.seatBusy, "a human seat cannot become AI");
  assert.equal(h.host!.setSeat(3, { kind: "ai", difficulty: 2, personality: "merchant" }), null);
  assert.equal(h.view.seats?.[3]?.kind, "ai");
  assert.equal(h.host!.start(), NET_TEXT.notAllReady, "humans must be ready");
  c1.client!.setSeat({ ready: true });
  await sleep(10);
  assert.equal(h.host!.start(), NET_TEXT.notAllReady, "one human still not ready");
  c2.client!.setSeat({ ready: true });
  await sleep(10);
  assert.equal(h.host!.setOwn({ name: "" }), NET_TEXT.badName);
  assert.equal(h.host!.start(), null, "start once everyone is ready");
  await waitFor(() => c2.game !== null, 1000, "start");
  assert.equal(h.host!.setOwn({ name: "Đổi tên" }), NET_TEXT.started, "no lobby changes after start");
  void host;
  await h.host!.close();
});

await check("host closes the room: every client is told", async () => {
  const { peers } = await table(2, 27);
  const [h, c1, c2] = peers;
  c1.client!.setSeat({ ready: true });
  c2.client!.setSeat({ ready: true });
  await sleep(10);
  assert.equal(h.host!.start(), null);
  await waitFor(() => c2.game !== null, 1000, "start");
  await h.host!.close();
  for (const p of [c1, c2]) {
    await waitFor(() => p.view.status === "closed", 1000, `${p.label} closed`);
    assert.equal(p.view.error, NET_TEXT.hostLeft);
  }
});

// ------------------------------------------------------------------ 4. grace period

await check("grace: a dropped human keeps the seat, then an AI takes over and play goes on", async () => {
  const { peers } = await table(2, 31, { graceMs: 300 });
  const [h, c1, c2] = peers;
  h.host!.setSeat(3, { kind: "ai" });
  c1.client!.setSeat({ ready: true });
  c2.client!.setSeat({ ready: true });
  await sleep(10);
  assert.equal(h.host!.start(), null);
  await waitFor(() => c2.game !== null, 1000, "start");
  h.rng = mulberry32(6);
  c1.rng = mulberry32(5);
  h.play();
  c1.play();

  c2.room!.drop();
  await waitFor(() => h.view.seats?.[2]?.connected === false, 500, "seat disconnected");
  // the grace period ends: the seat becomes an AI
  await waitFor(() => h.view.seats?.[2]?.kind === "ai", 2000, "AI takes the seat");
  // a client sees the player as AI in the next state, and the game keeps moving
  await waitFor(() => c1.game!.players[2].isAI === true, 1000, "clients see the AI");
  const turnAt = c1.game!.turnNumber;
  c1.play();
  await waitFor(() => c1.game!.turnNumber >= turnAt + 3 || c1.game!.phase === "gameover", 8000, "game continues");
  await h.host!.close();
});

await check("grace: rejoining inside the grace period gets the seat back", async () => {
  // fake per-tab sessionStorage, so the rejoin token survives within this process
  const kv = new Map<string, string>();
  (globalThis as unknown as { sessionStorage: unknown }).sessionStorage = {
    getItem: (k: string) => kv.get(k) ?? null,
    setItem: (k: string, v: string) => void kv.set(k, v),
    removeItem: (k: string) => void kv.delete(k),
  };
  // sessionStorage is per tab in a browser; here all tabs share one process, so only the last welcome's token
  // is kept (client 2's, since it joins last). Clear it between tables.
  kv.clear();
  const { peers, net, code } = await table(2, 41, { graceMs: 3000 });
  const [h, , c2] = peers;
  h.host!.setSeat(3, { kind: "ai" });
  peers[1].client!.setSeat({ ready: true });
  c2.client!.setSeat({ ready: true });
  await sleep(10);
  assert.equal(h.host!.start(), null);
  await waitFor(() => c2.game !== null, 1000, "start");
  c2.room!.drop();
  await waitFor(() => h.view.seats?.[2]?.connected === false, 500, "seat disconnected");

  const again = new Peer("client2-again", 2);
  again.client = await NetClient.open({
    view: again.viewFn,
    sink: again.sink,
    transport: recordingTransport(net, again),
    code,
    name: "Bạn 2",
    timing: { ...FAST, graceMs: 3000, joinTimeoutMs: 1500 },
  });
  await waitFor(() => h.view.seats?.[2]?.connected === true, 1000, "seat reclaimed");
  assert.equal(h.view.seats?.[2]?.kind, "human", "still a human seat");
  await waitFor(() => again.game !== null, 1000, "state after rejoin");
  assert.equal(again.game!.players[2].isAI, false, "the rejoined player is still human");
  await h.host!.close();
});

// ------------------------------------------------------------------ report

console.log(`\n${passed}/${passed + failed.length} checks passed`);
// timers of closed rooms can keep the process alive; a script exits when its checks are done
process.exit(failed.length > 0 ? 1 : 0);
