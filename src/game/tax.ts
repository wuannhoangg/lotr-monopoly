// Building-scaled tax (REDESIGN round, see DESIGN-MECHANICS-3.md "Thuế theo công trình").
// Tax = base + TAX_PER_HOUSE x houses owned (a fortress/castle counts as 5 levels), extra capped at TAX_EXTRA_CAP.
// Used by tax tiles (base = tile.taxAmount) and by tax cards (base + per-house amounts). Pure: no mutation.
import { TAX_EXTRA_CAP, TAX_PER_HOUSE } from "./balance";
import type { GameState } from "./types";

export interface TaxBreakdown {
  base: number;
  perHouse: number;
  /** House levels owned by the payer (streets only; a castle counts as 5) */
  houses: number;
  /** Extra gold from buildings, after the cap */
  extra: number;
  /** base + extra: what is due */
  total: number;
}

/** Total house levels the player owns (sum of every street's houses; the fortress level 5 counts as 5). */
export function housesOwned(s: GameState, playerId: number): number {
  let n = 0;
  s.tiles.forEach((ts) => {
    if (ts.owner === playerId) n += ts.houses;
  });
  return n;
}

/**
 * Full tax breakdown for `playerId` with a base amount and a per-house amount (defaults to TAX_PER_HOUSE).
 * extra = min(TAX_EXTRA_CAP, perHouse x houses). Never negative.
 */
export function taxBreakdown(s: GameState, playerId: number, base: number, perHouse: number = TAX_PER_HOUSE): TaxBreakdown {
  const houses = housesOwned(s, playerId);
  const extra = Math.max(0, Math.min(TAX_EXTRA_CAP, perHouse * houses));
  return { base, perHouse, houses, extra, total: base + extra };
}

/** Gold due for a tax of `base` (plus the building surcharge) for `playerId`. */
export function taxDue(s: GameState, playerId: number, base: number, perHouse: number = TAX_PER_HOUSE): number {
  return taxBreakdown(s, playerId, base, perHouse).total;
}
