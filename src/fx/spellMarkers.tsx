// Lingering spell marks on the board. They are read from the game state, so each one lasts exactly as long as its
// effect does (and survives a reload):
//  - Tàng Hình (invisible): a pale translucent shell and ring round the hero while the buff runs;
//  - Màn Sương (fog): drifting white mist over every street the fog's owner holds;
//  - Ngủ Say (sleep): a dark veil over a card whose garrison sleeps (asleepRounds > 0) with a floating Z.
// Cheap by design: a fixed set of sprites and meshes (no extra models, no post-processing), animated in one useFrame.
import { useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { useStore } from "../store";
import type { GameState } from "../game/types";
import { cellSize, tileAnchor, tileCenter } from "../components/positions";

interface Mist { x: number; z: number }
interface Veil { x: number; z: number; w: number; d: number }
interface Shade { x: number; z: number }
interface Marks { shades: Shade[]; mist: Mist[]; veils: Veil[] }

const MIST_MAX = 24;

/** Current marks, derived from the state (no effects of their own). */
export function spellMarks(g: GameState | null): Marks {
  const out: Marks = { shades: [], mist: [], veils: [] };
  if (!g) return out;
  for (const p of g.players) {
    if (p.buffs.some((b) => b.kind === "invisible" && b.rounds > 0)) {
      const a = tileAnchor(p.position, p.id);
      out.shades.push({ x: a.x, z: a.z });
    }
    if (p.buffs.some((b) => b.kind === "fog" && b.rounds > 0)) {
      g.tiles.forEach((t, i) => {
        if (t.owner === p.id && out.mist.length < MIST_MAX) {
          const c = tileCenter(i);
          out.mist.push({ x: c.x, z: c.z });
        }
      });
    }
  }
  g.tiles.forEach((t, i) => {
    if ((t.asleepRounds ?? 0) > 0) {
      const c = tileCenter(i);
      const cs = cellSize(i);
      out.veils.push({ x: c.x, z: c.z, w: cs.w, d: cs.d });
    }
  });
  return out;
}

let mistTex: THREE.CanvasTexture | null = null;
function mistTexture(): THREE.CanvasTexture {
  if (!mistTex) {
    const c = document.createElement("canvas");
    c.width = 128;
    c.height = 128;
    const g = c.getContext("2d");
    if (g) {
      const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
      grd.addColorStop(0, "rgba(255,255,255,0.85)");
      grd.addColorStop(0.5, "rgba(255,255,255,0.35)");
      grd.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = grd;
      g.fillRect(0, 0, 128, 128);
    }
    mistTex = new THREE.CanvasTexture(c);
  }
  return mistTex;
}

let zTex: THREE.CanvasTexture | null = null;
function zTexture(): THREE.CanvasTexture {
  if (!zTex) {
    const c = document.createElement("canvas");
    c.width = 128;
    c.height = 128;
    const g = c.getContext("2d");
    if (g) {
      g.font = '700 100px Alegreya SC, "Times New Roman", serif';
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillStyle = "#ffffff";
      g.fillText("Z", 64, 68);
    }
    zTex = new THREE.CanvasTexture(c);
  }
  return zTex;
}

/** Mounted once inside the Canvas (FxLayer). Renders nothing when no spell mark is active. */
export function SpellMarkers() {
  const g = useStore((s) => s.game);
  const marks = useMemo(() => spellMarks(g), [g]);
  const latest = useRef(marks);
  latest.current = marks;
  const mistRefs = useRef<(THREE.Sprite | null)[]>([]);
  const shellRefs = useRef<(THREE.Mesh | null)[]>([]);
  const zRefs = useRef<(THREE.Sprite | null)[]>([]);
  const veilRefs = useRef<(THREE.Mesh | null)[]>([]);
  const clock = useRef(0);

  useFrame((_s, dt) => {
    clock.current += Math.min(dt, 0.1);
    const t = clock.current;
    const m = latest.current;
    m.mist.forEach((p, i) => {
      const s = mistRefs.current[i];
      if (!s) return;
      const ph = i * 1.7;
      s.position.set(p.x + 0.45 * Math.sin(t * 0.45 + ph), 0.8 + 0.25 * Math.sin(t * 0.7 + ph), p.z + 0.35 * Math.cos(t * 0.38 + ph));
      (s.material as THREE.SpriteMaterial).opacity = 0.85 + 0.1 * Math.sin(t * 0.9 + ph);
    });
    m.shades.forEach((_p, i) => {
      const s = shellRefs.current[i];
      if (!s) return;
      (s.material as THREE.MeshBasicMaterial).opacity = 0.17 + 0.06 * Math.sin(t * 2.4 + i);
      s.rotation.y = t * 0.6;
    });
    m.veils.forEach((_v, i) => {
      const z = zRefs.current[i];
      if (z) {
        z.position.y = 3.0 + 0.35 * Math.sin(t * 1.6 + i);
        (z.material as THREE.SpriteMaterial).opacity = 0.75 + 0.25 * Math.sin(t * 2 + i);
      }
      const v = veilRefs.current[i];
      if (v) (v.material as THREE.MeshBasicMaterial).opacity = 0.68 + 0.06 * Math.sin(t * 1.3 + i);
    });
  });

  return (
    <group>
      {marks.shades.map((p, i) => (
        <group key={`sh${i}`} position={[p.x, 0, p.z]}>
          <mesh ref={(o: THREE.Mesh | null) => { shellRefs.current[i] = o; }} position={[0, 0.8, 0]}>
            <sphereGeometry args={[0.7, 24, 16]} />
            <meshBasicMaterial color="#b8e4ff" transparent opacity={0.2} depthWrite={false} side={THREE.DoubleSide} />
          </mesh>
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.06, 0]}>
            <ringGeometry args={[0.8, 0.95, 40]} />
            <meshBasicMaterial color="#cfeeff" transparent opacity={0.45} depthWrite={false} blending={THREE.AdditiveBlending} />
          </mesh>
        </group>
      ))}
      {marks.mist.map((p, i) => (
        <sprite key={`mi${i}`} ref={(o: THREE.Sprite | null) => { mistRefs.current[i] = o; }} position={[p.x, 0.8, p.z]} scale={[4.2, 4.2, 1]}>
          <spriteMaterial map={mistTexture()} color="#f4f8fb" transparent opacity={0.85} depthWrite={false} />
        </sprite>
      ))}
      {marks.veils.map((v, i) => (
        <group key={`ve${i}`}>
          <mesh ref={(o: THREE.Mesh | null) => { veilRefs.current[i] = o; }} rotation={[-Math.PI / 2, 0, 0]} position={[v.x, 1.6, v.z]} scale={[v.w * 0.96, v.d * 0.96, 1]}>
            <planeGeometry args={[1, 1]} />
            <meshBasicMaterial color="#06071a" transparent opacity={0.7} depthWrite={false} />
          </mesh>
          <sprite ref={(o: THREE.Sprite | null) => { zRefs.current[i] = o; }} position={[v.x, 3.0, v.z]} scale={[3.2, 3.2, 1]}>
            <spriteMaterial map={zTexture()} color="#cfe0ff" transparent opacity={0.9} depthWrite={false} />
          </sprite>
        </group>
      ))}
    </group>
  );
}
