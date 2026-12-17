// Conservative timeout decisions for a human seat.
// This module intentionally knows nothing about timers or the store: callers may
// dry-run the returned action through the same engine as a normal player action.

import { JAIL_FINE, mortgageValue, tileAt } from "./board";
import {
  actionChangedState,
  applyAction,
  canMortgage,
  canSellHouse,
  currentPlayer,
  ownedTiles,
} from "./engine";
import type { Action, GameState, Player, Rng } from "./types";

/** A fixed stream keeps legality checks from consuming the caller's RNG. */
const DRY_RUN_RNG: Rng = () => 0.5;

function accepted(s: GameState, action: Action): boolean {
  return actionChangedState(s, applyAction(s, action, DRY_RUN_RNG));
}

function firstAccepted(s: GameState, actions: readonly Action[]): Action | null {
  for (const action of actions) {
    if (accepted(s, action)) return action;
  }
  return null;
}

/** Choose the lowest-value legal liquidation action, selling buildings before land. */
function debtAction(s: GameState, p: Player): Action | null {
  if (s.pending?.type !== "debt") return null;

  const houses = ownedTiles(s, p.id)
    .filter((tile) => canSellHouse(s, p, tile))
    .sort((a, b) => {
      const gainA = Math.floor((tileAt(a).houseCost ?? 0) / 2);
      const gainB = Math.floor((tileAt(b).houseCost ?? 0) / 2);
      return gainA - gainB || a - b;
    })
    .map((tile): Action => ({ type: "sellHouse", tile }));
  const mortgages = ownedTiles(s, p.id)
    .filter((tile) => canMortgage(s, p, tile))
    .sort((a, b) => mortgageValue(a) - mortgageValue(b) || a - b)
    .map((tile): Action => ({ type: "mortgage", tile }));

  return firstAccepted(s, [...houses, ...mortgages]);
}

/**
 * Return one deliberately safe action for the decision currently blocking the
 * engine. It never attacks, casts, trades, builds, or otherwise makes a
 * strategic timeout choice.
 */
export function autoAct(s: GameState, rng: Rng): Action | null {
  // Keep the public signature useful to timer callers while making it explicit
  // that timeout policy itself does not consume the real random stream.
  void rng;
  if (s.phase === "gameover" || s.trade) return null;

  const p = currentPlayer(s);
  const pending = s.pending;

  if (pending?.type === "buy") {
    const price = tileAt(pending.tile).price ?? 0;
    const buy: Action = { type: "buy" }; // never build houses during autoAct
    if (p.cash - price >= 300 && accepted(s, buy)) return buy;
    return firstAccepted(s, [{ type: "declineBuy" }]);
  }

  if (pending?.type === "auction") return firstAccepted(s, [{ type: "auctionPass" }]);
  if (pending?.type === "debt") return debtAction(s, p);
  if (pending?.type === "siege") return firstAccepted(s, [{ type: "payRent" }]);
  if (pending?.type === "ringDuel") return firstAccepted(s, [{ type: "declineRingDuel" }]);

  if (s.phase === "roll") {
    if (p.inJail) {
      if (p.cash >= JAIL_FINE) {
        return firstAccepted(s, [{ type: "payJailFine" }, { type: "roll" }]);
      }
      if (p.jailCards > 0) {
        return firstAccepted(s, [{ type: "useJailCard" }, { type: "roll" }]);
      }
    }
    return firstAccepted(s, [{ type: "roll" }]);
  }

  if (s.phase === "action") return firstAccepted(s, [{ type: "endTurn" }]);
  return null;
}
