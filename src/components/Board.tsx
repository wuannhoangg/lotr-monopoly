// Board: oak slab, stone plinth and corner landmarks (world/frame), the centre diorama (City), the 40 flat 2D tile
// cards on one batched mesh (world/tileCards: one canvas atlas, repainted per changed cell), the buildings (1-4
// houses, 5 = castle), and the hover / focus info card. Hover is read from the card mesh's face index.
import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import type { ThreeEvent } from "@react-three/fiber";
import { cinematicLevel } from "../fx/cinematic";
import { useStore } from "../store";
import { BOARD } from "../game/board";
import type { GameState } from "../game/types";
import { cellSize, tileCenter } from "./positions";
import { TileInfo } from "./Tile";
import { City } from "./City";
import { BoardFrame } from "../world/frame";
import { Buildings } from "../world/buildings";
import { TileAtlas, cellUV } from "../world/tileCards";
import { CARD_Y, GLOW, labelFade } from "../world/tileGeo";

/** One quad per cell (two triangles, index order = cell order): the card plus the glow margin, UVs into its atlas
 *  rectangle. Each cell has its own size (row, corner or column card). */
function buildCardGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i < BOARD.length; i++) {
    const c = tileCenter(i);
    const s = cellSize(i);
    const hx = s.w / 2 + GLOW;
    const hz = s.d / 2 + GLOW;
    const { u0, u1, vTop, vBot } = cellUV(i);
    const base = pos.length / 3;
    // TL, BL, TR, BR as seen from above (normal +Y); atlas row 0 is the far edge of the card (screen top)
    pos.push(c.x - hx, CARD_Y, c.z - hz, c.x - hx, CARD_Y, c.z + hz, c.x + hx, CARD_Y, c.z - hz, c.x + hx, CARD_Y, c.z + hz);
    uv.push(u0, vTop, u0, vBot, u1, vTop, u1, vBot);
    idx.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

export function Board({ game }: { game: GameState }) {
  // info card: under the pointer, else the tile tapped last (touch has no hover), else the last move's tile
  const [hovered, setHovered] = useState<number | null>(null);
  const [pinned, setPinned] = useState<number | null>(null);
  // pointer-down position: a click only inspects when the pointer barely moved (never after a camera pan/rotate)
  const downRef = useRef<{ x: number; y: number } | null>(null);
  const focus = game.lastMove?.to ?? null;
  const atlas = useMemo(() => new TileAtlas(), []);
  useEffect(() => () => atlas.dispose(), [atlas]);
  // repaint only the cells whose key changed (owner, rent, mortgage, protection, garrison count)
  useMemo(() => atlas.update(game), [atlas, game]);

  const geometry = useMemo(() => buildCardGeometry(), []);
  const material = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        map: atlas.texture,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
      }),
    [atlas],
  );

  // labels dim while a battle or spell cinematic plays
  useFrame(() => {
    labelFade.value = 1 - 0.8 * cinematicLevel();
  });

  const info = hovered ?? pinned ?? focus;
  return (
    <group>
      <BoardFrame />
      <City />
      <mesh
        geometry={geometry}
        material={material}
        onPointerMove={(e: ThreeEvent<PointerEvent>) => {
          if (e.faceIndex == null) return;
          setHovered(Math.floor(e.faceIndex / 2));
        }}
        onPointerDown={(e: ThreeEvent<PointerEvent>) => {
          if (e.faceIndex == null) return;
          downRef.current = { x: e.clientX, y: e.clientY };
          const i = Math.floor(e.faceIndex / 2);
          setPinned((p) => (p === i ? null : i));
        }}
        onClick={(e: ThreeEvent<MouseEvent>) => {
          if (e.faceIndex == null) return;
          const d = downRef.current;
          downRef.current = null;
          if (!d || Math.hypot(e.clientX - d.x, e.clientY - d.y) >= 10) return;
          e.stopPropagation();
          useStore.getState().setInspectedTile(Math.floor(e.faceIndex / 2));
        }}
        onPointerOut={() => setHovered(null)}
      />
      <Buildings game={game} />
      {info !== null && info !== undefined && <TileInfo index={info} game={game} />}
    </group>
  );
}
