import { useEffect, useState } from "react";
import { rulesOf } from "../game/rules";
import { tileAt } from "../game/board";
import { useStore } from "../store";
import { Corners } from "./Ornaments";
import { money } from "./strings";
import { useFxSettled } from "./useFxSettled";
import { useGameClock } from "./useGameClock";
import { useViewer } from "./viewer";
import { PropertyCard } from "./Modals";
import { buyTiers, type BuyTier } from "./buyTiers";
import "./buymodal.css";

function tierName(houses: number): string {
  return houses === 0 ? "Đất" : `Nhà ${houses}`;
}

function tierPrice(tier: BuyTier): string {
  return tier.houses === 0 ? money(tier.totalPrice) : `+${money(tier.extraCost)}`;
}

export function BuyModal() {
  const game = useStore((s) => s.game);
  const dispatch = useStore((s) => s.dispatch);
  const v = useViewer();
  const buyPending = game?.pending?.type === "buy" ? game.pending : null;
  const ready = useFxSettled(buyPending !== null);
  const { turnSecondsLeft } = useGameClock();
  const [selectedHouses, setSelectedHouses] = useState(0);
  const [viewingBoard, setViewingBoard] = useState(false);

  const tileIndex = buyPending?.tile ?? null;
  useEffect(() => {
    setSelectedHouses(0);
    setViewingBoard(false);
  }, [tileIndex]);

  if (!game || !buyPending || !ready || !v.isMyDecision) return null;

  const player = game.players[game.current];
  const tile = tileAt(buyPending.tile);
  const tiers = buyTiers(game, tile.index, player.cash);
  const selectedTier = tiers[selectedHouses] ?? tiers[0];
  const hasTiers = tiers.length > 1;

  const chooseTier = (houses: number) => {
    const tier = tiers[houses];
    if (tier && tier.locked === null) setSelectedHouses(houses);
  };

  const moveTier = (delta: number) => {
    let next = selectedHouses;
    for (let step = 0; step < tiers.length; step += 1) {
      next = (next + delta + tiers.length) % tiers.length;
      if (tiers[next]?.locked === null) {
        chooseTier(next);
        return;
      }
    }
  };

  const buy = () => {
    if (selectedTier.locked !== null) return;
    dispatch(selectedTier.houses > 0 ? { type: "buy", houses: selectedTier.houses } : { type: "buy" });
  };

  const holdStart = () => setViewingBoard(true);
  const holdEnd = () => setViewingBoard(false);

  return (
    <div className={`modal-mask buy-modal-mask${viewingBoard ? " buy-viewing-board" : ""}`}>
      <div className="panel modal buy-modal" aria-label={`Mua ${tile.name}`}>
        <Corners />
        <div className="buy-modal-title">
          <h3>Mua lãnh địa · {tile.name}</h3>
          {rulesOf(game).turnSeconds !== null && turnSecondsLeft !== null && (
            <span className="buy-turn-chip" role="timer" aria-label={`Còn ${turnSecondsLeft} giây`}>
              {turnSecondsLeft}s
            </span>
          )}
        </div>
        <div className="buy-modal-scroll">
          <PropertyCard game={game} index={tile.index} />
        </div>
        {/* Quyết định luôn nằm ngoài vùng cuộn: chỉ thẻ thông tin đất mới cuộn */}
        <div className="buy-decision">
          {hasTiers && (
            <>
              <div className="buy-tiers" role="radiogroup" aria-label="Chọn bậc mua">
                {tiers.map((tier) => {
                  const selected = tier.houses === selectedHouses;
                  return (
                    <label
                      className={`buy-tier${selected ? " selected" : ""}${tier.locked ? " locked" : ""}`}
                      key={tier.houses}
                      title={tier.locked === "firstRound" ? "Chưa mở ở vòng đầu" : tier.locked === "funds" ? "Không đủ vàng" : undefined}
                    >
                      <input
                        type="radio"
                        name="buy-tier"
                        value={tier.houses}
                        checked={selected}
                        disabled={tier.locked !== null}
                        onChange={() => chooseTier(tier.houses)}
                        onKeyDown={(event) => {
                          if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
                            event.preventDefault();
                            moveTier(event.key === "ArrowRight" ? 1 : -1);
                          }
                        }}
                      />
                      <span className="buy-tier-name">{tierName(tier.houses)}</span>
                      <span className="buy-tier-price">{tierPrice(tier)}</span>
                      {selected && <span className="buy-tier-current">Xây tới đây</span>}
                      {tier.locked === "firstRound" && <span className="buy-tier-reason">Chưa mở ở vòng đầu</span>}
                      {tier.locked === "funds" && <span className="buy-tier-reason">Không đủ vàng</span>}
                    </label>
                  );
                })}
              </div>
              <div className="buy-progress" role="progressbar" aria-valuemin={0} aria-valuemax={4} aria-valuenow={selectedTier.houses} aria-label={`Đang xây tới ${tierName(selectedTier.houses)}`}>
                {tiers.map((tier) => <span className={tier.houses <= selectedTier.houses ? "filled" : ""} key={tier.houses} />)}
              </div>
              <div className="buy-summary">
                <span>Gồm {Array.from({ length: selectedTier.houses + 1 }, (_, i) => tierName(i)).join(" + ")}</span>
                <span>Tiền thuê: <b>{money(selectedTier.rent)}</b></span>
              </div>
            </>
          )}
          {!hasTiers && <p className="buy-summary buy-summary-simple">Giá mua: <b>{money(selectedTier.totalPrice)}</b></p>}
        </div>
        <div className="buy-modal-actions">
          <div className="btn-row buy-action-row">
            <button type="button" onClick={() => dispatch({ type: "declineBuy" })}>Bỏ qua</button>
            <button type="button" className="primary buy-submit" disabled={selectedTier.locked !== null} onClick={buy}>
              {selectedTier.houses === 0 ? "Mua đất" : `Mua tới Nhà ${selectedTier.houses}`} · {money(selectedTier.totalPrice)}
            </button>
          </div>
          <p className="buy-cash-note">Vàng của bạn: {money(player.cash)} → còn lại {money(player.cash - selectedTier.totalPrice)} sau khi mua</p>
          <button
            type="button"
            className="buy-hold-button"
            aria-pressed={viewingBoard}
            onPointerDown={holdStart}
            onPointerUp={holdEnd}
            onPointerCancel={holdEnd}
            onPointerLeave={holdEnd}
            onKeyDown={(event) => {
              if (event.key === " " || event.key === "Enter") {
                event.preventDefault();
                holdStart();
              }
            }}
            onKeyUp={(event) => {
              if (event.key === " " || event.key === "Enter") holdEnd();
            }}
            onBlur={holdEnd}
          >
            Giữ để xem bàn cờ
          </button>
        </div>
      </div>
    </div>
  );
}
