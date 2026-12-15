// The Nazgûl: a dark rider on a fell beast over the board at state.nazgul.tile. Shown ONLY while state.nazgul.active
// is true. Spawn: a dark smoke burst and a screech, the beast drops in from above and grows. Despawn: it shrinks into
// smoke and disappears. It circles its tile, flaps (roll + bob), leaves a faint dark trail, and flies an arc to each
// new tile, with a floating "🎲 a+b = s" label when the move's dice are known (nazgulApi.showRoll, from the FX director).
// nazgulApi.strikeAt(tile, done) makes it swoop onto a tile and rise again (called by the FX director).
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { gsap } from "gsap";
import { Model, preloadModels } from "../assets/Model";
import { useStore } from "../store";
import { tileCenter } from "./positions";
import { fx } from "../fx/particles";
import { sfx } from "../fx/sound";

preloadModels(["monster_fellbeast", "monster_nazgul"]);

/** Cruising height above the board (the tile plate top is at y = 0.32). */
const HOVER_Y = 2.0;
/** Fell beast scale: about 60% of the earlier size, so the flyer does not cover the cards. */
const BEAST_SCALE = 0.55;
/** Rider scale and height on the back, kept in the beast's proportion. */
const RIDER_SCALE = 0.35;
const RIDER_Y = 0.45;
/** Radius of the lazy circle flown around the tile centre. */
const CIRCLE_R = 0.7;
const CIRCLE_SPEED = 0.55;
/** Extra rotation so the beast's head points along its direction of travel (checked visually). */
const BEAST_YAW = 0;
const SPAWN_S = 1.5;
const DESPAWN_S = 0.9;
const LABEL_MS = 2600;

type Strike = (tileIndex: number, done?: () => void) => void;
let strikeHandler: Strike | null = null;
let rollHandler: ((roll: [number, number]) => void) | null = null;

/**
 * Module-level handle for the FX layer. Calls are ignored (done runs at once) when no token is mounted.
 * strikeAt(tile, done): the Nazgûl dives onto the tile, `done` fires at the bottom of the dive, then it climbs back.
 * showRoll(roll): the floating dice label for the move being flown.
 */
export const nazgulApi = {
  strikeAt(tileIndex: number, done?: () => void): void {
    if (strikeHandler) strikeHandler(tileIndex, done);
    else done?.();
  },
  showRoll(roll: [number, number]): void {
    rollHandler?.(roll);
  },
};

function makeGlowTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const x = c.getContext("2d");
  if (x) {
    const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(0.3, "rgba(255,255,255,0.4)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    x.fillStyle = g;
    x.fillRect(0, 0, 128, 128);
  }
  return new THREE.CanvasTexture(c);
}

/** Dark parchment plate with the dice text, for the floating roll label. */
function makeLabelTexture(text: string): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 128;
  const x = c.getContext("2d");
  if (x) {
    x.fillStyle = "rgba(20,14,26,0.85)";
    x.strokeStyle = "#c9a227";
    x.lineWidth = 6;
    x.beginPath();
    x.roundRect(8, 16, 496, 96, 26);
    x.fill();
    x.stroke();
    x.fillStyle = "#ffe9a8";
    x.font = '700 54px "Cinzel", "Times New Roman", serif';
    x.textAlign = "center";
    x.textBaseline = "middle";
    x.fillText(text, 256, 66);
  }
  return new THREE.CanvasTexture(c);
}

/** Shortest signed difference between two angles. */
function angleDiff(a: number, b: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export function NazgulToken() {
  const nz = useStore((s) => s.game?.nazgul);
  const tile = nz?.tile;
  const active = nz?.active === true;
  /** Rendered at all: true from a spawn until the despawn has shrunk it away. */
  const [mounted, setMounted] = useState(false);
  const [roll, setRoll] = useState<{ text: string } | null>(null);
  const bodyRef = useRef<THREE.Group>(null);
  const flapRef = useRef<THREE.Group>(null);
  const glowRef = useRef<THREE.SpriteMaterial>(null);
  const wraithRef = useRef<THREE.SpriteMaterial>(null);
  /** Core position the token is flown to (tile centre + height); the circle is added on top each frame. */
  const core = useRef({ x: 0, y: HOVER_Y, z: 0 });
  const flight = useRef<gsap.core.Tween | gsap.core.Timeline | null>(null);
  const lastTile = useRef<number | null>(null);
  const lastActive = useRef<boolean | undefined>(undefined);
  /** Spawn / despawn animation: t0 is set on its first frame (the body mounts a render later). */
  const phase = useRef<{ kind: "spawn" | "despawn"; t0: number | null } | null>(null);
  const heading = useRef(0);
  const lastShown = useRef({ x: 0, z: 0 });
  const trailClock = useRef(0);
  const glowTex = useMemo(() => makeGlowTexture(), []);
  const labelTex = useMemo(() => (roll ? makeLabelTexture(roll.text) : null), [roll]);

  useEffect(() => () => labelTex?.dispose(), [labelTex]);
  useEffect(() => {
    if (!roll) return;
    const t = window.setTimeout(() => setRoll(null), LABEL_MS);
    return () => window.clearTimeout(t);
  }, [roll]);
  useEffect(() => {
    rollHandler = (r) => setRoll({ text: `🎲 ${r[0]}+${r[1]} = ${r[0] + r[1]}` });
    return () => {
      rollHandler = null;
    };
  }, []);

  /** Fly the core to a tile with an arc; short hops stay low, long hops climb higher. */
  const flyTo = (index: number) => {
    const c = tileCenter(index);
    const from = { x: core.current.x, z: core.current.z };
    const dist = Math.hypot(c.x - from.x, c.z - from.z);
    const duration = Math.min(2.2, 0.8 + dist * 0.06);
    const lift = 1.2 + Math.min(1.6, dist * 0.08);
    flight.current?.kill();
    const p = { v: 0 };
    flight.current = gsap.to(p, {
      v: 1,
      duration,
      ease: "sine.inOut",
      onUpdate: () => {
        const v = p.v;
        core.current.x = from.x + (c.x - from.x) * v;
        core.current.z = from.z + (c.z - from.z) * v;
        core.current.y = HOVER_Y + Math.sin(Math.PI * v) * lift;
      },
    });
  };

  // Place at the first tile without animation; fly on every later change (only while it is shown).
  useEffect(() => {
    if (tile === undefined) return;
    if (lastTile.current === null) {
      const c = tileCenter(tile);
      core.current.x = c.x;
      core.current.z = c.z;
      core.current.y = HOVER_Y;
    } else if (lastTile.current !== tile && lastActive.current === true && active) {
      // a move while shown: the arc (lastActive still holds the previous commit's value here)
      flyTo(tile);
    } else if (lastTile.current !== tile) {
      const c = tileCenter(tile);
      core.current.x = c.x;
      core.current.z = c.z;
    }
    lastTile.current = tile;
  }, [tile, active]);

  // Visibility: a spawn drops the beast in from above, a despawn shrinks it into smoke. The first observed state
  // (a reload into a running game) is shown at once, without the effect.
  useEffect(() => {
    const prev = lastActive.current;
    lastActive.current = active;
    if (!active) {
      if (prev === true) phase.current = { kind: "despawn", t0: null };
      else setMounted(false);
      return;
    }
    if (tile !== undefined) {
      const c = tileCenter(tile);
      core.current.x = c.x;
      core.current.z = c.z;
    }
    setMounted(true);
    if (prev === true || prev === undefined) return;
    core.current.y = HOVER_Y + 7;
    phase.current = { kind: "spawn", t0: null };
  }, [active, tile]);

  // Strike: dive onto the tile, `done` at impact, then climb back over the current tile.
  useEffect(() => {
    const handler: Strike = (index, done) => {
      const body = bodyRef.current;
      if (!body) {
        done?.();
        return;
      }
      flight.current?.kill();
      const target = tileCenter(index);
      const home = tileCenter(useStore.getState().game?.nazgul.tile ?? index);
      const c = core.current;
      const tl = gsap.timeline();
      flight.current = tl;
      tl.to(c, { x: target.x, z: target.z, y: 1.0, duration: 0.45, ease: "power3.in" }, 0);
      tl.call(() => done?.(), undefined, 0.45);
      tl.to(c, { y: HOVER_Y, duration: 0.7, ease: "power2.out" }, 0.45);
      tl.to(c, { x: home.x, z: home.z, duration: 0.7, ease: "power2.inOut" }, 0.45);
    };
    strikeHandler = handler;
    return () => {
      if (strikeHandler === handler) strikeHandler = null;
    };
  }, []);

  useEffect(() => () => {
    flight.current?.kill();
    glowTex.dispose();
  }, [glowTex]);

  useFrame((state, dt) => {
    const body = bodyRef.current;
    if (!body) return;
    const t = state.clock.elapsedTime;
    const c = core.current;

    // spawn / despawn: scale and drop, with a smoke burst and a screech at the start
    const ph = phase.current;
    let grow = 1;
    if (ph) {
      if (ph.t0 === null) {
        ph.t0 = t;
        fx.smoke(c.x, 1.0, c.z, 28, "#1c1822");
        fx.smoke(c.x, 2.2, c.z, 14, "#2a1c30");
        sfx.wail();
      }
      const k = Math.min(1, (t - ph.t0) / (ph.kind === "spawn" ? SPAWN_S : DESPAWN_S));
      if (ph.kind === "spawn") {
        const e = 1 - (1 - k) * (1 - k);
        c.y = HOVER_Y + 7 * (1 - e);
        grow = 0.25 + 0.75 * e;
      } else {
        grow = Math.max(0.001, 1 - k * k);
        c.y = HOVER_Y + k * 1.5;
      }
      if (k >= 1) {
        phase.current = null;
        if (ph.kind === "despawn") {
          body.scale.setScalar(1);
          setMounted(false);
          return;
        }
      }
    }
    body.scale.setScalar(grow);

    // circle the tile centre (or the flight arc's current point) while hovering
    const ang = t * CIRCLE_SPEED;
    const x = c.x + Math.cos(ang) * CIRCLE_R;
    const z = c.z + Math.sin(ang) * CIRCLE_R;
    const y = c.y + Math.sin(t * 2.6) * 0.12;
    body.position.set(x, y, z);

    // face the direction of travel
    const dx = x - lastShown.current.x;
    const dz = z - lastShown.current.z;
    lastShown.current.x = x;
    lastShown.current.z = z;
    if (dx * dx + dz * dz > 1e-8) {
      heading.current += angleDiff(heading.current, Math.atan2(dx, dz)) * Math.min(1, dt * 6);
    }
    body.rotation.y = heading.current + BEAST_YAW;

    // wing flap: roll oscillation with a matching bob
    const flap = flapRef.current;
    if (flap) {
      flap.rotation.z = Math.sin(t * 5.2) * 0.07;
      flap.position.y = Math.sin(t * 5.2) * 0.08;
    }
    if (glowRef.current) glowRef.current.opacity = 0.55 + 0.2 * Math.sin(t * 3.1);
    if (wraithRef.current) wraithRef.current.opacity = 0.42 + 0.22 * Math.sin(t * 2.3);

    // faint dark trail, more when moving fast
    trailClock.current += dt;
    const speed = Math.hypot(dx, dz) / Math.max(dt, 1e-4);
    if (trailClock.current > (speed > 1 ? 0.1 : 0.4)) {
      trailClock.current = 0;
      fx.smoke(x, y - 0.4, z, 2, "#1c1822");
    }
  });

  if (!mounted || tile === undefined) return null;
  return (
    <group ref={bodyRef}>
      <group ref={flapRef}>
        <Model role="monster_fellbeast" scale={BEAST_SCALE} tint="#9d9dae" castShadow />
        <group position={[0, RIDER_Y, 0]}>
          <Model role="monster_nazgul" scale={RIDER_SCALE} tint="#6a6a78" castShadow />
        </group>
        {/* wraith aura: a pale violet halo around the rider so the dark figure reads against the board */}
        <sprite scale={[1.6, 1.6, 1]} position={[0, RIDER_Y + 0.35, 0]}>
          <spriteMaterial
            ref={wraithRef}
            map={glowTex}
            color="#9a86ff"
            transparent
            opacity={0.5}
            depthWrite={false}
            blending={THREE.AdditiveBlending}
          />
        </sprite>
      </group>
      <sprite scale={[2.6, 2.6, 1]} position={[0, -0.4, 0]}>
        <spriteMaterial
          ref={glowRef}
          map={glowTex}
          color="#ff2a1a"
          transparent
          opacity={0.6}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </sprite>
      {labelTex && (
        <sprite position={[0, 2.9, 0]} scale={[3.8, 0.95, 1]} renderOrder={1000}>
          <spriteMaterial map={labelTex} transparent depthTest={false} depthWrite={false} />
        </sprite>
      )}
    </group>
  );
}
