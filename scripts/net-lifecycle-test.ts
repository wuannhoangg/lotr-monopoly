// Tests for app switching (DESIGN-MULTIPLAYER.md 10e): the pure decisions in src/net/lifecycle.ts, the page lifecycle
// with fake browser events, the new protocol messages, and the host/guest away flow on the loopback transport.
// Usage: npx tsx scripts/net-lifecycle-test.ts     (exit code 1 on any failure)
import assert from "node:assert/strict";
import {
  awayPhase,
  backoffMs,
  hostPhase,
  peerLost,
  RetryClock,
  seatHoldMs,
  startPageLifecycle,
  type LifecycleEnv,
} from "../src/net/lifecycle";
import { HOST_AWAY_NOTICE_MS, AWAY_MAX_MS, DEFAULT_TIMING, loadHostSnapshot, saveHostSnapshot, type GameSink, type HostSnapshot, type NetTiming } from "../src/net/session";
import { parseClientMsg, parseHostMsg } from "../src/net/protocol";
import { LoopbackNetwork, createLoopbackTransport } from "../src/net/transports/loopback";
import { NetHost, safeAiStep } from "../src/net/host";
import { NetClient } from "../src/net/client";
import { NET_TEXT } from "../src/net/text";
import type { LobbyView } from "../src/net/lobbyTypes";
import type { GameState } from "../src/game/types";
import { DEFAULT_RULES } from "../src/game/rules";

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

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

async function waitFor(cond: () => boolean, ms: number, what: string): Promise<void> {
  const t0 = Date.now();
  while (!cond()) {
    if (Date.now() - t0 > ms) throw new Error(`timeout waiting for: ${what}`);
    await sleep(20);
  }
}

// ------------------------------------------------------------------ pure decisions

const LIM = { silentMs: 10_000, noticeMs: HOST_AWAY_NOTICE_MS, maxMs: AWAY_MAX_MS };

await check("constants: the notice is 60 s, the room is kept 180 s, and the timing defaults follow them", () => {
  assert.equal(HOST_AWAY_NOTICE_MS, 60_000);
  assert.equal(AWAY_MAX_MS, 180_000);
  assert.equal(DEFAULT_TIMING.hostAwayNoticeMs, HOST_AWAY_NOTICE_MS);
  assert.equal(DEFAULT_TIMING.hostBackMs, AWAY_MAX_MS);
  assert.equal(DEFAULT_TIMING.guestAwayMaxMs, AWAY_MAX_MS);
});

await check("backoff doubles from the base and stops at the cap", () => {
  const seq = [0, 1, 2, 3, 4, 5, 40].map((n) => backoffMs(n, 1000, 8000));
  assert.deepEqual(seq, [1000, 2000, 4000, 8000, 8000, 8000, 8000]);
});

await check("RetryClock: due on timestamps, spaced by the backoff, reset starts over", () => {
  const r = new RetryClock(1000, 4000);
  assert.ok(r.due(0));
  r.attempted(0); // next after 1 s
  assert.equal(r.due(999), false);
  assert.equal(r.due(1000), true);
  r.attempted(1000); // next after 2 s
  assert.equal(r.due(2999), false);
  assert.equal(r.due(3000), true);
  assert.equal(r.count, 2);
  r.reset();
  assert.ok(r.due(3001));
  assert.equal(r.count, 0);
});

await check("guest host-phase: ok while heard, away from silence+10 s, a 60 s notice, lost, then closed at 180 s", () => {
  const w = { lastHeardAt: 0, awaySince: null };
  assert.equal(hostPhase(9_999, w, LIM).phase, "ok");
  const away = hostPhase(10_001, w, LIM);
  assert.equal(away.phase, "away");
  assert.equal(away.noticeEndsAt, 10_000 + 60_000, "the countdown ends 60 s after the silence was seen");
  assert.equal(hostPhase(45_000, w, LIM).phase, "away", "a host hidden for 45 s is still in the calm notice");
  assert.equal(hostPhase(69_999, w, LIM).phase, "away");
  assert.equal(hostPhase(70_000, w, LIM).phase, "lost", "after the notice the room is kept, not closed");
  assert.equal(hostPhase(179_999, w, LIM).phase, "lost");
  assert.equal(hostPhase(190_000, w, LIM).phase, "closed");
});

await check("an explicit hostAway starts the notice at once (earlier than the silence rule)", () => {
  const w = { lastHeardAt: 5_000, awaySince: 5_000 };
  const v = hostPhase(20_000, w, LIM);
  assert.equal(v.phase, "away");
  assert.equal(v.noticeEndsAt, 65_000);
});

await check("a host that is heard again is ok at once, whatever its earlier absence", () => {
  assert.equal(hostPhase(200_000, { lastHeardAt: 199_000, awaySince: null }, LIM).phase, "ok");
});

await check("a 75 s absence: away for 60 s, lost after, still not closed (the seat-level 'lost' state)", () => {
  // the host hid at t=0 (hostAway) and came back at t=75 s: no phase ever says "closed" in that window
  const w = { lastHeardAt: 0, awaySince: 0 };
  assert.equal(hostPhase(59_000, w, LIM).phase, "away");
  assert.equal(hostPhase(61_000, w, LIM).phase, "lost");
  assert.equal(hostPhase(75_000, w, LIM).phase, "lost");
});

await check("host seat hold: a guest that said guestAway keeps the seat for the rest of the window, then the grace", () => {
  assert.equal(seatHoldMs(0, undefined, 30_000), 30_000);
  assert.equal(seatHoldMs(0, 180_000, 30_000), 180_000);
  assert.equal(seatHoldMs(170_000, 180_000, 30_000), 30_000, "at least the grace after the window");
  assert.equal(seatHoldMs(200_000, 180_000, 30_000), 30_000, "an expired window gives the normal grace");
});

await check("host liveness: an away peer is not lost before its window ends; a silent one is", () => {
  assert.equal(peerLost(20_000, 0, undefined, 12_000), true);
  assert.equal(peerLost(20_000, 0, 180_000, 12_000), false, "inside the away window");
  assert.equal(peerLost(200_000, 0, 180_000, 12_000), true, "silent after the window");
  assert.equal(peerLost(5_000, 0, undefined, 12_000), false);
});

await check("host view of a guest away: 'away' for 60 s, then 'lost' (seat kept)", () => {
  assert.equal(awayPhase(0, 0), "away");
  assert.equal(awayPhase(59_999, 0), "away");
  assert.equal(awayPhase(60_000, 0), "lost");
});

// ------------------------------------------------------------------ page lifecycle with fake events

function fakeBrowser() {
  const listeners = new Map<string, Set<() => void>>();
  const bag = (name: string) => {
    if (!listeners.has(name)) listeners.set(name, new Set());
    return listeners.get(name)!;
  };
  const target = (name: string) => ({
    addEventListener: (t: string, f: () => void) => void bag(`${name}:${t}`).add(f),
    removeEventListener: (t: string, f: () => void) => void bag(`${name}:${t}`).delete(f),
  });
  let visibility = "visible";
  let now = 1_000;
  const doc = { get visibilityState() { return visibility; }, ...target("doc") };
  const win = target("win");
  const env: LifecycleEnv = { doc, win, now: () => now };
  return {
    env,
    fire: (where: "doc" | "win", type: string) => {
      for (const f of [...bag(`${where}:${type}`)]) f();
    },
    setVisibility: (v: string) => {
      visibility = v;
    },
    tick: (ms: number) => {
      now += ms;
    },
    count: (where: "doc" | "win", type: string) => bag(`${where}:${type}`).size,
  };
}

await check("page lifecycle: hidden once per hide, one resume per return (duplicate events merged), online/offline", () => {
  const b = fakeBrowser();
  const calls: string[] = [];
  const stop = startPageLifecycle(
    {
      onHidden: () => calls.push("hidden"),
      onUnload: () => calls.push("unload"),
      onResume: (ms) => calls.push(`resume:${ms}`),
      onOnline: () => calls.push("online"),
      onOffline: () => calls.push("offline"),
    },
    b.env,
  );
  b.setVisibility("hidden");
  b.fire("doc", "visibilitychange");
  b.tick(50);
  b.fire("doc", "freeze"); // the same hide, seen twice
  assert.deepEqual(calls, ["hidden"]);
  b.tick(45_000);
  b.setVisibility("visible");
  b.fire("doc", "visibilitychange");
  b.fire("win", "pageshow"); // the same return, seen again
  b.fire("doc", "resume");
  assert.deepEqual(calls, ["hidden", "resume:45050"], "the hidden time is reported with the resume");
  b.fire("win", "offline");
  b.fire("win", "online");
  assert.deepEqual(calls, ["hidden", "resume:45050", "offline", "online"]);
  b.setVisibility("hidden");
  b.fire("doc", "visibilitychange");
  b.tick(5_000);
  b.setVisibility("visible");
  b.fire("win", "pageshow");
  assert.equal(calls[calls.length - 1], "resume:5000", "a second hide and return is reported again");
  // closing (pagehide): reported as unload once per page, not as a background switch (a closed guest tab must not keep its seat)
  b.fire("win", "pagehide");
  b.fire("win", "pagehide");
  assert.deepEqual(calls.slice(-1), ["unload"]);
  assert.equal(calls.filter((c) => c === "unload").length, 1);
  assert.equal(calls.filter((c) => c === "hidden").length, 2, "pagehide does not add a hidden");
  stop();
  assert.equal(b.count("doc", "visibilitychange"), 0, "stop removes the listeners");
  assert.equal(b.count("win", "pageshow"), 0);
});

// ------------------------------------------------------------------ protocol

await check("protocol: hostAway, hostBack, guestAway, guestBack are accepted; other words are not", () => {
  assert.deepEqual(parseHostMsg(JSON.stringify({ v: 1, t: "hostAway", closing: false })), { v: 1, t: "hostAway", closing: false });
  assert.deepEqual(parseHostMsg(JSON.stringify({ v: 1, t: "hostAway", closing: true })), { v: 1, t: "hostAway", closing: true });
  assert.deepEqual(parseHostMsg(JSON.stringify({ v: 1, t: "hostAway" })), { v: 1, t: "hostAway", closing: false }, "closing defaults to false");
  assert.deepEqual(parseHostMsg(JSON.stringify({ v: 1, t: "hostBack" })), { v: 1, t: "hostBack" });
  assert.deepEqual(parseClientMsg(JSON.stringify({ v: 1, t: "guestAway" })), { v: 1, t: "guestAway" });
  assert.deepEqual(parseClientMsg(JSON.stringify({ v: 1, t: "guestBack" })), { v: 1, t: "guestBack" });
  assert.equal(parseHostMsg(JSON.stringify({ v: 1, t: "guestAway" })), null, "a guest word is not a host word");
  assert.equal(parseClientMsg(JSON.stringify({ v: 1, t: "hostAway" })), null, "a host word is not a guest word");
  assert.equal(parseClientMsg(JSON.stringify({ v: 2, t: "guestAway" })), null, "the version is checked");
});

await check("host snapshot: an old 4-seat save is dropped silently; a 6-seat save loads", () => {
  const bag = new Map<string, string>();
  const g = globalThis as unknown as { sessionStorage?: unknown };
  const prev = g.sessionStorage;
  g.sessionStorage = {
    getItem: (k: string) => bag.get(k) ?? null,
    setItem: (k: string, v: string) => void bag.set(k, v),
    removeItem: (k: string) => void bag.delete(k),
  };
  try {
    const seat = (i: number) => ({ kind: i === 0 ? "human" : "open", name: `Ghế ${i + 1}`, race: i % 5, ready: i === 0, token: null });
    const old = { v: 1, code: "K7QX2", hostName: "Chủ", difficulty: 1, seats: [0, 1, 2, 3].map(seat), started: false, gameSeats: [], rev: 0, game: null };
    saveHostSnapshot(old as unknown as HostSnapshot);
    assert.equal(loadHostSnapshot(), undefined, "old 4-seat snapshot is ignored");
    const six = { ...old, seats: [0, 1, 2, 3, 4, 5].map(seat) };
    saveHostSnapshot(six as unknown as HostSnapshot);
    assert.equal(loadHostSnapshot()?.seats.length, 6);
  } finally {
    g.sessionStorage = prev;
  }
});

// ------------------------------------------------------------------ loopback: host and guest away flow

/** Timing for the loopback checks: the host sends no pings (pingMs large), silence and the windows are short. */
function timing(over: Partial<NetTiming>): Partial<NetTiming> {
  return {
    graceMs: 300,
    aiDelayMs: 1,
    fxWaitMs: 1,
    pingMs: 60_000,
    livenessMs: 60_000,
    joinTimeoutMs: 3_000,
    hostSilentMs: 200,
    hostAwayNoticeMs: 400,
    hostBackMs: 4_000,
    guestAwayMaxMs: 4_000,
    ...over,
  };
}

const quietSink: GameSink = {
  setMode: () => {},
  start: () => {},
  apply: () => {},
  fxBusy: () => false,
  setDispatch: () => {},
  reset: () => {},
};

async function pair(t: Partial<NetTiming>) {
  const net = new LoopbackNetwork();
  const hostView: Partial<LobbyView> = {};
  const guestView: Partial<LobbyView> = {};
  const host = await NetHost.open({
    view: (p) => Object.assign(hostView, p),
    sink: quietSink,
    transport: createLoopbackTransport(net),
    name: "Chủ",
    timing: t,
    code: "K7QX2",
  });
  const client = await NetClient.open({
    view: (p) => Object.assign(guestView, p),
    sink: quietSink,
    transport: createLoopbackTransport(net),
    code: "K7QX2",
    name: "Bạn",
    timing: t,
  });
  return { host, client, hostView, guestView };
}

await check("loopback: host away shows the calm notice, back clears it; the room stays open", async () => {
  const { host, client, guestView } = await pair(timing({}));
  host.onAway();
  await waitFor(() => guestView.link?.phase === "away", 2_500, "guest sees the host away");
  assert.ok((guestView.link?.until ?? 0) > Date.now(), "the notice has a countdown");
  await waitFor(() => guestView.link?.phase === "lost", 3_000, "the notice ends and the room is kept");
  assert.equal(client.active, true, "not closed during the notice or after it");
  host.onResume();
  await waitFor(() => guestView.link?.phase === "back", 1_500, "guest sees the host back");
  assert.equal(client.active, true);
  await host.close();
  await client.leave();
});

await check("loopback: a silent host (no words at all) goes away, is kept, and closes only after hostBackMs", async () => {
  const { host, client, guestView } = await pair(timing({ hostBackMs: 2_500 }));
  // the host sends nothing (pingMs is large, and no event is raised): a frozen host
  await waitFor(() => guestView.link?.phase === "away", 3_000, "silence -> away");
  await waitFor(() => guestView.link?.phase === "lost", 3_000, "notice over -> lost");
  assert.equal(client.active, true, "still in the room while lost");
  await waitFor(() => !client.active, 5_000, "the room closes after hostBackMs");
  assert.equal(guestView.error, NET_TEXT.hostSilent, "closed with the silence text");
  await host.close();
});

await check("loopback: a host that comes back during 'lost' (its first word) returns the guest to the room", async () => {
  const { host, client, guestView } = await pair(timing({ hostBackMs: 6_000 }));
  await waitFor(() => guestView.link?.phase === "lost", 4_000, "silence until lost");
  host.onResume(); // pings and hostBack go out
  await waitFor(() => guestView.link?.phase === "back", 2_000, "back");
  assert.equal(client.active, true);
  await host.close();
  await client.leave();
});

await check("loopback: a host that says it is closing gets the short window only, then the room closes", async () => {
  const { host, client, guestView } = await pair(timing({ hostBackMs: 60_000, hostUnloadMaxMs: 600 }));
  const t0 = Date.now();
  host.onAway(true);
  await waitFor(() => !client.active, 4_000, "closed after the short window");
  assert.ok(Date.now() - t0 < 3_000, "closed well before the long window (hostBackMs 60 s)");
  assert.equal(guestView.error, NET_TEXT.hostSilent);
  await host.close();
});

await check("loopback: a guest that said guestAway is listed as away on the host, and back clears it", async () => {
  const { host, client, hostView } = await pair(timing({}));
  client.onAway();
  await waitFor(() => (hostView.awaySeats ?? []).length === 1, 1_500, "host lists the away guest");
  assert.deepEqual(hostView.awaySeats, [{ seat: 1, phase: "away" }]);
  client.onResume();
  await waitFor(() => (hostView.awaySeats ?? []).length === 0, 1_500, "back clears it");
  assert.equal(host.active, true);
  await host.close();
  await client.leave();
});

await check("loopback: 6-seat room fills 6 seats, refuses the 7th, frees the 6th on leave, and starts 6 players", async () => {
  const net = new LoopbackNetwork();
  const code = "M6Q7X";
  const t = timing({ aiDelayMs: 60_000 });
  let game: GameState | null = null;
  const sink: GameSink = {
    setMode: () => {},
    start: (g) => {
      game = g;
    },
    apply: (g) => {
      game = g;
    },
    fxBusy: () => false,
    setDispatch: () => {},
    reset: () => {
      game = null;
    },
  };
  const hostView: Partial<LobbyView> = {};
  const host = await NetHost.open({
    view: (p) => {
      Object.assign(hostView, p);
    },
    sink,
    transport: createLoopbackTransport(net),
    name: "Chủ",
    timing: t,
    code,
  });
  assert.equal(hostView.seats?.length, 6, "host publishes 6 seats");
  const guestViews: Partial<LobbyView>[] = [];
  const guestGames: Array<() => GameState | null> = [];
  const active: NetClient[] = [];
  for (let i = 1; i <= 5; i++) {
    const view: Partial<LobbyView> = {};
    let g: GameState | null = null;
    const c = await NetClient.open({
      view: (p) => {
        Object.assign(view, p);
      },
      sink: {
        setMode: () => {},
        start: (s) => {
          g = s;
        },
        apply: (s) => {
          g = s;
        },
        fxBusy: () => false,
        setDispatch: () => {},
        reset: () => {
          g = null;
        },
      },
      transport: createLoopbackTransport(net),
      code,
      name: `Bạn ${i}`,
      timing: t,
    });
    guestViews.push(view);
    guestGames.push(() => g);
    active.push(c);
  }
  assert.equal(guestViews[4].mySeat, 5, "sixth player sits in seat index 5");
  const filledRaces = (hostView.seats ?? []).map((s) => s.race);
  assert.deepEqual([...new Set(filledRaces)].sort(), [0, 1, 2, 3, 4], "6 filled seats use all 5 races with one duplicate");
  assert.equal(host.setOwn({ race: 1 }), null, "duplicate race is allowed once all 5 races are taken");
  assert.equal(host.setOwn({ race: 0 }), null);

  let fullErr = "";
  await NetClient.open({
    view: () => {},
    sink: {
      setMode: () => {},
      start: () => {},
      apply: () => {},
      fxBusy: () => false,
      setDispatch: () => {},
      reset: () => {},
    },
    transport: createLoopbackTransport(net),
    code,
    name: "Thứ bảy",
    timing: t,
  }).catch((e: Error) => {
    fullErr = e.message;
  });
  assert.equal(fullErr, NET_TEXT.full, "a 7th player is refused");

  // seat 6 (index 5) leaves in the lobby, a newcomer takes it back
  await active[4].leave();
  await waitFor(() => hostView.seats?.[5]?.kind === "open", 1_000, "seat 6 freed on leave");
  const newView: Partial<LobbyView> = {};
  let newGame: GameState | null = null;
  const newcomer = await NetClient.open({
    view: (p) => {
      Object.assign(newView, p);
    },
    sink: {
      setMode: () => {},
      start: (s) => {
        newGame = s;
      },
      apply: (s) => {
        newGame = s;
      },
      fxBusy: () => false,
      setDispatch: () => {},
      reset: () => {
        newGame = null;
      },
    },
    transport: createLoopbackTransport(net),
    code,
    name: "Mới",
    timing: t,
  });
  assert.equal(newView.mySeat, 5, "newcomer takes seat 6 (index 5)");
  const clients = [...active.slice(0, 4), newcomer];
  const games = [...guestGames.slice(0, 4), () => newGame];
  assert.equal(host.setRules({ ...DEFAULT_RULES, teams: true }), null, "6-player room accepts the teams rule");
  for (const c of clients) c.setSeat({ ready: true });
  await waitFor(() => (hostView.seats ?? []).every((s) => s.kind !== "human" || s.ready), 1_000, "all 6 humans ready");
  assert.equal(host.start(), null, "start with 6 players");
  await waitFor(() => game !== null && games.every((f) => f() !== null), 1_000, "start state on every tab");
  assert.equal(game!.players.length, 6, "engine created 6 players");
  assert.deepEqual(game!.teams, [0, 1, 1, 0, 0, 1], "6-player teams are 3 đấu 3");
  assert.equal(game!.rules?.teams, true);
  assert.deepEqual(
    game!.players.map((p) => p.id),
    [0, 1, 2, 3, 4, 5],
  );
  assert.ok(game!.players.every((p) => !p.isAI), "all 6 seats are human");

  const before = games.map((f) => JSON.stringify(f()!));
  const action = safeAiStep(game!);
  assert.ok(action, "host has a safe action");
  host.submit(action!);
  await waitFor(() => games.every((f, i) => JSON.stringify(f()!) !== before[i]), 1_500, "state sync after the host action");

  await host.close();
  await Promise.all(clients.map((c) => c.leave().catch(() => {})));
});

// ------------------------------------------------------------------ report

console.log(`\n${passed}/${passed + failed.length} checks passed`);
process.exit(failed.length > 0 ? 1 : 0);
