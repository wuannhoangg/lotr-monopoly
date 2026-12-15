// Global world events: a rule modifier active for WORLD_EVENT_ROUNDS rounds (DESIGN-MECHANICS-2.md WP-A, section 4).
// Pure TS. Mutates the GameState in place and emits `worldEvent` events (started=true on start, false on end).
import { WORLD_WAR_LOSS_CAP_BONUS, WORLD_EVENT_ROUNDS, WORLD_HARVEST_RENT_MULT, WORLD_MOON_SPELL_DISCOUNT, WORLD_WAR_RECRUIT_MULT, WORLD_WINTER_RENT_MULT, WORLD_WINTER_STEP_DELTA } from "./balance";
import { emit, log } from "./ctx";
import type { GameState, WorldEventId } from "./types";

export const WORLD_EVENT_IDS: readonly WorldEventId[] = ["winter", "harvest", "war", "darkness", "moonlight"];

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
};

/** Starts (or replaces) a world event for WORLD_EVENT_ROUNDS rounds. Counts as a director event. */
export function startWorldEvent(s: GameState, id: WorldEventId): void {
  s.worldEvent = { id, roundsLeft: WORLD_EVENT_ROUNDS };
  s.director.lastEventTurn = s.turnNumber;
  emit(s, { type: "worldEvent", id, roundsLeft: WORLD_EVENT_ROUNDS, started: true });
  log(s, `🌍 Sự kiện thế giới: ${WORLD_EVENT_META[id].label}! ${WORLD_EVENT_META[id].desc} (${WORLD_EVENT_ROUNDS} vòng)`);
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
