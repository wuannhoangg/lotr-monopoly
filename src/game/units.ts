// Unit roster, class counters and squad helpers for the war system (see DESIGN-MECHANICS.md sections 1-2).
// Pure TS. Squads are immutable value lists: every helper returns NEW arrays and never mutates its input.
import type { Squad, Stance, Tactic, UnitClass } from "./types";
import type { ZoneId } from "./board";

export interface UnitDef {
  id: string;
  name: string; // Vietnamese
  cls: UnitClass;
  power: number;
  hp: number;
  cost: number;
  zones: ZoneId[];
  icon: string;
  elite?: boolean;
}

export const CLASS_LABEL: Record<UnitClass, string> = {
  inf: "Bộ binh",
  spear: "Giáo",
  archer: "Cung thủ",
  cav: "Kỵ binh",
  siege: "Công thành",
};

export const STANCE_LABEL: Record<Stance, string> = {
  shieldwall: "Tường khiên",
  counter: "Phản công",
  skirmish: "Tản binh",
};

export const TACTIC_LABEL: Record<Tactic, string> = {
  charge: "Xung phong",
  flank: "Bao vây",
  barrage: "Pháo kích",
};

/** Roster. cost ~= 5 x power; elite = 1.5 x base power; heavy = 1.3 x base power. */
export const UNITS: Record<string, UnitDef> = {
  hobbit_archer: { id: "hobbit_archer", name: "Hobbit cầm ná", cls: "archer", power: 6, hp: 6, cost: 30, zones: ["shire"], icon: "🏹" },
  shire_militia: { id: "shire_militia", name: "Dân quân Shire", cls: "inf", power: 5, hp: 5, cost: 25, zones: ["shire"], icon: "🛡️" },
  ranger: { id: "ranger", name: "Kiểm lâm", cls: "archer", power: 6, hp: 6, cost: 30, zones: ["eriador"], icon: "🌲" },
  bree_guard: { id: "bree_guard", name: "Lính canh Bree", cls: "spear", power: 5, hp: 5, cost: 25, zones: ["eriador"], icon: "🔱" },
  elf_archer: { id: "elf_archer", name: "Cung thủ Elf", cls: "archer", power: 9, hp: 9, cost: 45, zones: ["elven"], icon: "🏹", elite: true },
  elf_swordsman: { id: "elf_swordsman", name: "Kiếm sĩ Elf", cls: "inf", power: 7.5, hp: 8, cost: 38, zones: ["elven"], icon: "⚔️", elite: true },
  dwarf_axe: { id: "dwarf_axe", name: "Rìu thủ Người Lùn", cls: "inf", power: 6.5, hp: 7, cost: 33, zones: ["dwarven"], icon: "🪓" },
  dwarf_catapult: { id: "dwarf_catapult", name: "Máy bắn đá", cls: "siege", power: 10, hp: 10, cost: 50, zones: ["dwarven"], icon: "🪨" },
  rohan_rider: { id: "rohan_rider", name: "Kỵ sĩ Rohirrim", cls: "cav", power: 8, hp: 8, cost: 40, zones: ["rohan"], icon: "🐎" },
  rohan_spear: { id: "rohan_spear", name: "Giáo binh Rohan", cls: "spear", power: 5, hp: 5, cost: 25, zones: ["rohan"], icon: "🔱" },
  gondor_pike: { id: "gondor_pike", name: "Lính tháp Gondor", cls: "spear", power: 5, hp: 5, cost: 25, zones: ["gondor"], icon: "🔱" },
  gondor_archer: { id: "gondor_archer", name: "Cung thủ Gondor", cls: "archer", power: 6, hp: 6, cost: 30, zones: ["gondor"], icon: "🏹" },
  gondor_knight: { id: "gondor_knight", name: "Hiệp sĩ Gondor", cls: "cav", power: 8, hp: 8, cost: 40, zones: ["gondor"], icon: "🐴" },
  orc_warrior: { id: "orc_warrior", name: "Orc chiến binh", cls: "inf", power: 5, hp: 5, cost: 25, zones: ["mordor"], icon: "👺" },
  warg_rider: { id: "warg_rider", name: "Kỵ sĩ Warg", cls: "cav", power: 8, hp: 8, cost: 40, zones: ["mordor"], icon: "🐺" },
  troll_siege: { id: "troll_siege", name: "Troll công thành", cls: "siege", power: 10, hp: 10, cost: 50, zones: ["mordor"], icon: "👹" },
  royal_guard: { id: "royal_guard", name: "Cận vệ vương", cls: "inf", power: 7.5, hp: 8, cost: 38, zones: ["citadel"], icon: "🛡️", elite: true },
  mumak: { id: "mumak", name: "Voi Mûmak", cls: "siege", power: 15, hp: 15, cost: 75, zones: ["citadel"], icon: "🐘", elite: true },
};

/**
 * CLASS_MULT[att][def] = damage multiplier of an attacking unit class against a defending class.
 * Unlisted pairs are 1. Siege units deal 0.6 to every class (they win only through fortress-busting).
 */
export const CLASS_MULT: Record<UnitClass, Record<UnitClass, number>> = {
  inf: { inf: 1, spear: 0.75, archer: 1.5, cav: 1, siege: 1.5 },
  spear: { inf: 1, spear: 1, archer: 0.75, cav: 1.75, siege: 1 },
  archer: { inf: 1, spear: 1.5, archer: 1, cav: 0.75, siege: 1 },
  cav: { inf: 1, spear: 0.5, archer: 1.75, cav: 1, siege: 1.5 },
  siege: { inf: 0.6, spear: 0.6, archer: 0.6, cav: 0.6, siege: 0.6 },
};

/**
 * TACTIC_VS_STANCE[tactic][stance] = multiplier applied to the ATTACKER's power.
 * shieldwall: beats charge (0.8), loses to barrage (1.25). counter: beats flank, loses to charge.
 * skirmish: beats barrage, loses to flank. (Spread 0.8 / 1.0 / 1.25, softened from 0.75 / 1.3.)
 */
export const TACTIC_VS_STANCE: Record<Tactic, Record<Stance, number>> = {
  charge: { shieldwall: 0.8, counter: 1.25, skirmish: 1 },
  flank: { shieldwall: 1, counter: 0.8, skirmish: 1.25 },
  barrage: { shieldwall: 1.25, counter: 1, skirmish: 0.8 },
};

/** Casualty order: front classes fall first, archers and siege last. */
export const LOSS_ORDER: UnitClass[] = ["inf", "spear", "cav", "archer", "siege"];

export function getUnit(id: string): UnitDef {
  const u = UNITS[id];
  if (!u) throw new Error(`Đơn vị không tồn tại: ${id}`);
  return u;
}

/** Units that a biome (ZoneId) can recruit. */
export function recruitableUnits(zone: ZoneId): UnitDef[] {
  return Object.values(UNITS).filter((u) => u.zones.includes(zone));
}

/** Total number of units in a squad list (ignores non-positive counts). */
export function squadsTotal(sq: Squad[]): number {
  let n = 0;
  for (const q of sq) if (q.count > 0) n += q.count;
  return n;
}

/** Raw power of a squad list: sum of count x unit.power (no class/hero/situational multipliers). */
export function squadsPower(sq: Squad[]): number {
  let p = 0;
  for (const q of sq) if (q.count > 0) p += q.count * getUnit(q.unit).power;
  return p;
}

/**
 * IMMUTABLE: returns a new list with `n` units of `unitId` added (merged into the existing squad of that unit id).
 * Squads with count 0 are dropped. Throws on unknown unit ids.
 */
export function mergeSquad(list: Squad[], unitId: string, n: number): Squad[] {
  getUnit(unitId);
  const out: Squad[] = [];
  let merged = false;
  for (const q of list) {
    if (q.count <= 0) continue;
    if (q.unit === unitId) {
      out.push({ unit: q.unit, count: q.count + n });
      merged = true;
    } else {
      out.push({ unit: q.unit, count: q.count });
    }
  }
  if (!merged && n > 0) out.push({ unit: unitId, count: n });
  return out;
}

function orderedCopies(list: Squad[], frontFirst: boolean): Squad[] {
  const rank = (cls: UnitClass) => LOSS_ORDER.indexOf(cls);
  const copies = list.filter((q) => q.count > 0).map((q) => ({ unit: q.unit, count: q.count }));
  // stable sort by class rank (front = low rank when frontFirst)
  const keyed = copies.map((q, i) => ({ q, i, r: rank(getUnit(q.unit).cls) }));
  keyed.sort((a, b) => (frontFirst ? a.r - b.r : b.r - a.r) || a.i - b.i);
  return keyed.map((k) => k.q);
}

/**
 * IMMUTABLE: removes `n` units (count-based). frontFirst = true removes inf/spear before cav/archer/siege,
 * false removes back ranks first. Returns the kept units and the removed units separately.
 */
export function takeUnits(list: Squad[], n: number, frontFirst: boolean): { left: Squad[]; taken: Squad[] } {
  const left = orderedCopies(list, frontFirst);
  const takenMap = new Map<string, number>();
  let remaining = Math.max(0, Math.floor(n));
  for (const q of left) {
    if (remaining <= 0) break;
    const k = Math.min(q.count, remaining);
    q.count -= k;
    remaining -= k;
    if (k > 0) takenMap.set(q.unit, (takenMap.get(q.unit) ?? 0) + k);
  }
  return {
    left: left.filter((q) => q.count > 0),
    taken: [...takenMap].map(([unit, count]) => ({ unit, count })),
  };
}

/** IMMUTABLE: remaining units after removing `n` units (see takeUnits). */
export function removeUnits(list: Squad[], n: number, frontFirst: boolean): Squad[] {
  return takeUnits(list, n, frontFirst).left;
}
