// Timed buffs / curses and the always-on race passives (DESIGN-MECHANICS-2.md WP-A, section 1 and 3).
// Pure TS. Functions that change state MUTATE the given GameState in place and emit GameEvents (buff, recruit).
import {
  BUFF_COURAGE_MULT,
  BUFF_CURSED_RENT_MULT,
  BUFF_FEAST_MULT,
  BUFF_HASTE_STEPS,
  BUFF_MAX_STACKS,
  BUFF_PLAGUE_PER_TURN,
  BUFF_SHADOW_MULT,
  DWARF_BUILD_MULT,
  HOBBIT_CORRUPTION_MULT,
  ORC_MILITIA_PER_ROUND,
  ORC_SUMMON_UNIT,
  SHIELD_LOSS_MULT,
} from "./balance";
import { emit, log } from "./ctx";
import { addToArmy, armyCapacity, armyTotal } from "./hero";
import type { Buff, BuffKind, GameState, Player } from "./types";

// ---------------------------------------------------------------- Tables (labels are Vietnamese, for the UI)

export const BUFF_META: Record<BuffKind, { label: string; desc: string; tag: "blessing" | "curse"; opposite?: BuffKind }> = {
  courage: {
    label: "Dũng khí",
    desc: "Đội quân mạnh hơn 25% mỗi cấp (tối đa 2 cấp). Triệt tiêu với Bóng Mordor.",
    tag: "blessing",
    opposite: "shadow",
  },
  shadow: {
    label: "Bóng Mordor",
    desc: "Đội quân yếu đi 25% và không thể niệm phép. Triệt tiêu với Dũng khí.",
    tag: "curse",
    opposite: "courage",
  },
  fog: {
    label: "Sương mù",
    desc: "Thế trận các ô của bạn không thể bị do thám; kẻ tấn công gặp thế trận ngẫu nhiên.",
    tag: "curse",
  },
  feast: {
    label: "Lễ hội",
    desc: "Thu nhập khi đi qua Bag End x1.5.",
    tag: "blessing",
  },
  plague: {
    label: "Bệnh dịch",
    desc: "Mỗi lượt của bạn nộp 20 vàng cho Ngân hàng (nhân theo cấp).",
    tag: "curse",
  },
  sanctuary: {
    label: "Che chở",
    desc: "Bạn không phải trả tiền thuê; các ô của bạn không thể bị vây hãm.",
    tag: "blessing",
  },
  haste: {
    label: "Chiến mã",
    desc: `Mỗi lần tung xúc xắc đi thêm ${BUFF_HASTE_STEPS} ô.`,
    tag: "blessing",
  },
  cursedGold: {
    label: "Vàng nguyền",
    desc: "Tiền thuê bạn nhận được giảm một nửa.",
    tag: "curse",
  },
  invisible: {
    label: "Tàng hình",
    desc: "Không thể bị nhắm phép hay đại chiêu (trừ Thị Kiến Palantír).",
    tag: "blessing",
  },
  shield: {
    label: "Lá chắn ma pháp",
    desc: `Tổn thất binh sĩ trong trận còn ${Math.round(SHIELD_LOSS_MULT * 100)}%.`,
    tag: "blessing",
  },
};

/** Race ids (same as the piece models): 0 Hobbit, 1 Elf, 2 Dwarf, 3 Wizard, 4 Orc */
export const RACE_ID = { HOBBIT: 0, ELF: 1, DWARF: 2, WIZARD: 3, ORC: 4 } as const;

/** Always-on race passives, shown in the UI */
export const RACE_PASSIVE: Record<number, { name: string; desc: string }> = {
  [RACE_ID.HOBBIT]: {
    name: "Lòng Dũng Cảm Của Hobbit",
    desc: "Nhẫn chỉ ăn mòn một nửa mỗi lượt; khởi đầu có 1 thẻ thoát ngục.",
  },
  [RACE_ID.ELF]: {
    name: "Mắt Tinh Tường",
    desc: "Do thám miễn phí mọi ô bị vây hãm.",
  },
  [RACE_ID.DWARF]: {
    name: "Thợ Rèn Erebor",
    desc: "Chi phí xây công trình giảm 20%.",
  },
  [RACE_ID.WIZARD]: {
    name: "Ánh Sáng Palantír",
    desc: "Phép thuật tốn ít vàng hơn 25% (đã tính vào giá).",
  },
  [RACE_ID.ORC]: {
    name: "Đội Quân Bất Tận",
    desc: "Mỗi vòng được triệu hồi miễn phí 1 Orc chiến binh vào đội quân (nếu còn chỗ).",
  },
};

// ---------------------------------------------------------------- Helpers

/**
 * Remove a buff kind from a player now (no effect when absent). Emits buff (added=false) when something was removed.
 * Used by Thị Kiến Palantír (dispels Tàng hình).
 */
export function dispelBuff(s: GameState, playerId: number, kind: BuffKind): boolean {
  const p = s.players[playerId];
  if (!p || !p.buffs.some((b) => b.kind === kind)) return false;
  removeBuffAt(s, p, kind);
  log(s, `${p.name}: hiệu ứng ${BUFF_META[kind].label} bị xóa.`);
  return true;
}

/** Remove every blessing (tag "blessing") of a player (Điện Giật). Returns how many were removed. */
export function dispelBlessings(s: GameState, playerId: number): number {
  const p = s.players[playerId];
  if (!p) return 0;
  let n = 0;
  for (const b of [...p.buffs]) {
    if (b.tag === "blessing" && dispelBuff(s, playerId, b.kind)) n += 1;
  }
  return n;
}

export function hasBuff(p: Player, kind: BuffKind): boolean {
  return p.buffs.some((b) => b.kind === kind && b.rounds > 0);
}

/** Owner turn starts left on a buff kind (0 if absent) */
export function buffRounds(p: Player, kind: BuffKind): number {
  return p.buffs.find((b) => b.kind === kind)?.rounds ?? 0;
}

/**
 * Grant a buff to a player.
 * - opposite kind present (courage <-> shadow): both cancel, the new buff is not added (buff added=false event).
 * - same kind present: duration becomes max(old, new), stacks +1 up to BUFF_MAX_STACKS (buff added=true event).
 * - otherwise a new buff is pushed with stacks 1.
 */
export function addBuff(s: GameState, playerId: number, kind: BuffKind, rounds: number, source: string): void {
  const p = s.players[playerId];
  if (!p || p.bankrupt || rounds <= 0) return;
  const opp = BUFF_META[kind].opposite;
  if (opp && hasBuff(p, opp)) {
    removeBuffAt(s, p, opp);
    log(s, `${p.name}: ${BUFF_META[kind].label} và ${BUFF_META[opp].label} triệt tiêu lẫn nhau.`);
    return;
  }
  const existing = p.buffs.find((b) => b.kind === kind);
  if (existing) {
    existing.rounds = Math.max(existing.rounds, rounds);
    existing.stacks = Math.min(BUFF_MAX_STACKS, existing.stacks + 1);
    existing.source = source;
  } else {
    const b: Buff = { id: kind, kind, tag: BUFF_META[kind].tag, rounds, stacks: 1, source };
    p.buffs.push(b);
  }
  emit(s, { type: "buff", player: p.id, kind, rounds, added: true });
  log(s, `✨ ${p.name} nhận hiệu ứng ${BUFF_META[kind].label} (${rounds} lượt, từ ${source}).`);
}

function removeBuffAt(s: GameState, p: Player, kind: BuffKind): void {
  const b = p.buffs.find((x) => x.kind === kind);
  if (!b) return;
  p.buffs = p.buffs.filter((x) => x !== b);
  emit(s, { type: "buff", player: p.id, kind, rounds: 0, added: false });
}

/**
 * Called at the start of the owner's turn (after per-turn effects such as plague): every buff loses one turn,
 * expired buffs are removed with a buff event (added=false). A buff added with N rounds therefore applies to
 * N owner turn starts.
 */
export function tickBuffs(s: GameState, playerId: number): void {
  const p = s.players[playerId];
  if (!p || p.buffs.length === 0) return;
  for (const b of [...p.buffs]) {
    b.rounds -= 1;
    if (b.rounds <= 0) {
      removeBuffAt(s, p, b.kind);
      log(s, `${p.name}: hiệu ứng ${BUFF_META[b.kind].label} đã hết.`);
    }
  }
}

/** Gold paid per owner turn start by plague (0 if none) */
export function plaguePerTurn(p: Player): number {
  const b = p.buffs.find((x) => x.kind === "plague" && x.rounds > 0);
  return b ? BUFF_PLAGUE_PER_TURN * b.stacks : 0;
}

/**
 * Multiplicative modifier of a stat from all active buffs (1 = no effect).
 * - "army": army power (courage / shadow). NOTE: combat.ts/war.ts do not read it yet (see report).
 * - "income": pass-Go income.
 * - "rentReceived": rent the owner receives.
 * - "rentPaid": rent the player pays (sanctuary = 0).
 * - "lossTaken": share of battle losses the player takes (shield = SHIELD_LOSS_MULT).
 */
export function buffMult(p: Player, stat: "army" | "income" | "rentReceived" | "rentPaid" | "lossTaken"): number {
  let m = 1;
  for (const b of p.buffs) {
    if (b.rounds <= 0) continue;
    if (stat === "army") {
      if (b.kind === "courage") m *= 1 + BUFF_COURAGE_MULT * b.stacks;
      else if (b.kind === "shadow") m *= 1 - BUFF_SHADOW_MULT;
    } else if (stat === "lossTaken") {
      if (b.kind === "shield") m *= SHIELD_LOSS_MULT;
    } else if (stat === "income") {
      if (b.kind === "feast") m *= BUFF_FEAST_MULT;
    } else if (stat === "rentReceived") {
      if (b.kind === "cursedGold") m *= BUFF_CURSED_RENT_MULT;
    } else if (stat === "rentPaid") {
      if (b.kind === "sanctuary") m *= 0;
    }
  }
  return m;
}

/** Additive step bonus of dice movement (haste) */
export function buffMoveBonus(p: Player): number {
  return hasBuff(p, "haste") ? BUFF_HASTE_STEPS : 0;
}

// ---------------------------------------------------------------- Race passives

/** Ring corruption toll for a bearer (Hobbit pays half, rounded up) */
export function corruptionToll(p: Player, base: number): number {
  return p.race === RACE_ID.HOBBIT ? Math.ceil(base * HOBBIT_CORRUPTION_MULT) : base;
}

/** Building cost for a player (Dwarf -20%, rounded) */
export function buildCostOf(p: Player, houseCost: number): number {
  return p.race === RACE_ID.DWARF ? Math.round(houseCost * DWARF_BUILD_MULT) : houseCost;
}

/** Elf scouting is free: a siege reveals the stance automatically */
export function scoutsForFree(p: Player): boolean {
  return p.race === RACE_ID.ELF;
}

/** Round-change passives: Orc free militia (the Wizard passive is a spell discount, see spells.ts). Called once per round change. */
export function raceRoundStart(s: GameState): void {
  for (const p of s.players) {
    if (p.bankrupt) continue;
    if (p.race === RACE_ID.ORC) {
      const room = armyCapacity(p.hero.level) - armyTotal(p.army);
      const n = Math.min(ORC_MILITIA_PER_ROUND, room);
      if (n > 0) {
        addToArmy(p.army, ORC_SUMMON_UNIT, n);
        emit(s, { type: "recruit", player: p.id, tile: p.position, unit: ORC_SUMMON_UNIT, count: n, to: "army" });
        log(s, `🪓 ${p.name}: ${n} Orc chiến binh gia nhập đạo quân (không tốn vàng).`);
      }
    }
  }
}
