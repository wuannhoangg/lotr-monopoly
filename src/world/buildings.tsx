// Buildings on the tiles: levels 1-4 = the same medieval house, repeated in a neat row on the lot just outside the
// card (they never cover its text); level 5 = one castle on the lot centre. Offsets come from positions.ts. Every tile uses the same
// two models, drawn as InstancedMeshes (one draw call per model part for the whole board).
import { useMemo } from "react";
import * as THREE from "three";
import type { GameState } from "../game/types";
import { castleOffset, houseOffset, tileCenter } from "../components/positions";
import { InstancedProp } from "./models/prop";
import { CARD_Y } from "./tileGeo";

export const HOUSE_ROLE = "prop_hut_thatch" as const; // medieval thatch house, the lightest house model
export const CASTLE_ROLE = "prop_fortress" as const;
const HOUSE_H = 0.62; // world height of one house
const CASTLE_H = 0.74; // largest horizontal extent (fit span): keeps the footprint on the lot

export function Buildings({ game }: { game: GameState }) {
  const key = game.tiles.map((t) => t.houses).join("");
  const { houses, castles } = useMemo(() => {
    const houses: THREE.Matrix4[] = [];
    const castles: THREE.Matrix4[] = [];
    for (let i = 0; i < game.tiles.length; i++) {
      const n = game.tiles[i].houses;
      if (n <= 0) continue;
      const c = tileCenter(i);
      if (n >= 5) {
        const o = castleOffset(i);
        castles.push(new THREE.Matrix4().makeTranslation(c.x + o.dx, CARD_Y, c.z + o.dz));
        continue;
      }
      for (let k = 0; k < n; k++) {
        const o = houseOffset(i, k, n);
        houses.push(new THREE.Matrix4().makeTranslation(c.x + o.dx, CARD_Y, c.z + o.dz));
      }
    }
    return { houses, castles };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return (
    <>
      <InstancedProp role={HOUSE_ROLE} h={HOUSE_H} matrices={houses} castShadow />
      <InstancedProp role={CASTLE_ROLE} h={CASTLE_H} fit="span" matrices={castles} castShadow />
    </>
  );
}
