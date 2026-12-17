// <Model role="hero_wizard" anim="idle" /> renders one poly.pizza glb.
// Each instance gets its own SkeletonUtils clone (geometry is shared), is normalised to cfg.height
// with feet at y=0 and centred on XZ, and plays the clip picked by `anim` with a 0.25 s cross-fade.
import { forwardRef, useEffect, useMemo } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import { clone as cloneRig } from "three/examples/jsm/utils/SkeletonUtils.js";
import { MODEL_CFG, MODEL_URL, type ClipKey, type ModelCfg, type ModelRole } from "./models";

const FADE = 0.25;
const PIECE_COLOR_BOOST = 1.8;
const PIECE_EMISSIVE = 0.5;

export interface ModelProps {
  role: ModelRole;
  /** Which state to play. Falls back to "idle", then to no animation. */
  anim?: ClipKey;
  /** Extra uniform scale applied on top of the normalised height. */
  scale?: number;
  /** Multiplies the material colour. Clones materials per instance only when set. */
  tint?: string;
  /** Repaints the whole model in this colour (strong player colour + self-lit emissive). Takes precedence over `tint`. */
  colorize?: string;
  castShadow?: boolean;
  position?: [number, number, number];
  rotation?: [number, number, number];
}

function tintMaterial(m: THREE.Material, c: THREE.Color): THREE.Material {
  const copy = m.clone();
  const col = (copy as { color?: THREE.Color }).color;
  if (col) col.multiply(c);
  return copy;
}

/**
 * Repaint one material in the player's colour. The colour is multiplied into the texture (details stay visible) and a
 * gentle emissive that follows the same texture keeps the shaded side from going dark, without the flat, blown-out look
 * (and bloom halo) a strong flat emissive gives.
 */
function colorizeMaterial(m: THREE.Material, target: THREE.Color): THREE.Material {
  const copy = m.clone();
  const mat = copy as THREE.MeshStandardMaterial;
  // Các model poly.pizza có texture rất tối (nâu/đen): nhân màu người chơi vào texture cho ra hình đen sì, khó nhìn.
  // Nâng màu nền lên gần màu người chơi sáng + một lớp tự phát sáng phẳng vừa phải để phần khuất sáng vẫn rõ màu.
  if (mat.color) mat.color.copy(target).lerp(new THREE.Color("#ffffff"), 0.4).multiplyScalar(PIECE_COLOR_BOOST);
  if (mat.emissive) {
    mat.emissive.copy(target);
    mat.emissiveIntensity = PIECE_EMISSIVE;
    mat.emissiveMap = null;
  }
  if (typeof mat.metalness === "number") mat.metalness = Math.min(mat.metalness, 0.1);
  if (typeof mat.roughness === "number") mat.roughness = Math.max(0.5, Math.min(mat.roughness, 0.8));
  return copy;
}

/** Clone the rig, apply colour/tint/shadows, then normalise: height (or span) to cfg.height, feet at y=0, centred on XZ. */
function prepare(
  src: THREE.Group,
  cfg: ModelCfg | undefined,
  tint: string | undefined,
  colorize: string | undefined,
  castShadow: boolean,
): THREE.Group {
  const root = cloneRig(src) as THREE.Group;
  const tintColor = tint ? new THREE.Color(tint) : undefined;
  const colorizeColor = colorize ? new THREE.Color(colorize) : undefined;
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    if (colorizeColor) {
      mesh.material = Array.isArray(mesh.material)
        ? mesh.material.map((m) => colorizeMaterial(m, colorizeColor))
        : colorizeMaterial(mesh.material, colorizeColor);
    } else if (tintColor) {
      mesh.material = Array.isArray(mesh.material)
        ? mesh.material.map((m) => tintMaterial(m, tintColor))
        : tintMaterial(mesh.material, tintColor);
    }
  });

  const holder = new THREE.Group();
  holder.add(root);
  holder.updateMatrixWorld(true);
  const size = new THREE.Box3().setFromObject(holder).getSize(new THREE.Vector3());
  const ref = cfg?.fit === "span" ? Math.max(size.x, size.z) : size.y;
  const k = ref > 1e-6 ? (cfg?.height ?? 1) / ref : 1;
  holder.scale.setScalar(k);
  holder.rotation.y = cfg?.yaw ?? 0;
  holder.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(holder);
  const c = box.getCenter(new THREE.Vector3());
  holder.position.set(-c.x, -box.min.y, -c.z);
  holder.updateMatrixWorld(true);
  return holder;
}

/** First clip matching the requested key, else the idle clip, else undefined. */
function pickClip(clips: THREE.AnimationClip[], cfg: ModelCfg | undefined, key: ClipKey | undefined): THREE.AnimationClip | undefined {
  const find = (re: RegExp | undefined) => (re ? clips.find((c) => re.test(c.name)) : undefined);
  return (key ? find(cfg?.[key]) : undefined) ?? find(cfg?.idle);
}

export const Model = forwardRef<THREE.Group, ModelProps>(function Model(
  { role, anim = "idle", scale = 1, tint, colorize, castShadow = true, position, rotation },
  ref,
) {
  const gltf = useGLTF(MODEL_URL[role]);
  const cfg = MODEL_CFG[role];
  const holder = useMemo(
    () => prepare(gltf.scene, cfg, tint, colorize, castShadow),
    [gltf.scene, cfg, tint, colorize, castShadow],
  );
  const mixer = useMemo(() => new THREE.AnimationMixer(holder), [holder]);
  const clip = useMemo(() => pickClip(gltf.animations, cfg, anim), [gltf.animations, cfg, anim]);

  useEffect(() => {
    return () => {
      mixer.stopAllAction();
      mixer.uncacheRoot(holder);
    };
  }, [mixer, holder]);

  useEffect(() => {
    if (!clip) return;
    const action = mixer.clipAction(clip, holder);
    action.reset().setEffectiveWeight(1).fadeIn(FADE).play();
    return () => {
      action.fadeOut(FADE);
    };
  }, [mixer, holder, clip]);

  useFrame((_, dt) => {
    mixer.update(dt);
  });

  return (
    <group ref={ref} scale={scale} position={position} rotation={rotation}>
      <primitive object={holder} />
    </group>
  );
});

/** Start downloading models before they are first shown (call at app start or on the setup screen). */
export function preloadModels(roles: readonly ModelRole[]): void {
  for (const role of roles) useGLTF.preload(MODEL_URL[role]);
}

/** Clip names found in a model file, for picking cfg regexes or debugging. Suspends until loaded. */
export function useModelClips(role: ModelRole): string[] {
  const gltf = useGLTF(MODEL_URL[role]);
  return useMemo(() => gltf.animations.map((a) => a.name), [gltf]);
}
