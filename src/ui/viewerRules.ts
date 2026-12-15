// Who is looking at the screen, and who must decide now. Pure rules (no store, no React) so the
// Node test (scripts/viewer-test.ts) can check them. The hook that feeds them is src/ui/viewer.ts.
//
// Network game: the viewer is my own seat's player. A spectator (no seat in the game) has no viewer:
// nothing interactive is shown to them, only read-only information.
// Local game (one device, hot-seat): the viewer is the player on turn when that player is human, otherwise
// the first human still in the game. The decision rule is looser: this device plays every human seat.
import { actorOf } from "../game/ai";
import { currentPlayer } from "../game/engine";
import type { GameState } from "../game/types";

export type ViewMode = "local" | "host" | "client";

/** The player whose screen this is (game index), or null (spectator, or no game). */
export function viewerId(game: GameState | null, mode: ViewMode, myPlayerId: number | null): number | null {
  if (!game) return null;
  if (mode !== "local") {
    return myPlayerId !== null && myPlayerId >= 0 && myPlayerId < game.players.length ? myPlayerId : null;
  }
  const cur = currentPlayer(game);
  if (!cur.isAI && !cur.bankrupt) return cur.id;
  return game.players.find((p) => !p.isAI && !p.bankrupt)?.id ?? null;
}

/** The viewer is the player on turn: may roll, end the turn, build, trade. */
export function isMyTurn(game: GameState | null, viewer: number | null): boolean {
  if (!game || viewer === null || game.phase === "gameover") return false;
  const cur = currentPlayer(game);
  return cur.id === viewer && !cur.isAI && !cur.bankrupt;
}

/**
 * The viewer must answer the pending decision now. The actor is the auction bidder whose turn it is, the
 * trade responder, or else the player on turn (buy, siege, ring duel, debt). AI actors never need a panel.
 * Local games: a human actor is always answered on this device (hot-seat), so the rule is "a human must act".
 */
export function isMyDecision(game: GameState | null, mode: ViewMode, viewer: number | null): boolean {
  if (!game || game.phase === "gameover") return false;
  const actor = actorOf(game);
  if (actor.isAI) return false;
  if (mode === "local") return true;
  return viewer !== null && actor.id === viewer;
}
