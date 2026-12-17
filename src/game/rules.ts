// Pure table-rule definitions. Must not import react/three.

export type RulePresetId = "standard" | "quick" | "custom";

export interface WinRules {
  fullSide: boolean;
  threeGroups: boolean;
  fourStations: boolean;
}

export interface GameRules {
  preset: RulePresetId;
  gameMinutes: number | null;
  turnSeconds: number | null;
  startCash: number;
  passGoSalary: number;
  win: WinRules;
  rentCap: number | null;
  buyWithHouses: boolean;
  teams: boolean;
}

export const RULE_PRESETS: Record<"standard" | "quick", GameRules> = {
  standard: {
    preset: "standard",
    gameMinutes: null,
    turnSeconds: null,
    startCash: 1500,
    passGoSalary: 200,
    win: { fullSide: false, threeGroups: false, fourStations: false },
    rentCap: null,
    buyWithHouses: false,
    teams: false,
  },
  quick: {
    preset: "quick",
    gameMinutes: 30,
    turnSeconds: 45,
    startCash: 1500,
    passGoSalary: 300,
    win: { fullSide: true, threeGroups: true, fourStations: true },
    rentCap: null,
    buyWithHouses: true,
    teams: false,
  },
};

export const DEFAULT_RULES: GameRules = RULE_PRESETS.standard;

const PRESETS: readonly RulePresetId[] = ["standard", "quick", "custom"];

function boundedNumber(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

function nullableBoundedNumber(
  value: unknown,
  fallback: number | null,
  min: number,
  max: number,
): number | null {
  if (value === null) return null;
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

function booleanOr(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

/** Normalize untrusted rules received from a host or local storage. */
export function normalizeRules(x: unknown): GameRules {
  const raw = x && typeof x === "object" ? (x as Record<string, unknown>) : {};
  const rawWin = raw.win && typeof raw.win === "object" ? (raw.win as Record<string, unknown>) : {};
  const preset = PRESETS.includes(raw.preset as RulePresetId) ? (raw.preset as RulePresetId) : "custom";
  return {
    preset,
    gameMinutes: nullableBoundedNumber(raw.gameMinutes, DEFAULT_RULES.gameMinutes, 5, 120),
    turnSeconds: nullableBoundedNumber(raw.turnSeconds, DEFAULT_RULES.turnSeconds, 15, 120),
    startCash: boundedNumber(raw.startCash, DEFAULT_RULES.startCash, 500, 10000),
    passGoSalary: boundedNumber(raw.passGoSalary, DEFAULT_RULES.passGoSalary, 0, 1000),
    win: {
      fullSide: booleanOr(rawWin.fullSide, DEFAULT_RULES.win.fullSide),
      threeGroups: booleanOr(rawWin.threeGroups, DEFAULT_RULES.win.threeGroups),
      fourStations: booleanOr(rawWin.fourStations, DEFAULT_RULES.win.fourStations),
    },
    rentCap: nullableBoundedNumber(raw.rentCap, DEFAULT_RULES.rentCap, 50, 5000),
    buyWithHouses: booleanOr(raw.buyWithHouses, DEFAULT_RULES.buyWithHouses),
    teams: booleanOr(raw.teams, DEFAULT_RULES.teams),
  };
}

export function rulesOf(s: { rules?: GameRules }): GameRules {
  return s.rules ?? DEFAULT_RULES;
}
