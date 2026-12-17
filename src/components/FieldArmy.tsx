// Hero extras: the field army as a few tiny unit figures standing behind the hero (one figure per four units,
// max five), and the floating "Lv N / N quân" badge. Both live under the hero's tile root, so they follow the hop.
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { Model, preloadModels } from "../assets/Model";
import type { ModelRole } from "../assets/models";
import { UNITS } from "../game/units";
import type { Squad, UnitClass } from "../game/types";

/** Unit model used for each class (tiny figures, see models.ts for their heights). */
const CLASS_ROLE: Record<UnitClass, ModelRole> = {
  inf: "unit_knight",
  spear: "unit_knight_plate",
  archer: "unit_archer",
  cav: "unit_horse_white",
  siege: "unit_siege",
};
const FIGURE_SCALE = 0.45;
const MAX_FIGURES = 5;

preloadModels(["unit_knight", "unit_knight_plate", "unit_archer", "unit_horse_white", "unit_siege"]);

/** Figure count (ceil(units / 4), max 5) and the model for the dominant class of the army. */
function armyFigures(army: Squad[]): { count: number; role: ModelRole | null } {
  const perClass: Partial<Record<UnitClass, number>> = {};
  let total = 0;
  for (const s of army) {
    const cls = UNITS[s.unit]?.cls;
    total += s.count;
    if (cls) perClass[cls] = (perClass[cls] ?? 0) + s.count;
  }
  if (total <= 0) return { count: 0, role: null };
  let best: UnitClass = "inf";
  let bestN = -1;
  for (const k of Object.keys(perClass) as UnitClass[]) {
    const n = perClass[k] ?? 0;
    if (n > bestN) {
      best = k;
      bestN = n;
    }
  }
  return { count: Math.min(MAX_FIGURES, Math.ceil(total / 4)), role: CLASS_ROLE[best] };
}

/**
 * The field army: figures in a staggered arc on the side of the tile facing away from the board centre,
 * with a small owner-coloured banner. Re-orients itself each frame so the figures stay "behind" the hero.
 */
export function FieldArmy({ army, color }: { army: Squad[]; color: string }) {
  const groupRef = useRef<THREE.Group>(null);
  const { count, role } = useMemo(() => armyFigures(army), [army]);

  useFrame(() => {
    const g = groupRef.current;
    const p = g?.parent?.position;
    if (!g || !p) return;
    // outward direction = from the board centre through the tile
    g.rotation.y = Math.atan2(p.x, p.z);
  });

  if (count === 0 || !role) return null;
  const figures: { x: number; z: number }[] = [];
  for (let i = 0; i < count; i++) {
    figures.push({ x: (i - (count - 1) / 2) * 0.55, z: 1.15 + (i % 2) * 0.3 });
  }
  return (
    <group ref={groupRef}>
      {figures.map((f, i) => (
        <group key={i} position={[f.x, 0, f.z]}>
          <Model role={role} scale={FIGURE_SCALE} tint="#ffffff" castShadow={false} anim="idle" />
        </group>
      ))}
      {/* banner pole and cloth in the owner's colour, behind the figures */}
      <mesh position={[0, 1.3, 1.55]}>
        <boxGeometry args={[0.04, 1.6, 0.04]} />
        <meshStandardMaterial color="#4a3320" />
      </mesh>
      <mesh position={[0.22, 1.85, 1.55]}>
        <boxGeometry args={[0.44, 0.3, 0.02]} />
        <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.25} />
      </mesh>
    </group>
  );
}

const BADGE_W = 256;
const BADGE_H = 110;

/**
 * Floating "Lv N" with the army size, drawn on a canvas sprite. The canvas is redrawn only when the
 * level, the unit count or the owner colour changes.
 */
export function HeroBadge({ level, units, color, y }: { level: number; units: number; color: string; y: number }) {
  const canvas = useMemo(() => {
    const c = document.createElement("canvas");
    c.width = BADGE_W;
    c.height = BADGE_H;
    return c;
  }, []);
  const tex = useMemo(() => {
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }, [canvas]);
  const mat = useMemo(() => new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }), [tex]);

  useEffect(() => {
    const draw = () => {
      const x = canvas.getContext("2d");
      if (!x) return;
      x.clearRect(0, 0, BADGE_W, BADGE_H);
      const r = 22;
      x.beginPath();
      x.moveTo(r, 4);
      x.arcTo(BADGE_W - 4, 4, BADGE_W - 4, BADGE_H - 4, r);
      x.arcTo(BADGE_W - 4, BADGE_H - 4, 4, BADGE_H - 4, r);
      x.arcTo(4, BADGE_H - 4, 4, 4, r);
      x.arcTo(4, 4, BADGE_W - 4, 4, r);
      x.closePath();
      x.fillStyle = "rgba(20,14,8,0.82)";
      x.fill();
      x.strokeStyle = color;
      x.lineWidth = 5;
      x.stroke();
      x.textAlign = "center";
      x.textBaseline = "middle";
      x.fillStyle = "#f2d27a";
      x.font = "600 50px Alegreya SC, Georgia, serif";
      x.fillText(`Lv ${level}`, BADGE_W / 2, 40);
      x.fillStyle = "#e8d9b0";
      x.font = "500 30px 'Alegreya Sans', Georgia, serif";
      x.fillText(`${units} quân`, BADGE_W / 2, 84);
      tex.needsUpdate = true;
    };
    draw();
    // redraw once the Alegreya SC face has loaded (first draw may use the fallback)
    void document.fonts?.load("600 50px Alegreya SC").then(draw, () => undefined);
  }, [canvas, tex, level, units, color]);

  useEffect(() => () => {
    mat.dispose();
    tex.dispose();
  }, [mat, tex]);

  return (
    <sprite position={[0, y, 0]} scale={[1.5, 0.66, 1]}>
      <primitive object={mat} attach="material" />
    </sprite>
  );
}
