// Board geometry (world units). 40 cells around a RECTANGLE (about 1.75:1), index 0 = Go at the bottom-right corner,
// the ring runs toward -x along the bottom row, up the left column, along the top row, and down the right column.
//   bottom row z = +HZ : cells 0-10 (11 incl. both corners)   left column x = -HX : cells 10-20 (9 inner)
//   top row    z = -HZ : cells 20-30 (11 incl. both corners)  right column x = +HX : cells 30-40 (9 inner)
// Corner cells are CORNER_W x ROW_D. Row cells are TILE_W x ROW_D (landscape). Column cells are CORNER_W (depth,
// along x) x COL_L (length, along z), so their text stays screen-upright on every side.
import * as THREE from "three";

export const TILE_W = 3.0; // x-width of a top/bottom row cell
export const CORNER_W = 4.5; // x-width of a corner cell, and the depth (x) of a column cell
export const ROW_D = 3.3; // z-depth of a row cell and of a corner cell
export const COL_L = 1.72; // z-length of a column cell
/** Centre x / z of the corner cells: the ring is a rectangle with these half sizes (width 31.5, depth 18). */
export const HX = (CORNER_W + 9 * TILE_W) / 2;
export const HZ = (ROW_D + 9 * COL_L) / 2;
/** Half width / half depth of the ring's outer edge (card edges). */
export const RING_HX = HX + CORNER_W / 2;
export const RING_HZ = HZ + ROW_D / 2;

/** Centre of cell `index` (0-39). */
export function tileCenter(index: number): { x: number; z: number } {
  const i = ((index % 40) + 40) % 40;
  if (i <= 10) {
    if (i === 0) return { x: HX, z: HZ };
    if (i === 10) return { x: -HX, z: HZ };
    return { x: HX - CORNER_W / 2 - TILE_W / 2 - (i - 1) * TILE_W, z: HZ };
  }
  if (i <= 20) {
    if (i === 20) return { x: -HX, z: -HZ };
    return { x: -HX, z: HZ - ROW_D / 2 - COL_L / 2 - (i - 11) * COL_L };
  }
  if (i <= 30) {
    if (i === 30) return { x: HX, z: -HZ };
    if (i === 20) return { x: -HX, z: -HZ };
    return { x: -HX + CORNER_W / 2 + TILE_W / 2 + (i - 21) * TILE_W, z: -HZ };
  }
  return { x: HX, z: -HZ + ROW_D / 2 + COL_L / 2 + (i - 31) * COL_L };
}

export type CellKind = "row" | "corner" | "column";

/** Card size of a cell: x-extent (w) and z-extent (d) in world units (the printed card, without the glow margin). */
export function cellSize(index: number): { w: number; d: number; kind: CellKind } {
  const i = ((index % 40) + 40) % 40;
  if (i % 10 === 0) return { w: CORNER_W, d: ROW_D, kind: "corner" };
  if (i < 10 || (i > 20 && i < 30)) return { w: TILE_W, d: ROW_D, kind: "row" };
  return { w: CORNER_W, d: COL_L, kind: "column" };
}

/** Outward sign of a cell's side: +1 for the right column (x), bottom row (z) etc. */
function outward(index: number): { x: number; z: number } {
  const c = tileCenter(index);
  return { x: Math.sign(c.x) || 0, z: Math.sign(c.z) || 0 };
}

/** Offset of house k of n on a cell (world, relative to the cell centre). Houses stand on the lot just OUTSIDE the
 *  card, on the outer edge of the ring, so the printed card (name, price, image) stays clear. */
export function houseOffset(index: number, k: number, n: number): { dx: number; dz: number } {
  const s = cellSize(index);
  const o = outward(index);
  if (s.kind === "column") {
    return { dx: o.x * (CORNER_W / 2 + LOT_GAP), dz: (k - (n - 1) / 2) * HOUSE_PITCH };
  }
  return { dx: (k - (n - 1) / 2) * HOUSE_PITCH, dz: o.z * (ROW_D / 2 + LOT_GAP) };
}
/** Gap between a card's outer edge and the centre of the lot row (houses are about 0.5 wide). */
export const LOT_GAP = 0.42;
export const HOUSE_PITCH = 0.5;

/** Offset of the level-5 castle on a cell (the lot centre). */
export function castleOffset(index: number): { dx: number; dz: number } {
  return houseOffset(index, 0, 1);
}

/** Piece slot offset (0-5) from the cell centre. Six slots keep up to six pieces on one tile clear of the printed
 *  card text. Row cards print the text plate on their +z half, so the 3+3 staggered grid sits on the -z picture
 *  area. Corner and column cards keep text on their +x side, so they use a 2x3 grid on the -x picture strip.
 *  The lower scale when several pieces share a tile (Piece.tsx `crowdScale`) keeps their base discs apart. */
export function pieceSlotOffset(index: number, slot: number): { dx: number; dz: number } {
  const s = cellSize(index);
  const k = ((slot % 6) + 6) % 6;
  if (s.kind === "row") {
    // Row cards (3.0 x 3.3): two staggered rows of three, all on the picture half (z <= +0.07 is text-free).
    // Slots start at opposite corners so two pieces on a tile stand well apart.
    const slots: readonly [number, number][] = [
      [-1.025, -1.16],
      [1.025, -0.4],
      [0.615, -1.16],
      [-0.615, -0.4],
      [-0.205, -1.16],
      [0.205, -0.4],
    ];
    const [dx, dz] = slots[k];
    return { dx, dz };
  }
  if (s.kind === "corner") {
    // Corner cards (4.5 x 3.3): 2 columns x 3 rows on the -x picture strip (x in [-2.18, -0.30]).
    const col = k % 2;
    const row = Math.floor(k / 2);
    return { dx: col === 0 ? -1.72 : -0.78, dz: -1.05 + row * 1.05 };
  }
  // Column cards (4.5 deep x 1.72 long): 2 columns x 3 rows on the -x picture strip, inside the legacy ±0.42
  // bounds while adding a middle row for the fifth and sixth piece.
  const slots: readonly [number, number][] = [
    [-1.72, -0.4],
    [-1.16, 0.4],
    [-1.16, -0.4],
    [-1.72, 0.4],
    [-1.72, 0],
    [-1.16, 0],
  ];
  const [dx, dz] = slots[k];
  return { dx, dz };
}

/** Piece anchor on cell `index` for slot 0-5 (world position on the board surface). */
export function tileAnchor(index: number, slot = 0): THREE.Vector3 {
  const c = tileCenter(index);
  const o = pieceSlotOffset(index, slot);
  return new THREE.Vector3(c.x + o.dx, 0, c.z + o.dz);
}

/** Inward unit vector (toward the board centre) of cell `index`. */
export function inwardDir(index: number): { dx: number; dz: number } {
  const a = tileCenter(index);
  const len = Math.hypot(a.x, a.z) || 1;
  return { dx: -a.x / len, dz: -a.z / len };
}
