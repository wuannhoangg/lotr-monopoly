// Animated extras for real-model props: a pulsing additive glow sprite and a column of rising smoke puffs.
// Both reuse module-level textures; per-frame work is a few scalar writes (no allocations).
import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { glowTexture, mistTexture } from "../assets";

/** Additive sprite that breathes in size and brightness. */
export function GlowPulse({
  position,
  color,
  size,
  amp = 0.18,
  speed = 1.6,
  opacity = 0.75,
}: {
  position: [number, number, number];
  color: string;
  size: number;
  amp?: number;
  speed?: number;
  opacity?: number;
}) {
  const ref = useRef<THREE.Sprite>(null);
  const material = useMemo(
    () =>
      new THREE.SpriteMaterial({
        map: glowTexture(),
        color,
        transparent: true,
        opacity,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    [color, opacity],
  );
  useFrame(({ clock }) => {
    const s = ref.current;
    if (!s) return;
    const k = size * (1 + amp * Math.sin(clock.elapsedTime * speed));
    s.scale.set(k, k, 1);
  });
  return <sprite ref={ref} position={position} material={material} scale={[size, size, 1]} />;
}

const PUFFS = 5;

/** Grey smoke puffs that rise from `base` over `height`, looping at different phases. */
export function SmokeColumn({
  base,
  height,
  spread = 0.12,
  color = "#7a6a66",
}: {
  base: [number, number, number];
  height: number;
  spread?: number;
  color?: string;
}) {
  const refs = useRef<(THREE.Sprite | null)[]>([]);
  const mats = useMemo(
    () =>
      Array.from(
        { length: PUFFS },
        () =>
          new THREE.SpriteMaterial({
            map: mistTexture(),
            color,
            transparent: true,
            opacity: 0.4,
            depthWrite: false,
          }),
      ),
    [color],
  );
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    for (let i = 0; i < PUFFS; i++) {
      const s = refs.current[i];
      if (!s) continue;
      const phase = (t * 0.22 + i / PUFFS) % 1;
      s.position.set(base[0] + Math.sin(i * 2.1 + phase * 3) * spread, base[1] + phase * height, base[2]);
      const k = 0.35 + phase * 1.3;
      s.scale.set(k, k, 1);
      mats[i].opacity = 0.42 * Math.sin(phase * Math.PI);
    }
  });
  return (
    <group>
      {mats.map((m, i) => (
        <sprite key={i} ref={(el) => (refs.current[i] = el)} material={m} position={base} scale={[0.4, 0.4, 1]} />
      ))}
    </group>
  );
}
