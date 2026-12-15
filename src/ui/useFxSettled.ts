// Gate for pending-choice modals (buy, auction, siege, ring duel, debt banner). A choice that the dice roll created
// shows only after the FX queue (the token's hops and the cinematics) has been idle, so it never covers the move.
// - fxBusy must stay false for FX_SETTLE_MS, so a gap between two chained cinematics does not flash the modal.
// - Safety valve: a choice that waited FX_FORCE_MS while fxBusy stayed true is shown anyway, so the game cannot stall.
// - Once shown, a choice stays up while its own actions play cinematics (latched until the pending choice clears).
import { useEffect, useState } from "react";
import { useStore } from "../store";

/** Quiet time (ms) after fxBusy turns false before a choice appears. Same idea as BattleReport's pause. */
export const FX_SETTLE_MS = 250;
/** A choice waiting this long while fxBusy stays true is shown anyway. */
export const FX_FORCE_MS = 15000;

/**
 * True when a pending choice may be shown now. Call it unconditionally (before any early return) with
 * `pending = true` while that choice is the game's pending state.
 */
export function useFxSettled(pending: boolean): boolean {
  const busy = useStore((s) => s.fxBusy);
  const [settled, setSettled] = useState(false);
  const [forced, setForced] = useState(false);
  const [latched, setLatched] = useState(false);

  // fxBusy has been false for FX_SETTLE_MS
  useEffect(() => {
    if (busy) {
      setSettled(false);
      return;
    }
    const t = window.setTimeout(() => setSettled(true), FX_SETTLE_MS);
    return () => window.clearTimeout(t);
  }, [busy]);

  // the valve: a choice pending while fxBusy stays true for FX_FORCE_MS
  useEffect(() => {
    if (!pending || !busy) {
      setForced(false);
      return;
    }
    const t = window.setTimeout(() => setForced(true), FX_FORCE_MS);
    return () => window.clearTimeout(t);
  }, [pending, busy]);

  // once a choice has been shown it stays up until the game clears it
  useEffect(() => {
    if (!pending) setLatched(false);
    else if ((settled && !busy) || forced) setLatched(true);
  }, [pending, settled, busy, forced]);

  return pending && (latched || (settled && !busy) || forced);
}
