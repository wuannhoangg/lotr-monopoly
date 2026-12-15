// The real models of the centre yard (public/models/yard_*.glb, registry src/assets/modelsYard.ts): one InstancedMesh
// per model type, whatever the number of placements. The yard glbs carry COLOR_0 and no normals, so they draw with a
// vertex-coloured flat material here; prop.tsx strips COLOR_0 from non-landmark roles, so these do not go through it.
// Geometry is cloned once per mount and disposed on unmount; the material is shared. Animals may sway (a few
// instance matrices, 10 Hz, no React state); the caller passes `sway` only on the medium and high tiers.
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import { YARD_MODELS } from "../assets/modelsYard";

export type YardKey = keyof typeof YARD_MODELS;

const MAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0, flatShading: true });

/** Loads the glbs ahead of the first frame (call once at module load). */
export function preloadYardModels(keys: YardKey[]): void {
  for (const k of keys) useGLTF.preload(YARD_MODELS[k].file);
}

/** The glb's single mesh, geometry only, expressed in the scene root's space (the scene graph is not kept). */
function bakedGeometry(scene: THREE.Object3D): THREE.BufferGeometry {
  scene.updateMatrixWorld(true);
  const meshes: THREE.Mesh[] = [];
  scene.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
  });
  const m = meshes[0];
  if (!m) throw new Error("yard model without a mesh");
  const inv = new THREE.Matrix4().copy(scene.matrixWorld).invert();
  return m.geometry.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld));
}

/**
 * One model type, instanced. `matrices` are placements in the parent's space (the model's pivot is its base centre,
 * facing +z, and its registry height is already baked in). `sway` lists instances that turn a little, 10 times a second.
 */
export function YardInstanced({
  model,
  matrices,
  castShadow = false,
  sway,
}: {
  model: YardKey;
  matrices: THREE.Matrix4[];
  castShadow?: boolean;
  sway?: number[];
}) {
  const gltf = useGLTF(YARD_MODELS[model].file);
  const mesh = useMemo(() => {
    const im = new THREE.InstancedMesh(bakedGeometry(gltf.scene), MAT, matrices.length);
    matrices.forEach((m, i) => im.setMatrixAt(i, m));
    im.instanceMatrix.needsUpdate = true;
    im.castShadow = castShadow;
    im.receiveShadow = true;
    // placements are not in the geometry bounds, so culling would be wrong
    im.frustumCulled = false;
    return im;
  }, [gltf, matrices, castShadow]);
  useEffect(
    () => () => {
      mesh.geometry.dispose();
      mesh.dispose();
    },
    [mesh],
  );
  return (
    <>
      <primitive object={mesh} />
      {sway && sway.length > 0 && <Sway mesh={mesh} base={matrices} idx={sway} />}
    </>
  );
}

/** Turns the listed instances a few degrees about their own base (a slow look-around), at 10 Hz. */
function Sway({ mesh, base, idx }: { mesh: THREE.InstancedMesh; base: THREE.Matrix4[]; idx: number[] }) {
  const acc = useRef(0);
  const tmp = useMemo(() => new THREE.Matrix4(), []);
  const spin = useMemo(() => new THREE.Matrix4(), []);
  useFrame((st, dt) => {
    acc.current += dt;
    if (acc.current < 0.1) return;
    acc.current = 0;
    const t = st.clock.elapsedTime;
    for (const i of idx) {
      const a = Math.sin(t * 0.45 + i * 2.3) * 0.12;
      tmp.copy(base[i]).multiply(spin.makeRotationY(a));
      mesh.setMatrixAt(i, tmp);
    }
    mesh.instanceMatrix.needsUpdate = true;
  });
  return null;
}
