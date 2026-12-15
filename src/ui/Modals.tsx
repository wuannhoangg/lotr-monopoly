// Bảng hộp thoại (giấy da trung cổ): mua đất / đấu giá / thẻ bài / hành trang / xây dựng / giao dịch / kết thúc
import { useEffect, useState } from "react";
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
import type { GameState, TradeOffer } from "../game/types";
import { squadsTotal } from "../game/units";
import { DECK_INFO, S, money } from "./strings";
import { Corners } from "./Ornaments";
import { useFxSettled } from "./useFxSettled";

// ---------------------------------------------------------------- Mua đất

export function BuyModal() {
  const game = useStore((s) => s.game);
  const dispatch = useStore((s) => s.dispatch);
  const ready = useFxSettled(game?.pending?.type === "buy");
  if (!game || game.pending?.type !== "buy" || !ready) return null;
  const cur = currentPlayer(game);
  if (cur.isAI) return null;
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
  const ready = useFxSettled(game?.pending?.type === "auction");
  if (!game || game.pending?.type !== "auction" || !ready) return null;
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

export function CardToast() {
  const game = useStore((s) => s.game);
  const lastCard = game?.lastCard ?? null;
  const seq = game?.logSeq ?? 0;
  // Cache the latest card locally so it stays visible for 4 s (engine clears lastCard on endTurn)
  const [shown, setShown] = useState<{ deck: "chance" | "community"; text: string } | null>(
    null,
  );
  useEffect(() => {
    if (!lastCard) return;
    setShown({ deck: lastCard.deck, text: lastCard.text });
    const t = setTimeout(() => setShown(null), 4500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seq]);
  if (!shown) return null;
  const isChance = shown.deck === "chance";
  const deck = isChance ? DECK_INFO.chance : DECK_INFO.community;
  return (
    <div
      className={"drawn-card toast-card " + (isChance ? "chance" : "community")}
      onClick={() => setShown(null)}
      title="Bấm để đóng"
    >
      <Corners size={22} />
      <div className="card-symbol">{deck.symbol}</div>
      <div className="card-deck">{deck.title}</div>
      <div className="card-text">{shown.text}</div>
    </div>
  );
}

/** "Card" button: view the card drawn this turn */
export function CardModal({ onClose }: { onClose: () => void }) {
  const game = useStore((s) => s.game);
  if (!game) return null;
  const card = game.lastCard;
  return (
    <div className="modal-mask" onClick={onClose}>
      <div className="panel modal" onClick={(e) => e.stopPropagation()}>
        <Corners />
        <h3>🃏 {S.card.drawnTitle}</h3>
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
  if (!game) return null;
  const cur = currentPlayer(game);
  const mine = ownedTiles(game, cur.id);
  return (
    <div className="modal-mask" onClick={onClose}>
      <div className="panel modal" onClick={(e) => e.stopPropagation()}>
        <Corners />
        <h3>🎒 {S.backpack.title(cur.name)}</h3>
        <p className="modal-line">
          {S.backpack.gold} <b className="gold-text">{money(cur.cash)}</b> · {S.backpack.netWorth}{" "}
          {money(netWorth(game, cur))}
        </p>
        <p className="modal-line">{S.backpack.jailCards(cur.jailCards)}</p>
        <p className="modal-line">
          {S.backpack.owned(mine.length)}
          {mine.length > 0 ? mine.map((i) => tileAt(i).name).join(", ") : ` ${S.backpack.none}`}
        </p>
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
  if (!game) return null;
  const cur = currentPlayer(game);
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
                  {canBuild(game, cur, i) && (
                    <button onClick={() => dispatch({ type: "build", tile: i })}>
                      {ts.houses === 4 ? S.manage.upgradeFortress : S.manage.upgrade}{" "}
                      {money(t.houseCost ?? 0)}
                    </button>
                  )}
                  {canSellHouse(game, cur, i) && (
                    <button onClick={() => dispatch({ type: "sellHouse", tile: i })}>
                      {S.manage.sell} +{money(Math.floor((t.houseCost ?? 0) / 2))}
                    </button>
                  )}
                  {canMortgage(game, cur, i) && (
                    <button onClick={() => dispatch({ type: "mortgage", tile: i })}>
                      {S.manage.mortgage} +{money(mortgageValue(i))}
                    </button>
                  )}
                  {ts.mortgaged && cur.cash >= uc && !game.pending && (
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

function TradeModalInner({ game, onClose }: { game: GameState; onClose: () => void }) {
  const dispatch = useStore((s) => s.dispatch);
  const me = currentPlayer(game);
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
                disabled={!canSubmit}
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
  if (!game) return null;
  return <TradeModalInner game={game} onClose={onClose} />;
}

/** Đề nghị giao dịch nhận được (khi người chơi là bên nhận) */
export function TradeResponseModal() {
  const game = useStore((s) => s.game);
  const dispatch = useStore((s) => s.dispatch);
  if (!game || !game.trade) return null;
  const tr = game.trade;
  const to = game.players[tr.to];
  if (to.isAI) return null;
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

function PropertyCard({ game, index }: { game: GameState; index: number }) {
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
