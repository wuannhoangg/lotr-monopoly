// Board frame: carved stone plinth, dark-oak rectangular playing slab, four stone pads outside the four corner cards,
// and an ember glow at the Mordor (gotojail) corner. Each CORNER CARD carries its own small 3D landmark standing on
// the inner half of the card (Go: Bag End, Jail: Moria gates, Free parking: cottage inn, Go to jail: Eye of Sauron).
// The outer pads hold other dressing (a watchtower, a dead tree and rock cluster, a tree grove, braziers and a banner),
// so no building repeats. Front of each model faces the board centre.
import * as THREE from "three";
import { useGLTF } from "@react-three/drei";
import { geo, glowTexture, stoneMat, woodMat } from "./assets";
import { cellSize, inwardDir, tileCenter } from "../components/positions";
import { Prop } from "./models/prop";
import { GlowPulse } from "./models/fx";
import { LANDMARK_URL, type LandmarkRole } from "../assets/modelsLandmarks";
import { CARD_Y, PAD_R, PAD_X, PAD_Z, SLAB_HX, SLAB_HZ, SLAB_TOP } from "./tileGeo";

const PLINTH_MARGIN = 0.9;

/** Corner cards: the landmark that stands on each (inner half of the card, so the name plate stays clear). */
export const CARD_LANDMARKS: { index: number; role: LandmarkRole; h: number; fit?: "y" | "span" }[] = [
  { index: 0, role: "landmark_bag_end", h: 1.9, fit: "span" }, // Go: Bag End
  { index: 10, role: "landmark_barad_dur", h: 2.5 }, // Jail: a dark Mordor spire (Dol Guldur style prison)
  { index: 20, role: "landmark_cottage", h: 1.6 }, // Free parking: a cottage inn
  { index: 30, role: "landmark_eye_of_sauron", h: 2.7 }, // Go to jail: the Eye
];

/** Landmarks actually placed on the board: the four corner cards here plus the three yard landmarks in yardDecor. */
export const BOARD_LANDMARKS: LandmarkRole[] = [
  "landmark_bag_end", "landmark_barad_dur", "landmark_cottage", "landmark_eye_of_sauron",
  "landmark_meduseld", "landmark_isengard", "landmark_rivendell",
];
/** Start the used landmark downloads (called by Scene when a game starts; the menu downloads no models). */
export function preloadBoardLandmarks(): void {
  for (const role of BOARD_LANDMARKS) useGLTF.preload(LANDMARK_URL[role]);
}

/** Corner cell index -> the stone-pad centre outside that corner (diagonal to the corner cell). */
function padXZ(index: number): [number, number] {
  const sx = index === 0 || index === 30 ? 1 : -1;
  const sz = index === 0 || index === 10 ? 1 : -1;
  return [sx * PAD_X, sz * PAD_Z];
}

/** A landmark on its corner card. Corner cards print the picture on the left (screen) half and the name on the right,
 *  so the model stands centred on the picture half (x offset toward the left of the card, clear of the name). */
function CardLandmark({ index, role, h, fit }: (typeof CARD_LANDMARKS)[number]) {
  const c = tileCenter(index);
  const { dx, dz } = inwardDir(index);
  const ox = -cellSize(index).w * 0.25; // a quarter of the card width toward its picture half
  const oz = 0.05;
  return (
    <group position={[c.x + ox, CARD_Y, c.z + oz]} rotation={[0, Math.atan2(dx, dz), 0]}>
      <Prop role={role} h={h} fit={fit} castShadow />
    </group>
  );
}

/** Small stone brazier with a flickering fire glow (one glow sprite each, cheap). */
function Brazier({ x, z, color = "#ff8a3a" }: { x: number; z: number; color?: string }) {
  const stone = stoneMat("#8f887a", 12, 0.95);
  const y = SLAB_TOP + 0.24;
  return (
    <group position={[x, y, z]}>
      <mesh position={[0, 0.35, 0]} castShadow material={stone}>
        <cylinderGeometry args={[0.07, 0.12, 0.7, 8]} />
      </mesh>
      <mesh position={[0, 0.78, 0]} castShadow material={stone}>
        <cylinderGeometry args={[0.2, 0.13, 0.22, 10]} />
      </mesh>
      <GlowPulse position={[0, 1.1, 0]} color={color} size={0.9} amp={0.18} speed={3.1} opacity={0.75} />
    </group>
  );
}

/** Outer pad contents: one different set per corner, all cheap (merged props and a few braziers). */
function PadDressing({ index }: { index: number }) {
  const [x, z] = padXZ(index);
  const { dx, dz } = inwardDir(index);
  const yaw = Math.atan2(dx, dz);
  const base = SLAB_TOP + 0.24;
  if (index === 0) {
    // Go: a watchtower with a banner pole beside it
    return (
      <group>
        <group position={[x, base, z]} rotation={[0, yaw, 0]}>
          <Prop role="prop_tower_guard" h={2.3} castShadow />
        </group>
        <group position={[x + dx * 0.5 - dz * 0.9, base, z + dz * 0.5 + dx * 0.9]}>
          <Prop role="prop_banner" h={1.6} castShadow />
        </group>
      </group>
    );
  }
  if (index === 10) {
    // Jail: a dead tree and a heap of rocks
    return (
      <group>
        <group position={[x - 0.2, base, z + 0.2]}>
          <Prop role="prop_tree_dead" h={1.8} castShadow />
        </group>
        <group position={[x + 0.55, base, z - 0.35]}>
          <Prop role="prop_rock" h={0.7} castShadow />
        </group>
        <group position={[x - 0.45, base, z - 0.5]}>
          <Prop role="prop_rock" h={0.5} castShadow />
        </group>
      </group>
    );
  }
  if (index === 20) {
    // Free parking: a small grove by the inn
    return (
      <group>
        <group position={[x - 0.3, base, z + 0.15]}>
          <Prop role="prop_tree_a" h={2.0} castShadow />
        </group>
        <group position={[x + 0.5, base, z - 0.3]}>
          <Prop role="prop_tree_b" h={1.5} castShadow />
        </group>
        <Brazier x={x - 0.6} z={z - 0.6} color="#ffb060" />
      </group>
    );
  }
  // Go to jail: twin braziers and a dark banner by the Eye
  return (
    <group>
      <Brazier x={x - 0.55} z={z + 0.35} />
      <Brazier x={x + 0.55} z={z - 0.35} />
      <group position={[x + 0.0, base, z + 0.0]} rotation={[0, yaw, 0]}>
        <Prop role="prop_banner" h={1.9} castShadow />
      </group>
    </group>
  );
}

export function BoardFrame() {
  const plinthStone = stoneMat("#8f887a", 12, 0.95);
  const padStone = stoneMat("#b8b09c", 9, 0.9);
  const oak = woodMat("#7a5530", 3);
  const glowMap = glowTexture();
  const indices = [0, 10, 20, 30];

  return (
    <group>
      {/* carved stone plinth */}
      <mesh position={[0, -0.8, 0]} castShadow receiveShadow material={plinthStone}>
        <boxGeometry args={[(SLAB_HX + PLINTH_MARGIN) * 2, 1.2, (SLAB_HZ + PLINTH_MARGIN) * 2]} />
      </mesh>
      {/* dark-oak playing slab (top surface at SLAB_TOP) */}
      <mesh position={[0, 0, 0]} receiveShadow castShadow material={oak}>
        <boxGeometry args={[SLAB_HX * 2, 0.4, SLAB_HZ * 2]} />
      </mesh>
      {/* stone pads outside the corner cards */}
      {indices.map((index) => {
        const [x, z] = padXZ(index);
        return <mesh key={index} position={[x, SLAB_TOP + 0.12, z]} receiveShadow castShadow material={padStone} geometry={padGeo()} />;
      })}
      {indices.map((index) => (
        <PadDressing key={`pad${index}`} index={index} />
      ))}
      {CARD_LANDMARKS.map((p) => (
        <CardLandmark key={p.index} {...p} />
      ))}
      {/* Mordor corner (gotojail) glows red from the ground */}
      <sprite position={[PAD_X, 0.9, -PAD_Z]} scale={[7, 7, 1]}>
        <spriteMaterial map={glowMap} color="#ff3a1a" transparent opacity={0.4} depthWrite={false} blending={THREE.AdditiveBlending} />
      </sprite>
    </group>
  );
}

const padGeo = () => geo("cornerPad", () => new THREE.CylinderGeometry(PAD_R, PAD_R * 1.04, 0.24, 28));
