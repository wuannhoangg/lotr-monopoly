// Centre yard of the board: a clean board-game diorama inside the ring. Painted grass with soft colour patches, a
// stone-ringed plaza around Orodruin (Mount Doom, the focal point with lava stream, embers and smoke), a thin dirt path
// that starts at the front edge between two torches, a blue lake with a wooden bridge and reeds, three small groves of
// low-poly trees (instanced), a few rocks on the lake shore, flower clusters, and five landmarks spaced around the yard.
// Everything stays inside the yard with a margin to the ring cards. No per-prop lights.
import { useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { InstancedProp, Prop } from "../world/models/prop";
import { GlowPulse, SmokeColumn } from "../world/models/fx";
import { stoneMat } from "../world/assets";
import { fx } from "../fx/particles";
import { SLAB_TOP } from "../world/tileGeo";
import { CORNER_W, HX, HZ, ROW_D } from "./positions";
import type { LandmarkRole } from "../assets/modelsLandmarks";

// the yard is the rectangle inside the ring's inner edges (row cards end at z = +-7.75, column cards at x = +-13.5)
const YARD_HX = HX - CORNER_W / 2;
const YARD_HZ = HZ - ROW_D / 2;
const GROUND_Y = SLAB_TOP + 0.008;

const PLAZA_RX = 6.0;
const PLAZA_RZ = 3.6;
const LAKE = { x: -8.4, z: -3.4, rx: 2.6, rz: 1.7 };

/** The path starts at the front edge (its start is marked by two torches) and winds to the plaza. */
const PATH: [number, number][] = [
  [-12.0, 5.6],
  [-9.2, 4.9],
  [-6.6, 5.7],
  [-3.6, 6.0],
  [-0.9, 5.0],
  [0.4, 4.1],
];
const PATH_START: [number, number] = [-12.0, 5.6];

/** Landmarks, spaced around the yard. The front of each faces the volcano. */
const CENTRE_LANDMARKS: { role: LandmarkRole; h: number; fit?: "y" | "span"; x: number; z: number }[] = [
  { role: "landmark_meduseld", h: 2.3, fit: "span", x: 9.4, z: -0.6 },
  { role: "landmark_rivendell", h: 2.0, fit: "span", x: -10.6, z: 1.4 },
  { role: "landmark_erebor_gate", h: 2.7, x: 6.4, z: 4.2 },
  { role: "landmark_isengard", h: 3.4, x: -4.6, z: -4.9 },
  { role: "landmark_tree_house", h: 2.6, x: 6.8, z: -4.9 },
];

const TORCHES: [number, number][] = [
  [PATH_START[0] + 0.5, PATH_START[1] + 0.55],
  [PATH_START[0] + 0.5, PATH_START[1] - 0.55],
  [-3.6, 6.9],
  [2.0, 5.2],
  [7.2, 1.6],
];

// ---- deterministic layout (computed once) ---------------------------------------------------------------------

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const R = rng(20260);

function inEllipse(x: number, z: number, rx: number, rz: number, cx = 0, cz = 0): boolean {
  const u = (x - cx) / rx;
  const v = (z - cz) / rz;
  return u * u + v * v < 1;
}

function pathCurve(pts: [number, number][]): THREE.CatmullRomCurve3 {
  return new THREE.CatmullRomCurve3(pts.map(([x, z]) => new THREE.Vector3(x, 0, z)), false, "catmullrom", 0.5);
}
const PATH_CURVE = pathCurve(PATH);
const PATH_SAMPLES: [number, number][] = PATH_CURVE.getSpacedPoints(60).map((p): [number, number] => [p.x, p.z]);

function distToPath(x: number, z: number): number {
  let best = Infinity;
  for (const [px, pz] of PATH_SAMPLES) {
    const d = Math.hypot(x - px, z - pz);
    if (d < best) best = d;
  }
  return best;
}

/** Free for scenery: inside the yard, clear of plaza, lake, path, landmarks and torches. */
function clear(x: number, z: number, pad: number): boolean {
  if (Math.abs(x) > 11.6 - pad || Math.abs(z) > 5.6 - pad) return false;
  if (inEllipse(x, z, PLAZA_RX + 0.8 + pad, PLAZA_RZ + 0.8 + pad)) return false;
  if (inEllipse(x, z, LAKE.rx + 0.8 + pad, LAKE.rz + 0.8 + pad, LAKE.x, LAKE.z)) return false;
  if (distToPath(x, z) < 0.9 + pad) return false;
  for (const l of CENTRE_LANDMARKS) if (Math.hypot(x - l.x, z - l.z) < 2.2 + pad) return false;
  for (const [tx, tz] of TORCHES) if (Math.hypot(x - tx, z - tz) < 1.0 + pad) return false;
  return true;
}

type Placement = { x: number; z: number; yaw: number; s: number };

/** Three groves of trees, placed by hand near the back and the sides (clear of the volcano and the cards). */
const TREES: { x: number; z: number; s: number; kind: 0 | 1 }[] = [
  // back-right grove, by Meduseld and the tree house
  { x: 10.9, z: -4.1, s: 1.0, kind: 0 },
  { x: 11.2, z: -2.4, s: 0.85, kind: 1 },
  { x: 9.9, z: -5.0, s: 0.8, kind: 1 },
  // back-middle grove, behind the lake and the plaza
  { x: -1.2, z: -5.1, s: 0.95, kind: 0 },
  { x: 0.5, z: -5.3, s: 0.8, kind: 1 },
  // front-right grove, beside Erebor
  { x: 10.6, z: 3.4, s: 0.95, kind: 0 },
  { x: 10.2, z: 5.0, s: 0.8, kind: 1 },
];

/** Rocks on the lake shore and along the plaza rim. */
const ROCKS: Placement[] = [];
for (let i = 0; i < 9; i++) {
  const a = (i / 9) * Math.PI * 2 + R() * 0.3;
  const x = LAKE.x + Math.cos(a) * (LAKE.rx + 0.25);
  const z = LAKE.z + Math.sin(a) * (LAKE.rz + 0.25);
  if (Math.abs(x) > 11.3 || Math.abs(z) > 5.3) continue;
  if (distToPath(x, z) < 0.6) continue;
  ROCKS.push({ x, z, yaw: R() * Math.PI * 2, s: 0.6 + R() * 0.4 });
}

/** Reeds around the lake edge (thin cones, instanced). */
const REEDS: { x: number; z: number; s: number }[] = [];
for (let i = 0; i < 26; i++) {
  const a = (i / 26) * Math.PI * 2 + 0.1;
  const r = 1.0 + R() * 0.12;
  const x = LAKE.x + Math.cos(a) * LAKE.rx * r;
  const z = LAKE.z + Math.sin(a) * LAKE.rz * r;
  if (Math.abs(z) > 5 || Math.abs(x) > 11) continue;
  REEDS.push({ x, z, s: 0.7 + R() * 0.5 });
}

/** Flower clusters: a few tidy groups of 4-6 blooms, not single scattered dots. */
const FLOWERS: { x: number; z: number; s: number; c: THREE.Color }[] = [];
const FLOWER_COLS = ["#f4e27a", "#f6f2e8", "#e58fb8"].map((c) => new THREE.Color(c));
for (let k = 0; k < 7; k++) {
  for (let tries = 0; tries < 200; tries++) {
    const cx = (R() * 2 - 1) * 10;
    const cz = (R() * 2 - 1) * 4.8;
    if (!clear(cx, cz, 0.9)) continue;
    const col = FLOWER_COLS[k % FLOWER_COLS.length];
    const n = 4 + Math.floor(R() * 3);
    for (let j = 0; j < n; j++) {
      const a = R() * Math.PI * 2;
      const d = 0.25 + R() * 0.35;
      FLOWERS.push({ x: cx + Math.cos(a) * d, z: cz + Math.sin(a) * d, s: 0.9 + R() * 0.3, c: col });
    }
    break;
  }
}

function facingCentre(x: number, z: number): number {
  const len = Math.hypot(x, z) || 1;
  return Math.atan2(-x / len, -z / len);
}

// ---- textures and ribbons -------------------------------------------------------------------------------------

let grassTex: THREE.CanvasTexture | null = null;
/** Grass with soft light and dark patches and fine speckle: colour variation at the scale of the board. */
function grassTexture(): THREE.CanvasTexture {
  if (grassTex) return grassTex;
  const S = 1024;
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const g = c.getContext("2d");
  if (g) {
    const r = rng(77);
    g.fillStyle = "#7f9c52";
    g.fillRect(0, 0, S, S);
    const blobs = ["rgba(176,200,110,0.30)", "rgba(70,100,44,0.28)", "rgba(110,140,70,0.22)", "rgba(190,170,110,0.14)"];
    for (let i = 0; i < 70; i++) {
      const x = r() * S;
      const y = r() * S;
      const rad = 80 + r() * 170;
      const grd = g.createRadialGradient(x, y, 0, x, y, rad);
      const col = blobs[Math.floor(r() * blobs.length)];
      grd.addColorStop(0, col);
      grd.addColorStop(1, col.replace(/[\d.]+\)$/, "0)"));
      g.fillStyle = grd;
      g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
    for (let i = 0; i < 4000; i++) {
      g.fillStyle = r() > 0.5 ? `rgba(200,220,130,${r() * 0.14})` : `rgba(30,50,18,${r() * 0.16})`;
      g.fillRect(r() * S, r() * S, 2 + r() * 3, 2 + r() * 3);
    }
  }
  grassTex = new THREE.CanvasTexture(c);
  grassTex.colorSpace = THREE.SRGBColorSpace;
  grassTex.anisotropy = 4;
  return grassTex;
}

let dirtTex: THREE.CanvasTexture | null = null;
function dirtTexture(): THREE.CanvasTexture {
  if (dirtTex) return dirtTex;
  const S = 256;
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const g = c.getContext("2d");
  if (g) {
    const r = rng(9);
    g.fillStyle = "#a6926c";
    g.fillRect(0, 0, S, S);
    for (let i = 0; i < 900; i++) {
      g.fillStyle = r() < 0.5 ? `rgba(90,66,36,${r() * 0.25})` : `rgba(220,198,150,${r() * 0.25})`;
      g.fillRect(r() * S, r() * S, 1 + r() * 2, 1 + r() * 2);
    }
  }
  dirtTex = new THREE.CanvasTexture(c);
  dirtTex.colorSpace = THREE.SRGBColorSpace;
  dirtTex.wrapS = dirtTex.wrapT = THREE.RepeatWrapping;
  return dirtTex;
}

/** A flat ribbon along a path (XZ), width `w`, at height `y`. The start (v = 0) is at the front edge. */
function ribbonGeometry(curve: THREE.CatmullRomCurve3, w: number, y: number): THREE.BufferGeometry {
  const n = 80;
  const pts = curve.getSpacedPoints(n);
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  let along = 0;
  for (let i = 0; i <= n; i++) {
    const p = pts[i];
    const a = pts[Math.max(0, i - 1)];
    const b = pts[Math.min(n, i + 1)];
    const tx = b.x - a.x;
    const tz = b.z - a.z;
    const len = Math.hypot(tx, tz) || 1;
    if (i > 0) along += Math.hypot(p.x - pts[i - 1].x, p.z - pts[i - 1].z);
    const nx = (-tz / len) * (w / 2);
    const nz = (tx / len) * (w / 2);
    pos.push(p.x + nx, y, p.z + nz, p.x - nx, y, p.z - nz);
    uv.push(0, along / 2, 1, along / 2);
    if (i < n) {
      const k = i * 2;
      idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// ---- pieces -----------------------------------------------------------------------------------------------------

function Yard() {
  const map = grassTexture();
  const m = useMemo(() => new THREE.MeshStandardMaterial({ color: "#ffffff", map, roughness: 1 }), [map]);
  return (
    <mesh position={[0, GROUND_Y, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow material={m}>
      <planeGeometry args={[YARD_HX * 2, YARD_HZ * 2]} />
    </mesh>
  );
}

function Path() {
  const geo = useMemo(() => ribbonGeometry(PATH_CURVE, 0.5, GROUND_Y + 0.012), []);
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ color: "#c4aa80", map: dirtTexture(), roughness: 1 }), []);
  return <mesh geometry={geo} material={mat} receiveShadow />;
}

/** Stone ring around the volcano (the brick-like plaza the board had before). */
function Plaza() {
  const m = stoneMat("#d8d0bc", 7, 0.9);
  return (
    <mesh position={[0, GROUND_Y + 0.01, 0]} rotation={[-Math.PI / 2, 0, 0]} scale={[PLAZA_RX / PLAZA_RZ, 1, 1]} receiveShadow material={m}>
      <circleGeometry args={[PLAZA_RZ, 72]} />
    </mesh>
  );
}

function Lake() {
  const m = useMemo(
    () => new THREE.MeshStandardMaterial({ color: "#3d9bd6", roughness: 0.2, metalness: 0, emissive: "#0c4a7a", emissiveIntensity: 0.35 }),
    [],
  );
  return (
    <group>
      <mesh position={[LAKE.x, GROUND_Y + 0.03, LAKE.z]} rotation={[-Math.PI / 2, 0, 0]} scale={[LAKE.rx, LAKE.rz, 1]} material={m}>
        <circleGeometry args={[1, 40]} />
      </mesh>
      {/* wooden bridge across the lake from bank to bank */}
      <group position={[LAKE.x, SLAB_TOP, LAKE.z]}>
        <Prop role="prop_bridge" h={3.4} fit="span" castShadow />
      </group>
    </group>
  );
}

/** Low-poly trees (trunk and canopy as instanced meshes: a few dozen triangles per tree). */
function Groves() {
  const { trunk, canopy } = useMemo(() => {
    const trunkGeo = new THREE.CylinderGeometry(0.1, 0.14, 0.9, 5);
    trunkGeo.translate(0, 0.45, 0);
    const canopyGeo = new THREE.ConeGeometry(0.7, 1.7, 7); // a fir-like crown: a few dozen triangles
    canopyGeo.translate(0, 1.55, 0);
    const trunkM = new THREE.InstancedMesh(trunkGeo, new THREE.MeshStandardMaterial({ color: "#6b4a2b", roughness: 1 }), TREES.length);
    const canopyM = new THREE.InstancedMesh(canopyGeo, new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.9, flatShading: true }), TREES.length);
    const cols = ["#4f7d3a", "#5f8f44", "#3f6b32", "#6e9a4a"].map((c) => new THREE.Color(c));
    const m = new THREE.Matrix4();
    TREES.forEach((t, i) => {
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), i * 1.7);
      m.compose(new THREE.Vector3(t.x, SLAB_TOP, t.z), q, new THREE.Vector3(t.s, t.s, t.s));
      trunkM.setMatrixAt(i, m);
      canopyM.setMatrixAt(i, m);
      canopyM.setColorAt(i, cols[(i + t.kind) % cols.length]);
    });
    trunkM.instanceMatrix.needsUpdate = true;
    canopyM.instanceMatrix.needsUpdate = true;
    if (canopyM.instanceColor) canopyM.instanceColor.needsUpdate = true;
    trunkM.castShadow = true;
    canopyM.castShadow = true;
    return { trunk: trunkM, canopy: canopyM };
  }, []);
  return (
    <group>
      <primitive object={trunk} />
      <primitive object={canopy} />
    </group>
  );
}

/** Reeds at the lake edge and flower clusters: two InstancedMeshes. */
function Plants() {
  const reeds = useMemo(() => {
    const geo = new THREE.ConeGeometry(0.06, 0.6, 4);
    geo.translate(0, 0.3, 0);
    const m = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color: "#7b8f3c", roughness: 1 }), REEDS.length);
    const mat = new THREE.Matrix4();
    REEDS.forEach((d, i) => {
      mat.compose(new THREE.Vector3(d.x, GROUND_Y, d.z), new THREE.Quaternion(), new THREE.Vector3(d.s, d.s, d.s));
      m.setMatrixAt(i, mat);
    });
    m.instanceMatrix.needsUpdate = true;
    return m;
  }, []);
  const flowers = useMemo(() => {
    const geo = new THREE.SphereGeometry(0.1, 5, 4);
    geo.translate(0, 0.1, 0);
    const m = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ roughness: 0.9 }), FLOWERS.length);
    const mat = new THREE.Matrix4();
    FLOWERS.forEach((d, i) => {
      mat.compose(new THREE.Vector3(d.x, GROUND_Y, d.z), new THREE.Quaternion(), new THREE.Vector3(d.s, d.s, d.s));
      m.setMatrixAt(i, mat);
      m.setColorAt(i, d.c);
    });
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    return m;
  }, []);
  return (
    <group>
      <primitive object={reeds} />
      <primitive object={flowers} />
    </group>
  );
}

/** Mount Doom: the volcano, its crater glow, embers, a smoke column and a lava stream down the front flank. */
function Orodruin() {
  const lavaMat = useMemo(() => new THREE.MeshBasicMaterial({ color: "#ff7a22", toneMapped: false }), []);
  const lavaCore = useMemo(() => new THREE.MeshBasicMaterial({ color: "#ffd27a", toneMapped: false }), []);
  const lava = useMemo(() => {
    const pts = [
      new THREE.Vector3(0.0, 4.2, 0.25),
      new THREE.Vector3(0.12, 3.5, 0.9),
      new THREE.Vector3(0.35, 2.6, 1.7),
      new THREE.Vector3(0.6, 1.5, 2.5),
      new THREE.Vector3(0.9, 0.5, 3.1),
    ];
    return new THREE.CatmullRomCurve3(pts);
  }, []);
  const tube = useMemo(() => new THREE.TubeGeometry(lava, 24, 0.13, 6, false), [lava]);
  const core = useMemo(() => new THREE.TubeGeometry(lava, 24, 0.06, 5, false), [lava]);
  const acc = useRef(0);
  useFrame((_, dt) => {
    acc.current += dt;
    if (acc.current > 0.22) {
      acc.current = 0;
      fx.embers(0, 4.5, 0, 2);
    }
  });
  return (
    <group position={[0, SLAB_TOP, 0]}>
      <Prop role="prop_volcano_big" h={5.0} castShadow />
      <mesh geometry={tube} material={lavaMat} position={[0, 0.02, 0]} />
      <mesh geometry={core} material={lavaCore} position={[0, 0.02, 0]} />
      <GlowPulse position={[0, 4.6, 0]} color="#ff5a1a" size={2.4} amp={0.12} speed={1.1} opacity={0.6} />
      <GlowPulse position={[0.9, 0.7, 3.2]} color="#ff7a2a" size={1.3} amp={0.2} speed={2.1} opacity={0.5} />
      <SmokeColumn base={[0, 5.0, 0]} height={2.6} spread={0.25} />
    </group>
  );
}

function Torch({ x, z }: { x: number; z: number }) {
  return (
    <group position={[x, SLAB_TOP, z]}>
      <Prop role="prop_torch" h={0.9} />
      <GlowPulse position={[0, 1.05, 0]} color="#ffa040" size={0.9} amp={0.2} speed={3.6} opacity={0.8} />
    </group>
  );
}

function scatterMatrices(list: Placement[], baseY: number): THREE.Matrix4[] {
  return list.map((p) => {
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), p.yaw);
    return new THREE.Matrix4().compose(new THREE.Vector3(p.x, baseY, p.z), q, new THREE.Vector3(p.s, p.s, p.s));
  });
}

export function City() {
  const rocks = useMemo(() => scatterMatrices(ROCKS, SLAB_TOP), []);
  return (
    <group>
      <Yard />
      <Path />
      <Plaza />
      <Lake />
      <Plants />
      <Groves />
      <Orodruin />
      {rocks.length > 0 && <InstancedProp role="prop_rock" castShadow matrices={rocks} />}
      {CENTRE_LANDMARKS.map((p) => (
        <group key={p.role} position={[p.x, SLAB_TOP, p.z]} rotation={[0, facingCentre(p.x, p.z), 0]}>
          <Prop role={p.role} h={p.h} fit={p.fit} castShadow />
        </group>
      ))}
      {TORCHES.map(([x, z], i) => (
        <Torch key={i} x={x} z={z} />
      ))}
    </group>
  );
}
