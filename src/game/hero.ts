// Hero helpers (REDESIGN round): hero level and XP are INERT (always 1 / 0, see balance.ts), there is no PP.
// What remains: shared army helpers, turn-start bookkeeping and the four race ultimates (Ultimates are available from
// the start and then recharge for ULTIMATE_COOLDOWN_ROUNDS rounds). All functions MUTATE the given GameState in place.
import {
  ARMY_CAP,
  DWARF_SUMMON_COUNT,
  DWARF_SUMMON_UNIT,
  ELF_KILL_FRACTION,
  HOBBIT_STEAL_CAP,
  HOBBIT_STEAL_FRACTION,
  ORC_SUMMON_COUNT,
  ORC_SUMMON_UNIT,
  ULTIMATE_COOLDOWN_ROUNDS,
  WIZARD_ULTIMATE_FREE_CASTS,
} from "./balance";
import { emit, log } from "./ctx";
import type { GameState, Player, Rng, Squad } from "./types";

// Race ids (same as the piece models)
const RACE_HOBBIT = 0;
const RACE_ELF = 1;
const RACE_DWARF = 2;
const RACE_WIZARD = 3;
const RACE_ORC = 4;

// ---------------------------------------------------------------- Army helpers (shared with spells.ts / nazgul.ts)

/** Total number of units in a list of squads */
export function armyTotal(squads: Squad[]): number {
  let n = 0;
  for (const q of squads) n += q.count;
  return n;
}

/** Field army capacity. Fixed at ARMY_CAP since the redesign (the level argument is ignored). */
export function armyCapacity(_level?: number): number {
  return ARMY_CAP;
}

/** Add `count` units of `unit` to the squads (merges into an existing stack). Mutates in place. */
export function addToArmy(squads: Squad[], unit: string, count: number): void {
  if (count <= 0) return;
  const sq = squads.find((q) => q.unit === unit);
  if (sq) sq.count += count;
  else squads.push({ unit, count });
}

/**
 * Kill `frac` of all units (rounded up, at least 1 if any exist). Losses come from the largest stacks first.
 * Mutates the squads in place (empty stacks are removed). Returns the number of units removed.
 */
export function takeFraction(squads: Squad[], frac: number): number {
  const total = armyTotal(squads);
  if (total === 0) return 0;
  // subtract a tiny epsilon so float noise (e.g. 20 * 0.35 = 7.000000000000001) does not round up
  const k = Math.min(total, Math.max(1, Math.ceil(total * frac - 1e-9)));
  let removed = 0;
  while (removed < k) {
    let best = -1;
    for (let i = 0; i < squads.length; i++) {
      if (squads[i].count > 0 && (best < 0 || squads[i].count > squads[best].count)) best = i;
    }
    squads[best].count -= 1;
    removed += 1;
  }
  for (let i = squads.length - 1; i >= 0; i--) {
    if (squads[i].count <= 0) squads.splice(i, 1);
  }
  return removed;
}

// ---------------------------------------------------------------- INERT level / XP API (kept for compatibility)

/** Damage multiplier of a hero level: always 1 since the redesign */
export function heroMult(_level?: number): number {
  return 1;
}

/** INERT: XP is no longer gained (no level-ups, no levelUp events). Kept so old call sites compile. */
export function addXp(_s: GameState, _playerId: number, _amount: number): void {
  // no-op
}

/** INERT: passing Go gives no XP */
export function onGoPass(_s: GameState, _playerId: number): void {
  // no-op
}

/** INERT: buying a tile gives no XP */
export function onBuy(_s: GameState, _playerId: number): void {
  // no-op
}

// ---------------------------------------------------------------- Turn start

/**
 * Call once at the start of a player's own turn: resets the one-cast-per-turn limit and the wizard's free casts.
 * (Named after the old PP income; the PP income is gone, see DESIGN-MECHANICS-3.md.)
 */
export function beginOwnTurn(s: GameState, playerId: number): void {
  const p = s.players[playerId];
  if (!p || p.bankrupt) return;
  p.castThisTurn = false;
  p.freeCastsLeft = 0;
}

/** @deprecated Use beginOwnTurn. Kept as an alias for old call sites. */
export const grantTurnStartPP = beginOwnTurn;

/**
 * Round change: every player's ultimate cooldown loses one round; an ultimate with no cooldown left is ready again.
 */
export function tickUltimateCooldowns(s: GameState): void {
  for (const p of s.players) {
    if (p.bankrupt || p.ultimateReady) continue;
    const left = (p.ultimateCooldown ?? 0) - 1;
    if (left <= 0) {
      p.ultimateCooldown = 0;
      p.ultimateReady = true;
      log(s, `${p.name}: đại chiêu đã hồi xong.`);
    } else {
      p.ultimateCooldown = left;
    }
  }
}

// ---------------------------------------------------------------- Ultimates

/**
 * Use the hero ultimate of `playerId` (race decides the effect, see DESIGN-MECHANICS-3.md).
 * Hobbit and Elf need `targetPlayer` (another living player). Starts the ULTIMATE_COOLDOWN_ROUNDS cooldown.
 * Returns an error reason, or null on success.
 */
export function ultimate(
  s: GameState,
  playerId: number,
  targetPlayer: number | null | undefined,
  _rng: Rng,
): string | null {
  const p = s.players[playerId];
  if (!p || p.bankrupt) return "Người chơi không hợp lệ.";
  if (s.phase === "gameover") return "Trò chơi đã kết thúc.";
  if (!p.ultimateReady) return `Đại chiêu chưa sẵn sàng (còn ${p.ultimateCooldown ?? 0} vòng).`;

  const needsTarget = p.race === RACE_HOBBIT || p.race === RACE_ELF;
  let target: Player | null = null;
  if (needsTarget) {
    const t = targetPlayer === undefined || targetPlayer === null ? undefined : s.players[targetPlayer];
    if (!t || t.bankrupt || t.id === p.id) return "Cần chọn một đối thủ còn trong cuộc chơi.";
    if (hasInvisibleTarget(t)) return `${t.name} đang tàng hình, không thể nhắm đại chiêu.`;
    target = t;
  }

  switch (p.race) {
    case RACE_HOBBIT: {
      if (!target) return "Cần chọn một đối thủ còn trong cuộc chơi.";
      const amount = Math.min(HOBBIT_STEAL_CAP, Math.floor(target.cash * HOBBIT_STEAL_FRACTION));
      if (amount <= 0) return `${target.name} không có vàng để trộm.`;
      target.cash -= amount;
      p.cash += amount;
      log(s, `🎩 ${p.name} dùng đại chiêu, trộm ${amount} vàng từ ${target.name}!`);
      break;
    }
    case RACE_ELF: {
      if (!target) return "Cần chọn một đối thủ còn trong cuộc chơi.";
      if (armyTotal(target.army) === 0) return `${target.name} không có đội quân ngoài chiến trường.`;
      const killed = takeFraction(target.army, ELF_KILL_FRACTION);
      log(s, `🏹 ${p.name} dùng đại chiêu, tiêu diệt ${killed} binh sĩ của ${target.name}!`);
      break;
    }
    case RACE_DWARF: {
      const room = ARMY_CAP - armyTotal(p.army);
      if (room <= 0) return "Đội quân đã đầy, không thể triệu hồi thêm.";
      const n = Math.min(DWARF_SUMMON_COUNT, room);
      addToArmy(p.army, DWARF_SUMMON_UNIT, n);
      log(s, `⛏️ ${p.name} dùng đại chiêu, triệu hồi ${n} Rìu thủ Người Lùn vào đội quân.`);
      break;
    }
    case RACE_WIZARD: {
      p.freeCastsLeft = (p.freeCastsLeft ?? 0) + WIZARD_ULTIMATE_FREE_CASTS;
      log(s, `🔮 ${p.name} dùng đại chiêu Nhịp Tuyệt Đối: được niệm thêm một phép miễn phí trong lượt này.`);
      break;
    }
    case RACE_ORC: {
      const room = ARMY_CAP - armyTotal(p.army);
      if (room <= 0) return "Đội quân đã đầy, không thể triệu hồi thêm.";
      const n = Math.min(ORC_SUMMON_COUNT, room);
      addToArmy(p.army, ORC_SUMMON_UNIT, n);
      log(s, `🪓 ${p.name} dùng đại chiêu, triệu hồi ${n} Orc chiến binh vào đội quân.`);
      break;
    }
    default:
      return "Chủng tộc anh hùng không hợp lệ.";
  }

  p.ultimateReady = false;
  p.ultimateCooldown = ULTIMATE_COOLDOWN_ROUNDS;
  emit(s, { type: "ultimate", player: p.id, targetPlayer: target ? target.id : null, cooldown: ULTIMATE_COOLDOWN_ROUNDS });
  return null;
}

/** Invisible players cannot be the target of ultimates */
function hasInvisibleTarget(t: Player): boolean {
  return t.buffs.some((b) => b.kind === "invisible" && b.rounds > 0);
}
