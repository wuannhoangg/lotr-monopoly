// Static real-model prop (poly.pizza glb from public/models). Use for anything that does not animate.
// Build cost is paid once per role: the glb primitives are merged into one vertex-coloured mesh (flat-colour
// models), or one mesh per material (textured models and the ring, which keep their maps and metal materials).
// Each instance is a clone that shares geometry and materials, so a flat model costs one draw call per instance.
import { useMemo } from "react";
import * as THREE from "three";
import { useGLTF } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { MODEL_CFG, MODEL_URL, type ModelCfg, type ModelRole } from "../../assets/models";
import { LANDMARK_CFG, LANDMARK_URL, type LandmarkRole } from "../../assets/modelsLandmarks";

/** Any role a Prop can draw: the shared registry or a landmark file (landmark_* roles bake their colours). */
export type PropRole = ModelRole | LandmarkRole;
const urlOf = (r: PropRole): string => (r in LANDMARK_URL ? LANDMARK_URL[r as LandmarkRole] : MODEL_URL[r as ModelRole]);
const cfgOf = (r: PropRole): ModelCfg | undefined =>
  r in LANDMARK_CFG ? LANDMARK_CFG[r as LandmarkRole] : MODEL_CFG[r as ModelRole];
/** Landmarks were baked to COLOR_0 by the landmark builder; other glbs keep the old material-colour path. */
const isBaked = (r: PropRole): boolean => r in LANDMARK_URL;

export interface PropProps {
  role: PropRole;
  /** World height, or largest horizontal extent when fit is "span". Falls back to the registry value. */
  h?: number;
  fit?: "y" | "span";
  /** Extra facing around Y (radians), added to the registry yaw. */
  yaw?: number;
  /** Colour multiplier, e.g. "#ff8080". */
  tint?: string;
  castShadow?: boolean;
  position?: [number, number, number];
  /** Rotation around Y at placement (radians). */
  rotY?: number;
}

/** Roles whose original materials must stay (metal, maps). Everything else is merged to vertex colours. */
const KEEP_MATERIALS = new Set<PropRole>(["prop_ring"]);

const VERTEX_MAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0 });

type Part = { geo: THREE.BufferGeometry; mat: THREE.Material };
const PARTS = new Map<string, Part[]>();
const TEMPLATES = new Map<string, THREE.Object3D>();

function hasMap(m: THREE.Material): boolean {
  return !!(m as THREE.MeshStandardMaterial).map;
}

/** Bake every mesh of the glb into world-space parts (geometry already transformed by the scene graph). */
function buildParts(
  src: THREE.Object3D,
  key: string,
  tint: string | undefined,
  keepMats: boolean,
  filter: (m: THREE.Mesh) => boolean = () => true,
  baked = false,
): Part[] {
  const hit = PARTS.get(key);
  if (hit) return hit;
  src.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(src.matrixWorld).invert();
  const rel = new THREE.Matrix4();
  const tc = tint ? new THREE.Color(tint) : null;

  const meshes: THREE.Mesh[] = [];
  src.traverse((o) => {
    if ((o as THREE.Mesh).isMesh && filter(o as THREE.Mesh)) meshes.push(o as THREE.Mesh);
  });
  const textured = keepMats || meshes.some((m) => !Array.isArray(m.material) && hasMap(m.material));

  const parts: Part[] = [];
  if (textured) {
    // one merged geometry per distinct material; keeps uv and the original material (tinted by clone)
    const byMat = new Map<THREE.Material, THREE.BufferGeometry[]>();
    for (const m of meshes) {
      if (Array.isArray(m.material)) continue;
      rel.multiplyMatrices(inv, m.matrixWorld);
      const g = m.geometry.clone().applyMatrix4(rel).toNonIndexed();
      if (!g.attributes.normal) g.computeVertexNormals();
      if (!g.attributes.uv) g.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
      for (const name of Object.keys(g.attributes)) if (!["position", "normal", "uv"].includes(name)) g.deleteAttribute(name);
      const list = byMat.get(m.material as THREE.Material) ?? [];
      list.push(g);
      byMat.set(m.material as THREE.Material, list);
    }
    for (const [mt, gs] of byMat) {
      const mat = tc ? (mt.clone() as THREE.Material) : mt;
      if (tc) (mat as { color?: THREE.Color }).color?.multiply(tc);
      parts.push({ geo: mergeGeometries(gs, false), mat });
    }
  } else {
    // flat colours: bake each material colour into a vertex colour attribute, then merge into one mesh
    const gs: THREE.BufferGeometry[] = [];
    const col = new THREE.Color();
    for (const m of meshes) {
      if (Array.isArray(m.material)) continue;
      rel.multiplyMatrices(inv, m.matrixWorld);
      const g = m.geometry.clone().applyMatrix4(rel).toNonIndexed();
      if (!g.attributes.normal) g.computeVertexNormals();
      // landmark glbs carry their texture colours as COLOR_0 (baked); everything else uses the material colour
      const vc = baked ? (g.getAttribute("color") as THREE.BufferAttribute | undefined) : undefined;
      for (const name of Object.keys(g.attributes)) if (!["position", "normal", "color"].includes(name)) g.deleteAttribute(name);
      if (!vc) g.deleteAttribute("color");
      const base = (m.material as { color?: THREE.Color }).color ?? new THREE.Color("#ffffff");
      col.copy(base);
      if (tc) col.multiply(tc);
      const n = g.attributes.position.count;
      const arr = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        const k = vc ? vc.getX(i) : 1;
        const kg = vc ? vc.getY(i) : 1;
        const kb = vc ? vc.getZ(i) : 1;
        arr[i * 3] = col.r * k;
        arr[i * 3 + 1] = col.g * kg;
        arr[i * 3 + 2] = col.b * kb;
      }
      g.setAttribute("color", new THREE.Float32BufferAttribute(arr, 3));
      gs.push(g);
    }
    if (gs.length) parts.push({ geo: mergeGeometries(gs, false), mat: VERTEX_MAT });
  }
  PARTS.set(key, parts);
  return parts;
}

/** Mesh or any ancestor node named like "...Blades..." (the windmill sails). */
function isBladeMesh(m: THREE.Object3D): boolean {
  for (let o: THREE.Object3D | null = m; o; o = o.parent) if (/blade/i.test(o.name)) return true;
  return false;
}

/**
 * Windmill sails as their own group: the geometry is re-centred on its own bounding-box centre (the hub), and
 * the group pivots around the thinnest axis of the sails. Prop() spins it every frame (see SPIN_SPEED).
 */
function bladeGroup(src: THREE.Object3D, key: string, tint: string | undefined, keep: boolean, castShadow: boolean): THREE.Group {
  const g = new THREE.Group();
  g.name = "blades";
  const parts = buildParts(src, `${key}|blades`, tint, keep, isBladeMesh);
  const box = new THREE.Box3();
  const geos = parts.map((p) => p.geo.clone());
  geos.forEach((geo) => {
    geo.computeBoundingBox();
    box.union(geo.boundingBox as THREE.Box3);
  });
  const c = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const axis = size.x <= size.y && size.x <= size.z ? "x" : size.y <= size.z ? "y" : "z";
  g.position.copy(c);
  g.userData.axis = axis;
  parts.forEach((p, i) => {
    const geo = geos[i].translate(-c.x, -c.y, -c.z);
    const mesh = new THREE.Mesh(geo, p.mat);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    g.add(mesh);
  });
  return g;
}

/** Radians per second for props that have a spinning part. */
const SPIN_SPEED: Partial<Record<PropRole, number>> = { prop_windmill: 0.9 };

function buildTemplate(
  src: THREE.Object3D,
  role: PropRole,
  height: number,
  fit: "y" | "span",
  yaw: number,
  tint: string | undefined,
  castShadow: boolean,
): THREE.Object3D {
  const pkey = `${role}|${tint ?? ""}`;
  const tkey = `${pkey}|${height.toFixed(3)}|${fit}|${yaw.toFixed(3)}|${castShadow ? 1 : 0}`;
  const hit = TEMPLATES.get(tkey);
  if (hit) return hit;

  const holder = new THREE.Group();
  const keep = KEEP_MATERIALS.has(role);
  const spins = role === "prop_windmill";
  const notBlade = (m: THREE.Mesh) => !(spins && isBladeMesh(m));
  for (const p of buildParts(src, pkey, tint, keep, notBlade, isBaked(role))) {
    const mesh = new THREE.Mesh(p.geo, p.mat);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    holder.add(mesh);
  }
  if (spins) holder.add(bladeGroup(src, pkey, tint, keep, castShadow));
  holder.rotation.y = yaw;
  holder.updateMatrixWorld(true);
  const size = new THREE.Box3().setFromObject(holder).getSize(new THREE.Vector3());
  const ref = fit === "span" ? Math.max(size.x, size.z) : size.y;
  holder.scale.setScalar(ref > 1e-6 ? height / ref : 1);
  holder.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(holder);
  const c = box.getCenter(new THREE.Vector3());
  holder.position.set(-c.x, -box.min.y, -c.z);
  TEMPLATES.set(tkey, holder);
  return holder;
}

export function Prop({ role, h, fit, yaw, tint, castShadow = false, position, rotY = 0 }: PropProps) {
  const gltf = useGLTF(urlOf(role));
  const cfg = cfgOf(role);
  const height = h ?? cfg?.height ?? 1;
  const f = fit ?? cfg?.fit ?? "y";
  const yw = yaw ?? cfg?.yaw ?? 0;
  const obj = useMemo(
    () => buildTemplate(gltf.scene, role, height, f, yw, tint, castShadow).clone(true),
    [gltf.scene, role, height, f, yw, tint, castShadow],
  );
  const speed = SPIN_SPEED[role] ?? 0;
  useFrame((_, dt) => {
    if (!speed) return;
    const blades = obj.getObjectByName("blades");
    if (!blades) return;
    const axis = (blades.userData.axis as "x" | "y" | "z") ?? "z";
    blades.rotation[axis] += dt * speed;
  });
  return (
    <group position={position} rotation={[0, rotY, 0]}>
      <primitive object={obj} />
    </group>
  );
}

/** Every model role the world layer uses. Board preloads these before the first frame. */
export const WORLD_ROLES: ModelRole[] = [
  "hero_hobbit", "hero_elf", "hero_dwarf", "unit_knight", "unit_knight_plate", "unit_king", "unit_goblin",
  "unit_horse_white", "unit_warg", "unit_ogre", "monster_dragon", "monster_eagle", "monster_hawk",
  "prop_tower_guard", "prop_tower_wood", "prop_tower_stone", "prop_tower_round", "prop_wall_gate", "prop_gate",
  "prop_house_inn", "prop_house_small", "prop_house_stable", "prop_house_cottage", "prop_house_tall", "prop_hut_thatch",
  "prop_volcano_big", "prop_tree_b", "prop_tree_c", "prop_tree_dead", "prop_pine", "prop_oak", "prop_mountain",
  "prop_rock", "prop_tent", "prop_forge", "prop_banner", "prop_torch", "prop_chest", "prop_coins", "prop_crown",
  "prop_ring", "prop_windmill", "prop_fortress", "prop_shield", "prop_sword",
];

/**
 * Many copies of one static prop as InstancedMeshes (one draw call per material part, whatever the count).
 * `matrices` are placements in the parent's space; the prop's own fit/height/yaw are baked into the template.
 */
export function InstancedProp({
  role,
  h,
  fit,
  castShadow = false,
  matrices,
}: {
  role: PropRole;
  h?: number;
  fit?: "y" | "span";
  castShadow?: boolean;
  matrices: THREE.Matrix4[];
}) {
  const gltf = useGLTF(urlOf(role));
  const cfg = cfgOf(role);
  const height = h ?? cfg?.height ?? 1;
  const f = fit ?? cfg?.fit ?? "y";
  const group = useMemo(() => {
    const tpl = buildTemplate(gltf.scene, role, height, f, cfg?.yaw ?? 0, undefined, castShadow);
    tpl.updateMatrix();
    const out = new THREE.Group();
    const n = Math.max(1, matrices.length);
    tpl.traverse((o) => {
      const src = o as THREE.Mesh;
      if (!src.isMesh) return;
      const im = new THREE.InstancedMesh(src.geometry, src.material, n);
      im.count = matrices.length;
      const local = new THREE.Matrix4().multiplyMatrices(tpl.matrix, src.matrix);
      matrices.forEach((m, k) => im.setMatrixAt(k, new THREE.Matrix4().multiplyMatrices(m, local)));
      im.instanceMatrix.needsUpdate = true;
      im.castShadow = castShadow;
      im.receiveShadow = true;
      im.visible = matrices.length > 0;
      // placements are not in the geometry bounds, so culling would be wrong
      im.frustumCulled = false;
      out.add(im);
    });
    return out;
  }, [gltf.scene, role, height, f, castShadow, matrices, cfg]);
  return <primitive object={group} />;
}
