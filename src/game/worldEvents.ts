// Global world events: a rule modifier active for WORLD_EVENT_ROUNDS rounds (DESIGN-MECHANICS-2.md WP-A, section 4).
// Pure TS. Mutates the GameState in place and emits `worldEvent` events (started=true on start, false on end).
import {
  WORLD_EVENT_ROUNDS,
  WORLD_EVENT_ROUNDS_BY_ID,
  WORLD_FESTIVAL_GO_BONUS,
  WORLD_HARVEST_RENT_MULT,
  WORLD_MOON_SPELL_DISCOUNT,
  WORLD_WAR_LOSS_CAP_BONUS,
  WORLD_WAR_RECRUIT_MULT,
  WORLD_WINTER_RENT_MULT,
  WORLD_WINTER_STEP_DELTA,
} from "./balance";
import { BOARD, mortgageValue } from "./board";
import { emit, log } from "./ctx";
import type { GameState, WorldEventId } from "./types";

export const WORLD_EVENT_IDS: readonly WorldEventId[] = ["winter", "harvest", "war", "darkness", "moonlight"];
/** The director's pool for timed games. Keep WORLD_EVENT_IDS unchanged for standard rules. */
export const TIMED_WORLD_EVENT_IDS: readonly WorldEventId[] = [
  ...WORLD_EVENT_IDS,
  "festival",
  "shield",
  "eruption",
];

export const WORLD_EVENT_META: Record<WorldEventId, { label: string; desc: string }> = {
  winter: {
    label: "Mùa đông",
    desc: `Xúc xắc đi ít hơn ${-WORLD_WINTER_STEP_DELTA} ô; tiền thuê giảm ${Math.round((1 - WORLD_WINTER_RENT_MULT) * 100)}%.`,
  },
  harvest: {
    label: "Mùa gặt",
    desc: `Tiền thuê tăng ${Math.round((WORLD_HARVEST_RENT_MULT - 1) * 100)}%.`,
  },
  war: {
    label: "Chiến tranh",
    desc: `Chiêu mộ quân rẻ hơn ${Math.round((1 - WORLD_WAR_RECRUIT_MULT) * 100)}%.`,
  },
  darkness: {
    label: "Bóng tối dâng",
    desc: "Quãng đường 2d6 của Nazgûl mỗi vòng được nhân đôi.",
  },
  moonlight: {
    label: "Trăng sáng",
    desc: `Mọi phép thuật rẻ hơn ${WORLD_MOON_SPELL_DISCOUNT} vàng.`,
  },
  festival: {
    label: "Lễ hội Hobbiton",
    desc: `Mỗi lần qua Khởi hành nhận thêm ${WORLD_FESTIVAL_GO_BONUS} vàng.`,
  },
  shield: {
    label: "Hiệp ước Elrond",
    desc: "Không ai được xâm lược ô của người khác.",
  },
  eruption: {
    label: "Orodruin phun trào",
    desc: "Khi bắt đầu, ô đường có nhiều nhà nhất của người dẫn đầu mất 1 nhà.",
  },
};

function eventRounds(id: WorldEventId): number {
  return id in WORLD_EVENT_ROUNDS_BY_ID
    ? WORLD_EVENT_ROUNDS_BY_ID[id as keyof typeof WORLD_EVENT_ROUNDS_BY_ID]
    : WORLD_EVENT_ROUNDS;
}

function netWorth(s: GameState, playerId: number): number {
  const p = s.players[playerId];
  let worth = p.cash;
  s.tiles.forEach((ts, i) => {
    if (ts.owner !== playerId) return;
    worth += mortgageValue(i);
    const tile = BOARD[i];
    if (tile.kind === "street") worth += (Math.min(ts.houses, 5) * (tile.houseCost ?? 0)) / 2;
  });
  return worth;
}

function triggerEruption(s: GameState): void {
  const leaders = s.players
    .filter((p) => !p.bankrupt)
    .map((p) => ({ p, worth: netWorth(s, p.id) }))
    .sort((a, b) => b.worth - a.worth || a.p.id - b.p.id);
  const leader = leaders[0]?.p;
  if (!leader) {
    log(s, "🌋 Orodruin phun trào, nhưng không còn người chơi sống sót.");
    return;
  }
  let target: number | null = null;
  for (const tile of BOARD) {
    if (tile.kind !== "street") continue;
    const ts = s.tiles[tile.index];
    if (ts.owner !== leader.id || ts.houses <= 0) continue;
    if (target === null || ts.houses > s.tiles[target].houses || (ts.houses === s.tiles[target].houses && tile.index < target)) {
      target = tile.index;
    }
  }
  if (target === null) {
    log(s, `🌋 Orodruin phun trào, nhưng ${leader.name} không có nhà để phá hủy.`);
    return;
  }
  s.tiles[target].houses -= 1;
  emit(s, { type: "sellBuilding", player: leader.id, tile: target, level: s.tiles[target].houses });
  log(s, `🌋 Orodruin phun trào: ${leader.name} mất 1 nhà tại ${BOARD[target].name}.`);
}

/** Starts (or replaces) a world event for its configured duration. Counts as a director event. */
export function startWorldEvent(s: GameState, id: WorldEventId): void {
  const rounds = eventRounds(id);
  s.worldEvent = { id, roundsLeft: rounds };
  s.director.lastEventTurn = s.turnNumber;
  emit(s, { type: "worldEvent", id, roundsLeft: rounds, started: true });
  log(s, `🌍 Sự kiện thế giới: ${WORLD_EVENT_META[id].label}! ${WORLD_EVENT_META[id].desc} (${rounds} vòng)`);
  if (id === "eruption") triggerEruption(s);
}

/** Called at every round change: the active event loses one round and ends at zero. */
export function tickWorldEvent(s: GameState): void {
  if (!s.worldEvent) return;
  s.worldEvent.roundsLeft -= 1;
  if (s.worldEvent.roundsLeft > 0) return;
  const id = s.worldEvent.id;
  s.worldEvent = null;
  emit(s, { type: "worldEvent", id, roundsLeft: 0, started: false });
  log(s, `🌍 Sự kiện ${WORLD_EVENT_META[id].label} đã kết thúc.`);
}

function activeId(s: GameState): WorldEventId | null {
  return s.worldEvent?.id ?? null;
}

/** Multiplier applied to rent actually charged (before ring / buff effects) */
export function worldRentMult(s: GameState): number {
  const id = activeId(s);
  if (id === "winter") return WORLD_WINTER_RENT_MULT;
  if (id === "harvest") return WORLD_HARVEST_RENT_MULT;
  return 1;
}

/** Added to the dice total of every dice move (winter: -1) */
export function worldStepDelta(s: GameState): number {
  return activeId(s) === "winter" ? WORLD_WINTER_STEP_DELTA : 0;
}

/** Multiplier of recruit prices (war: 0.7) */
export function worldRecruitMult(s: GameState): number {
  return activeId(s) === "war" ? WORLD_WAR_RECRUIT_MULT : 1;
}

/** Gold discount per spell cast (moonlight: WORLD_MOON_SPELL_DISCOUNT gold, see spells.ts spellCost) */
export function worldSpellDiscount(s: GameState): number {
  return activeId(s) === "moonlight" ? WORLD_MOON_SPELL_DISCOUNT : 0;
}

/** Nazgûl moves twice per round (darkness) */
export function worldNazgulDouble(s: GameState): boolean {
  return activeId(s) === "darkness";
}

/** Extra per-round loss share for both sides in battles (war: +WORLD_WAR_LOSS_CAP_BONUS) */
export function worldBattleLossBonus(s: GameState): number {
  return activeId(s) === "war" ? WORLD_WAR_LOSS_CAP_BONUS : 0;
}

/** Extra gold added to the base pass-Go salary while the festival is active. */
export function worldFestivalGoBonus(s: GameState): number {
  return activeId(s) === "festival" ? WORLD_FESTIVAL_GO_BONUS : 0;
}

/** The Elrond treaty makes every pending invasion illegal while active. */
export function worldInvadeBlocked(s: GameState): boolean {
  return activeId(s) === "shield";
}
