// Battle resolution (DESIGN-MECHANICS.md section 5). Pure and deterministic given the rng.
// Never mutates its input: every squad list in the result is a fresh array.
import {
  BATTLE_ROUNDS,
  FORT_DEFENSE_PER_LEVEL,
  LUCK_BASE,
  LUCK_PER_PIP,
  WAR_EXPECTED_LUCK,
  WAR_HOME_GROUND,
  WAR_LOSS_RATE,
  WAR_MAX_LOSS_SHARE,
  WAR_SIEGE_FORT_IGNORE,
} from "./balance";
import { d6 } from "./ctx";
import type { BattleResult, BattleRound, Rng, Squad, Stance, Tactic, UnitClass } from "./types";
import { CLASS_MULT, LOSS_ORDER, TACTIC_VS_STANCE, getUnit, squadsTotal } from "./units";

export interface BattleInput {
  tile: number;
  attacker: number; // player id
  defender: number; // player id
  attArmy: Squad[];
  defGarrison: Squad[];
  tactic: Tactic;
  stance: Stance;
  fortLevel: number; // tile houses 0-5
  attHeroLevel: number;
  defHeroLevel: number;
  /** Army power multipliers from buffs (courage / shadow), default 1. See buffs.ts buffMult(p, "army") */
  attMult?: number;
  defMult?: number;
  /** Per-round loss cap share for both sides (default WAR_MAX_LOSS_SHARE; the war world event raises it) */
  maxLossShare?: number;
  /** Share of the losses each side takes (shield = 0.7), default 1 */
  attLossMult?: number;
  defLossMult?: number;
}

/** Hero levels are gone (redesign): every hero multiplies by 1. Kept as a function so the formula stays in one place. */
function heroMult(_level: number): number {
  return 1;
}

/** Luck multiplier of one side's round: 2d6 sum (2..12) -> 0.74 .. 1.44 */
function luckOf(roll: number): number {
  return LUCK_BASE + LUCK_PER_PIP * roll;
}

function copySquads(list: Squad[]): Squad[] {
  return list.filter((q) => q.count > 0).map((q) => ({ unit: q.unit, count: q.count }));
}

/** Average CLASS_MULT of attacking class `cls` against the opposing squads, weighted by unit count. */
function mixMult(cls: UnitClass, opp: Squad[]): number {
  let sum = 0;
  let n = 0;
  for (const q of opp) {
    if (q.count <= 0) continue;
    sum += q.count * CLASS_MULT[cls][getUnit(q.unit).cls];
    n += q.count;
  }
  return n > 0 ? sum / n : 1;
}

interface RoundPowers {
  attPower: number;
  defPower: number;
  attRaw: number;
  defRaw: number;
}

/** Side powers for one round (luck already chosen). Used by both resolveBattle and estimateBattle. */
function sidePowers(input: BattleInput, att: Squad[], def: Squad[], attLuck: number, defLuck: number): RoundPowers {
  let attBase = 0;
  let attRaw = 0;
  let siegeRaw = 0;
  for (const q of att) {
    if (q.count <= 0) continue;
    const u = getUnit(q.unit);
    const raw = q.count * u.power;
    attRaw += raw;
    if (u.cls === "siege") siegeRaw += raw;
    attBase += raw * mixMult(u.cls, def);
  }
  let defBase = 0;
  let defRaw = 0;
  for (const q of def) {
    if (q.count <= 0) continue;
    const u = getUnit(q.unit);
    const raw = q.count * u.power;
    defRaw += raw;
    defBase += raw * mixMult(u.cls, att);
  }
  // siege units ignore part of the fortress bonus, in proportion to their share of the attack
  const siegeShare = attRaw > 0 ? siegeRaw / attRaw : 0;
  const fort = 1 + FORT_DEFENSE_PER_LEVEL * input.fortLevel * (1 - WAR_SIEGE_FORT_IGNORE * siegeShare);
  const attPower =
    attBase * heroMult(input.attHeroLevel) * TACTIC_VS_STANCE[input.tactic][input.stance] * attLuck * (input.attMult ?? 1);
  const defPower =
    defBase * heroMult(input.defHeroLevel) * WAR_HOME_GROUND * fort * defLuck * (input.defMult ?? 1);
  return { attPower, defPower, attRaw, defRaw };
}

/**
 * Removes units worth about `target` raw power, front classes first. Rounds to the nearest whole unit,
 * but always removes at least one unit when target > 0 and units remain.
 */
function takePower(list: Squad[], target: number, maxUnits: number): { left: Squad[]; lost: Squad[] } {
  const rank = (cls: UnitClass) => LOSS_ORDER.indexOf(cls);
  const ordered = copySquads(list)
    .map((q, i) => ({ q, i, r: rank(getUnit(q.unit).cls) }))
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map((k) => k.q);
  const lostMap = new Map<string, number>();
  let remaining = target;
  let taken = 0;
  outer: for (const q of ordered) {
    const p = getUnit(q.unit).power;
    while (q.count > 0 && remaining > 0) {
      if (taken >= maxUnits) break outer; // per-round cap on casualties
      if (taken > 0 && remaining < p / 2) break outer;
      q.count -= 1;
      remaining -= p;
      taken += 1;
      lostMap.set(q.unit, (lostMap.get(q.unit) ?? 0) + 1);
    }
    if (remaining <= 0) break;
  }
  return {
    left: ordered.filter((q) => q.count > 0),
    lost: [...lostMap].map(([unit, count]) => ({ unit, count })),
  };
}

function lossCap(list: Squad[], share: number): number {
  const n = squadsTotal(list);
  return n === 0 ? 0 : Math.max(1, Math.floor(n * share));
}

/**
 * Resolves a siege. Up to BATTLE_ROUNDS rounds; both sides roll 2d6 each round (luck multiplier).
 * The attacker captures only if the garrison is wiped out while the attacker still has units; otherwise the
 * defender holds after the last round (or earlier if the attacker is wiped out).
 */
export function resolveBattle(input: BattleInput, rng: Rng): BattleResult {
  let att = copySquads(input.attArmy);
  let def = copySquads(input.defGarrison);
  const rounds: BattleRound[] = [];

  for (let r = 0; r < BATTLE_ROUNDS; r++) {
    // each side rolls 2d6; BattleRound.roll stores the two sums
    const rollA = d6(rng) + d6(rng);
    const rollD = d6(rng) + d6(rng);
    const p = sidePowers(input, att, def, luckOf(rollA), luckOf(rollD));
    const total = p.attPower + p.defPower;
    const attShare = total > 0 ? p.attPower / total : 0;
    const defShare = total > 0 ? p.defPower / total : 0;
    // simultaneous casualties, computed from the pre-round state
    // a side never loses more than WAR_MAX_LOSS_SHARE of its current units in one round (min 1 if it has any)
    const share = input.maxLossShare ?? WAR_MAX_LOSS_SHARE;
    const aL = takePower(att, WAR_LOSS_RATE * defShare * p.attRaw * (input.attLossMult ?? 1), lossCap(att, share));
    const dL = takePower(def, WAR_LOSS_RATE * attShare * p.defRaw * (input.defLossMult ?? 1), lossCap(def, share));
    att = aL.left;
    def = dL.left;
    rounds.push({
      roll: [rollA, rollD],
      attPower: p.attPower,
      defPower: p.defPower,
      attLosses: aL.lost,
      defLosses: dL.lost,
    });
    if (squadsTotal(def) === 0 || squadsTotal(att) === 0) break;
  }

  const captured = squadsTotal(def) === 0 && squadsTotal(att) > 0;
  return {
    tile: input.tile,
    attacker: input.attacker,
    defender: input.defender,
    tactic: input.tactic,
    stance: input.stance,
    rounds,
    winner: captured ? "attacker" : "defender",
    attSurvivors: att,
    defSurvivors: def,
    captured,
  };
}

/**
 * Expected powers with the average d6 luck and no rng. ratio = attPower / defPower (0 if both are 0,
 * Infinity if only the defender is 0). Used by the AI and by the invasion preview.
 */
export function estimateBattle(input: BattleInput): { attPower: number; defPower: number; ratio: number } {
  const p = sidePowers(input, input.attArmy, input.defGarrison, WAR_EXPECTED_LUCK, WAR_EXPECTED_LUCK);
  const ratio = p.defPower > 0 ? p.attPower / p.defPower : p.attPower > 0 ? Infinity : 0;
  return { attPower: p.attPower, defPower: p.defPower, ratio };
}
