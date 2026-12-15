// Spells (REDESIGN round, DESIGN-MECHANICS-3.md): gold costs, per-spell cooldowns, one cast per turn.
// Pure: cast() mutates the GameState in place and emits one `spell` event per cast.
import {
  BALROG_ARMY_LOSS,
  CHARM_UNITS,
  DRAGONFIRE_GARRISON_LOSS,
  EARTHQUAKE_FORT_LOSS,
  EMPOWER_ROUNDS,
  EYE_SKIP_TURNS,
  FOG_SPELL_ROUNDS,
  HEX_ROUNDS,
  INVISIBLE_ROUNDS,
  LIGHTNING_ARMY_LOSS,
  METEOR_FORT_LOSS,
  METEOR_GARRISON_LOSS,
  SHIELD_LOSS_MULT,
  SHIELD_ROUNDS,
  SLEEP_ROUNDS,
  SPELL_COOLDOWN,
  SPELL_COST,
  SPELL_MIN_COST_SHARE,
  SPELL_TARGET_ARMY_FULL,
  SPELL_TARGET_PRICE_FULL,
  SPELL_TARGET_SCALE_MAX,
  TELEPORT_STEPS,
  TIME_STOP_EXTRA_TURNS,
  WARD_COOLDOWN_ROUNDS,
  WARD_ROUNDS,
  WIZARD_SPELL_DISCOUNT,
  BUFF_COURAGE_MULT,
  BUFF_CURSED_RENT_MULT,
  ARMY_CAP,
} from "./balance";
import { BOARD, tileAt } from "./board";
import { emit, log, bumpStat } from "./ctx";
import { addBuff, dispelBlessings, dispelBuff, hasBuff, RACE_ID } from "./buffs";
import { armyTotal, takeFraction } from "./hero";
import { takeUnits, mergeSquad, squadsTotal } from "./units";
import { worldSpellDiscount } from "./worldEvents";
import type { GameState, Player, Rng, SpellId } from "./types";

/** What a spell is aimed at: self, another living player, an unprotected enemy street, one of your own tiles, any tile */
export type SpellTargetKind = "self" | "player" | "enemyTile" | "ownTile" | "anyTile";

export interface SpellMeta {
  id: SpellId;
  /** Vietnamese name */
  name: string;
  /** Vietnamese one-line description */
  desc: string;
  targetKind: SpellTargetKind;
  /** 1 minor (60-120 gold), 2 medium (150-300), 3 major (350-600) */
  tier: 1 | 2 | 3;
  /** Gold cost before discounts and target scaling (balance.ts SPELL_COST) */
  baseCost: number;
  /** Rounds before the same player may cast it again (balance.ts SPELL_COOLDOWN) */
  cooldown: number;
  /** Short English key for the UI icon registry */
  iconKey: string;
  /** One sentence on how the gold cost moves */
  costNote: string;
}

const SCALE_NOTE_PLAYER = "Giá tăng theo đội quân ngoài chiến trường của mục tiêu (tối đa +50%).";
const SCALE_NOTE_TILE = "Giá tăng theo giá trị ô mục tiêu (tối đa +50%).";
const FLAT_NOTE = "Giá cố định (chỉ giảm theo Thợ phép và Trăng sáng).";

/** Spell table. Order = the default order in the spellbook. */
export const SPELL_META: Record<SpellId, SpellMeta> = {
  ward: {
    id: "ward",
    name: "Kết Giới",
    desc: `Ô của bạn được bảo hộ thêm ${WARD_ROUNDS} vòng; chặn mọi vây hãm và phép nhắm vào ô đó.`,
    targetKind: "ownTile",
    tier: 1,
    baseCost: SPELL_COST.ward,
    cooldown: SPELL_COOLDOWN.ward,
    iconKey: "ward",
    costNote: SCALE_NOTE_TILE,
  },
  empower: {
    id: "empower",
    name: "Cường Hóa",
    desc: `Đội quân của bạn mạnh thêm 25% trong ${EMPOWER_ROUNDS} vòng (hiệu ứng Dũng khí).`,
    targetKind: "self",
    tier: 1,
    baseCost: SPELL_COST.empower,
    cooldown: SPELL_COOLDOWN.empower,
    iconKey: "empower",
    costNote: FLAT_NOTE,
  },
  hex: {
    id: "hex",
    name: "Lời Nguyền",
    desc: `Đối thủ chỉ nhận nửa tiền thuê trong ${HEX_ROUNDS} lượt của họ. Không hiệu lực với đối thủ đang được Che chở.`,
    targetKind: "player",
    tier: 1,
    baseCost: SPELL_COST.hex,
    cooldown: SPELL_COOLDOWN.hex,
    iconKey: "hex",
    costNote: SCALE_NOTE_PLAYER,
  },
  fog: {
    id: "fog",
    name: "Màn Sương",
    desc: `Thế trận các ô của bạn không thể do thám trong ${FOG_SPELL_ROUNDS} lượt; kẻ tấn công gặp thế trận ngẫu nhiên.`,
    targetKind: "self",
    tier: 1,
    baseCost: SPELL_COST.fog,
    cooldown: SPELL_COOLDOWN.fog,
    iconKey: "fog",
    costNote: FLAT_NOTE,
  },
  shield: {
    id: "shield",
    name: "Lá Chắn Ma Pháp",
    desc: `Tổn thất binh sĩ của bạn trong mọi trận giảm 30% trong ${SHIELD_ROUNDS} vòng.`,
    targetKind: "self",
    tier: 2,
    baseCost: SPELL_COST.shield,
    cooldown: SPELL_COOLDOWN.shield,
    iconKey: "shield",
    costNote: FLAT_NOTE,
  },
  invisible: {
    id: "invisible",
    name: "Tàng Hình",
    desc: `Trong ${INVISIBLE_ROUNDS} vòng, đối thủ không thể niệm phép hay dùng đại chiêu nhắm vào bạn. Chỉ Thị Kiến Palantír xuyên qua được.`,
    targetKind: "self",
    tier: 2,
    baseCost: SPELL_COST.invisible,
    cooldown: SPELL_COOLDOWN.invisible,
    iconKey: "invisible",
    costNote: FLAT_NOTE,
  },
  heal: {
    id: "heal",
    name: "Chữa Lành",
    desc: "Đưa binh sĩ bị thương trong trận gần nhất trở về đạo quân (tới sức chứa).",
    targetKind: "self",
    tier: 2,
    baseCost: SPELL_COST.heal,
    cooldown: SPELL_COOLDOWN.heal,
    iconKey: "heal",
    costNote: FLAT_NOTE,
  },
  eagles: {
    id: "eagles",
    name: "Đại Bàng",
    desc: "Dịch chuyển anh hùng của bạn đến một ô bất kỳ (không nhận thưởng qua Bag End).",
    targetKind: "anyTile",
    tier: 2,
    baseCost: SPELL_COST.eagles,
    cooldown: SPELL_COOLDOWN.eagles,
    iconKey: "eagle",
    costNote: FLAT_NOTE,
  },
  charm: {
    id: "charm",
    name: "Mê Hoặc",
    desc: `Lôi kéo ${CHARM_UNITS} binh sĩ đồn trú của một ô đối thủ về đạo quân của bạn (nếu còn chỗ).`,
    targetKind: "enemyTile",
    tier: 2,
    baseCost: SPELL_COST.charm,
    cooldown: SPELL_COOLDOWN.charm,
    iconKey: "charm",
    costNote: SCALE_NOTE_TILE,
  },
  sleep: {
    id: "sleep",
    name: "Ngủ Say",
    desc: "Đồn trú của một ô đối thủ không thể phòng thủ đến hết vòng này (sức phòng thủ bằng 0).",
    targetKind: "enemyTile",
    tier: 2,
    baseCost: SPELL_COST.sleep,
    cooldown: SPELL_COOLDOWN.sleep,
    iconKey: "sleep",
    costNote: SCALE_NOTE_TILE,
  },
  teleport: {
    id: "teleport",
    name: "Cổng Dịch Chuyển",
    desc: `Đẩy anh hùng của một đối thủ lùi ${TELEPORT_STEPS} ô (không tính tiền thuê hay thưởng khi đến nơi).`,
    targetKind: "player",
    tier: 2,
    baseCost: SPELL_COST.teleport,
    cooldown: SPELL_COOLDOWN.teleport,
    iconKey: "portal",
    costNote: SCALE_NOTE_PLAYER,
  },
  lightning: {
    id: "lightning",
    name: "Điện Giật",
    desc: `Đội quân ngoài chiến trường của đối thủ mất ${Math.round(LIGHTNING_ARMY_LOSS * 100)}% và mọi hiệu ứng có lợi của họ bị xóa.`,
    targetKind: "player",
    tier: 2,
    baseCost: SPELL_COST.lightning,
    cooldown: SPELL_COOLDOWN.lightning,
    iconKey: "lightning",
    costNote: SCALE_NOTE_PLAYER,
  },
  earthquake: {
    id: "earthquake",
    name: "Động Đất",
    desc: `Giảm ${EARTHQUAKE_FORT_LOSS} cấp pháo đài của một ô đối thủ (tối thiểu 0). Không dùng được với ô đang bảo hộ.`,
    targetKind: "enemyTile",
    tier: 2,
    baseCost: SPELL_COST.earthquake,
    cooldown: SPELL_COOLDOWN.earthquake,
    iconKey: "quake",
    costNote: SCALE_NOTE_TILE,
  },
  dragonfire: {
    id: "dragonfire",
    name: "Hỏa Long",
    desc: `Đồn trú trên một ô đối thủ mất ${Math.round(DRAGONFIRE_GARRISON_LOSS * 100)}% binh sĩ (làm tròn lên, tối thiểu 1). Không dùng được với ô đang bảo hộ.`,
    targetKind: "enemyTile",
    tier: 2,
    baseCost: SPELL_COST.dragonfire,
    cooldown: SPELL_COOLDOWN.dragonfire,
    iconKey: "dragon",
    costNote: SCALE_NOTE_TILE,
  },
  balrog: {
    id: "balrog",
    name: "Balrog",
    desc: `Đội quân ngoài chiến trường của đối thủ mất ${Math.round(BALROG_ARMY_LOSS * 100)}% binh sĩ.`,
    targetKind: "player",
    tier: 3,
    baseCost: SPELL_COST.balrog,
    cooldown: SPELL_COOLDOWN.balrog,
    iconKey: "balrog",
    costNote: SCALE_NOTE_PLAYER,
  },
  eye: {
    id: "eye",
    name: "Thị Kiến Palantír",
    desc: `Đối thủ bỏ lượt tiếp theo. Xuyên qua Tàng Hình và xóa hiệu ứng đó.`,
    targetKind: "player",
    tier: 3,
    baseCost: SPELL_COST.eye,
    cooldown: SPELL_COOLDOWN.eye,
    iconKey: "eye",
    costNote: SCALE_NOTE_PLAYER,
  },
  timeStop: {
    id: "timeStop",
    name: "Thời Gian Ngưng Đọng",
    desc: `Bạn được đi thêm ${TIME_STOP_EXTRA_TURNS} lượt ngay sau lượt này.`,
    targetKind: "self",
    tier: 3,
    baseCost: SPELL_COST.timeStop,
    cooldown: SPELL_COOLDOWN.timeStop,
    iconKey: "hourglass",
    costNote: FLAT_NOTE,
  },
  meteor: {
    id: "meteor",
    name: "Mưa Sao Băng",
    desc: `Đồn trú của một ô đối thủ mất ${Math.round(METEOR_GARRISON_LOSS * 100)}% và pháo đài giảm ${METEOR_FORT_LOSS} cấp. Không dùng được với ô đang bảo hộ.`,
    targetKind: "enemyTile",
    tier: 3,
    baseCost: SPELL_COST.meteor,
    cooldown: SPELL_COOLDOWN.meteor,
    iconKey: "meteor",
    costNote: SCALE_NOTE_TILE,
  },
};

/** All spell ids in spellbook order */
export const SPELL_IDS: readonly SpellId[] = Object.keys(SPELL_META) as SpellId[];

// ---------------------------------------------------------------- Compatibility view (older UI code)

export interface SpellDef {
  id: SpellId;
  name: string;
  /** Base gold cost (before discounts / target scaling: use spellCost for the price) */
  cost: number;
  desc: string;
  needsTargetPlayer: boolean;
  needsTargetTile: boolean;
}

function defOf(m: SpellMeta): SpellDef {
  return {
    id: m.id,
    name: m.name,
    cost: m.baseCost,
    desc: m.desc,
    needsTargetPlayer: m.targetKind === "player",
    needsTargetTile: m.targetKind === "enemyTile" || m.targetKind === "ownTile" || m.targetKind === "anyTile",
  };
}

export const SPELLS: readonly SpellDef[] = SPELL_IDS.map((id) => defOf(SPELL_META[id]));

export function spellDef(id: SpellId): SpellDef | undefined {
  const m = SPELL_META[id];
  return m ? defOf(m) : undefined;
}

// ---------------------------------------------------------------- Cost

/** Target of a spell for pricing and validation */
export interface SpellTarget {
  player?: number;
  tile?: number;
}

/**
 * Gold price of `spell` for `playerId` aimed at `target`.
 * = baseCost x target scale (1..1.5, see costNote) x wizard passive (x0.75) - moonlight discount, never below
 * SPELL_MIN_COST_SHARE x baseCost. A spell cast with a free wizard cast (freeCastsLeft > 0) costs 0 (see canCast).
 * Returns 0 for an unknown spell or player.
 */
export function spellCost(s: GameState, playerId: number, spell: SpellId, target?: SpellTarget): number {
  const meta = SPELL_META[spell];
  const p = s.players[playerId];
  if (!meta || !p) return 0;
  let scale = 1;
  if (meta.targetKind === "player" && target?.player !== undefined && s.players[target.player]) {
    const frac = Math.min(1, armyTotal(s.players[target.player].army) / SPELL_TARGET_ARMY_FULL);
    scale = 1 + SPELL_TARGET_SCALE_MAX * frac;
  } else if ((meta.targetKind === "enemyTile" || meta.targetKind === "ownTile") && target?.tile !== undefined) {
    const price = tileAt(target.tile).price ?? 0;
    scale = 1 + SPELL_TARGET_SCALE_MAX * Math.min(1, price / SPELL_TARGET_PRICE_FULL);
  }
  const race = p.race === RACE_ID.WIZARD ? 1 - WIZARD_SPELL_DISCOUNT : 1;
  const gross = meta.baseCost * scale * race - worldSpellDiscount(s);
  const floor = Math.round(meta.baseCost * SPELL_MIN_COST_SHARE);
  return Math.max(floor, Math.round(gross));
}

// ---------------------------------------------------------------- Validation

/** Cooldown rounds left for `spell` on `p` (0 = ready). */
export function spellCooldownLeft(p: Player, spell: SpellId): number {
  return p.spellCooldown?.[spell] ?? 0;
}

/** Round change: every spell cooldown of every living player loses one round (never below 0). */
export function tickSpellCooldowns(s: GameState): void {
  for (const p of s.players) {
    if (p.bankrupt || !p.spellCooldown) continue;
    const next: Partial<Record<SpellId, number>> = {};
    for (const k of Object.keys(p.spellCooldown) as SpellId[]) {
      const left = (p.spellCooldown[k] ?? 0) - 1;
      if (left > 0) next[k] = left;
    }
    p.spellCooldown = next;
  }
}

/**
 * Why `spell` cannot be cast now, or null if it can.
 * Targets: player spells need another living player (invisible players are immune except to the eye),
 * tile spells check ownership and protection. The wizard's free cast (freeCastsLeft > 0) skips the cost and the
 * one-per-turn limit.
 */
export function canCast(
  s: GameState,
  playerId: number,
  spell: SpellId,
  targetPlayer?: number,
  targetTile?: number,
): string | null {
  const meta = SPELL_META[spell];
  if (!meta) return "Phép thuật không tồn tại.";
  const p = s.players[playerId];
  if (!p || p.bankrupt) return "Người chơi không hợp lệ.";
  if (s.phase !== "roll" && s.phase !== "action") return "Chỉ có thể niệm phép trong lượt chơi.";
  if (s.pending || s.trade) return "Đang có lựa chọn chờ xử lý.";
  if (hasBuff(p, "shadow")) return "Bóng Mordor ngăn mọi phép thuật.";
  const free = (p.freeCastsLeft ?? 0) > 0;
  if (!free && p.castThisTurn) return "Mỗi lượt chỉ được niệm một phép.";
  const cd = spellCooldownLeft(p, spell);
  if (cd > 0) return `${meta.name} còn hồi trong ${cd} vòng.`;

  const cost = free ? 0 : spellCost(s, playerId, spell, { player: targetPlayer, tile: targetTile });
  if (p.cash < cost) return `Không đủ vàng (cần ${cost}, có ${p.cash}).`;

  if (meta.targetKind === "player") {
    const t = targetPlayer === undefined ? undefined : s.players[targetPlayer];
    if (!t || t.bankrupt) return "Cần chọn một đối thủ còn trong cuộc chơi.";
    if (t.id === p.id) return "Không thể niệm phép này lên chính mình.";
    if (hasBuff(t, "invisible") && spell !== "eye") return `${t.name} đang tàng hình, không thể nhắm mục tiêu.`;
  }

  if (meta.targetKind === "enemyTile" || meta.targetKind === "ownTile" || meta.targetKind === "anyTile") {
    if (targetTile === undefined || !Number.isInteger(targetTile) || targetTile < 0 || targetTile >= BOARD.length) {
      return "Ô không hợp lệ.";
    }
  }

  const tile = targetTile ?? -1;
  const ts = tile >= 0 ? s.tiles[tile] : undefined;
  switch (spell) {
    case "eagles": {
      if (p.inJail) return "Không thể dịch chuyển khi đang bị giam.";
      if (tile === p.position) return "Anh hùng đã đứng ở ô đó.";
      return null;
    }
    case "earthquake": {
      if (!ts || ts.owner === null) return "Ô này chưa có chủ.";
      if (ts.owner === p.id) return "Không thể phá pháo đài của chính mình.";
      if (ts.protectedRounds > 0) return "Ô này đang được bảo hộ.";
      if (ts.houses === 0) return "Ô này không có pháo đài để phá.";
      return null;
    }
    case "ward": {
      if (!ts || ts.owner !== p.id) return "Chỉ có thể bảo hộ ô của chính mình.";
      if (ts.protectedRounds > 0) return "Ô này đang được bảo hộ.";
      if (ts.wardCooldown > 0) return `Kết giới còn hồi trong ${ts.wardCooldown} vòng.`;
      return null;
    }
    case "dragonfire": {
      if (!ts || ts.owner === null) return "Ô này chưa có chủ.";
      if (ts.owner === p.id) return "Không thể tấn công đồn trú của chính mình.";
      if (ts.protectedRounds > 0) return "Ô này đang được bảo hộ.";
      if (ts.garrison.length === 0) return "Ô này không có đồn trú.";
      return null;
    }
    case "sleep": {
      if (!ts || ts.owner === null) return "Ô này chưa có chủ.";
      if (ts.owner === p.id) return "Không thể ru ngủ đồn trú của chính mình.";
      if (ts.protectedRounds > 0) return "Ô này đang được bảo hộ.";
      if ((ts.asleepRounds ?? 0) > 0) return "Đồn trú ô này đã ngủ say.";
      if (ts.garrison.length === 0) return "Ô này không có đồn trú.";
      return null;
    }
    case "charm": {
      if (!ts || ts.owner === null) return "Ô này chưa có chủ.";
      if (ts.owner === p.id) return "Không thể mê hoặc đồn trú của chính mình.";
      if (ts.protectedRounds > 0) return "Ô này đang được bảo hộ.";
      if (ts.garrison.length === 0) return "Ô này không có đồn trú.";
      if (armyTotal(p.army) >= ARMY_CAP) return "Đạo quân đã đầy, không thể lôi kéo thêm.";
      return null;
    }
    case "meteor": {
      if (!ts || ts.owner === null) return "Ô này chưa có chủ.";
      if (ts.owner === p.id) return "Không thể bắn sao băng vào ô của chính mình.";
      if (ts.protectedRounds > 0) return "Ô này đang được bảo hộ.";
      if (ts.garrison.length === 0 && ts.houses === 0) return "Ô này không có gì để tấn công.";
      return null;
    }
    case "heal": {
      if (squadsTotal(p.woundedUnits ?? []) === 0) return "Không có binh sĩ bị thương để chữa lành.";
      if (armyTotal(p.army) >= ARMY_CAP) return "Đạo quân đã đầy.";
      return null;
    }
    case "balrog": {
      const t = s.players[targetPlayer as number];
      if (armyTotal(t.army) === 0) return `${t.name} không có đội quân ngoài chiến trường.`;
      return null;
    }
    case "lightning": {
      const t = s.players[targetPlayer as number];
      if (armyTotal(t.army) === 0) return `${t.name} không có đội quân ngoài chiến trường.`;
      return null;
    }
    case "hex": {
      const t = s.players[targetPlayer as number];
      if (hasBuff(t, "sanctuary")) return `${t.name} đang được Che chở, lời nguyền không có hiệu lực.`;
      return null;
    }
    case "teleport": {
      const t = s.players[targetPlayer as number];
      if (t.inJail) return `${t.name} đang bị giam, không thể dịch chuyển.`;
      return null;
    }
    case "eye":
    case "empower":
    case "fog":
    case "shield":
    case "invisible":
    case "timeStop":
      return null;
  }
  return "Phép thuật không tồn tại.";
}

// ---------------------------------------------------------------- Cast

/**
 * Cast `spell` (validated with canCast). Pays the gold cost (free for a wizard's free cast), sets castThisTurn (not for
 * a free cast), starts the cooldown, applies the effect and emits one `spell` event (payload: DESIGN-MECHANICS-3.md).
 * Eagles moves the hero (no pass-Go reward) and emits `move` with dice null; the engine must then handle the landing.
 * Returns `landed` = the tile the hero was moved to (eagles) or null, and `error` = the refusal reason or null.
 */
export function cast(
  s: GameState,
  playerId: number,
  spell: SpellId,
  targetPlayer: number | undefined,
  targetTile: number | undefined,
  _rng: Rng,
): { landed: number | null; error: string | null } {
  const err = canCast(s, playerId, spell, targetPlayer, targetTile);
  if (err) return { landed: null, error: err };
  const meta = SPELL_META[spell];
  const p = s.players[playerId];
  const free = (p.freeCastsLeft ?? 0) > 0;
  const cost = free ? 0 : spellCost(s, playerId, spell, { player: targetPlayer, tile: targetTile });
  p.cash -= cost;
  if (free) p.freeCastsLeft = (p.freeCastsLeft ?? 0) - 1;
  else p.castThisTurn = true;
  p.spellCooldown = { ...(p.spellCooldown ?? {}), [spell]: meta.cooldown };
  bumpStat(s, p.id, "spellsCast");

  const tp = meta.targetKind === "player" ? (targetPlayer ?? null) : null;
  const tt = targetTile !== undefined && meta.targetKind !== "self" && meta.targetKind !== "player" ? targetTile : null;
  const ev = (value: number, rounds: number) =>
    emit(s, { type: "spell", player: p.id, spell, targetPlayer: tp, targetTile: tt, cost, value, rounds });

  switch (spell) {
    case "eagles": {
      const to = targetTile as number;
      const from = p.position;
      p.position = to;
      s.lastMove = { player: p.id, from, to };
      ev(to, 0);
      emit(s, { type: "move", player: p.id, from, to, dice: null });
      log(s, `🦅 ${p.name} niệm Đại Bàng, bay đến ${tileAt(to).name}.`);
      return { landed: to, error: null };
    }
    case "earthquake": {
      const ts = s.tiles[targetTile as number];
      const owner = s.players[ts.owner as number];
      const before = ts.houses;
      ts.houses = Math.max(0, ts.houses - EARTHQUAKE_FORT_LOSS);
      ev(before - ts.houses, 0);
      log(s, `🌋 ${p.name} niệm Động Đất, pháo đài ở ${tileAt(targetTile as number).name} của ${owner.name} bị phá (còn cấp ${ts.houses}).`);
      break;
    }
    case "eye": {
      const t = s.players[targetPlayer as number];
      const pierced = dispelBuff(s, t.id, "invisible");
      t.skipTurns += EYE_SKIP_TURNS;
      ev(EYE_SKIP_TURNS, 0);
      log(s, `👁️ ${p.name} niệm Thị Kiến Palantír${pierced ? " xuyên qua Tàng Hình" : ""}, ${t.name} sẽ bỏ lượt tiếp theo.`);
      break;
    }
    case "balrog": {
      const t = s.players[targetPlayer as number];
      const killed = takeFraction(t.army, BALROG_ARMY_LOSS);
      ev(killed, 0);
      log(s, `🔥 ${p.name} triệu hồi Balrog, ${t.name} mất ${killed} binh sĩ ngoài chiến trình.`);
      break;
    }
    case "ward": {
      const ts = s.tiles[targetTile as number];
      ts.protectedRounds = Math.max(ts.protectedRounds, WARD_ROUNDS);
      ts.wardCooldown = WARD_COOLDOWN_ROUNDS;
      ev(ts.protectedRounds, WARD_ROUNDS);
      log(s, `🛡️ ${p.name} niệm Kết Giới, ${tileAt(targetTile as number).name} được bảo hộ ${ts.protectedRounds} vòng.`);
      break;
    }
    case "dragonfire": {
      const ts = s.tiles[targetTile as number];
      const owner = s.players[ts.owner as number];
      const killed = takeFraction(ts.garrison, DRAGONFIRE_GARRISON_LOSS);
      ev(killed, 0);
      log(s, `🐉 ${p.name} phun Hỏa Long vào ${tileAt(targetTile as number).name} của ${owner.name}, ${killed} binh sĩ đồn trú bị thiêu.`);
      break;
    }
    case "empower": {
      addBuff(s, p.id, "courage", EMPOWER_ROUNDS, "Cường Hóa");
      ev(Math.round(BUFF_COURAGE_MULT * 100), EMPOWER_ROUNDS);
      log(s, `⚔️ ${p.name} niệm Cường Hóa, đội quân được tiếp thêm dũng khí.`);
      break;
    }
    case "lightning": {
      const t = s.players[targetPlayer as number];
      const killed = takeFraction(t.army, LIGHTNING_ARMY_LOSS);
      const dispelled = dispelBlessings(s, t.id);
      ev(killed, 0);
      log(s, `⚡ ${p.name} giáng Điện Giật vào ${t.name}: ${killed} binh sĩ ngoài chiến trường bị thiêu, ${dispelled} hiệu ứng có lợi bị xóa.`);
      break;
    }
    case "invisible": {
      addBuff(s, p.id, "invisible", INVISIBLE_ROUNDS, "Tàng Hình");
      ev(INVISIBLE_ROUNDS, INVISIBLE_ROUNDS);
      log(s, `🫥 ${p.name} niệm Tàng Hình, không ai nhắm phép được vào người chơi này.`);
      break;
    }
    case "heal": {
      const room = ARMY_CAP - armyTotal(p.army);
      const wounded = p.woundedUnits ?? [];
      const n = Math.min(room, squadsTotal(wounded));
      const { left, taken } = takeUnits(wounded, n, false);
      for (const q of taken) p.army = mergeSquad(p.army, q.unit, q.count);
      p.woundedUnits = left;
      ev(n, 0);
      log(s, `✨ ${p.name} niệm Chữa Lành, ${n} binh sĩ bị thương trở về đạo quân.`);
      break;
    }
    case "hex": {
      const t = s.players[targetPlayer as number];
      addBuff(s, t.id, "cursedGold", HEX_ROUNDS, "Lời Nguyền");
      ev(Math.round((1 - BUFF_CURSED_RENT_MULT) * 100), HEX_ROUNDS);
      log(s, `☠️ ${p.name} nguyền rủa ${t.name}: tiền thuê nhận được giảm một nửa trong ${HEX_ROUNDS} lượt.`);
      break;
    }
    case "sleep": {
      const ts = s.tiles[targetTile as number];
      ts.asleepRounds = SLEEP_ROUNDS;
      ev(SLEEP_ROUNDS, SLEEP_ROUNDS);
      log(s, `😴 ${p.name} niệm Ngủ Say: đồn trú ${tileAt(targetTile as number).name} không thể phòng thủ ${SLEEP_ROUNDS} vòng.`);
      break;
    }
    case "teleport": {
      const t = s.players[targetPlayer as number];
      const from = t.position;
      const to = (from - TELEPORT_STEPS + 40 * 4) % 40; // backwards, wrap-safe
      t.position = to;
      s.lastMove = { player: t.id, from, to };
      ev(to, 0);
      emit(s, { type: "move", player: t.id, from, to, dice: null });
      log(s, `🌀 ${p.name} niệm Cổng Dịch Chuyển: ${t.name} bị đẩy lùi đến ${tileAt(to).name}.`);
      break;
    }
    case "timeStop": {
      p.extraTurns = (p.extraTurns ?? 0) + TIME_STOP_EXTRA_TURNS;
      ev(TIME_STOP_EXTRA_TURNS, 0);
      log(s, `⏳ ${p.name} niệm Thời Gian Ngưng Đọng, sẽ đi thêm ${TIME_STOP_EXTRA_TURNS} lượt.`);
      break;
    }
    case "meteor": {
      const ts = s.tiles[targetTile as number];
      const owner = s.players[ts.owner as number];
      const killed = takeFraction(ts.garrison, METEOR_GARRISON_LOSS);
      const fortBefore = ts.houses;
      ts.houses = Math.max(0, ts.houses - METEOR_FORT_LOSS);
      ev(killed, 0);
      log(s, `☄️ ${p.name} giáng Mưa Sao Băng xuống ${tileAt(targetTile as number).name} của ${owner.name}: ${killed} binh sĩ đồn trú thiệt mạng, pháo đài ${fortBefore} → ${ts.houses}.`);
      break;
    }
    case "charm": {
      const ts = s.tiles[targetTile as number];
      const owner = s.players[ts.owner as number];
      const room = ARMY_CAP - armyTotal(p.army);
      const n = Math.min(CHARM_UNITS, room, squadsTotal(ts.garrison));
      const { left, taken } = takeUnits(ts.garrison, n, true);
      ts.garrison = left;
      for (const q of taken) p.army = mergeSquad(p.army, q.unit, q.count);
      ev(n, 0);
      log(s, `💫 ${p.name} niệm Mê Hoặc: ${n} binh sĩ đồn trú của ${owner.name} tại ${tileAt(targetTile as number).name} đổi phe.`);
      break;
    }
    case "fog": {
      addBuff(s, p.id, "fog", FOG_SPELL_ROUNDS, "Màn Sương");
      ev(FOG_SPELL_ROUNDS, FOG_SPELL_ROUNDS);
      log(s, `🌫️ ${p.name} niệm Màn Sương, thế trận các ô của họ bị che khuất.`);
      break;
    }
    case "shield": {
      addBuff(s, p.id, "shield", SHIELD_ROUNDS, "Lá Chắn Ma Pháp");
      ev(Math.round((1 - SHIELD_LOSS_MULT) * 100), SHIELD_ROUNDS);
      log(s, `🛡️ ${p.name} niệm Lá Chắn Ma Pháp, tổn thất trong trận giảm ${Math.round((1 - SHIELD_LOSS_MULT) * 100)}%.`);
      break;
    }
  }
  return { landed: null, error: null };
}
