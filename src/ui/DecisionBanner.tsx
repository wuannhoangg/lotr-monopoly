// Network games: the read-only line that tells everyone who is NOT deciding what the table waits for.
// The player who must decide gets the panel (BuyModal, AuctionModal, ...); this line never blocks the view.
import { actorOf } from "../game/ai";
import { currentPlayer } from "../game/engine";
import { tileAt } from "../game/board";
import { money, S } from "./strings";
import { useStore } from "../store";
import { useViewer } from "./viewer";

export function DecisionBanner() {
  const game = useStore((s) => s.game);
  const v = useViewer();
  if (!game || !v.isNet || v.isMyDecision || game.phase === "gameover") return null;
  const pd = game.pending;
  let text: string | null = null;
  if (game.trade) {
    text = S.viewer.waitTrade(game.players[game.trade.to].name);
  } else if (pd) {
    const who = actorOf(game).name;
    if (pd.type === "buy") text = S.viewer.waitBuy(who, tileAt(pd.tile).name);
    else if (pd.type === "auction")
      text = S.viewer.waitAuction(
        tileAt(pd.tile).name,
        pd.bid > 0 ? money(pd.bid) : S.viewer.noBid,
        game.players[pd.turn].name,
      );
    else if (pd.type === "siege") text = S.viewer.waitSiege(who, tileAt(pd.tile).name);
    else if (pd.type === "ringDuel") text = S.viewer.waitRingDuel(who);
    else if (pd.type === "debt") text = S.viewer.waitDebt(currentPlayer(game).name);
  }
  if (!text) return null;
  return (
    <div className="decision-wait panel" role="status" aria-live="polite">
      ⏳ {text}
    </div>
  );
}
