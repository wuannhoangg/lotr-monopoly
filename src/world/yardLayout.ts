// Layout of the centre yard (world units; the board centre is 0,0 and the camera sits on +z). Shared by City.tsx
// (ground, lake, plaza, path) and yardDecor.tsx (villages, camps, forest, ruins, effects). Every hand-placed item is
// listed here, so the free-space rules live in one place:
//   - decor stays 1.5 units inside the inner edge of the tile ring (SAFE_X, SAFE_Z);
//   - the plaza (volcano), the lake and the path/river/road ribbons stay clear;
//   - tall things stay out of the dice column (|x| < 2.6, z from -4 to 6): the dice are tossed there.
// The regions echo the ring: Shire tiles at the front-right, Eriador/Elves at the front-left and left, Dwarves at the
// back-left, Rohan at the back-left, Gondor at the back-centre, Mordor (green tiles) at the back-right.
import * as THREE from "three";
import { CORNER_W, HX, HZ, ROW_D } from "../components/positions";

export const YARD_HX = HX - CORNER_W / 2; // 13.5: inner edge of the column cards
export const YARD_HZ = HZ - ROW_D / 2; // 7.74: inner edge of the row cards
export const SAFE_X = YARD_HX - 1.5; // 12: decor stays this far inside the ring
export const SAFE_Z = YARD_HZ - 1.5; // 6.24

export type Pt = [number, number];
export type Place = { x: number; z: number; rot?: number; s?: number };

export const PLAZA = { rx: 6.0, rz: 3.6 };
export const LAKE = { x: -8.4, z: -2.5, rx: 2.5, rz: 1.4 };
export const PATH_START: Pt = [-11.5, 5.6];
/** The main path: starts at the front-left edge between two torches and winds to the plaza. */
export const PATH: Pt[] = [
  [-11.5, 5.6],
  [-9.3, 5.9],
  [-6.9, 5.6],
  [-4.0, 5.9],
  [-1.2, 5.0],
  [0.4, 4.1],
];
/** The river leaves the lake, runs south past Rivendell and the camp, and crosses the path at the ford. */
export const RIVER: Pt[] = [
  [-7.6, -2.6],
  [-7.7, -0.6],
  [-7.4, 1.0],
  [-6.9, 2.6],
  [-6.2, 4.0],
  [-5.7, 5.1],
  [-5.3, 6.2],
];
/** Gondor road from the plaza to the stone tower. */
export const ROAD: Pt[] = [
  [1.4, -3.3],
  [2.3, -4.1],
  [3.1, -4.9],
];
/** Shire track from the plaza along the hobbit holes. */
export const TRACK: Pt[] = [
  [4.4, 3.2],
  [6.0, 3.4],
  [8.0, 3.5],
  [9.8, 3.2],
];
/** Stepping stones where the path crosses the river. */
export const FORD: Pt[] = [
  [-5.8, 5.0],
  [-5.55, 5.45],
  [-5.3, 5.9],
];

/** Shire field (a flat coloured patch with a fence). */
export const FIELD = { x: 7.3, z: 1.6, w: 2.0, d: 1.5 };
/** Mordor zone: the cracked ground and the lava glow sit here. */
export const MORDOR = { x0: 5.6, x1: YARD_HX, z0: -YARD_HZ, z1: -1.6 };
/** Rohan pasture: a fenced rectangle (boxes) with the horses and the cow. */
export const PASTURE = { x0: -7.9, x1: -5.3, z0: -6.8, z1: -4.4 };

// ---- hand-placed items (real models, see yardDecor.tsx; the procedural stand-ins were replaced) ----------------

/** Hobbit holes on a gentle arc at the Shire corner, round doors toward the camera (+z). */
export const HOLES: Place[] = [
  { x: 7.6, z: 5.0, rot: 0.15 },
  { x: 9.9, z: 5.2, rot: -0.1 },
  { x: 11.2, z: 3.2, rot: -0.35 },
];
export const WINDMILL: Place = { x: 10.4, z: -0.2, rot: -0.3 };
export const HAYSTACK: Place = { x: 9.0, z: 0.8, rot: 0.4 };
export const HAY_BALES: Place = { x: 11.5, z: 1.3, rot: 0.2 };
/** A pumpkin patch inside the wheat field. */
export const PUMPKINS: Place = { x: 7.3, z: 1.4, rot: 0.4 };
/** The wagon on the Shire track (long axis along the track). */
export const WAGON: Place = { x: 6.6, z: 3.4, rot: Math.PI / 2 };
export const PIG: Place = { x: 9.0, z: 5.9, rot: 0.3 };
export const SCARECROW: Place = { x: 6.7, z: 2.0, rot: 0.3, s: 1.3 };
export const SIGNPOST: Place = { x: 5.3, z: 4.1, rot: 0.4, s: 1.6 };
export const SHEEP: Place[] = [
  { x: 7.6, z: -0.5, rot: 0.5, s: 2.0 },
  { x: 8.6, z: -1.2, rot: -0.3, s: 2.0 },
];

export const MORDOR_TOWER: Place = { x: 9.2, z: -4.3 };
export const DEAD_TREES: Place[] = [
  { x: 7.7, z: -2.6, s: 0.9 },
  { x: 12.0, z: -4.0, s: 1.0 },
  { x: 11.6, z: -2.1, s: 0.8 },
];
export const MORDOR_ROCKS: Place[] = [
  { x: 9.9, z: -1.9 },
  { x: 11.1, z: -5.0 },
];
/** Harad war elephant standing by the dark tower, head turned into the yard. */
export const ELEPHANT: Place = { x: 11.4, z: -5.6, rot: -1.1 };
/** A lava patch cracking the ash ground beside the Mordor tower. */
/** The orc camp in the Mordor corner: a palisade on two sides with a gate gap, tents, a fire, crates, a banner and a flag. */
export const ORC_CAMP = { x: 6.9, z: -5.3, r: 2.0 };
export const PALISADE: Place[] = [
  { x: 6.0, z: -3.4, rot: 0 },
  { x: 7.0, z: -3.4, rot: 0 },
  { x: 5.0, z: -4.4, rot: Math.PI / 2 },
  { x: 5.0, z: -5.4, rot: Math.PI / 2 },
];
export const PALISADE_CORNER: Place = { x: 5.0, z: -3.4, rot: 0 };
export const ORC_TENTS: Place[] = [
  { x: 6.4, z: -5.0, rot: 0.4 },
  { x: 7.6, z: -6.2, rot: -0.6 },
];
export const ORC_FIRE: Place = { x: 7.5, z: -4.7 };
export const ORC_CRATES: Place[] = [
  { x: 8.7, z: -5.6, rot: 0.2, s: 1.5 },
  { x: 8.9, z: -6.4, rot: -0.4, s: 1.5 },
  { x: 5.6, z: -6.5, rot: 0.7, s: 1.5 },
];
export const ORC_BANNER: Place = { x: 8.0, z: -3.9 };
export const ORC_FLAG: Place = { x: 5.6, z: -4.3, rot: 0.3 };
/** The White Tree of Gondor in a paved patch at the back-centre (Gondor), and a small white tree by Rivendell. */
export const WHITE_TREE_GONDOR: Place = { x: 3.9, z: -6.9, rot: 0 };
export const WHITE_TREE_SMALL: Place = { x: -11.6, z: -2.4, rot: 0.5 };
/** Braziers (fire glow only, no model). */
export const BRAZIERS: Pt[] = [
  [8.6, -1.7],
  [11.2, -3.0],
];

export const TOWER_STONE: Place = { x: 3.4, z: -5.4, rot: 0.3 };
export const GONDOR_BANNERS: Place[] = [
  { x: 1.7, z: -5.9 },
  { x: 5.2, z: -5.8 },
];

export const PINES: Place[] = [
  { x: -2.4, z: -5.6, s: 1.0 },
  { x: -1.4, z: -6.1, s: 1.2 },
  { x: 0.9, z: -5.6, s: 1.1 },
  { x: 1.7, z: -4.5, s: 0.9 },
];
/** The Ent among the pines (Fangorn), and a deer in the wood's edge. */
export const ENT: Place = { x: -0.6, z: -5.0, rot: 0.1, s: 1.2 };
/** The Ent's small clearing (a lighter ground disc). */
export const CLEARING: { x: number; z: number; r: number } = { x: -0.6, z: -5.0, r: 1.5 };
export const DEER: Place = { x: -3.1, z: -3.9, rot: 0.9 };

export const MEDUSELD: Place = { x: -9.4, z: -5.1 };
export const ISENGARD: Place = { x: -3.9, z: -5.3 };
export const ROHAN_BANNERS: Place[] = [
  { x: -11.5, z: -4.6 },
  { x: -8.4, z: -7.2 },
];
export const HORSES: Place[] = [
  { x: -7.0, z: -5.3, rot: 0.4 },
  { x: -6.1, z: -6.1, rot: -0.5 },
];
export const COW: Place = { x: -5.9, z: -4.9, rot: 0.9 };

export const RIVENDELL: Place = { x: -10.4, z: -0.5 };
export const WEATHERTOP: Place = { x: -10.3, z: 3.4 };
export const WEATHERTOP_R = 1.3;
/** A ruined watchtower on top of Weathertop (the dome is 0.9 high at its centre). */
export const WATCHTOWER: Place = { x: -10.3, z: 3.4, rot: 0.2 };
/** Two camp fires: the first is the one with the sparks and the flicker. */
export const CAMP_FIRE_A: Place = { x: -3.9, z: 2.6, rot: 0.3 };
export const CAMP_FIRE_B: Place = { x: -4.8, z: 0.5 };
/** A viking ship moored on the river below the lake (the Grey Havens), bow toward the ford. */
export const SHIP: Place = { x: -7.6, z: 0.2, rot: 0 };

/** Shore rocks of the lake and the Mordor rocks, drawn as one instanced prop. */
export const LAKE_ROCK_COUNT = 9;

// ---- helpers ----------------------------------------------------------------------------------------------------

/** Deterministic random numbers (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function inEllipse(x: number, z: number, rx: number, rz: number, cx = 0, cz = 0): boolean {
  const u = (x - cx) / rx;
  const v = (z - cz) / rz;
  return u * u + v * v < 1;
}

function curveOf(pts: Pt[]): THREE.CatmullRomCurve3 {
  return new THREE.CatmullRomCurve3(
    pts.map(([x, z]) => new THREE.Vector3(x, 0, z)),
    false,
    "catmullrom",
    0.5,
  );
}
export const PATH_CURVE = curveOf(PATH);
export const RIVER_CURVE = curveOf(RIVER);
export const ROAD_CURVE = curveOf(ROAD);
export const TRACK_CURVE = curveOf(TRACK);

function samples(c: THREE.CatmullRomCurve3): [number, number][] {
  return c.getSpacedPoints(60).map((p): [number, number] => [p.x, p.z]);
}
const LINE_SAMPLES = [
  ...samples(PATH_CURVE),
  ...samples(RIVER_CURVE),
  ...samples(ROAD_CURVE),
  ...samples(TRACK_CURVE),
];

/** Distance to the nearest path, river, road or track sample. */
export function lineDist(x: number, z: number): number {
  let best = Infinity;
  for (const [px, pz] of LINE_SAMPLES) {
    const d = Math.hypot(x - px, z - pz);
    if (d < best) best = d;
  }
  return best;
}

/** Hand-placed items as circles (centre and radius), for the free-space test of scattered scenery. */
const OBS: { x: number; z: number; r: number }[] = [];
function obs(list: Place[], r: number) {
  for (const p of list) OBS.push({ x: p.x, z: p.z, r });
}
obs(HOLES, 0.6);
obs([WINDMILL], 1.0);
obs([HAYSTACK], 0.6);
obs([HAY_BALES], 0.5);
obs([PUMPKINS], 0.5);
obs([WAGON], 0.5);
obs([PIG], 0.35);
obs(SHEEP, 0.4);
obs([SCARECROW], 0.4);
obs([SIGNPOST], 0.3);
obs(PALISADE, 0.5);
obs([PALISADE_CORNER], 0.6);
obs(ORC_TENTS, 0.7);
obs([ORC_FIRE], 0.5);
obs(ORC_CRATES, 0.3);
obs([ORC_BANNER, ORC_FLAG], 0.3);
obs([WHITE_TREE_GONDOR], 0.7);
obs([WHITE_TREE_SMALL], 0.5);
obs([MORDOR_TOWER], 0.9);
obs(DEAD_TREES, 0.45);
obs([ELEPHANT], 1.4);
obs([TOWER_STONE], 1.1);
obs(GONDOR_BANNERS, 0.3);
obs(PINES, 0.5);
obs([ENT], 1.0);
obs([DEER], 0.4);
obs([MEDUSELD], 1.2);
obs([ISENGARD], 1.0);
obs(ROHAN_BANNERS, 0.3);
obs(HORSES, 0.5);
obs([COW], 0.4);
obs([RIVENDELL], 1.1);
obs([WEATHERTOP], WEATHERTOP_R + 0.2);
obs([CAMP_FIRE_A, CAMP_FIRE_B], 0.5);
obs([SHIP], 1.0);
obs([{ x: FIELD.x, z: FIELD.z }], Math.max(FIELD.w, FIELD.d) / 2 + 0.6);
obs([{ x: (PASTURE.x0 + PASTURE.x1) / 2, z: (PASTURE.z0 + PASTURE.z1) / 2 }], 1.5);

/**
 * True when a round object of radius r fits at (x, z): inside the safe box, off the plaza, off the lake (unless
 * `shore`, for the rocks on the lake edge), off the lines, and clear of every hand-placed item.
 */
export function freeAt(x: number, z: number, r: number, shore = false): boolean {
  if (Math.abs(x) > SAFE_X - r || Math.abs(z) > SAFE_Z - r) return false;
  if (inEllipse(x, z, PLAZA.rx + 0.8 + r, PLAZA.rz + 0.8 + r)) return false;
  if (!shore && inEllipse(x, z, LAKE.rx + 0.4 + r, LAKE.rz + 0.4 + r, LAKE.x, LAKE.z)) return false;
  if (lineDist(x, z) < r + (shore ? 0.3 : 0.5)) return false;
  for (const o of OBS) if (Math.hypot(x - o.x, z - o.z) < o.r + r) return false;
  return true;
}

export function inMordor(x: number, z: number): boolean {
  return x > MORDOR.x0 && z < MORDOR.z1;
}
