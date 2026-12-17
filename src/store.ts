// zustand store: connects engine (pure logic) with 3D/UI (presentation).
// Presentation-only state (mute, fxBusy, prefs, run stats, autosave) lives here too; game logic is untouched.
import { create } from "zustand";
import { applyAction, createGame } from "./game/engine";
import { nextAiAction } from "./game/ai";
import { WORLD_EVENT_META } from "./game/worldEvents";
import { tileAt } from "./game/board";
import { MAX_PLAYERS, MIN_PLAYERS } from "./game/limits";
import { fx } from "./fx/particles";
import { wfDebug } from "./fx/wfStage";
import { glowAt, ringWave, beamColumn, floatText } from "./fx/glow";
import type { Action, GameEvent, GameState, Phase, PlayerConfig } from "./game/types";
import type { GameRules } from "./game/rules";

/** Graphics quality levels (applied to the 3D world through src/ui/settings.ts) */
export type Quality = "low" | "med" | "high" | "auto";

/** User preferences (presentation only), persisted per browser */
export interface Prefs {
  /** Master volume 0..1 (applied to the fx sound bus when the fx module supports it) */
  volume: number;
  /** Ambient music pad on/off */
  music: boolean;
  quality: Quality;
}

/** Per-run statistics, tallied from the event stream. Saved together with the game. */
export interface RunStats {
  /** Battles fought per player id (both sides counted) */
  battlesFought: number[];
  /** Battles won per player id (attacker captured, or defender held) */
  battlesWon: number[];
  /** How the game ended: the Ring was destroyed, or everyone else went bankrupt */
  winType: "ring" | "last" | null;
  /** Highlight lines for the chronicle (Vietnamese), most recent last, capped */
  chronicle: string[];
}

interface Store {
  game: GameState | null;
  /** Theme/piece id per player (presentation only, not part of game/). */
  pieces: number[];
  stats: RunStats;
  /** Master sound mute (presentation only, persisted in localStorage). */
  muted: boolean;
  toggleMute: () => void;
  prefs: Prefs;
  setPrefs: (patch: Partial<Prefs>) => void;
  /** True while FxDirector is playing a cinematic; the AI pauses until it clears. */
  fxBusy: boolean;
  setFxBusy: (busy: boolean) => void;
  /** A saved, unfinished game exists in localStorage */
  hasSave: boolean;
  newGame: (configs: PlayerConfig[], pieces?: number[], rules?: GameRules) => void;
  /** Resume the autosaved game. Returns false if there is no valid save. */
  continueGame: () => boolean;
  /** Back to the start screen. The game stays autosaved, so it can be continued later. */
  leaveToMenu: () => void;
  dispatch: (a: Action) => void;
  /** "local": single-browser game (autosave, local AI). "host"/"client": networked game (see src/net). */
  mode: NetMode;
  setNetMode: (mode: NetMode) => void;
  /** Network bridge for dispatch(): the host submits its own seat's actions, a client sends them to the host. */
  netDispatch: ((a: Action) => void) | null;
  setNetDispatch: (fn: ((a: Action) => void) | null) => void;
  /** Network game: replace the state with one received from the host (no autosave, no AI). */
  netApply: (game: GameState) => void;
  /** Network game start: install the first state (host or client). No autosave; save-resume stays local-only. */
  netStart: (game: GameState, pieces: number[]) => void;
  /** Tile whose full 2D detail card is open (presentation only; any tile, owned or not). */
  inspectedTile: number | null;
  setInspectedTile: (tile: number | null) => void;
  /** Land encyclopedia ("Sổ Địa Danh") modal open (presentation only). */
  wikiOpen: boolean;
  setWikiOpen: (open: boolean) => void;
}

export type NetMode = "local" | "host" | "client";

// ------------------------------------------------------------------ storage helpers (every access is guarded)

const MUTE_KEY = "middle-earth-monopoly:muted";
const PREFS_KEY = "middle-earth-monopoly:prefs-v1";
/** Versioned autosave key: bump the version when GameState changes shape incompatibly.
 *  v2: hero level/XP and PP removed from the rules; v1 saves are dropped (see dropOldSaves). */
export const SAVE_KEY = "middle-earth-monopoly:save-v2";
const SAVE_VERSION = 2;
/** Keys of older, incompatible saves. They are removed once, so the start screen never offers them. */
const OLD_SAVE_KEYS = ["middle-earth-monopoly:save-v1"];

function readStored(key: string): string | null {
  try {
    return globalThis.localStorage?.getItem(key) ?? null;
  } catch {
    return null; // storage blocked (private mode, disabled site data)
  }
}

function writeStored(key: string, value: string): void {
  try {
    globalThis.localStorage?.setItem(key, value);
  } catch {
    // quota exceeded or blocked: the game keeps working, it just cannot be saved
  }
}

function removeStored(key: string): void {
  try {
    globalThis.localStorage?.removeItem(key);
  } catch {
    // nothing to do
  }
}

function dropOldSaves(): void {
  for (const k of OLD_SAVE_KEYS) removeStored(k);
}

function loadMuted(): boolean {
  return readStored(MUTE_KEY) === "1";
}

function saveMuted(muted: boolean): void {
  writeStored(MUTE_KEY, muted ? "1" : "0");
}

const DEFAULT_PREFS: Prefs = { volume: 0.8, music: true, quality: "auto" };

function loadPrefs(): Prefs {
  try {
    const raw = readStored(PREFS_KEY);
    if (!raw) return DEFAULT_PREFS;
    const p = JSON.parse(raw) as Partial<Prefs>;
    const volume = typeof p.volume === "number" && p.volume >= 0 && p.volume <= 1 ? p.volume : DEFAULT_PREFS.volume;
    const music = typeof p.music === "boolean" ? p.music : DEFAULT_PREFS.music;
    const quality: Quality =
      p.quality === "low" || p.quality === "med" || p.quality === "high" || p.quality === "auto" ? p.quality : DEFAULT_PREFS.quality;
    return { volume, music, quality };
  } catch {
    return DEFAULT_PREFS;
  }
}

function savePrefs(p: Prefs): void {
  writeStored(PREFS_KEY, JSON.stringify(p));
}

// ------------------------------------------------------------------ save file: shape validation

const PHASES: Phase[] = ["setup", "roll", "action", "gameover"];
const isNum = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const isObj = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);

function validPlayer(p: unknown): boolean {
  if (!isObj(p)) return false;
  return (
    isNum(p.id) &&
    typeof p.name === "string" &&
    typeof p.color === "string" &&
    typeof p.isAI === "boolean" &&
    typeof p.bankrupt === "boolean" &&
    typeof p.inJail === "boolean" &&
    isNum(p.cash) &&
    isNum(p.position) &&
    p.position >= 0 &&
    p.position < 40 &&
    isNum(p.race) &&
    isObj(p.hero) &&
    isNum(p.hero.level) &&
    isNum(p.hero.xp) &&
    isNum(p.pp) &&
    Array.isArray(p.army) &&
    Array.isArray(p.buffs) &&
    isNum(p.jailTurns) &&
    isNum(p.jailCards) &&
    isNum(p.skipTurns)
  );
}

function validTile(t: unknown): boolean {
  return (
    isObj(t) &&
    (t.owner === null || isNum(t.owner)) &&
    isNum(t.houses) &&
    typeof t.mortgaged === "boolean" &&
    Array.isArray(t.garrison) &&
    typeof t.stance === "string" &&
    isNum(t.protectedRounds) &&
    isNum(t.wardCooldown)
  );
}

/** Checks the fields the engine and the UI rely on. A save that fails is ignored, never half-loaded. */
function validGame(g: unknown): g is GameState {
  if (!isObj(g)) return false;
  const players = g.players;
  if (!Array.isArray(players) || players.length < MIN_PLAYERS || players.length > MAX_PLAYERS || !players.every(validPlayer)) return false;
  const tiles = g.tiles;
  if (!Array.isArray(tiles) || tiles.length !== 40 || !tiles.every(validTile)) return false;
  if (typeof g.phase !== "string" || !PHASES.includes(g.phase as Phase)) return false;
  if (!isNum(g.current) || g.current < 0 || g.current >= players.length) return false;
  if (!Array.isArray(g.events) || !isNum(g.eventSeq) || !Array.isArray(g.log) || !isNum(g.logSeq)) return false;
  if (!isNum(g.turnNumber) || !isNum(g.doublesCount) || !isNum(g.diceSum)) return false;
  if (!isObj(g.nazgul) || !isNum(g.nazgul.tile)) return false;
  if (!Array.isArray(g.chanceDeck) || !Array.isArray(g.communityDeck) || !Array.isArray(g.rejectedTrades)) return false;
  if (!isObj(g.director)) return false;
  return true;
}

function freshStats(playerCount: number): RunStats {
  return {
    battlesFought: Array.from({ length: playerCount }, () => 0),
    battlesWon: Array.from({ length: playerCount }, () => 0),
    winType: null,
    chronicle: [],
  };
}

const numOr0 = (x: unknown): number => (isNum(x) ? x : 0);

function validStats(s: unknown, playerCount: number): RunStats {
  if (!isObj(s) || !Array.isArray(s.battlesFought) || !Array.isArray(s.battlesWon) || !Array.isArray(s.chronicle)) {
    return freshStats(playerCount);
  }
  const winType = s.winType === "ring" || s.winType === "last" ? s.winType : null;
  const fought: unknown[] = s.battlesFought as unknown[];
  const won: unknown[] = s.battlesWon as unknown[];
  const chronicle: unknown[] = s.chronicle as unknown[];
  return {
    battlesFought: Array.from({ length: playerCount }, (_, i) => numOr0(fought[i])),
    battlesWon: Array.from({ length: playerCount }, (_, i) => numOr0(won[i])),
    winType,
    chronicle: chronicle.filter((x): x is string => typeof x === "string").slice(-CHRONICLE_MAX),
  };
}

interface SaveFile {
  v: number;
  savedAt: number;
  pieces: number[];
  stats: RunStats;
  game: GameState;
}

/** Parses and validates the autosave. Returns null for missing, corrupt, other-version or wrong-shape data. */
function readSave(): SaveFile | null {
  const raw = readStored(SAVE_KEY);
  if (!raw) return null;
  const f = parseSave(raw);
  // a save that cannot be used is removed, so the start screen stops offering it
  if (!f) removeStored(SAVE_KEY);
  return f;
}

function parseSave(raw: string): SaveFile | null {
  try {
    const data: unknown = JSON.parse(raw);
    if (!isObj(data) || data.v !== SAVE_VERSION || !validGame(data.game)) return null;
    const n = data.game.players.length;
    const pieces =
      Array.isArray(data.pieces) && data.pieces.length === n && data.pieces.every(isNum)
        ? (data.pieces as number[])
        : data.game.players.map((_, i) => i);
    return {
      v: SAVE_VERSION,
      savedAt: isNum(data.savedAt) ? data.savedAt : 0,
      pieces,
      stats: validStats(data.stats, n),
      game: data.game,
    };
  } catch {
    return null;
  }
}

function writeSave(game: GameState, pieces: number[], stats: RunStats): void {
  const file: SaveFile = { v: SAVE_VERSION, savedAt: Date.now(), pieces, stats, game };
  try {
    writeStored(SAVE_KEY, JSON.stringify(file));
  } catch {
    // JSON failure must never break play
  }
}

/** Summary of the saved game for the start screen ("Tiếp tục ván đang chơi"). */
export interface SaveSummary {
  round: number;
  players: { name: string; isAI: boolean }[];
  savedAt: number;
}

export function peekSave(): SaveSummary | null {
  const f = readSave();
  if (!f) return null;
  return {
    round: f.game.turnNumber,
    players: f.game.players.map((p) => ({ name: p.name, isAI: p.isAI })),
    savedAt: f.savedAt,
  };
}

// ------------------------------------------------------------------ run statistics (from the event stream)

const CHRONICLE_MAX = 40;
/** Giống redact.ts: câu dẫn thay cho sự kiện thế trận bị giấu. */
const HIDDEN_NARRATE_TEXT = "Một thế trận đang được giữ kín.";

/** Returns a new RunStats with the events of one action added. Never mutates `prev`. */
function tally(prev: RunStats, g: GameState): RunStats {
  const n = g.players.length;
  const fought = Array.from({ length: n }, (_, i) => prev.battlesFought[i] ?? 0);
  const won = Array.from({ length: n }, (_, i) => prev.battlesWon[i] ?? 0);
  const chron = [...prev.chronicle];
  let winType = prev.winType;
  const name = (id: number | null | undefined) => (id === null || id === undefined ? "Ngân hàng" : (g.players[id]?.name ?? "?"));
  const line = (text: string) => {
    const entry = `[V${g.turnNumber}] ${text}`;
    if (chron[chron.length - 1] !== entry) chron.push(entry); // bỏ dòng lặp liền nhau
  };

  for (const e of g.events as GameEvent[]) {
    switch (e.type) {
      case "battle": {
        const r = e.result;
        fought[r.attacker] = (fought[r.attacker] ?? 0) + 1;
        fought[r.defender] = (fought[r.defender] ?? 0) + 1;
        const winner = r.captured ? r.attacker : r.defender;
        won[winner] = (won[winner] ?? 0) + 1;
        line(
          r.captured
            ? `${name(r.attacker)} chiếm ${tileAt(r.tile).name} từ ${name(r.defender)} sau trận đánh`
            : `${name(r.defender)} giữ vững ${tileAt(r.tile).name} trước ${name(r.attacker)}`,
        );
        break;
      }
      case "capture":
        line(`${name(e.player)} chiếm ${tileAt(e.tile).name}`);
        break;
      case "bankrupt":
        line(`${name(e.player)} phá sản`);
        break;
      case "ring":
        if (e.reason === "found") line(`${name(e.holder)} tìm thấy Chiếc Nhẫn`);
        else if (e.reason === "stolen") line(`${name(e.holder)} cướp Chiếc Nhẫn`);
        else if (e.reason === "lost") line("Chiếc Nhẫn bị thất lạc");
        break;
      case "ringDuel":
        line(`${name(e.winner)} thắng quyết đấu vì Chiếc Nhẫn`);
        break;
      case "ringDestroyed":
        line(`${name(e.player)} hủy Chiếc Nhẫn trên núi Lửa Orodruin`);
        winType = "ring";
        break;
      case "nazgul":
        if (e.attacked !== null) line(`Nazgûl tấn công ${name(e.attacked)}`);
        break;
      case "worldEvent":
        if (e.started) line(`${WORLD_EVENT_META[e.id].label} bắt đầu`);
        break;
      case "narrate":
        // Lời dẫn thế trận bị che trong ván online chỉ để giữ nhịp sự kiện, không phải tin tức cho người xem
        if (e.text === HIDDEN_NARRATE_TEXT) break;
        line(e.text);
        break;
      case "win":
        line(`${name(e.player)} giành chiến thắng`);
        if (winType === null) winType = "last";
        break;
      default:
        break;
    }
  }
  return {
    battlesFought: fought,
    battlesWon: won,
    winType,
    chronicle: chron.slice(-CHRONICLE_MAX),
  };
}

// ------------------------------------------------------------------ AI driver

let aiTimer: ReturnType<typeof setTimeout> | null = null;
const AI_DELAY = 700;
const FX_WAIT = 250;

/** If it is the AI's turn (or it must answer an auction/trade), advance it one step after a delay. */
function scheduleAI(get: () => Store, commit: (next: GameState) => void) {
  if (aiTimer) clearTimeout(aiTimer);
  const step = () => {
    aiTimer = null;
    const s = get();
    const g = s.game;
    if (!g || g.phase === "gameover") return;
    // let the current cinematic finish first; FxDirector always clears fxBusy when its queue drains
    if (s.fxBusy) {
      aiTimer = setTimeout(step, FX_WAIT);
      return;
    }
    const action = nextAiAction(g);
    if (action) {
      commit(applyAction(g, action, Math.random));
      aiTimer = setTimeout(step, AI_DELAY);
    }
  };
  aiTimer = setTimeout(step, AI_DELAY);
}

function cancelAI() {
  if (aiTimer) clearTimeout(aiTimer);
  aiTimer = null;
}

export const useStore = create<Store>((set, get) => {
  /** Every state change goes through here: store, tally run stats, autosave (or clear the save when the game ends). */
  const commit = (next: GameState) => {
    const s = get();
    const stats = tally(s.stats, next);
    if (s.mode !== "local") {
      // network game: never autosave (a left room is lost by design)
      set({ game: next, stats });
      return;
    }
    if (next.phase === "gameover") {
      removeStored(SAVE_KEY);
      set({ game: next, stats, hasSave: false });
    } else {
      writeSave(next, s.pieces, stats);
      set({ game: next, stats, hasSave: true });
    }
  };

  return {
    game: null,
    pieces: [],
    stats: freshStats(0),
    muted: loadMuted(),
    toggleMute: () =>
      set((s) => {
        const muted = !s.muted;
        saveMuted(muted);
        return { muted };
      }),
    prefs: loadPrefs(),
    setPrefs: (patch) =>
      set((s) => {
        const prefs = { ...s.prefs, ...patch };
        savePrefs(prefs);
        return { prefs };
      }),
    fxBusy: false,
    setFxBusy: (busy) => {
      if (get().fxBusy !== busy) set({ fxBusy: busy });
    },
    hasSave: (dropOldSaves(), readSave() !== null),
    mode: "local",
    setNetMode: (mode) => set({ mode }),
    netDispatch: null,
    setNetDispatch: (fn) => set({ netDispatch: fn }),
    netApply: (game) => {
      const s = get();
      // host and client both keep run statistics; the events of the state are tallied once, here
      set({ game, stats: s.mode !== "local" ? tally(s.stats, game) : s.stats });
    },
    inspectedTile: null,
    setInspectedTile: (tile) => set({ inspectedTile: tile }),
    wikiOpen: false,
    setWikiOpen: (open) => set({ wikiOpen: open }),
    netStart: (game, pieces) => {
      cancelAI();
      set({ game, pieces, stats: freshStats(game.players.length), inspectedTile: null, wikiOpen: false });
    },
    newGame: (configs, pieces, rules) => {
      if (get().mode !== "local") return; // network games start from the lobby, never from the local start screen
      cancelAI();
      const game = createGame(
        configs.map((c, i) => ({ ...c, race: pieces?.[i] ?? c.race ?? i })),
        Math.random,
        rules,
      );
      game.startedAt = Date.now();
      const ids = configs.map((_, i) => pieces?.[i] ?? i);
      const stats = freshStats(configs.length);
      set({ pieces: ids, stats, game, inspectedTile: null, wikiOpen: false });
      writeSave(game, ids, stats);
      set({ hasSave: true });
      scheduleAI(get, commit);
    },
    continueGame: () => {
      if (get().mode !== "local") return false;
      const f = readSave();
      if (!f) {
        set({ hasSave: false });
        return false;
      }
      cancelAI();
      set({ game: f.game, pieces: f.pieces, stats: f.stats, hasSave: true });
      scheduleAI(get, commit);
      return true;
    },
    leaveToMenu: () => {
      cancelAI();
      set({ game: null, inspectedTile: null, wikiOpen: false });
    },
    dispatch: (action) => {
      const s = get();
      if (!s.game) return;
      if (s.mode !== "local") {
        // network: the host applies it (seat check, host RNG); a client sends it to the host
        s.netDispatch?.(action);
        return;
      }
      commit(applyAction(s.game, action, Math.random));
      scheduleAI(get, commit);
    },
  };
});

// DEV-only debug hook for Playwright: window.__mm.fx(events, patch?) injects a fake event batch
// (optionally merging a state patch first) so every cinematic can be triggered and screenshotted.
if (import.meta.env.DEV) {
  (globalThis as unknown as { __mm: unknown }).__mm = {
    store: useStore,
    particles: fx,
    wf: wfDebug,
    glow: { glowAt, ringWave, beamColumn, floatText },
    fx: (events: GameEvent[], patch?: Partial<GameState>) => {
      const g = useStore.getState().game;
      if (!g) return;
      useStore.setState({ game: { ...g, ...(patch ?? {}), events, eventSeq: g.eventSeq + 1 } });
    },
  };
}
