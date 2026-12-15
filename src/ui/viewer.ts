// React side of the viewer rules (see viewerRules.ts): who this screen belongs to, and what it may decide.
import { useStore } from "../store";
import { useNetGame } from "../net/lobbyStore";
import type { Player } from "../game/types";
import { isMyDecision, isMyTurn, viewerId, type ViewMode } from "./viewerRules";

export interface Viewer {
  /** Game index of the player this screen belongs to, or null (spectator / no game) */
  id: number | null;
  player: Player | null;
  mode: ViewMode;
  /** A network game (host or client): the screen belongs to one seat */
  isNet: boolean;
  /** The viewer is the player on turn (roll, end turn, build, trade) */
  isMyTurn: boolean;
  /** The viewer must answer the pending decision (buy, auction bid, trade response, siege, ring duel, debt) */
  isMyDecision: boolean;
}

/** Reactive viewer of the current game. Call it before any early return (it is a hook). */
export function useViewer(): Viewer {
  const game = useStore((s) => s.game);
  const { mode, myPlayerId } = useNetGame();
  const id = viewerId(game, mode, myPlayerId);
  return {
    id,
    player: game && id !== null ? game.players[id] : null,
    mode,
    isNet: mode !== "local",
    isMyTurn: isMyTurn(game, id),
    isMyDecision: isMyDecision(game, mode, id),
  };
}
