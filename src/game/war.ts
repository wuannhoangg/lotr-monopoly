// War-system state transitions (DESIGN-MECHANICS.md sections 2-5). Each function MUTATES the passed GameState
// `s` (the engine passes a clone) and pushes GameEvents via emit / Vietnamese log lines via log.
// Functions returning `string | null` return an error reason (no mutation) or null on success.
import { BOARD, GROUP_ZONE, type ZoneId } from "./board";
import {
  ARMY_CAP,
  GARRISON_BASE,
  GARRISON_PER_FORT,
  PROTECT_MAX_ROUNDS,
  RETREAT_SURVIVOR_FRACTION,
  WAR_MAX_LOSS_SHARE,
  SCOUT_COST,
} from "./balance";
import { bumpStat, d6, emit, log } from "./ctx";
import { buffMult, scoutsForFree } from "./buffs";
import { worldBattleLossBonus } from "./worldEvents";
import { resolveBattle, type BattleInput } from "./combat";
import type { GameState, Rng, Squad, Stance, Tactic } from "./types";
import {
  STANCE_LABEL,
  TACTIC_LABEL,
  UNITS,
  getUnit,
  mergeSquad,
  squadsTotal,
  takeUnits,
} from "./units";

/**
 * Buff, tile and world-event modifiers of one battle: army power multipliers (courage / shadow) for both sides, the
 * battle-loss multipliers (shield) and the per-round loss cap (war world event). A sleeping garrison (Ngủ Say, when
 * `tile` is given) defends with power 0. Spread into a BattleInput; estimateBattle honours the same fields.
 */
export function battleModifiers(
  s: GameState,
  attackerId: number,
  defenderId: number,
  tile?: number,
): { attMult: number; defMult: number; maxLossShare: number; attLossMult: number; defLossMult: number } {
  const asleep = tile !== undefined && (s.tiles[tile]?.asleepRounds ?? 0) > 0;
  return {
    attMult: buffMult(s.players[attackerId], "army"),
    defMult: asleep ? 0 : buffMult(s.players[defenderId], "army"),
    maxLossShare: WAR_MAX_LOSS_SHARE + worldBattleLossBonus(s),
    attLossMult: buffMult(s.players[attackerId], "lossTaken"),
    defLossMult: buffMult(s.players[defenderId], "lossTaken"),
  };
}

/** Optional XP hooks. Called for the ATTACKER only: onWin on capture, onLose when the defender holds. */
export interface InvadeHooks {
  onWin?: (playerId: number) => void;
  onLose?: (playerId: number) => void;
}

export interface InvadeResult {
  outcome: "captured" | "held";
  /** true when the attacker must now pay rent (engine charges it; pending is still set) */
  rentDue: boolean;
}

export function garrisonCapacity(fortLevel: number): number {
  return GARRISON_BASE + GARRISON_PER_FORT * fortLevel;
}

/** Field army capacity: fixed ARMY_CAP since the redesign (the argument is ignored). */
export function armyCapacity(_heroLevel?: number): number {
  return ARMY_CAP;
}

export function unitCount(squads: Squad[]): number {
  return squadsTotal(squads);
}

/** Zone (biome) of a board tile, or null for tiles that cannot host units (non-street). */
export function zoneOfTile(index: number): ZoneId | null {
  const g = BOARD[index]?.group;
  return g ? GROUP_ZONE[g] : null;
}

function tileName(index: number): string {
  return BOARD[index].name;
}

/** Rolls 1d6 -> ceil(roll/2) full rounds of protection (1-3). Owner must already be set. */
/** Protection rule table: a d6 roll gives ceil(roll/2) rounds (1..3), never more than PROTECT_MAX_ROUNDS. */
export function protectionRoundsFor(d6Roll: number): number {
  return Math.min(PROTECT_MAX_ROUNDS, Math.max(1, Math.ceil(d6Roll / 2)));
}

export function startProtection(s: GameState, tile: number, rng: Rng): void {
  const t = s.tiles[tile];
  if (t.owner === null) throw new Error(`startProtection: ô ${tile} chưa có chủ`);
  const roll = d6(rng);
  const rounds = protectionRoundsFor(roll);
  t.protectedRounds = rounds;
  emit(s, { type: "protect", tile, player: t.owner, roll, rounds });
  log(s, `🛡️ ${tileName(tile)} được bảo hộ ${rounds} vòng (gieo ${roll}).`);
}

/** Called by the engine when a full round passes (turnNumber increments). */
export function tickProtection(s: GameState): void {
  for (const t of s.tiles) {
    if (t.protectedRounds > 0) t.protectedRounds -= 1;
    if (t.wardCooldown > 0) t.wardCooldown -= 1;
    if ((t.asleepRounds ?? 0) > 0) t.asleepRounds = (t.asleepRounds ?? 0) - 1;
  }
}

export function canRecruit(
  s: GameState,
  playerId: number,
  unitId: string,
  count: number,
  to: "army" | "garrison",
): string | null {
  const p = s.players[playerId];
  if (!p) return "Người chơi không hợp lệ";
  if (p.bankrupt) return "Người chơi đã phá sản";
  const unit = UNITS[unitId];
  if (!unit) return "Đơn vị không tồn tại";
  if (!Number.isInteger(count) || count < 1) return "Số lượng không hợp lệ";
  if (to !== "army" && to !== "garrison") return "Đích chiêu mộ không hợp lệ";
  const t = s.tiles[p.position];
  if (t.owner !== playerId) return "Phải đứng trên ô của mình";
  if (t.mortgaged) return "Ô đang bị thế chấp";
  const zone = zoneOfTile(p.position);
  if (!zone || !unit.zones.includes(zone)) return "Ô này không chiêu mộ được đơn vị này";
  if (p.cash < unit.cost * count) return "Không đủ vàng";
  if (to === "garrison" && squadsTotal(t.garrison) + count > garrisonCapacity(t.houses)) {
    return "Đồn trú đã đầy";
  }
  if (to === "army" && squadsTotal(p.army) + count > armyCapacity()) {
    return "Đạo quân đã đầy";
  }
  return null;
}

export function recruit(
  s: GameState,
  playerId: number,
  unitId: string,
  count: number,
  to: "army" | "garrison",
): string | null {
  const err = canRecruit(s, playerId, unitId, count, to);
  if (err) return err;
  const p = s.players[playerId];
  const t = s.tiles[p.position];
  const unit = getUnit(unitId);
  p.cash -= unit.cost * count;
  if (to === "garrison") t.garrison = mergeSquad(t.garrison, unitId, count);
  else p.army = mergeSquad(p.army, unitId, count);
  emit(s, { type: "recruit", player: playerId, tile: p.position, unit: unitId, count, to });
  log(
    s,
    `${p.name} chiêu mộ ${count} ${unit.name} vào ${to === "army" ? "đạo quân" : "đồn trú"} tại ${tileName(p.position)}.`,
  );
  return null;
}

export function setStance(s: GameState, playerId: number, stance: Stance): string | null {
  const p = s.players[playerId];
  if (!p) return "Người chơi không hợp lệ";
  if (!(stance in STANCE_LABEL)) return "Thế trận không hợp lệ";
  const t = s.tiles[p.position];
  if (t.owner !== playerId) return "Phải đứng trên ô của mình";
  if (t.stance === stance) return null;
  t.stance = stance;
  emit(s, { type: "stance", player: playerId, tile: p.position, stance });
  log(s, `${p.name} đổi thế trận ${tileName(p.position)} thành ${STANCE_LABEL[stance]}.`);
  return null;
}

export function scout(s: GameState, playerId: number): string | null {
  const pd = s.pending;
  if (!pd || pd.type !== "siege") return "Không có cuộc vây hãm để do thám";
  const p = s.players[playerId];
  if (!p) return "Người chơi không hợp lệ";
  if (p.position !== pd.tile) return "Phải đứng trên ô bị vây hãm";
  if (pd.scouted !== null) return "Đã do thám rồi";
  const free = scoutsForFree(p); // only Elves scout for free (redesign)
  const cost = free ? 0 : SCOUT_COST;
  if (p.cash < cost) return "Không đủ vàng để do thám";
  p.cash -= cost;
  const stance = s.tiles[pd.tile].stance;
  s.pending = { ...pd, scouted: stance };
  emit(s, { type: "scout", player: playerId, tile: pd.tile, stance });
  log(s, `${p.name} do thám ${tileName(pd.tile)}: thế trận là ${STANCE_LABEL[stance]}.`);
  return null;
}

/** Can the player who just landed on `tile` invade it (instead of paying rent)? */
export function shouldOfferSiege(s: GameState, playerId: number, tile: number): boolean {
  const t = s.tiles[tile];
  if (!t || t.owner === null || t.owner === playerId) return false;
  if (s.players[t.owner].bankrupt) return false;
  if (t.mortgaged || t.protectedRounds > 0) return false;
  return squadsTotal(s.players[playerId].army) >= 1;
}

/** Total units per unit type over several rounds of losses */
function sumLosses(lists: Squad[][]): Squad[] {
  let out: Squad[] = [];
  for (const list of lists) for (const q of list) out = mergeSquad(out, q.unit, q.count);
  return out;
}

/** Attacker's survivors that return home after a failed siege (rounded up per squad so no squad is wiped by halving). */
function retreatSquads(list: Squad[]): Squad[] {
  return list
    .map((q) => ({ unit: q.unit, count: Math.ceil(q.count * RETREAT_SURVIVOR_FRACTION) }))
    .filter((q) => q.count > 0);
}

/**
 * Resolves the pending siege with the given tactic.
 * Capture: tile changes owner, survivors garrison it (up to capacity, overflow to army), stance resets to shieldwall,
 * protection is rolled, pending is cleared and phase = "action".
 * Held: attacker's army keeps the retreat fraction of its survivors, the garrison keeps its survivors, pending is kept
 * and rentDue = true (the engine must charge rent and clear pending).
 * Throws if there is no valid pending siege for this player.
 */
export function invade(
  s: GameState,
  playerId: number,
  tactic: Tactic,
  rng: Rng,
  hooks?: InvadeHooks,
): InvadeResult {
  const pd = s.pending;
  if (!pd || pd.type !== "siege") throw new Error("invade: không có cuộc vây hãm");
  const att = s.players[playerId];
  if (!att) throw new Error("invade: người chơi không hợp lệ");
  if (att.position !== pd.tile) throw new Error("invade: phải đứng trên ô bị vây hãm");
  const t = s.tiles[pd.tile];
  if (t.owner !== pd.owner || t.owner === playerId) throw new Error("invade: ô không thuộc đối thủ");
  if (t.protectedRounds > 0 || t.mortgaged) throw new Error("invade: ô đang được bảo hộ hoặc thế chấp");
  if (squadsTotal(att.army) < 1) throw new Error("invade: đạo quân trống");
  const defenderId = pd.owner;
  const def = s.players[defenderId];

  const input: BattleInput = {
    tile: pd.tile,
    attacker: playerId,
    defender: defenderId,
    attArmy: att.army,
    defGarrison: t.garrison,
    tactic,
    stance: t.stance,
    fortLevel: t.houses,
    attHeroLevel: 1,
    defHeroLevel: 1,
    ...battleModifiers(s, playerId, defenderId, pd.tile),
  };
  const result = resolveBattle(input, rng);
  s.lastBattle = result;
  emit(s, { type: "battle", result });
  // Chữa Lành: the units each side lost in this battle can be restored later by its player
  att.woundedUnits = sumLosses(result.rounds.map((r) => r.attLosses));
  def.woundedUnits = sumLosses(result.rounds.map((r) => r.defLosses));

  if (result.captured) {
    const survivors = result.attSurvivors;
    const overflow = Math.max(0, squadsTotal(survivors) - garrisonCapacity(t.houses));
    // units that do not fit leave the garrison from the back ranks (archers/siege), front ranks stay on the walls
    const { left, taken } = takeUnits(survivors, overflow, false);
    const from = t.owner;
    t.owner = playerId;
    t.stance = "shieldwall";
    t.garrison = left;
    att.army = taken;
    s.pending = null;
    s.phase = "action";
    emit(s, { type: "capture", player: playerId, tile: pd.tile, from: from ?? defenderId });
    log(
      s,
      `⚔️ ${att.name} chiếm ${tileName(pd.tile)} từ ${def.name} (${TACTIC_LABEL[tactic]})! ` +
        `Đồn trú ${squadsTotal(left)} binh${overflow > 0 ? `, ${overflow} binh quay về đạo quân` : ""}.`,
    );
    bumpStat(s, playerId, "battlesWon");
    bumpStat(s, playerId, "tilesCaptured");
    bumpStat(s, defenderId, "battlesLost");
    startProtection(s, pd.tile, rng);
    hooks?.onWin?.(playerId);
    return { outcome: "captured", rentDue: false };
  }

  t.garrison = result.defSurvivors;
  att.army = retreatSquads(result.attSurvivors);
  log(
    s,
    `🛡️ ${def.name} giữ được ${tileName(pd.tile)} trước ${att.name} (${TACTIC_LABEL[tactic]}). ` +
      `Quân công còn ${squadsTotal(att.army)} binh, phải trả phí qua đường.`,
  );
  bumpStat(s, playerId, "battlesLost");
  bumpStat(s, defenderId, "battlesWon");
  hooks?.onLose?.(playerId);
  return { outcome: "held", rentDue: true };
}
