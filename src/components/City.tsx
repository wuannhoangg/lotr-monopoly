// Centre yard of the board: a small map of Middle-earth inside the ring. This file draws the base of the yard (painted
// ground with regional washes, the stone plaza round Orodruin with its lava stream and embers, the blue lake with a
// wooden bridge and reeds, the flower clusters, the front path between two torches) and mounts the decor (villages,
// camps, forest, Mordor, Gondor, the river and ford, animated smoke, sparks and birds) from world/yardDecor.tsx.
// The layout and the free-space rules are in world/yardLayout.ts; the painted textures are in world/yardPaint.ts.
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { Prop } from "../world/models/prop";
import { GlowPulse, SmokeColumn } from "../world/models/fx";
import { stoneMat } from "../world/assets";
import { fx } from "../fx/particles";
import { SLAB_TOP } from "../world/tileGeo";
import { useQuality } from "../world/quality";
import * as L from "../world/yardLayout";
import { dirtTexture, ribbonGeometry, yardGroundTexture } from "../world/yardPaint";
import { YardDecor } from "../world/yardDecor";

const GROUND_Y = SLAB_TOP + 0.008;
const PLAZA_RX = L.PLAZA.rx;
const PLAZA_RZ = L.PLAZA.rz;
const LAKE = L.LAKE;

/** Torches: the two at the path start, one at the front, and the two Mordor braziers (in yardDecor). */
const TORCHES: [number, number][] = [
  [L.PATH_START[0] + 0.5, L.PATH_START[1] + 0.55],
  [L.PATH_START[0] + 0.5, L.PATH_START[1] - 0.55],
  [2.0, 5.2],
];

// ---- deterministic scatter (computed once) ----------------------------------------------------------------------

const R = L.rng(20260);

/** Reeds around the lake edge (thin cones, instanced). */
const REEDS: { x: number; z: number; s: number }[] = [];
for (let i = 0; i < 26; i++) {
  const a = (i / 26) * Math.PI * 2 + 0.1;
  const r = 1.0 + R() * 0.12;
  const x = LAKE.x + Math.cos(a) * LAKE.rx * r;
  const z = LAKE.z + Math.sin(a) * LAKE.rz * r;
  if (!L.freeAt(x, z, 0.1, true)) continue;
  REEDS.push({ x, z, s: 0.7 + R() * 0.5 });
}

/** Flower clusters: a few tidy groups of 4-6 blooms, on free grass (not in Mordor). */
const FLOWERS: { x: number; z: number; s: number; c: THREE.Color }[] = [];
const FLOWER_COLS = ["#f4e27a", "#f6f2e8", "#e58fb8"].map((c) => new THREE.Color(c));
for (let k = 0; k < 8; k++) {
  for (let tries = 0; tries < 300; tries++) {
    const cx = (R() * 2 - 1) * 11;
    const cz = (R() * 2 - 1) * 5.6;
    if (L.inMordor(cx, cz) || !L.freeAt(cx, cz, 0.7)) continue;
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

// ---- pieces -----------------------------------------------------------------------------------------------------

/** Dispose a per-mount object on unmount (module-level textures are shared and kept). */
function useDisposeOnUnmount(...objs: { dispose(): void }[]) {
  useEffect(() => () => objs.forEach((o) => o.dispose()), objs); // eslint-disable-line react-hooks/exhaustive-deps
}

function Yard() {
  const map = yardGroundTexture();
  const m = useMemo(() => new THREE.MeshStandardMaterial({ color: "#ffffff", map, roughness: 1 }), [map]);
  useDisposeOnUnmount(m);
  return (
    <mesh position={[0, GROUND_Y, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow material={m}>
      <planeGeometry args={[L.YARD_HX * 2, L.YARD_HZ * 2]} />
    </mesh>
  );
}

/** The main path from the front-left torches to the plaza. Its start (v = 0) is at the front edge. */
function Path() {
  const geo = useMemo(() => ribbonGeometry(L.PATH_CURVE, 0.5, GROUND_Y + 0.012), []);
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ color: "#c4aa80", map: dirtTexture(), roughness: 1 }), []);
  useDisposeOnUnmount(geo, mat);
  return <mesh geometry={geo} material={mat} receiveShadow />;
}

/** Stone ring around the volcano (the brick-like plaza). */
function Plaza() {
  const m = stoneMat("#d8d0bc", 7, 0.9);
  return (
    <mesh
      position={[0, GROUND_Y + 0.01, 0]}
      rotation={[-Math.PI / 2, 0, 0]}
      scale={[PLAZA_RX / PLAZA_RZ, 1, 1]}
      receiveShadow
      material={m}
    >
      <circleGeometry args={[PLAZA_RZ, 72]} />
    </mesh>
  );
}

function Lake() {
  const m = useMemo(
    () => new THREE.MeshStandardMaterial({ color: "#3d9bd6", roughness: 0.2, metalness: 0, emissive: "#0c4a7a", emissiveIntensity: 0.35 }),
    [],
  );
  useDisposeOnUnmount(m);
  return (
    <group>
      <mesh position={[LAKE.x, GROUND_Y + 0.03, LAKE.z]} rotation={[-Math.PI / 2, 0, 0]} scale={[LAKE.rx, LAKE.rz, 1]} material={m}>
        <circleGeometry args={[1, 40]} />
      </mesh>
      {/* wooden bridge across the lake */}
      <group position={[LAKE.x, SLAB_TOP, LAKE.z]}>
        <Prop role="prop_bridge" h={3.4} fit="span" castShadow />
      </group>
    </group>
  );
}

/** Flower clusters and reeds: two InstancedMeshes. */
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
    m.frustumCulled = false;
    return m;
  }, []);
  useDisposeOnUnmount(reeds, reeds.geometry, reeds.material as THREE.Material);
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
    m.frustumCulled = false;
    return m;
  }, []);
  useDisposeOnUnmount(flowers, flowers.geometry, flowers.material as THREE.Material);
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
  useDisposeOnUnmount(tube, core, lavaMat, lavaCore);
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

export function City() {
  const { level } = useQuality();


  return (
    <group>
      <Yard />
      <Path />
      <Plaza />
      <Lake />
      <Plants />
      <Orodruin />
      {TORCHES.map(([x, z], i) => (
        <group key={i} position={[x, SLAB_TOP, z]}>
          <Prop role="prop_torch" h={0.9} />
        </group>
      ))}
      <YardDecor lite={level === "low"} />
    </group>
  );
}
