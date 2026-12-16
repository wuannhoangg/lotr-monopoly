// Decor of the centre yard, a small map of Middle-earth seen from the fixed camera. Regions (see yardLayout.ts):
//   Shire (front-right): hobbit holes on an arc, a windmill, a wheat field with pumpkins, a haystack and bales, a
//     wagon on the track, a pig, a rooster and a goose.
//   Rohan (back-left): Meduseld, Isengard, a fenced pasture with two horses and a cow, red banners.
//   Gondor (back-centre): a stone tower, a road and banners.
//   Mordor (back-right, the green tiles): a watch tower, dead trees, rocks, a lava patch, a Harad war elephant,
//     the cracked lava glow and braziers.
//   Fangorn (back-centre-left): pines, the Ent among them, a deer.
//   Front-left: Rivendell, Weathertop (a hill with a stone circle), a camp of two fires, the Grey Havens ship on
//     the lake, and the river with its ford across the path.
// Cost: the real models are one InstancedMesh per model type (yardModels.tsx), the static parts are instanced too.
// The animated touches are three Points objects (smoke, sparks, leaves) and one small bird flock, all driven by a
// time uniform, plus a 10 Hz sway of three instances. The lite tier (quality low) drops the chickens, geese, pumpkins,
// the deer, the leaves, the birds and the sway, and thins the smoke and sparks.
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame, useThree } from "@react-three/fiber";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { InstancedProp, Prop, type PropRole } from "./models/prop";
import { glowTexture, mistTexture } from "./assets";
import { SLAB_TOP } from "./tileGeo";
import * as L from "./yardLayout";
import { dirtTexture, lavaTexture, ribbonGeometry, waterTexture } from "./yardPaint";
import { YardInstanced, preloadYardModels, type YardKey } from "./yardModels";

const GROUND_Y = SLAB_TOP + 0.008;
const UP = new THREE.Vector3(0, 1, 0);

/** Matrix of a placed item: position, yaw and per-axis scale (the models are scaled by their own registry height). */
function at(x: number, y: number, z: number, rot = 0, sx = 1, sy = 1, sz = 1): THREE.Matrix4 {
  return new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromAxisAngle(UP, rot),
    new THREE.Vector3(sx, sy, sz),
  );
}

/** Yaw that turns an item at (x, z) to face the centre of the yard (the camera side is +z). */
function facing(x: number, z: number): number {
  return Math.atan2(-x, -z);
}

/** Matrices of a list of placements (a place's own s scales it uniformly). */
function mats(list: L.Place[], y = SLAB_TOP): THREE.Matrix4[] {
  return list.map((p) => {
    const s = p.s ?? 1;
    return at(p.x, y, p.z, p.rot ?? 0, s, s, s);
  });
}

// ---- static data (computed once, no GPU resources) ------------------------------------------------------------

const HOLE_M = mats(L.HOLES);
const WINDMILL_M = mats([L.WINDMILL]);
const HAY_M = mats([L.HAYSTACK]);
const BALE_M = mats([L.HAY_BALES]);
const PUMPKIN_M = mats([L.PUMPKINS]);
const WAGON_M = mats([L.WAGON]);
const PIG_M = mats([L.PIG]);
const HORSE_M = mats(L.HORSES);
const COW_M = mats([L.COW]);
const DEER_M = mats([L.DEER]);
const ENT_M = mats([L.ENT]);
const ELEPHANT_M = mats([L.ELEPHANT]);
const CAMP_LOW_M = mats([L.CAMP_FIRE_A, L.ORC_FIRE]);
const CAMP_M = mats([L.CAMP_FIRE_B]);
const SHIP_M = mats([L.SHIP], GROUND_Y + 0.02);
const WATCH_M = mats([L.WATCHTOWER], SLAB_TOP + 0.55);
const SHEEP_M = mats(L.SHEEP);
const SCARE_M = mats([L.SCARECROW]);
const SIGN_M = mats([L.SIGNPOST]);
const PALISADE_M = mats(L.PALISADE);
const CORNER_M = mats([L.PALISADE_CORNER]);
const ORC_TENT_M = mats(L.ORC_TENTS);
const CRATE_M = mats(L.ORC_CRATES);
const BANNER_M = mats([L.ORC_BANNER]);
const FLAG_M = mats([L.ORC_FLAG]);
const WTREE_G_M = mats([L.WHITE_TREE_GONDOR]);
const WTREE_S_M = mats([L.WHITE_TREE_SMALL]);
const SWAY_HORSES = [0, 1];
const SWAY_SHEEP = [0, 1];
const SWAY_DEER = [0];
const PINE_ALL = L.PINES.map((p, i) => at(p.x, SLAB_TOP, p.z, i * 1.9, p.s, p.s, p.s));
const DEAD_M = L.DEAD_TREES.map((p, i) => at(p.x, SLAB_TOP, p.z, i * 2.3, p.s, p.s, p.s));

/** Models the yard uses (all 27 are rendered below; the lite tier still preloads the optional ones, they are tiny). */
const YARD_PRELOAD = [
  "yard_hobbit_hole", "yard_windmill", "yard_haystack", "yard_hay_bales", "yard_wagon", "yard_pig", "yard_pumpkins",
  "yard_horse", "yard_cow", "yard_deer_chital", "yard_tree_golem", "yard_elephant_giant",
  "yard_campfire_low", "yard_campfire", "yard_viking_ship", "yard_watchtower", "yard_sheep", "yard_scarecrow",
  "yard_signpost", "yard_palisade", "yard_palisade_corner", "yard_tent", "yard_crate", "yard_war_banner", "yard_flag",
  "yard_white_tree_gondor", "yard_white_tree_small",
] satisfies YardKey[];

/** Start the yard downloads (called by Scene when a game starts; the menu downloads no models). */
export function preloadYardDecor(): void {
  preloadYardModels(YARD_PRELOAD);
}

/** Lake shore rocks (kept off the water line) and the Mordor rocks: one instanced prop. */
const ROCK_M: THREE.Matrix4[] = [];
{
  const r = L.rng(20260);
  for (let i = 0; i < L.LAKE_ROCK_COUNT; i++) {
    const a = (i / L.LAKE_ROCK_COUNT) * Math.PI * 2 + r() * 0.3;
    const x = L.LAKE.x + Math.cos(a) * (L.LAKE.rx + 0.25);
    const z = L.LAKE.z + Math.sin(a) * (L.LAKE.rz + 0.25);
    if (!L.freeAt(x, z, 0.45, true)) continue;
    ROCK_M.push(at(x, SLAB_TOP, z, r() * Math.PI * 2, 0.6 + r() * 0.4, 0.6 + r() * 0.4, 0.6 + r() * 0.4));
  }
  for (const p of L.MORDOR_ROCKS) ROCK_M.push(at(p.x, SLAB_TOP, p.z, p.x * 0.7, 0.9, 0.9, 0.9));
}

/** Unit boxes with a colour each: the ford slabs, the field and pasture fences. One InstancedMesh with colours. */
const BOXES: { m: THREE.Matrix4; c: string }[] = [];
{
  // the ford: flat slabs across the river at the path crossing
  for (const [x, z] of L.FORD) BOXES.push({ m: at(x, SLAB_TOP - 0.02, z, 0.6, 0.5, 0.1, 0.36), c: "#b8b09a" });
  // the Shire field fence: posts every 0.5 along the sides, one rail per side
  const f = L.FIELD;
  const x0 = f.x - f.w / 2;
  const x1 = f.x + f.w / 2;
  const z0 = f.z - f.d / 2;
  const z1 = f.z + f.d / 2;
  const wood = "#7a5a36";
  for (let x = x0; x <= x1 + 1e-6; x += 0.5) {
    BOXES.push({ m: at(x, SLAB_TOP, z0, 0, 0.08, 0.55, 0.08), c: wood });
    BOXES.push({ m: at(x, SLAB_TOP, z1, 0, 0.08, 0.55, 0.08), c: wood });
  }
  for (let z = z0 + 0.5; z < z1 - 1e-6; z += 0.5) {
    BOXES.push({ m: at(x0, SLAB_TOP, z, 0, 0.08, 0.55, 0.08), c: wood });
    BOXES.push({ m: at(x1, SLAB_TOP, z, 0, 0.08, 0.55, 0.08), c: wood });
  }
  BOXES.push({ m: at((x0 + x1) / 2, SLAB_TOP + 0.38, z0, 0, f.w, 0.06, 0.06), c: wood });
  BOXES.push({ m: at((x0 + x1) / 2, SLAB_TOP + 0.38, z1, 0, f.w, 0.06, 0.06), c: wood });
  BOXES.push({ m: at(x0, SLAB_TOP + 0.38, (z0 + z1) / 2, Math.PI / 2, f.d, 0.06, 0.06), c: wood });
  BOXES.push({ m: at(x1, SLAB_TOP + 0.38, (z0 + z1) / 2, Math.PI / 2, f.d, 0.06, 0.06), c: wood });
  // the Rohan pasture fence: the same posts and rails, a little greyer
  const P = L.PASTURE;
  const rail = "#6e5234";
  for (let x = P.x0; x <= P.x1 + 1e-6; x += 0.5) {
    BOXES.push({ m: at(x, SLAB_TOP, P.z0, 0, 0.08, 0.5, 0.08), c: rail });
    BOXES.push({ m: at(x, SLAB_TOP, P.z1, 0, 0.08, 0.5, 0.08), c: rail });
  }
  for (let z = P.z0 + 0.5; z < P.z1 - 1e-6; z += 0.5) {
    BOXES.push({ m: at(P.x0, SLAB_TOP, z, 0, 0.08, 0.5, 0.08), c: rail });
    BOXES.push({ m: at(P.x1, SLAB_TOP, z, 0, 0.08, 0.5, 0.08), c: rail });
  }
  BOXES.push({ m: at((P.x0 + P.x1) / 2, SLAB_TOP + 0.34, P.z0, 0, P.x1 - P.x0, 0.06, 0.06), c: rail });
  BOXES.push({ m: at((P.x0 + P.x1) / 2, SLAB_TOP + 0.34, P.z1, 0, P.x1 - P.x0, 0.06, 0.06), c: rail });
  BOXES.push({ m: at(P.x0, SLAB_TOP + 0.34, (P.z0 + P.z1) / 2, Math.PI / 2, P.z1 - P.z0, 0.06, 0.06), c: rail });
  BOXES.push({ m: at(P.x1, SLAB_TOP + 0.34, (P.z0 + P.z1) / 2, Math.PI / 2, P.z1 - P.z0, 0.06, 0.06), c: rail });
}

// ---- generic instanced helpers -------------------------------------------------------------------------------

/** One InstancedMesh of a geometry built here (disposed on unmount). `colors` gives each instance a colour. */
function InstancedGeo({
  build,
  color,
  matrices,
  colors,
}: {
  build: () => THREE.BufferGeometry;
  color: string;
  matrices: THREE.Matrix4[];
  colors?: string[];
}) {
  const { geo, mat, mesh } = useMemo(() => {
    const g = build();
    const m = new THREE.MeshStandardMaterial({ color, roughness: 0.95, metalness: 0 });
    const im = new THREE.InstancedMesh(g, m, matrices.length);
    const c = new THREE.Color();
    matrices.forEach((x, i) => {
      im.setMatrixAt(i, x);
      if (colors) im.setColorAt(i, c.set(colors[i]));
    });
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    im.frustumCulled = false;
    return { geo: g, mat: m, mesh: im };
  }, [build, color, matrices, colors]);
  useEffect(
    () => () => {
      geo.dispose();
      mat.dispose();
      mesh.dispose();
    },
    [geo, mat, mesh],
  );
  return <primitive object={mesh} />;
}

const unitBox = () => {
  const g = new THREE.BoxGeometry(1, 1, 1);
  g.translate(0, 0.5, 0);
  return g;
};

function dead(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const trunk = new THREE.CylinderGeometry(0.08, 0.14, 1.8, 5);
  trunk.translate(0, 0.9, 0);
  parts.push(trunk);
  const branches: [number, number, number][] = [
    [0.9, 0.3, 1.15], // [tilt, yaw, height]
    [-0.8, 2.2, 1.3],
    [0.7, 4.0, 1.6],
  ];
  for (const [tilt, yaw, y] of branches) {
    const b = new THREE.CylinderGeometry(0.035, 0.07, 0.9, 4);
    b.translate(0, 0.45, 0);
    b.rotateZ(tilt);
    b.rotateY(yaw);
    b.translate(0, y, 0);
    parts.push(b);
  }
  return mergeGeometries(parts, false) as THREE.BufferGeometry;
}

/** A Prop placed from a registry role, with an optional facing and shadow. */
function Place({
  role,
  h,
  p,
  fit,
  tint,
  castShadow,
}: {
  role: PropRole;
  h: number;
  p: { x: number; z: number; rot?: number };
  fit?: "y" | "span";
  tint?: string;
  castShadow?: boolean;
}) {
  return (
    <Prop
      role={role}
      h={h}
      fit={fit}
      tint={tint}
      castShadow={castShadow}
      position={[p.x, SLAB_TOP, p.z]}
      rotY={p.rot ?? 0}
    />
  );
}

/** Instanced registry prop (one draw per material part); the instanced meshes are disposed on unmount. */
function Instanced({ role, h, matrices }: { role: PropRole; h: number; matrices: THREE.Matrix4[] }) {
  const ref = useRef<THREE.Group>(null);
  useEffect(
    () => () => {
      ref.current?.traverse((o) => {
        if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose();
      });
    },
    [],
  );
  return (
    <group ref={ref}>
      <InstancedProp role={role} h={h} matrices={matrices} />
    </group>
  );
}

// ---- regions -------------------------------------------------------------------------------------------------

function Shire({ lite }: { lite: boolean }) {
  return (
    <group>
      <YardInstanced model="yard_hobbit_hole" matrices={HOLE_M} castShadow />
      <YardInstanced model="yard_windmill" matrices={WINDMILL_M} castShadow />
      <YardInstanced model="yard_haystack" matrices={HAY_M} />
      <YardInstanced model="yard_hay_bales" matrices={BALE_M} />
      <YardInstanced model="yard_wagon" matrices={WAGON_M} />
      <YardInstanced model="yard_pig" matrices={PIG_M} />
      {!lite && <YardInstanced model="yard_pumpkins" matrices={PUMPKIN_M} />}
      <YardInstanced model="yard_sheep" matrices={lite ? SHEEP_M.slice(0, 1) : SHEEP_M} sway={lite ? undefined : SWAY_SHEEP} />
      <YardInstanced model="yard_scarecrow" matrices={SCARE_M} />
      <YardInstanced model="yard_signpost" matrices={SIGN_M} />
    </group>
  );
}

function Rohan({ lite }: { lite: boolean }) {
  return (
    <group>
      <group position={[L.MEDUSELD.x, SLAB_TOP, L.MEDUSELD.z]} rotation={[0, facing(L.MEDUSELD.x, L.MEDUSELD.z), 0]}>
        <Prop role="landmark_meduseld" h={2.2} fit="span" castShadow />
      </group>
      <group position={[L.ISENGARD.x, SLAB_TOP, L.ISENGARD.z]} rotation={[0, facing(L.ISENGARD.x, L.ISENGARD.z), 0]}>
        <Prop role="landmark_isengard" h={3.2} castShadow />
      </group>
      {L.ROHAN_BANNERS.map((p, i) => (
        <Place key={i} role="prop_banner" h={2.0} p={p} tint="#d0584a" />
      ))}
      <YardInstanced model="yard_horse" matrices={HORSE_M} sway={lite ? undefined : SWAY_HORSES} />
      <YardInstanced model="yard_cow" matrices={COW_M} />
    </group>
  );
}

function Gondor() {
  return (
    <group>
      <SoftDisc x={L.WHITE_TREE_GONDOR.x} z={L.WHITE_TREE_GONDOR.z} r={0.95} color="#e8e0c8" y={GROUND_Y + 0.025} />
      <YardInstanced model="yard_white_tree_gondor" matrices={WTREE_G_M} castShadow />
      <Place role="prop_tower_stone" h={2.6} p={{ ...L.TOWER_STONE }} />
      {L.GONDOR_BANNERS.map((p, i) => (
        <Place key={i} role="prop_banner" h={2.0} p={p} />
      ))}
    </group>
  );
}

function Mordor({ lite }: { lite: boolean }) {
  return (
    <group>
      <Place role="prop_tower_guard" h={2.6} p={L.MORDOR_TOWER} tint="#4a4046" />
      {L.BRAZIERS.map(([x, z], i) => (
        <Place key={i} role="prop_torch" h={0.8} p={{ x, z }} />
      ))}
      <InstancedGeo build={dead} color="#5a4d40" matrices={DEAD_M} />
      <YardInstanced model="yard_elephant_giant" matrices={ELEPHANT_M} castShadow />
      <OrcCamp />
      {!lite && <Lava />}
    </group>
  );
}

/** The orc camp in the Mordor corner: a ground patch, a palisade with a gate gap, tents, crates, a banner and a flag. */
function OrcCamp() {
  return (
    <group>
      <SoftDisc x={L.ORC_CAMP.x} z={L.ORC_CAMP.z} r={L.ORC_CAMP.r} color="#3b3129" />
      <YardInstanced model="yard_palisade" matrices={PALISADE_M} />
      <YardInstanced model="yard_palisade_corner" matrices={CORNER_M} />
      <YardInstanced model="yard_tent" matrices={ORC_TENT_M} />
      <YardInstanced model="yard_crate" matrices={CRATE_M} />
      <YardInstanced model="yard_war_banner" matrices={BANNER_M} />
      <YardInstanced model="yard_flag" matrices={FLAG_M} />
    </group>
  );
}

/** A flat ground decal with a soft edge (a radial alpha texture), so a patch blends into the ground. */
let softTex: THREE.CanvasTexture | null = null;
function softTexture(): THREE.CanvasTexture {
  if (softTex) return softTex;
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 128;
  const g = c.getContext("2d");
  if (g) {
    const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grd.addColorStop(0, "rgba(255,255,255,1)");
    grd.addColorStop(0.55, "rgba(255,255,255,0.9)");
    grd.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grd;
    g.fillRect(0, 0, 128, 128);
  }
  softTex = new THREE.CanvasTexture(c);
  return softTex;
}
function SoftDisc({ x, z, r, color, y = GROUND_Y + 0.02 }: { x: number; z: number; r: number; color: string; y?: number }) {
  const mat = useMemo(
    () => new THREE.MeshBasicMaterial({ color, map: softTexture(), transparent: true, depthWrite: false }),
    [color],
  );
  const geo = useMemo(() => new THREE.CircleGeometry(r, 24), [r]);
  useEffect(
    () => () => {
      geo.dispose();
      mat.dispose();
    },
    [geo, mat],
  );
  return <mesh geometry={geo} material={mat} rotation={[-Math.PI / 2, 0, 0]} position={[x, y, z]} />;
}

function Fangorn({ lite }: { lite: boolean }) {
  const pines = useMemo(() => (lite ? PINE_ALL.slice(0, 3) : PINE_ALL), [lite]);
  return (
    <group>
      <Instanced role="prop_pine" h={3.0} matrices={pines} />
      <SoftDisc x={L.CLEARING.x} z={L.CLEARING.z} r={L.CLEARING.r} color="#b8c77a" />
      <YardInstanced model="yard_tree_golem" matrices={ENT_M} castShadow />
      {!lite && <YardInstanced model="yard_deer_chital" matrices={DEER_M} sway={SWAY_DEER} />}
    </group>
  );
}

function FrontLeft() {
  return (
    <group>
      <group position={[L.RIVENDELL.x, SLAB_TOP, L.RIVENDELL.z]} rotation={[0, facing(L.RIVENDELL.x, L.RIVENDELL.z), 0]}>
        <Prop role="landmark_rivendell" h={1.8} fit="span" />
      </group>
      <YardInstanced model="yard_campfire_low" matrices={CAMP_LOW_M} />
      <YardInstanced model="yard_campfire" matrices={CAMP_M} />
      <YardInstanced model="yard_viking_ship" matrices={SHIP_M} />
      <YardInstanced model="yard_white_tree_small" matrices={WTREE_S_M} />
    </group>
  );
}

/** Weathertop: a low green-grey dome (the hill) with a stone circle on top. */
function Weathertop() {
  const { geo, mat } = useMemo(() => {
    const g = new THREE.SphereGeometry(1, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2);
    g.scale(L.WEATHERTOP_R, 0.9, L.WEATHERTOP_R);
    return { geo: g, mat: new THREE.MeshStandardMaterial({ color: "#8d8a6a", roughness: 1, flatShading: true }) };
  }, []);
  useEffect(
    () => () => {
      geo.dispose();
      mat.dispose();
    },
    [geo, mat],
  );
  return (
    <group>
      <mesh geometry={geo} material={mat} position={[L.WEATHERTOP.x, SLAB_TOP, L.WEATHERTOP.z]} receiveShadow />
      <YardInstanced model="yard_watchtower" matrices={WATCH_M} castShadow />
    </group>
  );
}

/** Roads and the Shire track: one merged dirt mesh. */
function Roads() {
  const { geo, mat } = useMemo(() => {
    const g = mergeGeometries(
      [ribbonGeometry(L.ROAD_CURVE, 0.42, GROUND_Y + 0.012), ribbonGeometry(L.TRACK_CURVE, 0.34, GROUND_Y + 0.012)],
      false,
    ) as THREE.BufferGeometry;
    const m = new THREE.MeshStandardMaterial({ color: "#c4aa80", map: dirtTexture(), roughness: 1 });
    return { geo: g, mat: m };
  }, []);
  useEffect(
    () => () => {
      geo.dispose();
      mat.dispose();
    },
    [geo, mat],
  );
  return <mesh geometry={geo} material={mat} receiveShadow />;
}

/** The river from the lake to the front edge: blue water whose streaks scroll (one texture offset per frame). */
function River() {
  const { geo, mat } = useMemo(() => {
    const g = ribbonGeometry(L.RIVER_CURVE, 0.9, GROUND_Y + 0.03, 120);
    const m = new THREE.MeshStandardMaterial({
      color: "#ffffff",
      map: waterTexture(),
      roughness: 0.25,
      emissive: "#0c4a7a",
      emissiveIntensity: 0.3,
    });
    return { geo: g, mat: m };
  }, []);
  useEffect(
    () => () => {
      geo.dispose();
      mat.dispose();
    },
    [geo, mat],
  );
  useFrame(({ clock }) => {
    if (mat.map) mat.map.offset.y = -clock.elapsedTime * 0.09;
  });
  return <mesh geometry={geo} material={mat} />;
}

/** Lava cracks over the Mordor zone: additive, pulsing opacity (one material, no geometry churn). */
function Lava() {
  const { geo, mat } = useMemo(() => {
    const w = L.MORDOR.x1 - L.MORDOR.x0;
    const h = L.MORDOR.z1 - L.MORDOR.z0;
    const g = new THREE.PlaneGeometry(w, h);
    const m = new THREE.MeshBasicMaterial({
      map: lavaTexture(),
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    return { geo: g, mat: m };
  }, []);
  useEffect(
    () => () => {
      geo.dispose();
      mat.dispose();
    },
    [geo, mat],
  );
  useFrame(({ clock }) => {
    mat.opacity = 0.42 + 0.22 * Math.sin(clock.elapsedTime * 1.3);
  });
  const cx = (L.MORDOR.x0 + L.MORDOR.x1) / 2;
  const cz = (L.MORDOR.z0 + L.MORDOR.z1) / 2;
  return <mesh geometry={geo} material={mat} rotation={[-Math.PI / 2, 0, 0]} position={[cx, GROUND_Y + 0.02, cz]} />;
}

/** Fences, slabs: one InstancedMesh with per-instance colour. */
function Boxes() {
  const matrices = useMemo(() => BOXES.map((b) => b.m), []);
  const colors = useMemo(() => BOXES.map((b) => b.c), []);
  return <InstancedGeo build={unitBox} color="#ffffff" matrices={matrices} colors={colors} />;
}

/** Rocks: the lake shore and the Mordor rocks. */
function Rocks() {
  return <Instanced role="prop_rock" h={0.9} matrices={ROCK_M} />;
}

// ---- animated touches -----------------------------------------------------------------------------------------

const SMOKE_VS = /* glsl */ `
  attribute float aSeed;
  uniform float uTime;
  uniform float uScale;
  uniform float uSize;
  uniform float uRise;
  varying float vA;
  void main() {
    float life = fract(uTime * 0.07 + aSeed);
    vec3 p = position + vec3(sin(aSeed * 40.0 + life * 3.0) * 0.14 * life, life * uRise, cos(aSeed * 23.0 + life * 2.5) * 0.14 * life);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = uSize * (0.5 + 1.1 * life) * uScale / -mv.z;
    vA = sin(life * 3.14159) * 0.55;
  }
`;
const SMOKE_FS = /* glsl */ `
  uniform sampler2D uMap;
  uniform vec3 uColor;
  varying float vA;
  void main() {
    gl_FragColor = vec4(uColor, texture2D(uMap, gl_PointCoord).a * vA);
  }
`;
const FIRE_VS = /* glsl */ `
  attribute float aSeed;
  uniform float uTime;
  uniform float uScale;
  uniform float uSize;
  varying float vA;
  varying float vLife;
  void main() {
    float life = fract(uTime * (0.7 + aSeed * 0.4) + aSeed);
    float flick = 0.8 + 0.2 * sin(uTime * (11.0 + aSeed * 6.0) + aSeed * 20.0);
    vec3 p = position + vec3(sin(aSeed * 31.0 + life * 4.0) * 0.05, life * 0.5, cos(aSeed * 13.0 + life * 3.0) * 0.05);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = uSize * flick * (1.0 - 0.55 * life) * uScale / -mv.z;
    vA = (1.0 - life) * flick;
    vLife = life;
  }
`;
const FIRE_FS = /* glsl */ `
  uniform sampler2D uMap;
  varying float vA;
  varying float vLife;
  void main() {
    vec3 c = mix(vec3(1.0, 0.84, 0.45), vec3(1.0, 0.42, 0.1), vLife);
    float a = texture2D(uMap, gl_PointCoord).a * vA;
    gl_FragColor = vec4(c * a, 1.0);
  }
`;
const LEAF_VS = /* glsl */ `
  attribute float aSeed;
  attribute vec3 aColor;
  uniform float uTime;
  uniform float uScale;
  uniform float uSize;
  varying vec3 vC;
  varying float vA;
  void main() {
    float life = fract(uTime * 0.035 + aSeed);
    vec3 p = vec3(position.x + sin(uTime * 1.1 + aSeed * 30.0) * 0.35, mix(3.0, 0.2, life) + 0.2, position.z + cos(uTime * 0.8 + aSeed * 17.0) * 0.25);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = uSize * uScale / -mv.z;
    vC = aColor;
    vA = sin(life * 3.14159);
  }
`;
const LEAF_FS = /* glsl */ `
  uniform sampler2D uMap;
  varying vec3 vC;
  varying float vA;
  void main() {
    gl_FragColor = vec4(vC, texture2D(uMap, gl_PointCoord).a * vA * 0.9);
  }
`;

type EffectPoint = { x: number; y: number; z: number; seed: number; c?: [number, number, number] };

function pointGeometry(list: EffectPoint[]): THREE.BufferGeometry {
  const n = list.length;
  const pos = new Float32Array(n * 3);
  const seed = new Float32Array(n);
  const col = new Float32Array(n * 3);
  list.forEach((p, i) => {
    pos.set([p.x, p.y, p.z], i * 3);
    seed[i] = p.seed;
    if (p.c) col.set(p.c, i * 3);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("aSeed", new THREE.BufferAttribute(seed, 1));
  if (list.some((p) => p.c)) g.setAttribute("aColor", new THREE.BufferAttribute(col, 3));
  return g;
}

type FxBuild = {
  objects: THREE.Object3D[];
  shaders: THREE.ShaderMaterial[];
  birds: THREE.InstancedMesh | null;
  dispose: () => void;
};

/** Builds the Points effects and the bird flock for one quality tier. Called once per tier (memoised). */
function buildEffects(lite: boolean): FxBuild {
  const r = L.rng(808);
  const objects: THREE.Object3D[] = [];
  const shaders: THREE.ShaderMaterial[] = [];
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];

  // chimney smoke: the hobbit holes (from the top of each mound) and the windmill
  const smoke: EffectPoint[] = [];
  const per = lite ? 3 : 6;
  const chimneys: [number, number, number][] = [
    ...L.HOLES.map((p): [number, number, number] => [p.x + 0.15, SLAB_TOP + 1.0, p.z - 0.1]),
  ];
  chimneys.forEach(([x, y, z], k) => {
    for (let i = 0; i < per; i++) smoke.push({ x, y, z, seed: (k * 7 + i) / 23 + r() * 0.04 });
  });
  const smokeGeo = pointGeometry(smoke);
  const smokeMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uScale: { value: 1000 },
      uSize: { value: 0.55 },
      uRise: { value: 1.6 },
      uMap: { value: mistTexture() },
      uColor: { value: new THREE.Vector3(0.82, 0.8, 0.76) },
    },
    vertexShader: SMOKE_VS,
    fragmentShader: SMOKE_FS,
    transparent: true,
    depthWrite: false,
  });
  geos.push(smokeGeo);
  mats.push(smokeMat);
  shaders.push(smokeMat);
  objects.push(withPoints(smokeGeo, smokeMat));

  // sparks: the torches (path start and front), the two Mordor braziers and the two camp fires
  const fires: [number, number, number][] = [
    [L.PATH_START[0] + 0.5, SLAB_TOP + 0.95, L.PATH_START[1] + 0.55],
    [L.PATH_START[0] + 0.5, SLAB_TOP + 0.95, L.PATH_START[1] - 0.55],
    [2.0, SLAB_TOP + 0.95, 5.2],
    ...L.BRAZIERS.map(([x, z]): [number, number, number] => [x, SLAB_TOP + 0.85, z]),
    [L.CAMP_FIRE_A.x, SLAB_TOP + 0.3, L.CAMP_FIRE_A.z],
    [L.CAMP_FIRE_B.x, SLAB_TOP + 0.3, L.CAMP_FIRE_B.z],
    [L.ORC_FIRE.x, SLAB_TOP + 0.3, L.ORC_FIRE.z],
  ];
  const sparks: EffectPoint[] = [];
  const perFire = lite ? 3 : 4;
  fires.forEach(([x, y, z], k) => {
    for (let i = 0; i < perFire; i++) sparks.push({ x, y, z, seed: (k * 5 + i) / 17 + r() * 0.05 });
  });
  const fireGeo = pointGeometry(sparks);
  const fireMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uScale: { value: 1000 },
      uSize: { value: 0.42 },
      uMap: { value: glowTexture() },
    },
    vertexShader: FIRE_VS,
    fragmentShader: FIRE_FS,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  geos.push(fireGeo);
  mats.push(fireMat);
  shaders.push(fireMat);
  objects.push(withPoints(fireGeo, fireMat));

  // drifting leaves over Fangorn (medium and high only)
  if (!lite) {
    const leaves: EffectPoint[] = [];
    const cols: [number, number, number][] = [
      [0.82, 0.55, 0.2],
      [0.6, 0.66, 0.24],
      [0.78, 0.4, 0.18],
    ];
    for (let i = 0; i < 28; i++) {
      const c = cols[i % cols.length];
      leaves.push({ x: -3.0 + r() * 5.0, y: 0, z: -6.0 + r() * 2.2, seed: r(), c });
    }
    const leafGeo = pointGeometry(leaves);
    const leafMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uScale: { value: 1000 },
        uSize: { value: 0.2 },
        uMap: { value: glowTexture() },
      },
      vertexShader: LEAF_VS,
      fragmentShader: LEAF_FS,
      transparent: true,
      depthWrite: false,
    });
    geos.push(leafGeo);
    mats.push(leafMat);
    shaders.push(leafMat);
    objects.push(withPoints(leafGeo, leafMat));
  }

  // a flock of two birds gliding over the yard (medium and high only)
  let birds: THREE.InstancedMesh | null = null;
  if (!lite) {
    const bg = new THREE.BufferGeometry();
    bg.setAttribute(
      "position",
      new THREE.Float32BufferAttribute([-0.5, 0, 0.0, 0, 0, -0.25, 0, 0, 0.15, 0, 0, -0.25, 0.5, 0, 0.0, 0, 0, 0.15], 3),
    );
    const bm = new THREE.MeshBasicMaterial({ color: "#2b2118", side: THREE.DoubleSide });
    birds = new THREE.InstancedMesh(bg, bm, 2);
    birds.frustumCulled = false;
    geos.push(bg);
    mats.push(bm);
    objects.push(birds);
  }

  return {
    objects,
    shaders,
    birds,
    dispose: () => {
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
      birds?.dispose();
    },
  };
}

function withPoints(g: THREE.BufferGeometry, m: THREE.Material): THREE.Points {
  const p = new THREE.Points(g, m);
  p.frustumCulled = false;
  return p;
}

/** Smoke, sparks, leaves and birds: one draw call each, time from the uniforms; the lite tier drops leaves and birds. */
function Effects({ lite }: { lite: boolean }) {
  const camera = useThree((s) => s.camera);
  const gl = useThree((s) => s.gl);
  const fx = useMemo(() => buildEffects(lite), [lite]);
  useEffect(() => () => fx.dispose(), [fx]);
  const bird = useMemo(() => new THREE.Object3D(), []);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    const fov = (camera as THREE.PerspectiveCamera).fov ?? 28;
    const scale = gl.domElement.height / (2 * Math.tan(THREE.MathUtils.degToRad(fov) / 2));
    for (const s of fx.shaders) {
      s.uniforms.uTime.value = t;
      s.uniforms.uScale.value = scale;
    }
    if (fx.birds) {
      for (let k = 0; k < 2; k++) {
        const a = t * 0.11 + k * 0.7;
        const vx = -9.0 * Math.sin(a);
        const vz = 4.0 * Math.cos(a);
        bird.position.set(9.0 * Math.cos(a), SLAB_TOP + 3.6 + Math.sin(t * 0.9 + k) * 0.25, 4.0 * Math.sin(a));
        bird.rotation.set(0, Math.atan2(-vx, -vz), 0);
        bird.scale.setScalar(0.9);
        bird.updateMatrix();
        fx.birds.setMatrixAt(k, bird.matrix);
      }
      fx.birds.instanceMatrix.needsUpdate = true;
    }
  });
  return (
    <group>
      {fx.objects.map((o, i) => (
        <primitive key={i} object={o} />
      ))}
    </group>
  );
}

// ---- the decor ------------------------------------------------------------------------------------------------

/** The yard decor (everything except the ground, the lake, the plaza and the volcano, which City.tsx draws). */
export function YardDecor({ lite }: { lite: boolean }) {
  return (
    <group>
      <Roads />
      <River />
      <Shire lite={lite} />
      <Rohan lite={lite} />
      <Gondor />
      <Mordor lite={lite} />
      <Fangorn lite={lite} />
      <FrontLeft />
      <Weathertop />
      <Boxes />
      <Rocks />
      <Effects lite={lite} />
    </group>
  );
}
