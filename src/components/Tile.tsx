// Hover / focus card: the full name, price, rent and owner of one tile, floated above the pieces. The tile itself
// is the 2D card painted in world/tileCards.ts; this is the only per-tile 3D object left.
import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { BOARD } from "../game/board";
import type { GameState } from "../game/types";
import { tileCenter } from "./positions";
import { labelTexture } from "../world/assets";
import { labelFade } from "../world/tileGeo";

const noRaycast = () => {};
const INFO_Y = 3.7; // above the piece heads

export function TileInfo({ index, game }: { index: number; game: GameState }) {
  const t = BOARD[index];
  const ts = game.tiles[index];
  const owner = ts.owner !== null ? game.players[ts.owner] : null;
  const matRef = useRef<THREE.SpriteMaterial>(null);

  const lines: string[] = [];
  if (t.price) {
    const rent = t.rents ? `   ·   Thuê ◈ ${t.rents[Math.min(5, ts.houses)]}` : "";
    lines.push(`◈ ${t.price}${rent}`);
    lines.push(owner ? `Chủ: ${owner.name}` : "Chưa có chủ");
  } else if (t.kind === "tax" && t.taxAmount) {
    lines.push(`Thuế ◈ ${t.taxAmount}`);
  }
  if (ts.mortgaged) lines.push("Đang thế chấp");
  if (ts.protectedRounds > 0) lines.push(`🛡 Bảo hộ ${ts.protectedRounds} vòng`);
  const key = `info:${index}:${lines.join("|")}`;
  const tex = useMemo(
    () =>
      labelTexture(key, 1024, 512, [
        { text: t.name, size: 96, color: "#fff6dc", wrap: true },
        ...lines.map((l) => ({ text: l, size: 68, color: "#ffd76e" })),
      ]),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key],
  );

  useFrame(() => {
    if (matRef.current) matRef.current.opacity = labelFade.value;
  });

  const c = tileCenter(index);
  return (
    <sprite raycast={noRaycast} position={[c.x, INFO_Y, c.z]} scale={[5.8, 2.9, 1]} renderOrder={20}>
      <spriteMaterial ref={matRef} map={tex} transparent depthTest={false} depthWrite={false} toneMapped={false} />
    </sprite>
  );
}
