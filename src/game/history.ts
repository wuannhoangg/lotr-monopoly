// Lịch sử ván chơi. File này chỉ chứa logic thuần của game, không phụ thuộc React/Three.
import { teamName } from "./teams";
import { netWorth } from "./engine";
import type { GameState, Player } from "./types";

export type GameMode = "solo" | "online";

export interface PlayerRecord {
  name: string;
  race: number;
  isAI: boolean;
  netWorth: number;
  rank: number;
  bankrupt: boolean;
  isMe: boolean;
}

export interface GameRecord {
  id: string;
  endedAt: number;
  durationTurns: number;
  players: PlayerRecord[];
  winnerName: string;
  winReason: string;
  iWon: boolean;
  mode: GameMode;
  rulesPreset: string;
}

export interface HistorySummary {
  totalGames: number;
  wins: number;
  winRate: number;
  currentStreak: number;
  bestNetWorth: number;
}

const HISTORY_KEY = "tdtp.history.v1";
const MAX_RECORDS = 50;

function storage(): Storage | null {
  try {
    return typeof globalThis.localStorage === "undefined" ? null : globalThis.localStorage;
  } catch {
    // Access to localStorage can throw in private browsing or a blocked iframe.
    return null;
  }
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function asPlayerRecord(value: unknown): PlayerRecord | null {
  if (typeof value !== "object" || value === null) return null;
  const p = value as Record<string, unknown>;
  if (
    typeof p.name !== "string" ||
    !isFiniteNumber(p.race) ||
    typeof p.isAI !== "boolean" ||
    !isFiniteNumber(p.netWorth) ||
    !isFiniteNumber(p.rank) ||
    typeof p.bankrupt !== "boolean" ||
    typeof p.isMe !== "boolean"
  ) {
    return null;
  }
  return {
    name: p.name,
    race: p.race,
    isAI: p.isAI,
    netWorth: p.netWorth,
    rank: p.rank,
    bankrupt: p.bankrupt,
    isMe: p.isMe,
  };
}

function asGameRecord(value: unknown): GameRecord | null {
  if (typeof value !== "object" || value === null) return null;
  const r = value as Record<string, unknown>;
  if (
    typeof r.id !== "string" ||
    r.id.length === 0 ||
    !isFiniteNumber(r.endedAt) ||
    !isFiniteNumber(r.durationTurns) ||
    !Array.isArray(r.players) ||
    typeof r.winnerName !== "string" ||
    typeof r.winReason !== "string" ||
    typeof r.iWon !== "boolean" ||
    (r.mode !== "solo" && r.mode !== "online") ||
    typeof r.rulesPreset !== "string"
  ) {
    return null;
  }

  const players = r.players.map(asPlayerRecord);
  if (players.length === 0 || players.some((player): player is null => player === null)) return null;
  return {
    id: r.id,
    endedAt: r.endedAt,
    durationTurns: r.durationTurns,
    players: players as PlayerRecord[],
    winnerName: r.winnerName,
    winReason: r.winReason,
    iWon: r.iWon,
    mode: r.mode,
    rulesPreset: r.rulesPreset,
  };
}

function normalize(records: unknown[]): GameRecord[] {
  const byId = new Map<string, GameRecord>();
  for (const value of records) {
    const record = asGameRecord(value);
    if (!record) continue;
    const previous = byId.get(record.id);
    if (!previous || record.endedAt >= previous.endedAt) byId.set(record.id, record);
  }
  return [...byId.values()].sort((a, b) => b.endedAt - a.endedAt).slice(0, MAX_RECORDS);
}

export function loadHistory(): GameRecord[] {
  const store = storage();
  if (!store) return [];
  try {
    const raw = store.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? normalize(parsed) : [];
  } catch {
    return [];
  }
}

function saveHistory(records: GameRecord[]): void {
  const store = storage();
  if (!store) return;
  try {
    store.setItem(HISTORY_KEY, JSON.stringify(normalize(records)));
  } catch {
    // Quota errors and privacy-mode storage errors must not break the game.
  }
}

export function addRecord(record: GameRecord): void {
  if (!asGameRecord(record)) return;
  saveHistory([...loadHistory(), record]);
}

export function clearHistory(): void {
  const store = storage();
  if (!store) return;
  try {
    store.removeItem(HISTORY_KEY);
  } catch {
    // Best effort only.
  }
}

function stableId(state: GameState, winnerName: string, endedAt: number): string {
  const minute = Math.floor(endedAt / 60_000);
  return `game-${state.turnNumber}-${state.winner ?? "none"}-${encodeURIComponent(winnerName)}-${minute}`;
}

export function buildRecord(
  state: GameState,
  meta: { myPlayerId: number | null; mode: GameMode },
): GameRecord {
  const winner = state.winner === null ? null : state.players[state.winner];
  const teamWin = state.winnerTeam !== undefined && state.teams !== undefined;
  const winnerName = teamWin
    ? `${teamName(state.winnerTeam as number)}: ${state.players.filter((p) => state.teams?.[p.id] === state.winnerTeam).map((p) => p.name).join(" & ")}`
    : (winner?.name ?? "Không rõ");
  const endedAt = Date.now();
  const players = state.players
    .map((player: Player): PlayerRecord & { isWinner: boolean } => ({
      isWinner: teamWin ? state.teams?.[player.id] === state.winnerTeam : player.id === state.winner,
      name: player.name,
      race: player.race,
      isAI: player.isAI,
      netWorth: netWorth(state, player),
      rank: 0,
      bankrupt: player.bankrupt,
      isMe: player.id === meta.myPlayerId,
    }))
    .sort(
      (a, b) =>
        Number(b.isWinner && !b.bankrupt) - Number(a.isWinner && !a.bankrupt) ||
        b.netWorth - a.netWorth ||
        a.name.localeCompare(b.name, "vi"),
    );

  const ranked: PlayerRecord[] = players.map(({ isWinner: _isWinner, ...rest }, index) => ({ ...rest, rank: index + 1 }));

  return {
    id: stableId(state, winnerName, endedAt),
    endedAt,
    durationTurns: state.turnNumber,
    players: ranked,
    winnerName,
    winReason: state.winReason ?? "bankrupt",
    iWon:
      meta.myPlayerId !== null &&
      (teamWin ? state.teams?.[meta.myPlayerId] === state.winnerTeam : state.winner !== null && state.winner === meta.myPlayerId),
    mode: meta.mode,
    rulesPreset: state.rules?.preset ?? "standard",
  };
}

export function summarize(list: GameRecord[]): HistorySummary {
  const wins = list.filter((record) => record.iWon).length;
  let currentStreak = 0;
  for (const record of list) {
    if (!record.iWon) break;
    currentStreak++;
  }
  const bestNetWorth = list.reduce(
    (best, record) => Math.max(best, ...record.players.map((player) => player.netWorth)),
    0,
  );
  return {
    totalGames: list.length,
    wins,
    winRate: list.length === 0 ? 0 : wins / list.length,
    currentStreak,
    bestNetWorth,
  };
}
