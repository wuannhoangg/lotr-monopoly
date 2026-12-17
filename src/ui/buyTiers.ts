import { tileAt } from "../game/board";
import { rulesOf } from "../game/rules";
import type { GameState } from "../game/types";

export type BuyTier = {
  houses: number;
  extraCost: number;
  totalPrice: number;
  rent: number;
  locked: null | "firstRound" | "funds";
};

/** The engine allows only two pre-built house levels during the opening round. */
export function maxFirstRoundHouses(game: GameState): number {
  const alivePlayers = game.players.filter((player) => !player.bankrupt).length;
  return game.turnNumber <= alivePlayers ? 2 : 4;
}

export function buyTiers(game: GameState, tileIndex: number, cash: number): BuyTier[] {
  const tile = tileAt(tileIndex);
  const price = tile.price ?? 0;
  const canBuildAtPurchase = rulesOf(game).buyWithHouses && tile.kind === "street" && tile.rents && tile.houseCost !== undefined;

  if (!canBuildAtPurchase) {
    return [
      {
        houses: 0,
        extraCost: 0,
        totalPrice: price,
        rent: tile.rents?.[0] ?? 0,
        locked: cash < price ? "funds" : null,
      },
    ];
  }

  const maxHouses = maxFirstRoundHouses(game);
  const houseCost = tile.houseCost ?? 0;
  return Array.from({ length: 5 }, (_, houses): BuyTier => {
    const extraCost = houses * houseCost;
    const totalPrice = price + extraCost;
    const locked = houses > maxHouses ? "firstRound" : cash < totalPrice ? "funds" : null;
    return {
      houses,
      extraCost,
      totalPrice,
      rent: tile.rents?.[houses] ?? 0,
      locked,
    };
  });
}
