// Pooled particle system (one THREE.Points draw call, at most MAX_PARTICLES), a coin swarm
// (InstancedMesh), and a frame-driven delayed-callback queue. Presets are plain functions,
// so any component can call them directly: fx.sparkles(x, y, z).
import { useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { glowAt } from "./glow";

export const MAX_PARTICLES = 3000;
const COIN_MAX = 80;
/** Global point-size multiplier: presets are authored for a small view and read too small at the default camera. */
const SIZE_MUL = 3.0;
/** Colour multiplier for the additive particle pass; values above 1 make the Bloom pass pick sparks up. */
const GLOW_BOOST = 1.6;

export interface V3 {
  x: number;
  y: number;
  z: number;
}

function rnd(a: number, b: number): number {
  return a + Math.random() * (b - a);
}
function pick(list: string[]): string {
  return list[Math.floor(Math.random() * list.length)];
}

// ---------- particle pool (struct-of-arrays; ring buffer overwrites the oldest slot when full) ----------
const pPos = new Float32Array(MAX_PARTICLES * 3);
const pCol = new Float32Array(MAX_PARTICLES * 3);
const pSize = new Float32Array(MAX_PARTICLES);
const pAlpha = new Float32Array(MAX_PARTICLES);
const pVel = new Float32Array(MAX_PARTICLES * 3);
const pLife = new Float32Array(MAX_PARTICLES);
const pLife0 = new Float32Array(MAX_PARTICLES);
const pGrav = new Float32Array(MAX_PARTICLES); // acceleration on Y (negative = falls)
const pDrag = new Float32Array(MAX_PARTICLES);
const pS0 = new Float32Array(MAX_PARTICLES);
const pS1 = new Float32Array(MAX_PARTICLES);
const pA0 = new Float32Array(MAX_PARTICLES);
let pHead = 0;
/** Live slots in the pool (pLife > 0) and "something spawned since the last upload" flag for idle skipping. */
let pAlive = 0;
let pDirty = false;
const tmpColor = new THREE.Color();

interface ParticleInit {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  s0: number;
  s1: number;
  color: string;
  a0?: number;
  grav?: number;
  drag?: number;
}

function spawn(p: ParticleInit): void {
  const i = pHead;
  pHead = (pHead + 1) % MAX_PARTICLES;
  if (pLife[i] <= 0) pAlive++;
  pDirty = true;
  const j = i * 3;
  pPos[j] = p.x;
  pPos[j + 1] = p.y;
  pPos[j + 2] = p.z;
  pVel[j] = p.vx;
  pVel[j + 1] = p.vy;
  pVel[j + 2] = p.vz;
  pLife[i] = p.life;
  pLife0[i] = p.life;
  pS0[i] = p.s0;
  pS1[i] = p.s1;
  pSize[i] = p.s0;
  pA0[i] = p.a0 ?? 1;
  pAlpha[i] = p.a0 ?? 1;
  pGrav[i] = p.grav ?? 0;
  pDrag[i] = p.drag ?? 0;
  tmpColor.set(p.color); // colour is linear internally; the shader converts back to output space
  pCol[j] = tmpColor.r;
  pCol[j + 1] = tmpColor.g;
  pCol[j + 2] = tmpColor.b;
}

function stepParticles(dt: number): void {
  for (let i = 0; i < MAX_PARTICLES; i++) {
    const life = pLife[i];
    if (life <= 0) continue;
    const nl = life - dt;
    if (nl <= 0) {
      pLife[i] = 0;
      pSize[i] = 0;
      pAlpha[i] = 0;
      pAlive--;
      continue;
    }
    pLife[i] = nl;
    const j = i * 3;
    pVel[j + 1] += pGrav[i] * dt;
    const damp = Math.max(0, 1 - pDrag[i] * dt);
    pVel[j] *= damp;
    pVel[j + 1] *= damp;
    pVel[j + 2] *= damp;
    pPos[j] += pVel[j] * dt;
    pPos[j + 1] += pVel[j + 1] * dt;
    pPos[j + 2] += pVel[j + 2] * dt;
    const k = 1 - nl / pLife0[i];
    pSize[i] = pS0[i] + (pS1[i] - pS0[i]) * k;
    pAlpha[i] = pA0[i] * (1 - k);
  }
}

// ---------- frame-driven delayed callbacks ----------
interface Timer {
  t: number;
  fn: () => void;
}
let timers: Timer[] = [];

/** Run fn after `seconds` (driven by the render loop, so it pauses with the scene). */
export function later(seconds: number, fn: () => void): void {
  timers.push({ t: seconds, fn });
}

/** Drop all pending delayed callbacks (director unmount / new game). */
export function clearLater(): void {
  timers = [];
}

function stepTimers(dt: number): void {
  if (timers.length === 0) return;
  const due: Timer[] = [];
  const keep: Timer[] = [];
  for (const tm of timers) {
    tm.t -= dt;
    (tm.t <= 0 ? due : keep).push(tm);
  }
  timers = keep;
  for (const d of due) {
    try {
      d.fn();
    } catch (err) {
      console.warn("[fx] delayed effect failed", err);
    }
  }
}

// ---------- presets ----------
function burst(
  n: number,
  x: number,
  y: number,
  z: number,
  speedMin: number,
  speedMax: number,
  upBias: number,
  life: [number, number],
  s0: number,
  s1: number,
  grav: number,
  drag: number,
  color: string,
  a0 = 1,
): void {
  for (let k = 0; k < n; k++) {
    const u = Math.random() * 2 - 1;
    const th = Math.random() * Math.PI * 2;
    const r = Math.sqrt(1 - u * u);
    const sp = rnd(speedMin, speedMax);
    spawn({
      x,
      y,
      z,
      vx: r * Math.cos(th) * sp,
      vy: u * sp + upBias,
      vz: r * Math.sin(th) * sp,
      life: rnd(life[0], life[1]),
      s0,
      s1,
      color,
      a0,
      grav,
      drag,
    });
  }
}

export const fx = {
  /** Low, slow dust puff spreading along the ground (footsteps, landings). */
  dust(x: number, y: number, z: number, n = 8, color = "#c8b48a"): void {
    for (let k = 0; k < n; k++) {
      const a = Math.random() * Math.PI * 2;
      const sp = rnd(0.6, 1.6);
      spawn({
        x: x + rnd(-0.15, 0.15),
        y,
        z: z + rnd(-0.15, 0.15),
        vx: Math.cos(a) * sp,
        vy: rnd(0.3, 0.8),
        vz: Math.sin(a) * sp,
        life: rnd(0.9, 1.3),
        s0: 0.12,
        s1: 0.42,
        color,
        a0: 0.45,
        grav: -0.6,
        drag: 2.5,
      });
    }
  },

  /** Golden sparks bursting upward and falling back. */
  sparkles(x: number, y: number, z: number, n = 16, color = "#ffd87a", spread = 0.4): void {
    for (let k = 0; k < n; k++) {
      const u = Math.random() * 2 - 1;
      const th = Math.random() * Math.PI * 2;
      const r = Math.sqrt(1 - u * u);
      const sp = rnd(1.2, 3);
      spawn({
        x: x + rnd(-spread, spread),
        y,
        z: z + rnd(-spread, spread),
        vx: r * Math.cos(th) * sp,
        vy: Math.abs(u) * sp + 1.2,
        vz: r * Math.sin(th) * sp,
        life: rnd(0.6, 1.1),
        s0: 0.14,
        s1: 0.02,
        color,
        grav: -3,
        drag: 0.6,
      });
    }
  },

  /** Slow, long-lived motes that drift (snow falls with vy < 0, golden or moon motes rise slowly). */
  drift(x: number, y: number, z: number, n = 1, color = "#ffffff", vy = -0.5, life = 4): void {
    for (let k = 0; k < n; k++) {
      spawn({
        x: x + rnd(-0.2, 0.2),
        y,
        z: z + rnd(-0.2, 0.2),
        vx: rnd(-0.25, 0.25),
        vy: vy + rnd(-0.1, 0.1),
        vz: rnd(-0.25, 0.25),
        life: life * rnd(0.8, 1.2),
        s0: 0.1,
        s1: 0.08,
        color,
        drag: 0.15,
      });
    }
  },

  /** Glowing embers drifting upward (dark-tower / Mordor flavour, jail, win). */
  embers(x: number, y: number, z: number, n = 20): void {
    for (let k = 0; k < n; k++) {
      spawn({
        x: x + rnd(-0.8, 0.8),
        y: y + rnd(0, 0.4),
        z: z + rnd(-0.8, 0.8),
        vx: rnd(-0.2, 0.2),
        vy: rnd(0.5, 1.4),
        vz: rnd(-0.2, 0.2),
        life: rnd(2, 3.5),
        s0: 0.08,
        s1: 0.02,
        color: pick(["#ffb347", "#ff8c2e", "#ff5a1f"]),
        grav: 0.2,
        drag: 0.6,
      });
    }
  },

  /** Smoke or ash that grows and rises. */
  smoke(x: number, y: number, z: number, n = 10, color = "#5a5148"): void {
    for (let k = 0; k < n; k++) {
      spawn({
        x: x + rnd(-0.3, 0.3),
        y,
        z: z + rnd(-0.3, 0.3),
        vx: rnd(-0.3, 0.3),
        vy: rnd(0.4, 0.9),
        vz: rnd(-0.3, 0.3),
        life: rnd(1.8, 2.6),
        s0: 0.25,
        s1: 1.0,
        color,
        a0: 0.35,
        grav: 0.25,
        drag: 1.2,
      });
    }
  },

  /** One large, short-lived flash (impacts): a world-size additive glow sprite (`size` = radius). */
  flash(x: number, y: number, z: number, color = "#fff1c0", size = 2.5): void {
    glowAt(x, y, z, color, Math.max(3, size), 0.42, 2.6);
    spawn({ x, y, z, vx: 0, vy: 0, vz: 0, life: 0.3, s0: size * 0.5, s1: size * 0.6, color: "#ffffff", a0: 1 });
  },

  /** Hot sparks flung out of an impact point (heavier and brighter than sparkles). */
  impactSparks(x: number, y: number, z: number, n = 60, color = "#ffd27a"): void {
    for (let k = 0; k < n; k++) {
      const u = Math.random() * 2 - 1;
      const th = Math.random() * Math.PI * 2;
      const r = Math.sqrt(1 - u * u);
      const sp = rnd(2.2, 5.5);
      const hot = k % 3 === 0;
      spawn({
        x,
        y,
        z,
        vx: r * Math.cos(th) * sp,
        vy: Math.abs(u) * sp * 0.8 + 1.5,
        vz: r * Math.sin(th) * sp,
        life: rnd(0.5, 1.0),
        s0: hot ? 0.3 : 0.2,
        s1: 0.02,
        color: hot ? "#ffffff" : color,
        grav: -5,
        drag: 0.8,
      });
    }
  },

  /** Weapon-swing trail: sparks along an arc in front of (cx, cz), facing (ux, uz), swept over ~0.2 s. */
  swingArc(cx: number, cz: number, ux: number, uz: number, radius = 1.4, y = 1.2, color = "#fff0c0"): void {
    const base = Math.atan2(uz, ux);
    const steps = 26;
    for (let k = 0; k < steps; k++) {
      later(k * 0.008, () => {
        const a = base - 1.25 + (k / (steps - 1)) * 2.5;
        for (let q = 0; q < 2; q++) {
          spawn({
            x: cx + Math.cos(a) * radius,
            y: y + rnd(-0.1, 0.1),
            z: cz + Math.sin(a) * radius,
            vx: Math.cos(a) * 0.4,
            vy: 0,
            vz: Math.sin(a) * 0.4,
            life: rnd(0.22, 0.34),
            s0: 0.3,
            s1: 0.04,
            color: q === 0 ? "#ffffff" : color,
            a0: 0.9,
            drag: 2,
          });
        }
      });
    }
  },

  /** Continuous fountain of sparks from (x, y, z) for `seconds` (sparkle fountain for hotel builds). */
  fountain(x: number, y: number, z: number, seconds = 1.8, color = "#ffe08a"): void {
    const steps = Math.round(seconds / 0.04);
    for (let s = 0; s < steps; s++) {
      later(s * 0.04, () => {
        for (let k = 0; k < 4; k++) {
          const a = Math.random() * Math.PI * 2;
          const rad = rnd(0, 0.5);
          spawn({
            x: x + Math.cos(a) * rad,
            y,
            z: z + Math.sin(a) * rad,
            vx: Math.cos(a) * rnd(0.3, 1.1),
            vy: rnd(4.5, 6.5),
            vz: Math.sin(a) * rnd(0.3, 1.1),
            life: rnd(1.0, 1.5),
            s0: 0.22,
            s1: 0.03,
            color: Math.random() < 0.3 ? "#ffffff" : color,
            a0: 0.9,
            grav: -7,
            drag: 0.3,
          });
        }
      });
    }
  },

  /** Golden helix of sparks rising around (x, y, z): the Ring's whirl. */
  whirl(x: number, y: number, z: number, color = "#ffd54a", seconds = 2.0): void {
    const steps = Math.round(seconds / 0.03);
    for (let s = 0; s < steps; s++) {
      later(s * 0.03, () => {
        const phase = s * 0.42;
        for (let k = 0; k < 3; k++) {
          const a = phase + (k * Math.PI * 2) / 3;
          const r = 0.9 + 0.35 * Math.sin(s * 0.05);
          spawn({
            x: x + Math.cos(a) * r,
            y: y - 0.3 + (s * 0.03 * 1.4) % 3.2,
            z: z + Math.sin(a) * r,
            vx: -Math.sin(a) * 1.6,
            vy: 0.6,
            vz: Math.cos(a) * 1.6,
            life: 0.7,
            s0: 0.2,
            s1: 0.02,
            color: k === 0 ? "#ffffff" : color,
            a0: 0.95,
            drag: 1.2,
          });
        }
      });
    }
  },

  /** Rising flames with a tint (burning banners): orange plus `tint`. */
  fire(x: number, y: number, z: number, n = 14, tint = "#ff8c2e"): void {
    for (let k = 0; k < n; k++) {
      spawn({
        x: x + rnd(-0.7, 0.7),
        y: y + rnd(0, 0.3),
        z: z + rnd(-0.7, 0.7),
        vx: rnd(-0.15, 0.15),
        vy: rnd(0.8, 2.0),
        vz: rnd(-0.15, 0.15),
        life: rnd(0.7, 1.2),
        s0: 0.35,
        s1: 0.06,
        color: Math.random() < 0.5 ? "#ff7a1f" : tint,
        a0: 0.9,
        grav: 0.8,
        drag: 0.5,
      });
    }
  },

  /** Ground shockwave: a ring of dust/light that expands outward from (x, z). */
  shockwave(x: number, z: number, color = "#ffe9a8", n = 28, speed = 3.2): void {
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      spawn({
        x,
        y: 0.42,
        z,
        vx: Math.cos(a) * speed,
        vy: 0,
        vz: Math.sin(a) * speed,
        life: 0.5,
        s0: 0.35,
        s1: 0.25,
        color,
        a0: 0.9,
        drag: 3.5,
      });
    }
  },

  /** Expanding ring plus a short upward column (card orbs, rings, builds). */
  magicBurst(x: number, y: number, z: number, color = "#8fd4ff", n = 48): void {
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      spawn({
        x,
        y,
        z,
        vx: Math.cos(a) * 2.6,
        vy: 0.6,
        vz: Math.sin(a) * 2.6,
        life: rnd(0.8, 1.0),
        s0: 0.2,
        s1: 0.03,
        color,
        grav: -1.2,
        drag: 1.5,
      });
    }
    burst(16, x, y, z, 0.8, 2.2, 1.6, [0.7, 1.1], 0.14, 0.03, -2, 1.2, "#ffffff");
  },

  /** Ground ring of dust (building construction). */
  dustRing(x: number, z: number, radius = 1.3, n = 18, color = "#d8c9a0"): void {
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      const cx = x + Math.cos(a) * radius * 0.6;
      const cz = z + Math.sin(a) * radius * 0.6;
      spawn({
        x: cx,
        y: 0.36,
        z: cz,
        vx: Math.cos(a) * 1.4,
        vy: 0.3,
        vz: Math.sin(a) * 1.4,
        life: rnd(0.7, 1.0),
        s0: 0.15,
        s1: 0.5,
        color,
        a0: 0.5,
        grav: -0.3,
        drag: 2.2,
      });
    }
  },

  /** Vertical magical beam for a hotel-level build; column of rising motes for `seconds`. */
  beam(x: number, z: number, seconds = 1.6, color = "#ffe08a"): void {
    const steps = Math.max(1, Math.round(seconds / 0.05));
    for (let s = 0; s < steps; s++) {
      later(s * 0.05, () => {
        for (let k = 0; k < 3; k++) {
          spawn({
            x: x + rnd(-0.25, 0.25),
            y: 0.3,
            z: z + rnd(-0.25, 0.25),
            vx: 0,
            vy: rnd(3.5, 5),
            vz: 0,
            life: rnd(1.0, 1.4),
            s0: 0.2,
            s1: 0.08,
            color,
            a0: 0.9,
          });
        }
      });
    }
  },

  /** Single spark used for trails (ring bearer). */
  trailSpark(x: number, y: number, z: number, color = "#ffd54a"): void {
    spawn({
      x: x + rnd(-0.08, 0.08),
      y,
      z: z + rnd(-0.08, 0.08),
      vx: rnd(-0.1, 0.1),
      vy: 0.2,
      vz: rnd(-0.1, 0.1),
      life: 0.5,
      s0: 0.09,
      s1: 0.01,
      color,
      a0: 0.9,
      grav: -1,
    });
  },

  /** Multicolour fireworks over the board: `count` bursts spread over `span` seconds, centred on (cx, cz). */
  fireworks(cx: number, cz: number, count = 12, span = 4.2, spread = 6): void {
    const palette = ["#ffd54a", "#ff5a7a", "#8fd4ff", "#e2562b", "#6fbf4a", "#c58bff", "#ff9f40", "#5ff0d8"];
    for (let k = 0; k < count; k++) {
      later((k / Math.max(1, count - 1)) * span + rnd(0, 0.15), () => {
        const x = cx + rnd(-spread, spread);
        const z = cz + rnd(-spread, spread);
        const y = rnd(4, 7);
        const c1 = pick(palette);
        const c2 = pick(palette);
        glowAt(x, y, z, c1, 2.6, 0.55, 2.4);
        burst(90, x, y, z, 2.4, 4.6, 0, [1.2, 2.0], 0.26, 0.04, -2.2, 0.9, c1);
        burst(36, x, y, z, 0.8, 2.0, 0, [0.7, 1.2], 0.2, 0.03, -2.0, 1.4, c2);
        burst(12, x, y, z, 0.3, 0.8, 0, [0.4, 0.6], 0.14, 0.02, -1, 1.5, "#ffffff");
      });
    }
  },

  /** Directed jet of hot particles from (x, y, z) along (dx, dy, dz): dragon breath, flame cones. */
  jet(x: number, y: number, z: number, dx: number, dy: number, dz: number, n = 6, spread = 0.35, color = "#ff9a3a"): void {
    for (let k = 0; k < n; k++) {
      const sp = rnd(5, 9);
      const hot = Math.random() < 0.35;
      spawn({
        x: x + rnd(-0.12, 0.12),
        y: y + rnd(-0.12, 0.12),
        z: z + rnd(-0.12, 0.12),
        vx: (dx + rnd(-spread, spread)) * sp,
        vy: (dy + rnd(-spread, spread)) * sp,
        vz: (dz + rnd(-spread, spread)) * sp,
        life: rnd(0.35, 0.7),
        s0: hot ? 0.22 : 0.16,
        s1: 0.05,
        color: hot ? "#fff2b0" : color,
        a0: 0.95,
        drag: 1.6,
      });
    }
  },
};

// ---------- coins (flying gold coins on a parabolic arc) ----------
const cFrom = new Float32Array(COIN_MAX * 3);
const cTo = new Float32Array(COIN_MAX * 3);
const cT = new Float32Array(COIN_MAX);
const cDur = new Float32Array(COIN_MAX);
const cDelay = new Float32Array(COIN_MAX);
const cArc = new Float32Array(COIN_MAX);
const cOn = new Uint8Array(COIN_MAX);
const cArrive: Array<(() => void) | undefined> = new Array<(() => void) | undefined>(COIN_MAX).fill(undefined);
let cHead = 0;
/** Coins in flight and a dirty flag (starts true so the first frame zeroes every instance matrix). */
let cAlive = 0;
let cDirty = true;

/** Fly `count` coins from A to B; `onArrive` fires per coin on landing. */
export function coinsFly(
  from: V3,
  to: V3,
  count: number,
  opts: { arc?: number; onArrive?: () => void; spread?: number; stagger?: number; dur?: number } = {},
): void {
  const s = opts.spread ?? 0.35;
  const stagger = opts.stagger ?? 0.05;
  for (let k = 0; k < count; k++) {
    const i = cHead;
    cHead = (cHead + 1) % COIN_MAX;
    const j = i * 3;
    cFrom[j] = from.x + rnd(-s, s) * 0.3;
    cFrom[j + 1] = from.y;
    cFrom[j + 2] = from.z + rnd(-s, s) * 0.3;
    cTo[j] = to.x + rnd(-s, s);
    cTo[j + 1] = to.y;
    cTo[j + 2] = to.z + rnd(-s, s);
    cT[i] = 0;
    cDur[i] = opts.dur ?? rnd(0.7, 0.95);
    cDelay[i] = k * stagger + rnd(0, 0.04);
    cArc[i] = opts.arc ?? 1.4;
    if (!cOn[i]) cAlive++;
    cOn[i] = 1;
    cDirty = true;
    cArrive[i] = opts.onArrive;
  }
}

/** Coins raining onto (x, z), e.g. passing Go. */
export function coinsShower(x: number, z: number, count: number): void {
  for (let k = 0; k < count; k++) {
    const from = { x: x + rnd(-1.4, 1.4), y: rnd(6.5, 8), z: z + rnd(-1.4, 1.4) };
    coinsFly(from, { x, y: 0.5, z }, 1, { arc: 0.2, spread: 0.2 });
    // stagger the drops
    cDelay[(cHead + COIN_MAX - 1) % COIN_MAX] = k * 0.07;
  }
}

/** Renders the pooled coins. */
export function CoinSwarm() {
  const ref = useRef<THREE.InstancedMesh>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  useFrame((_s, dt) => {
    const mesh = ref.current;
    if (!mesh) return;
    // No coin in flight and nothing spawned since the last upload: skip the 80-slot loop and the matrix upload.
    if (cAlive === 0 && !cDirty) return;
    const d = Math.min(dt, 1 / 30);
    for (let i = 0; i < COIN_MAX; i++) {
      let visible = false;
      if (cOn[i]) {
        if (cDelay[i] > 0) {
          cDelay[i] -= d;
        } else {
          cT[i] += d / cDur[i];
          if (cT[i] >= 1) {
            cOn[i] = 0;
            cAlive--;
            const cb = cArrive[i];
            cArrive[i] = undefined;
            cb?.();
          } else {
            const k = cT[i];
            const j = i * 3;
            dummy.position.set(
              cFrom[j] + (cTo[j] - cFrom[j]) * k,
              cFrom[j + 1] + (cTo[j + 1] - cFrom[j + 1]) * k + Math.sin(Math.PI * k) * cArc[i],
              cFrom[j + 2] + (cTo[j + 2] - cFrom[j + 2]) * k,
            );
            dummy.rotation.set(k * Math.PI * 4, k * Math.PI * 3, 0);
            dummy.scale.setScalar(1);
            visible = true;
          }
        }
      }
      if (!visible) dummy.scale.setScalar(0);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    cDirty = false;
  });
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, COIN_MAX]} frustumCulled={false}>
      <cylinderGeometry args={[0.3, 0.3, 0.06, 24]} />
      <meshStandardMaterial
        color="#f2c14e"
        metalness={0.85}
        roughness={0.25}
        emissive="#6b4a00"
        emissiveIntensity={0.35}
      />
    </instancedMesh>
  );
}

// ---------- particle renderer ----------
const VERT = /* glsl */ `
attribute float aSize;
attribute float aAlpha;
attribute vec3 aColor;
uniform float uScale;
uniform float uSizeMul;
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = aSize * uSizeMul * uScale / max(-mv.z, 0.1);
  vColor = aColor;
  vAlpha = aAlpha;
}`;

const FRAG = /* glsl */ `
uniform float uBoost;
varying vec3 vColor;
varying float vAlpha;
void main() {
  float d = length(gl_PointCoord - vec2(0.5));
  // soft round core with a brighter centre
  float core = smoothstep(0.5, 0.0, d);
  float a = core * vAlpha;
  if (a < 0.01) discard;
  gl_FragColor = vec4(vColor * uBoost * (0.6 + 0.8 * (1.0 - d * 2.0)), a);
  #include <colorspace_fragment>
}`;

/** Single Points draw call for every particle preset. Mount once (FxLayer does this). */
export function ParticleField() {
  const geometry = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pPos, 3));
    g.setAttribute("aColor", new THREE.BufferAttribute(pCol, 3));
    g.setAttribute("aSize", new THREE.BufferAttribute(pSize, 1));
    g.setAttribute("aAlpha", new THREE.BufferAttribute(pAlpha, 1));
    return g;
  }, []);
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: { uScale: { value: 800 }, uSizeMul: { value: SIZE_MUL }, uBoost: { value: GLOW_BOOST } },
        vertexShader: VERT,
        fragmentShader: FRAG,
      }),
    [],
  );

  useFrame((state, dt) => {
    const d = Math.min(dt, 1 / 30);
    const wasActive = pAlive > 0 || pDirty;
    if (wasActive) stepParticles(d);
    // delayed effects follow wall time more closely than the physics does (slow frames must not drift the queue)
    stepTimers(Math.min(dt, 0.1));
    // Nothing in flight and no timer spawned this frame: skip the four attribute uploads entirely.
    if (!wasActive && !pDirty) return;
    const cam = state.camera as THREE.PerspectiveCamera;
    const fovRad = THREE.MathUtils.degToRad(cam.fov ?? 45);
    material.uniforms.uScale.value = (state.size.height * state.viewport.dpr) / (2 * Math.tan(fovRad / 2));
    geometry.getAttribute("position").needsUpdate = true;
    geometry.getAttribute("aColor").needsUpdate = true;
    geometry.getAttribute("aSize").needsUpdate = true;
    geometry.getAttribute("aAlpha").needsUpdate = true;
    pDirty = false;
  });

  return <points geometry={geometry} material={material} frustumCulled={false} />;
}
