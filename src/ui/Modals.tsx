// Bảng hộp thoại (giấy da trung cổ): mua đất / đấu giá / thẻ bài / hành trang / xây dựng / giao dịch / kết thúc
import { useEffect, useRef, useState } from "react";
import { useStore } from "../store";
import {
  canBuild,
  canMortgage,
  canSellHouse,
  currentPlayer,
  netWorth,
  ownedTiles,
  rentOf,
  validTrade,
} from "../game/engine";
import {
  AUCTION_INCREMENT,
  GROUP_META,
  ZONE_META,
  mortgageValue,
  tileAt,
  unmortgageCost,
} from "../game/board";
import type { GameState, Player, TradeOffer } from "../game/types";
import { squadsTotal } from "../game/units";
import { DECK_INFO, S, money } from "./strings";
import { Corners } from "./Ornaments";
import { useFxSettled } from "./useFxSettled";
import { useViewer } from "./viewer";
import "./phone-modals.css";

// ---------------------------------------------------------------- Mua đất

export function BuyModal() {
  const game = useStore((s) => s.game);
  const dispatch = useStore((s) => s.dispatch);
  const v = useViewer();
  const ready = useFxSettled(game?.pending?.type === "buy");
  // only the player who must decide sees the panel (a network friend's purchase is not shown here)
  if (!game || game.pending?.type !== "buy" || !ready || !v.isMyDecision) return null;
  const cur = currentPlayer(game);
  const t = tileAt(game.pending.tile);
  return (
    <div className="modal-mask">
      <div className="panel modal">
        <Corners />
        <h3>{S.buy.title}</h3>
        <PropertyCard game={game} index={t.index} />
        <p className="modal-line">
          {S.buy.price} <b className="gold-text">{money(t.price ?? 0)}</b> · {S.buy.yourGold}{" "}
          {money(cur.cash)}
        </p>
        <div className="btn-row">
          <button
            className="primary"
            disabled={cur.cash < (t.price ?? 0)}
            onClick={() => dispatch({ type: "buy" })}
          >
            {S.buy.buy}
          </button>
          <button onClick={() => dispatch({ type: "declineBuy" })}>{S.buy.decline}</button>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Đấu giá

export function AuctionModal() {
  const game = useStore((s) => s.game);
  const dispatch = useStore((s) => s.dispatch);
  const v = useViewer();
  const ready = useFxSettled(game?.pending?.type === "auction");
  // network: only the bidder whose turn it is gets the panel; the others read the HUD status line
  if (!game || game.pending?.type !== "auction" || !ready || (v.isNet && !v.isMyDecision)) return null;
  const a = game.pending;
  const t = tileAt(a.tile);
  const turnPlayer = game.players[a.turn];
  const myTurn = turnPlayer && !turnPlayer.isAI;
  const me = myTurn ? turnPlayer : null;
  return (
    <div className="modal-mask">
      <div className="panel modal">
        <Corners />
        <h3>🔨 {S.auction.title(t.name)}</h3>
        <PropertyCard game={game} index={a.tile} />
        <p className="modal-line">
          {S.auction.currentBid}:{" "}
          <b className="gold-text">{a.bid > 0 ? money(a.bid) : S.auction.none}</b>
          {a.bidder !== null && ` (${game.players[a.bidder].name})`}
        </p>
        <p className="modal-line">
          {S.auction.turnToBid} <b style={{ color: turnPlayer?.color }}>{turnPlayer?.name}</b>
          {!myTurn && S.auction.waiting}
        </p>
        {me && (
          <div className="btn-row">
            <button
              className="primary"
              disabled={me.cash < a.bid + AUCTION_INCREMENT}
              onClick={() => dispatch({ type: "auctionBid", amount: a.bid + AUCTION_INCREMENT })}
            >
              {S.auction.bid(a.bid + AUCTION_INCREMENT)}
            </button>
            <button
              disabled={me.cash < a.bid + 50}
              onClick={() => dispatch({ type: "auctionBid", amount: a.bid + 50 })}
            >
              {S.auction.bid(a.bid + 50)}
            </button>
            <button onClick={() => dispatch({ type: "auctionPass" })}>{S.auction.pass}</button>
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Thẻ bài (toast)

/** A card cached locally so it stays visible for a few seconds after the engine moves on. */
type ToastCard = { deck: "chance" | "community"; text: string; who: string | null; playerId: number };

/** How long the toast stays up before hiding itself. */
const CARD_TOAST_MS = 4500;
/** Safety valve: show a waiting card even if the FX queue never settles (a broken effect must not hide it). */
const CARD_PENDING_MAX_MS = 10000;
/** Quiet settle window (ms) after fxBusy turns false so a 1-frame effect race cannot show the card before dice/walk. */
const CARD_SETTLE_MS = 220;

export function CardToast() {
  const game = useStore((s) => s.game);
  const fxBusy = useStore((s) => s.fxBusy);
  const v = useViewer();
  const eventSeq = game?.eventSeq ?? 0;
  // Card waiting for the move animation to finish (same event batch has a dice move)
  const [pendingCard, setPendingCard] = useState<(ToastCard & { seq: number }) | null>(null);
  const [shown, setShown] = useState<ToastCard | null>(null);
  // eventSeq already handled: another action in the same turn (buy, build, cast...) must not reopen the card
  const lastShownSeqRef = useRef<number>(-1);
  const hideTimerRef = useRef<number | null>(null);

  const clearHideTimer = () => {
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  };

  const show = (card: ToastCard) => {
    clearHideTimer();
    setShown(card);
    hideTimerRef.current = window.setTimeout(() => {
      hideTimerRef.current = null;
      setShown(null);
    }, CARD_TOAST_MS);
  };

  const dismiss = () => {
    clearHideTimer();
    setShown(null);
  };

  // A card is shown only for the event batch that actually drew it: game.lastCard lingers for the whole turn,
  // so watching logSeq re-opened the toast on every action (buying one unit, building, casting a spell...).
  useEffect(() => {
    if (!game) {
      lastShownSeqRef.current = -1;
      clearHideTimer();
      setPendingCard(null);
      setShown(null);
      return;
    }
    if (eventSeq === lastShownSeqRef.current) return;
    const cardEv = [...game.events].reverse().find((e) => e.type === "card");
    if (cardEv?.type !== "card") return;
    lastShownSeqRef.current = eventSeq;
    const card: ToastCard = {
      deck: cardEv.deck,
      text: cardEv.text,
      who: game.players[cardEv.player]?.name ?? null,
      playerId: cardEv.player,
    };
    // A dice move in the same batch: wait for the piece to finish walking, then show the card
    if (game.events.some((e) => e.type === "move" && e.dice !== null)) {
      setPendingCard({ ...card, seq: eventSeq });
      return;
    }
    show(card);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventSeq, !!game]);

  // Promote a card that was waiting for the move cinematic once the FX queue stays idle briefly
  useEffect(() => {
    if (!pendingCard || fxBusy) return;
    const t = window.setTimeout(() => {
      setPendingCard(null); // promoted once: it can never trigger twice
      show(pendingCard);
    }, CARD_SETTLE_MS);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingCard, fxBusy]);

  // Never lose a drawn card because a cinematic never settled
  useEffect(() => {
    if (!pendingCard) return;
    const t = window.setTimeout(() => {
      setPendingCard(null);
      show(pendingCard);
    }, CARD_PENDING_MAX_MS);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingCard]);

  // Clear a running auto-hide timer on unmount
  useEffect(() => {
    return () => {
      if (hideTimerRef.current !== null) window.clearTimeout(hideTimerRef.current);
    };
  }, []);

  if (!shown) return null;
  const isChance = shown.deck === "chance";
  const deck = isChance ? DECK_INFO.chance : DECK_INFO.community;
  // use the drawer from the card event, not the player on turn (the turn may already have advanced)
  const whoLine =
    v.isNet && shown.who
      ? shown.playerId === v.id
        ? S.viewer.cardOf(S.viewer.you)
        : S.viewer.cardOf(shown.who)
      : null;
  return (
    <div
      className={"drawn-card toast-card " + (isChance ? "chance" : "community")}
      onClick={dismiss}
      title="Bấm để đóng"
    >
      <Corners size={22} />
      <div className="card-symbol">{deck.symbol}</div>
      <div className="card-deck">{deck.title}</div>
      {whoLine && <div className="card-owner">{whoLine}</div>}
      <div className="card-text">{shown.text}</div>
    </div>
  );
}

/** "Card" button: view the card drawn this turn */
export function CardModal({ onClose }: { onClose: () => void }) {
  const game = useStore((s) => s.game);
  const v = useViewer();
  if (!game) return null;
  const card = game.lastCard;
  const drawer = game.players[game.current];
  return (
    <div className="modal-mask" onClick={onClose}>
      <div className="panel modal" onClick={(e) => e.stopPropagation()}>
        <Corners />
        <h3>🃏 {S.card.drawnTitle}</h3>
        {v.isNet && card && (
          <p className="modal-line center">
            {S.viewer.cardOf(drawer.id === v.id ? S.viewer.you : drawer.name)}
          </p>
        )}
        {card ? (
          <div
            className={"drawn-card " + (card.deck === "chance" ? "chance" : "community")}
            style={{ position: "static", margin: "0 auto", cursor: "default" }}
          >
            <Corners size={22} />
            <div className="card-symbol">
              {card.deck === "chance" ? DECK_INFO.chance.symbol : DECK_INFO.community.symbol}
            </div>
            <div className="card-deck">
              {card.deck === "chance" ? DECK_INFO.chance.title : DECK_INFO.community.title}
            </div>
            <div className="card-text">{card.text}</div>
          </div>
        ) : (
          <p className="modal-line">{S.card.empty}</p>
        )}
        <div className="btn-row" style={{ marginTop: 12 }}>
          <button className="primary" onClick={onClose}>
            {S.common.close}
          </button>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Hành trang

export function BackpackModal({ onClose }: { onClose: () => void }) {
  const game = useStore((s) => s.game);
  const v = useViewer();
  if (!game) return null;
  // always the viewer's own purse and holdings (never the player on turn's)
  const me = v.player;
  const mine = me ? ownedTiles(game, me.id) : [];
  return (
    <div className="modal-mask" onClick={onClose}>
      <div className="panel modal" onClick={(e) => e.stopPropagation()}>
        <Corners />
        {me ? (
          <>
            <h3>🎒 {S.backpack.title(me.name)}</h3>
            <p className="modal-line">
              {S.backpack.gold} <b className="gold-text">{money(me.cash)}</b> · {S.backpack.netWorth}{" "}
              {money(netWorth(game, me))}
            </p>
            <p className="modal-line">{S.backpack.jailCards(me.jailCards)}</p>
            <p className="modal-line">
              {S.backpack.owned(mine.length)}
              {mine.length > 0 ? mine.map((i) => tileAt(i).name).join(", ") : ` ${S.backpack.none}`}
            </p>
          </>
        ) : (
          <p className="modal-line">{S.viewer.spectator}</p>
        )}
        <div className="btn-row">
          <button className="primary" onClick={onClose}>
            {S.common.close}
          </button>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Xây dựng & cầm cố

export function ManageModal({ onClose }: { onClose: () => void }) {
  const game = useStore((s) => s.game);
  const dispatch = useStore((s) => s.dispatch);
  const v = useViewer();
  if (!game || !v.player) return null;
  // building and mortgaging are actions: only on the viewer's own turn (otherwise the list is read-only)
  const cur = v.player;
  const act = v.isMyTurn;
  const mine = ownedTiles(game, cur.id);
  return (
    <div className="modal-mask" onClick={onClose}>
      <div className="panel modal wide" onClick={(e) => e.stopPropagation()}>
        <Corners />
        <h3>🏗️ {S.manage.title(cur.name, cur.cash)}</h3>
        {mine.length === 0 && <p className="modal-line">{S.manage.none}</p>}
        <div className="manage-list">
          {mine.map((i) => {
            const t = tileAt(i);
            const ts = game.tiles[i];
            const uc = unmortgageCost(i);
            return (
              <div key={i} className="manage-item">
                <span
                  className="group-tag"
                  style={{
                    background: t.group ? GROUP_META[t.group].color : "#8899bb",
                    color: t.group ? GROUP_META[t.group].color : "#8899bb",
                  }}
                />
                <span className="manage-name">
                  {t.name}
                  {ts.mortgaged && ` ${S.manage.mortgaged}`}
                  {ts.protectedRounds > 0 && (
                    <em className="wu-prot-chip on wu-inline">{S.property.protection(ts.protectedRounds)}</em>
                  )}
                  {squadsTotal(ts.garrison) > 0 && (
                    <em className="wu-prot-chip wu-inline">{S.property.garrisonCount(squadsTotal(ts.garrison))}</em>
                  )}
                  {t.kind === "street" && ts.houses > 0 && (
                    <em className="manage-level">
                      {" · "}
                      {ts.houses === 5 ? `🏰 ${S.manage.fortress}` : S.manage.towers(ts.houses)}
                    </em>
                  )}
                </span>
                <span className="manage-actions">
                  {act && !game.pending && canBuild(game, cur, i) && (
                    <button onClick={() => dispatch({ type: "build", tile: i })}>
                      {ts.houses === 4 ? S.manage.upgradeFortress : S.manage.upgrade}{" "}
                      {money(t.houseCost ?? 0)}
                    </button>
                  )}
                  {act && canSellHouse(game, cur, i) && (
                    <button onClick={() => dispatch({ type: "sellHouse", tile: i })}>
                      {S.manage.sell} +{money(Math.floor((t.houseCost ?? 0) / 2))}
                    </button>
                  )}
                  {act && canMortgage(game, cur, i) && (
                    <button onClick={() => dispatch({ type: "mortgage", tile: i })}>
                      {S.manage.mortgage} +{money(mortgageValue(i))}
                    </button>
                  )}
                  {act && ts.mortgaged && cur.cash >= uc && !game.pending && (
                    <button onClick={() => dispatch({ type: "unmortgage", tile: i })}>
                      {S.manage.redeem} -{money(uc)}
                    </button>
                  )}
                </span>
              </div>
            );
          })}
        </div>
        <div className="btn-row">
          <button className="primary" onClick={onClose}>
            {S.common.done}
          </button>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Giao dịch

function TradeModalInner({
  game,
  me,
  isMyTurn,
  onClose,
}: {
  game: GameState;
  me: Player;
  isMyTurn: boolean;
  onClose: () => void;
}) {
  const dispatch = useStore((s) => s.dispatch);
  const [target, setTarget] = useState<number>(-1);
  const [cashFrom, setCashFrom] = useState(0);
  const [cashTo, setCashTo] = useState(0);
  const [tilesFrom, setTilesFrom] = useState<number[]>([]);
  const [tilesTo, setTilesTo] = useState<number[]>([]);

  const others = game.players.filter((p) => p.id !== me.id && !p.bankrupt);
  const partner = target >= 0 ? game.players[target] : null;

  const toggle = (list: number[], set: (v: number[]) => void, i: number) =>
    set(list.includes(i) ? list.filter((x) => x !== i) : [...list, i]);

  const offer: TradeOffer = {
    from: me.id,
    to: target,
    cashFrom,
    cashTo,
    tilesFrom,
    tilesTo,
  };
  const canSubmit =
    partner !== null &&
    (cashFrom > 0 || cashTo > 0 || tilesFrom.length > 0 || tilesTo.length > 0) &&
    validTrade(game, offer);

  const tileChecks = (ownerId: number, sel: number[], set: (v: number[]) => void) =>
    ownedTiles(game, ownerId).map((i) => (
      <label key={i} className="trade-tile">
        <input
          type="checkbox"
          checked={sel.includes(i)}
          onChange={() => toggle(sel, set, i)}
        />
        {tileAt(i).name}
        {game.tiles[i].houses > 0 || game.tiles[i].mortgaged ? ` ${S.trade.notTradable}` : ""}
      </label>
    ));

  return (
    <div className="modal-mask" onClick={onClose}>
      <div className="panel modal wide" onClick={(e) => e.stopPropagation()}>
        <Corners />
        <h3>🤝 {S.trade.title}</h3>
        <div className="setup-row">
          {S.trade.partner}:
          {others.map((p) => (
            <button
              key={p.id}
              className={target === p.id ? "primary" : ""}
              onClick={() => {
                setTarget(p.id);
                setTilesTo([]);
              }}
            >
              {p.name}
            </button>
          ))}
        </div>
        {partner && (
          <>
            <div className="trade-cols">
              <div>
                <h4>{S.trade.youGive}</h4>
                <label>
                  {S.trade.gold}:
                  <input
                    type="number"
                    min={0}
                    max={me.cash}
                    value={cashFrom}
                    onChange={(e) => setCashFrom(Math.max(0, Number(e.target.value)))}
                  />
                </label>
                {tileChecks(me.id, tilesFrom, setTilesFrom)}
              </div>
              <div>
                <h4>{S.trade.theyGive(partner.name)}</h4>
                <label>
                  {S.trade.gold}:
                  <input
                    type="number"
                    min={0}
                    max={partner.cash}
                    value={cashTo}
                    onChange={(e) => setCashTo(Math.max(0, Number(e.target.value)))}
                  />
                </label>
                {tileChecks(partner.id, tilesTo, setTilesTo)}
              </div>
            </div>
            <div className="btn-row" style={{ marginTop: 10 }}>
              <button
                className="primary"
                disabled={!canSubmit || !isMyTurn}
                onClick={() => {
                  dispatch({ type: "proposeTrade", offer });
                  onClose();
                }}
              >
                {S.trade.propose}
              </button>
              <button onClick={onClose}>{S.trade.cancel}</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export function TradeModal({ onClose }: { onClose: () => void }) {
  const game = useStore((s) => s.game);
  const v = useViewer();
  if (!game || !v.player) return null;
  return <TradeModalInner game={game} me={v.player} isMyTurn={v.isMyTurn} onClose={onClose} />;
}

/** Đề nghị giao dịch nhận được (khi người chơi là bên nhận) */
export function TradeResponseModal() {
  const game = useStore((s) => s.game);
  const dispatch = useStore((s) => s.dispatch);
  const v = useViewer();
  if (!game || !game.trade) return null;
  const tr = game.trade;
  // only the trade's recipient answers it (an AI recipient answers by itself)
  if (!v.isMyDecision) return null;
  const from = game.players[tr.from];
  const names = (ids: number[]) => ids.map((i) => tileAt(i).name).join(", ") || S.tradeResponse.none;
  return (
    <div className="modal-mask">
      <div className="panel modal">
        <Corners />
        <h3>🤝 {S.tradeResponse.title}</h3>
        <p className="modal-line">
          <b style={{ color: from.color }}>{from.name}</b> {S.tradeResponse.proposes}
        </p>
        <p className="modal-line">
          {S.tradeResponse.theyGive}: {money(tr.cashFrom)} + {names(tr.tilesFrom)}
          <br />
          {S.tradeResponse.youGive}: {money(tr.cashTo)} + {names(tr.tilesTo)}
        </p>
        <div className="btn-row">
          <button className="primary" onClick={() => dispatch({ type: "acceptTrade" })}>
            {S.tradeResponse.accept}
          </button>
          <button onClick={() => dispatch({ type: "rejectTrade" })}>{S.tradeResponse.reject}</button>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Văn tự lãnh địa (deed)

/** Deed card of one tile: shared by the buy/auction modals and the land wiki. */
export function PropertyCard({ game, index }: { game: GameState; index: number }) {
  const t = tileAt(index);
  const ts = game.tiles[index];
  const zone = t.group ? ZONE_META[GROUP_META[t.group].zone] : null;
  const headColor = zone?.color ?? "#5a6b8f";
  return (
    <div className="property-card">
      <Corners size={26} />
      <div
        className="property-head"
        style={{
          background: `linear-gradient(170deg, ${headColor}, ${headColor}cc)`,
        }}
      >
        <span className="property-kicker">{S.property.deedTitle}</span>
        {t.name}
        {zone && <div className="property-zone">{zone.label}</div>}
      </div>
      <div className="property-body">
        {t.kind === "street" && t.rents ? (
          <table className="rent-table">
            <tbody>
              <tr>
                <td>{S.property.emptyLand(money(t.rents[0] * 2))}</td>
                <td>{money(t.rents[0])}</td>
              </tr>
              {[1, 2, 3, 4].map((lv) => (
                <tr key={lv}>
                  <td>{S.property.level(lv)}</td>
                  <td>{money(t.rents![lv])}</td>
                </tr>
              ))}
              <tr>
                <td>🏰 {S.property.fortress}</td>
                <td>{money(t.rents[5])}</td>
              </tr>
              <tr>
                <td>{S.property.upgradeCost}</td>
                <td>{money(t.houseCost ?? 0)}</td>
              </tr>
            </tbody>
          </table>
        ) : t.kind === "railroad" ? (
          <div>{S.property.railroad}</div>
        ) : t.kind === "utility" ? (
          <div>{S.property.utility}</div>
        ) : null}
        <div className="property-mortgage">{S.property.mortgageValue(money(mortgageValue(index)))}</div>
        {ts.owner !== null && (
          <div>
            {S.property.owner(game.players[ts.owner].name)} · {S.property.currentRent(money(rentOf(game, index)))}
          </div>
        )}
        {(ts.protectedRounds > 0 || (ts.owner !== null && ts.garrison.length > 0)) && (
          <div className="wu-deed-status">
            {ts.protectedRounds > 0 && <span className="wu-prot-chip on">{S.property.protection(ts.protectedRounds)}</span>}
            {ts.owner !== null && squadsTotal(ts.garrison) > 0 && (
              <span className="wu-prot-chip">{S.property.garrisonCount(squadsTotal(ts.garrison))}</span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
