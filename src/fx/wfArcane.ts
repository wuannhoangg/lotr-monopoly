// Cinematics for the twelve spells added in the REDESIGN round (DESIGN-MECHANICS-3.md, section 3a) and the tax event.
// Each play function returns its nominal duration (seconds at 1x). The director divides that by the speed
// multiplier, and every inner timer goes through L() so the choreography stretches by the same factor.
// Cheap by design: shared geometry (GEO, DISK), cached canvas textures, the particle pool and the glow pools.
// No lights are added.
import * as THREE from "three";
import { gsap } from "gsap";
import type { GameEvent, GameState } from "../game/types";
import { SPELL_META } from "../game/spells";
import { TELEPORT_STEPS } from "../game/balance";
import { tileCenter } from "../components/positions";
import { hopSeconds, speedMultiplier } from "./speed";
import { wfAdd, wfModel, wfNow } from "./wfStage";
import {
  GEO,
  GOLD,
  clamp,
  darkShock,
  domeMesh,
  easeIn,
  easeOut,
  easeOutBack,
  flatRing,
  glowSprite,
  heroRole,
  heroXZ,
  lerp,
  matBasic,
  playerOf,
  popLabel,
  type XZ,
} from "./wfProps";
import { fx, later, coinsFly } from "./particles";
import { glowAt, ringWave, beamColumn } from "./glow";
import { sfx } from "./sound";
import { shakeCamera, cinematicFocus } from "./camera";
import { fxBus } from "./bus";
import { screenFlash } from "./wfDom";

type Ev<T extends "spell" | "tax"> = Extract<GameEvent, { type: T }>;

const rnd = (a: number, b: number): number => a + Math.random() * (b - a);

/** Wall seconds for a nominal duration (the director has already divided the returned value by the speed). */
function L(s: number): number {
  const m = speedMultiplier();
  return s / (m > 0 ? m : 1);
}

const DISK = new THREE.CircleGeometry(1, 28);
DISK.rotateX(-Math.PI / 2);
const UP = new THREE.Vector3(0, 1, 0);

const SPELL_COLOR: Record<string, string> = {
  lightning: "#bfe6ff",
  meteor: "#ff9a4a",
  empower: GOLD,
  shield: "#8fd4ff",
  invisible: "#cfeeff",
  heal: "#9dffae",
  hex: "#b98cff",
  sleep: "#a9bfff",
  teleport: "#c59bff",
  charm: "#ff8cc4",
  fog: "#e8f2f8",
  timeStop: "#f2e6a0",
  eagles: GOLD,
  earthquake: "#e0a070",
};

/** Floating label "Name · cost" above a point, at the start of a cast. Free casts (wizard ultimate) read "miễn phí". */
export function castLabel(ev: Ev<"spell">, at: XZ, y: number): void {
  const name = SPELL_META[ev.spell]?.name ?? ev.spell;
  const cost = ev.cost > 0 ? `${ev.cost} ◈` : "miễn phí";
  popLabel(`${name} · ${cost}`, SPELL_COLOR[ev.spell] ?? GOLD, at.x, y, at.z, { dur: L(2.1), rise: 0.8, big: true });
}

// ---------- shared textures (canvas, drawn once, tinted per sprite through the material colour) ----------
const texCache = new Map<string, THREE.CanvasTexture>();
function tex(key: string, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const hit = texCache.get(key);
  if (hit) return hit;
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 128;
  const g = c.getContext("2d");
  if (g) draw(g);
  const t = new THREE.CanvasTexture(c);
  texCache.set(key, t);
  return t;
}
const texCross = () =>
  tex("cross", (g) => {
    g.fillStyle = "#ffffff";
    g.shadowColor = "#ffffff";
    g.shadowBlur = 16;
    g.fillRect(52, 18, 24, 92);
    g.fillRect(18, 52, 92, 24);
  });
const texHeart = () =>
  tex("heart", (g) => {
    g.save();
    g.scale(2, 2);
    g.beginPath();
    g.moveTo(32, 54);
    g.bezierCurveTo(4, 36, 0, 14, 18, 10);
    g.bezierCurveTo(26, 8, 31, 14, 32, 20);
    g.bezierCurveTo(33, 14, 38, 8, 46, 10);
    g.bezierCurveTo(64, 14, 60, 36, 32, 54);
    g.closePath();
    g.fillStyle = "#ffffff";
    g.shadowColor = "#ffffff";
    g.shadowBlur = 6;
    g.fill();
    g.restore();
  });
const texZ = () =>
  tex("z", (g) => {
    g.font = '700 100px Cinzel, "Times New Roman", serif';
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillStyle = "#ffffff";
    g.fillText("Z", 64, 68);
  });
const texMist = () =>
  tex("mist", (g) => {
    const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grd.addColorStop(0, "rgba(255,255,255,0.85)");
    grd.addColorStop(0.5, "rgba(255,255,255,0.35)");
    grd.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grd;
    g.fillRect(0, 0, 128, 128);
  });
const texSkull = () =>
  tex("skull", (g) => {
    const glow = g.createRadialGradient(64, 64, 6, 64, 64, 64);
    glow.addColorStop(0, "rgba(178,107,255,0.9)");
    glow.addColorStop(1, "rgba(178,107,255,0)");
    g.fillStyle = glow;
    g.fillRect(0, 0, 128, 128);
    g.fillStyle = "#efe6ff";
    g.beginPath();
    g.arc(64, 56, 30, 0, Math.PI * 2);
    g.fill();
    g.fillRect(44, 74, 40, 24);
    g.fillStyle = "#1a0a2a";
    g.beginPath();
    g.arc(52, 58, 9, 0, Math.PI * 2);
    g.arc(76, 58, 9, 0, Math.PI * 2);
    g.fill();
    g.beginPath();
    g.moveTo(64, 70);
    g.lineTo(58, 82);
    g.lineTo(70, 82);
    g.closePath();
    g.fill();
    g.fillRect(54, 86, 3, 12);
    g.fillRect(62, 86, 3, 12);
    g.fillRect(70, 86, 3, 12);
  });

function spriteOf(map: THREE.Texture, color: string, size: number, opacity: number): THREE.Sprite {
  const s = new THREE.Sprite(
    new THREE.SpriteMaterial({ map, color, transparent: true, opacity, depthWrite: false }),
  );
  s.scale.set(size, size, 1);
  return s;
}

function raceOf(g: GameState | null, id: number): number {
  return playerOf(g, id)?.race ?? 0;
}

/** Scale of the ghost copies of a hero model (the eagles use 0.42 for a carried hero; the board piece is about this). */
const HERO_S = 0.27;

// ---------- lightning ----------
function segment(parent: THREE.Group, a: THREE.Vector3, b: THREE.Vector3, thick: number, mat: THREE.Material): void {
  const d = new THREE.Vector3().subVectors(b, a);
  const len = d.length();
  if (len < 1e-4) return;
  const m = new THREE.Mesh(GEO.shaft, mat);
  m.position.addVectors(a, b).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(UP, d.divideScalar(len));
  m.scale.set(thick, len, thick);
  parent.add(m);
}

/** One jagged bolt from the sky onto (x, z): a white core, a blue halo, and one fork. Flickers, then fades. */
function bolt(x: number, z: number, life: number, width: number): void {
  const N = 8;
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= N; i++) {
    const k = i / N;
    const j = i === 0 || i === N ? 0 : 0.45;
    const ox = i === 0 ? rnd(-1.6, 1.6) : i === N ? 0 : rnd(-j, j);
    const oz = i === 0 ? rnd(-1.6, 1.6) : i === N ? 0 : rnd(-j, j);
    pts.push(new THREE.Vector3(x + ox, lerp(11, 0.4, k), z + oz));
  }
  const core = matBasic("#f4fbff", 1);
  const halo = matBasic("#79bfff", 0.55);
  const group = new THREE.Group();
  for (let i = 0; i < N; i++) {
    segment(group, pts[i], pts[i + 1], 2.4 * width, core);
    segment(group, pts[i], pts[i + 1], 7 * width, halo);
  }
  // one fork from the middle of the bolt
  const f = pts[4];
  const fork = [f, new THREE.Vector3(f.x + rnd(0.6, 1.1), f.y - 1.6, f.z + rnd(-0.5, 0.5)), new THREE.Vector3(f.x + rnd(0.9, 1.6), f.y - 3.0, f.z + rnd(-0.4, 0.4))];
  segment(group, fork[0], fork[1], 1.6 * width, core);
  segment(group, fork[1], fork[2], 1.6 * width, core);
  wfAdd(group, life, (k, t) => {
    const fade = k < 0.15 ? 1 : Math.pow(1 - (k - 0.15) / 0.85, 1.4);
    core.opacity = fade * (0.8 + 0.2 * Math.sin(t * 80));
    halo.opacity = 0.55 * fade;
  });
  glowAt(x, 1.0, z, "#e6f4ff", 3.2, L(0.4), 3);
  ringWave(x, z, "#9fd0ff", 3.6, L(0.5));
  fx.sparkles(x, 0.8, z, 22, "#dff3ff", 0.5);
  sfx.impact();
}

function lightning(ev: Ev<"spell">, target: number | null, g: GameState | null): number {
  if (target === null) return 0.2;
  const p = heroXZ(g, target);
  const DUR = 2.2;
  castLabel(ev, p, 4.6);
  glowAt(p.x, 9.0, p.z, "#cfe9ff", 2.4, L(0.5), 2.2); // charge gathering in the sky
  for (let b = 0; b < 3; b++) later(L(0.12 + b * 0.3), () => bolt(p.x, p.z, L(0.5), b === 0 ? 1.2 : 1));
  later(L(0.12), () => {
    screenFlash("rgba(210,235,255,0.55)", L(260));
    shakeCamera(0.35, L(0.4));
    fxBus.emit({ type: "hit", player: target, fromX: p.x - 1.5, fromZ: p.z });
  });
  cinematicFocus(p.x, p.z, 13, L(DUR), 0.15);
  return DUR;
}

// ---------- meteor ----------
/** Dark scorch disc on the ground that fades out (the crater). */
function crater(x: number, z: number, radius: number, life: number): void {
  const m = new THREE.Mesh(DISK, matBasic("#0a0604", 0, false));
  m.position.set(x, 0.43, z);
  m.scale.setScalar(radius);
  const mat = m.material as THREE.MeshBasicMaterial;
  wfAdd(m, life, (k) => {
    mat.opacity = 0.7 * Math.min(1, k * 12) * (1 - k * 0.6);
  });
}

function meteor(ev: Ev<"spell">, tile: number | null): number {
  if (tile === null) return 0.2;
  const c = tileCenter(tile);
  const DUR = 2.6;
  const FALL = L(0.85);
  castLabel(ev, { x: c.x, z: c.z }, 4.8);
  // the fireball: a hot orb with a glow, dropping in on a slant and leaving a trail of flame
  const root = new THREE.Group();
  const ball = new THREE.Mesh(GEO.orb, matBasic("#ffc27a", 1));
  ball.scale.setScalar(0.5);
  root.add(ball, glowSprite("#ff7a2a", 2.2, 0.95));
  const sx = c.x + 6;
  const sy = 16;
  const sz = c.z - 6;
  wfAdd(root, FALL, (k) => {
    const u = easeIn(k);
    root.position.set(lerp(sx, c.x, u), lerp(sy, 1.0, u), lerp(sz, c.z, u));
    fx.fire(root.position.x, root.position.y, root.position.z, 3, "#ffb04a");
  });
  later(FALL, () => {
    glowAt(c.x, 1.4, c.z, "#ffd08a", 5.2, L(0.7), 3.2);
    glowAt(c.x, 0.8, c.z, "#ffffff", 1.8, L(0.3), 4);
    ringWave(c.x, c.z, "#ffb060", 6.5, L(0.9));
    later(L(0.18), () => ringWave(c.x, c.z, "#fff0c8", 3.6, L(0.6)));
    fx.impactSparks(c.x, 0.8, c.z, 90, "#ffb060");
    fx.fire(c.x, 0.5, c.z, 14, "#ff6a1a");
    fx.smoke(c.x, 0.4, c.z, 24, "#3a2a20");
    fx.embers(c.x, 0.6, c.z, 36);
    darkShock(c.x, c.z, 4.6, L(1.0), "#2a1206");
    crater(c.x, c.z, 1.6, L(2.0));
    shakeCamera(0.55, L(0.7));
    sfx.impact();
    later(L(0.12), () => sfx.thud());
  });
  cinematicFocus(c.x, c.z, 15, L(DUR), 0.2);
  return DUR;
}

// ---------- empower ----------
function empower(ev: Ev<"spell">, P: XZ): number {
  const DUR = 2.2;
  castLabel(ev, P, 4.4);
  beamColumn(P.x, P.z, 7, GOLD, L(1.8));
  // three golden rings rising off the caster's feet
  for (let i = 0; i < 3; i++) {
    later(L(i * 0.28), () => {
      const ring = flatRing(GOLD, 0.9);
      ring.position.set(P.x, 0.2, P.z);
      ring.scale.setScalar(0.6);
      const mat = ring.material as THREE.MeshBasicMaterial;
      wfAdd(ring, L(1.3), (k) => {
        ring.scale.setScalar(0.6 + 2.0 * easeOut(k));
        ring.position.y = 0.2 + 2.6 * k;
        mat.opacity = 0.9 * (1 - k);
      });
    });
  }
  // golden motes streaming up around the caster
  for (let j = 0; j < 12; j++) {
    later(L(j * 0.1), () => {
      const a = Math.random() * Math.PI * 2;
      fx.drift(P.x + Math.cos(a) * 1.2, 0.3, P.z + Math.sin(a) * 1.2, 2, GOLD, 1.8, L(1.2));
    });
  }
  ringWave(P.x, P.z, GOLD, 3.4, L(0.9));
  glowAt(P.x, 1.3, P.z, "#fff0b0", 3.2, L(0.9), 2.2);
  sfx.chime();
  return DUR;
}

// ---------- shield ----------
function shield(ev: Ev<"spell">, P: XZ): number {
  const DUR = 2.4;
  const R = 1.8;
  castLabel(ev, P, 4.4);
  const root = new THREE.Group();
  root.position.set(P.x, 0, P.z);
  const dome = domeMesh("#6fbfff", 0.26);
  const shell = domeMesh("#d6efff", 0.12);
  const rim = flatRing("#8fd4ff", 0.9);
  rim.position.y = 0.08;
  dome.scale.setScalar(0.01);
  shell.scale.setScalar(0.01);
  rim.scale.setScalar(0.01);
  root.add(dome, shell, rim);
  const dMat = dome.material as THREE.MeshBasicMaterial;
  const sMat = shell.material as THREE.MeshBasicMaterial;
  const rMat = rim.material as THREE.MeshBasicMaterial;
  wfAdd(root, L(DUR), (k, t) => {
    dome.scale.setScalar(Math.max(0.01, R * easeOutBack(clamp(t / L(0.6)))));
    shell.scale.setScalar(Math.max(0.01, R * 1.05 * easeOut(t / L(0.9))));
    rim.scale.setScalar(Math.max(0.01, R * 1.15 * easeOut(t / L(0.5))));
    const fade = k > 0.78 ? clamp((1 - k) / 0.22) : 1;
    dMat.opacity = 0.26 * fade;
    sMat.opacity = 0.12 * fade;
    rMat.opacity = 0.9 * fade;
  });
  later(L(0.1), () => ringWave(P.x, P.z, "#8fd4ff", R + 1.6, L(0.9)));
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    later(L(0.35 + i * 0.08), () =>
      fx.sparkles(P.x + Math.cos(a) * R * 0.9, 1.1, P.z + Math.sin(a) * R * 0.9, 4, "#bfe6ff", 0.2),
    );
  }
  sfx.shieldChime();
  return DUR;
}

// ---------- invisible ----------
function invisible(ev: Ev<"spell">, P: XZ, race: number): number {
  const DUR = 2.4;
  castLabel(ev, P, 4.4);
  // the real piece hides; a pale ghost copy shimmers in its place and dissolves at the end
  fxBus.emit({ type: "carry", player: ev.player, seconds: L(DUR - 0.1) });
  const t0 = wfNow();
  wfModel(heroRole(race), {
    dur: L(DUR),
    tint: "#bfe9ff",
    update: (m, now) => {
      if (!m.obj) return;
      const el = now - t0;
      const k = clamp(el / L(DUR));
      const out = k > 0.8 ? clamp((1 - k) / 0.2) : 1;
      const shim = 1 + 0.05 * Math.sin(el * 26);
      m.obj.position.set(P.x, 0.08 * Math.sin(el * 3), P.z);
      m.obj.scale.setScalar(HERO_S * shim * out);
    },
  });
  const ring = flatRing("#9fd8ff", 0.7);
  ring.position.set(P.x, 0.12, P.z);
  const rMat = ring.material as THREE.MeshBasicMaterial;
  wfAdd(ring, L(DUR), (k, t) => {
    ring.scale.setScalar(1.3 + 0.2 * Math.sin(t * 10));
    rMat.opacity = 0.7 * (1 - k);
  });
  for (let j = 0; j < 14; j++) {
    later(L(0.1 + j * 0.13), () =>
      fx.sparkles(P.x + rnd(-0.8, 0.8), 1.0 + rnd(0, 1.2), P.z + rnd(-0.8, 0.8), 3, "#d6f2ff", 0.4),
    );
  }
  glowAt(P.x, 1.1, P.z, "#cfeeff", 2.6, L(0.9), 1.6);
  sfx.spellWhoosh();
  return DUR;
}

// ---------- heal ----------
function heal(ev: Ev<"spell">, P: XZ): number {
  const DUR = 2.2;
  castLabel(ev, P, 4.4);
  ringWave(P.x, P.z, "#7dff8a", 3.4, L(1.0));
  later(L(0.3), () => ringWave(P.x, P.z, "#d8ffd0", 2.2, L(0.8)));
  glowAt(P.x, 1.3, P.z, "#7dff8a", 3.0, L(0.9), 2.2);
  // green crosses rising off the caster
  for (let i = 0; i < 12; i++) {
    later(L(0.1 + i * 0.13), () => {
      const sp = spriteOf(texCross(), "#a8ffb8", 0.5 + Math.random() * 0.3, 0);
      sp.position.set(P.x + rnd(-1.1, 1.1), 0.4, P.z + rnd(-1.1, 1.1));
      wfAdd(sp, L(1.6), (k) => {
        sp.position.y = 0.4 + 3.0 * easeOut(k);
        (sp.material as THREE.SpriteMaterial).opacity = Math.sin(Math.PI * k) * 0.95;
      });
    });
  }
  later(L(0.3), () => fx.sparkles(P.x, 1.0, P.z, 18, "#a8ffb8", 0.6));
  sfx.chime();
  return DUR;
}

// ---------- hex (Lời Nguyền) ----------
function hex(ev: Ev<"spell">, target: number | null, g: GameState | null): number {
  if (target === null) return 0.2;
  const P = heroXZ(g, target);
  const DUR = 2.4;
  castLabel(ev, P, 5.2);
  const root = new THREE.Group();
  root.position.set(P.x, 0, P.z);
  const skull = spriteOf(texSkull(), "#ffffff", 1.3, 0);
  skull.position.y = 3.2;
  root.add(skull);
  const orbs: THREE.Sprite[] = [];
  for (let i = 0; i < 4; i++) {
    const o = glowSprite("#b26bff", 0.45, 0.9);
    root.add(o);
    orbs.push(o);
  }
  wfAdd(root, L(DUR), (k, t) => {
    const fade = Math.min(1, t / L(0.35)) * (k > 0.78 ? clamp((1 - k) / 0.22) : 1);
    const pulse = 1 + 0.07 * Math.sin(t * 9);
    skull.position.y = 3.2 + 0.2 * Math.sin(t * 3);
    skull.scale.set(1.3 * pulse, 1.3 * pulse, 1);
    (skull.material as THREE.SpriteMaterial).opacity = fade;
    // four violet motes spiralling round the skull
    orbs.forEach((o, i) => {
      const a = t * 6 + (i * Math.PI) / 2;
      o.position.set(Math.cos(a), 3.2 + 0.5 * Math.sin(a * 0.5 + i), Math.sin(a));
      (o.material as THREE.SpriteMaterial).opacity = 0.9 * fade;
    });
  });
  fx.magicBurst(P.x, 3.2, P.z, "#b26bff", 30);
  ringWave(P.x, P.z, "#a33bff", 3.0, L(0.9));
  darkShock(P.x, P.z, 2.6, L(0.9), "#2a0a3a");
  later(L(0.4), () => fx.smoke(P.x, 0.8, P.z, 8, "#3a0f2a"));
  sfx.drone();
  cinematicFocus(P.x, P.z, 12, L(DUR), 0.2);
  return DUR;
}

// ---------- sleep (Ngủ Say) ----------
function sleep(ev: Ev<"spell">, tile: number | null): number {
  if (tile === null) return 0.2;
  const c = tileCenter(tile);
  const DUR = 2.6;
  castLabel(ev, { x: c.x, z: c.z }, 4.6);
  // the tile dims under a dark veil
  const dim = new THREE.Mesh(DISK, matBasic("#05060f", 0, false));
  dim.position.set(c.x, 0.44, c.z);
  dim.scale.setScalar(1.55);
  const dMat = dim.material as THREE.MeshBasicMaterial;
  wfAdd(dim, L(DUR), (k, t) => {
    dMat.opacity = 0.62 * clamp(t / L(0.5)) * (k > 0.85 ? clamp((1 - k) / 0.15) : 1);
  });
  // three Z's drifting up, each a little smaller than the last
  for (let i = 0; i < 3; i++) {
    later(L(0.3 + i * 0.45), () => {
      const bx = c.x + (i - 1) * 0.55;
      const z = spriteOf(texZ(), "#cfe0ff", 1.9 - i * 0.35, 0);
      z.position.set(bx, 1.3, c.z);
      wfAdd(z, L(1.8), (k, t) => {
        z.position.y = 1.3 + 2.8 * easeOut(k);
        z.position.x = bx + 0.3 * Math.sin(t * 2.5 + i);
        (z.material as THREE.SpriteMaterial).opacity = Math.min(1, k * 6) * (1 - Math.max(0, k - 0.5) / 0.5);
      });
    });
  }
  glowAt(c.x, 1.4, c.z, "#8fb0ff", 3.0, L(1.2), 1.4);
  fx.drift(c.x, 1.0, c.z, 6, "#bfd2ff", 0.4, L(1.6));
  sfx.chime();
  return DUR;
}

// ---------- teleport (Cổng Dịch Chuyển) ----------
/**
 * The target is pushed back TELEPORT_STEPS tiles: two vertical portals (origin and destination), the hero shrinks into
 * the origin portal and grows out of the destination one. The real piece is hidden (carry) for the whole walk the engine
 * queues for it, so it reappears at the destination when the walk ends.
 */
function teleport(ev: Ev<"spell">, target: number | null, g: GameState | null): number {
  if (target === null) return 0.2;
  const to = ev.value;
  const from = (to + TELEPORT_STEPS) % 40;
  const O = tileCenter(from);
  const D = tileCenter(to);
  const DUR = 2.6;
  const walk = (40 - TELEPORT_STEPS) * hopSeconds(false);
  const race = raceOf(g, target);
  castLabel(ev, { x: O.x, z: O.z }, 4.8);
  fxBus.emit({ type: "carry", player: target, seconds: walk });

  const portal = (p: XZ, col: string, life: number) => {
    const yaw = Math.atan2(-p.x, -p.z); // face the board centre
    const ring = new THREE.Mesh(GEO.ring, matBasic(col, 0.9));
    ring.position.set(p.x, 1.6, p.z);
    ring.rotation.y = yaw;
    ring.scale.setScalar(0.01);
    const mat = ring.material as THREE.MeshBasicMaterial;
    wfAdd(ring, life, (k) => {
      ring.scale.setScalar(Math.max(0.01, 1.3 * easeOutBack(clamp(k * 3))));
      mat.opacity = 0.9 * (k > 0.7 ? clamp((1 - k) / 0.3) : 1);
    });
    beamColumn(p.x, p.z, 5, col, L(1.6));
    // swirl of sparks round the rim
    const ax = Math.cos(yaw);
    const az = -Math.sin(yaw);
    for (let i = 0; i < 24; i++) {
      later(L(0.1 + i * 0.05), () => {
        const a = i * 0.7;
        fx.sparkles(
          p.x + ax * Math.cos(a) * 1.3,
          1.6 + Math.sin(a) * 1.3,
          p.z + az * Math.cos(a) * 1.3,
          2,
          col,
          0.05,
        );
      });
    }
  };
  portal(O, "#b98cff", L(1.5));
  later(L(0.9), () => portal(D, "#8fd4ff", L(1.5)));

  // the hero shrinks into the origin portal...
  const t0 = wfNow();
  wfModel(heroRole(race), {
    dur: L(1.1),
    tint: "#d9c4ff",
    update: (m, now) => {
      if (!m.obj) return;
      const el = now - t0;
      const k = clamp(el / L(0.9));
      m.obj.position.set(O.x, 0.1 + 1.2 * k, O.z);
      m.obj.scale.setScalar(Math.max(0.001, HERO_S * (1 - easeIn(k))));
    },
  });
  // ...and steps out of the destination portal, and stays there until the real piece takes its place
  const t1 = wfNow();
  wfModel(heroRole(race), {
    dur: walk,
    tint: "#d9c4ff",
    update: (m, now) => {
      if (!m.obj) return;
      const k = clamp((now - t1 - L(1.0)) / L(0.7));
      m.obj.position.set(D.x, 0.1, D.z);
      m.obj.scale.setScalar(Math.max(0.001, HERO_S * easeOut(k)));
    },
  });
  // the hero is drawn through the gap between the two portals
  for (let k = 0; k <= 11; k++) {
    later(L(0.9 + k * 0.1), () => {
      const u = k / 11;
      fx.sparkles(lerp(O.x, D.x, u), 1.4, lerp(O.z, D.z, u), 3, "#d9c4ff", 0.3);
    });
  }
  sfx.spellWhoosh();
  later(L(1.2), () => sfx.chime());
  cinematicFocus((O.x + D.x) / 2, (O.z + D.z) / 2, 18, L(DUR), 0.2);
  return DUR;
}

// ---------- charm (Mê Hoặc) ----------
function charm(ev: Ev<"spell">, tile: number | null, caster: XZ): number {
  if (tile === null) return 0.2;
  const c = tileCenter(tile);
  const DUR = 2.6;
  castLabel(ev, { x: c.x, z: c.z }, 4.8);
  glowAt(c.x, 1.4, c.z, "#ff7ab8", 3.2, L(0.8), 2.2);
  ringWave(c.x, c.z, "#ff7ab8", 3.6, L(0.9));
  // hearts float from the enemy street to the caster
  for (let i = 0; i < 7; i++) {
    later(L(0.15 + i * 0.16), () => {
      const h = spriteOf(texHeart(), "#ff7ab8", 0.45, 1);
      const sx = c.x + rnd(-0.6, 0.6);
      const sz = c.z + rnd(-0.6, 0.6);
      wfAdd(h, L(1.4), (k, t) => {
        h.position.set(lerp(sx, caster.x, k), lerp(1.2, 2.2, k) + 1.8 * Math.sin(Math.PI * k), lerp(sz, caster.z, k));
        const s = 0.45 + 0.12 * Math.sin(t * 12);
        h.scale.set(s, s, 1);
        (h.material as THREE.SpriteMaterial).opacity = k > 0.85 ? clamp((1 - k) / 0.15) : 1;
      });
    });
  }
  later(L(1.5), () => {
    glowAt(caster.x, 2.0, caster.z, "#ff7ab8", 2.6, L(0.7), 2);
    ringWave(caster.x, caster.z, "#ff7ab8", 3, L(0.8));
  });
  cinematicFocus((c.x + caster.x) / 2, (c.z + caster.z) / 2, 18, L(DUR), 0.2);
  return DUR;
}

// ---------- fog (Màn Sương) ----------
/** Low white mist drifting over the caster and up to four of their streets. */
function fog(ev: Ev<"spell">, P: XZ, owned: XZ[]): number {
  const DUR = 2.6;
  castLabel(ev, P, 4.6);
  const spots = [P, ...owned].slice(0, 5);
  spots.forEach((s, j) => {
    later(L(j * 0.1), () => fx.smoke(s.x, 0.3, s.z, 3, "#dfe8ee"));
    for (let m = 0; m < 2; m++) {
      later(L(j * 0.1 + m * 0.3), () => {
        const mist = spriteOf(texMist(), "#e6eff5", 2.8 + Math.random() * 1.2, 0);
        const ox = rnd(-0.7, 0.7);
        const oz = rnd(-0.7, 0.7);
        const dx = rnd(-1.2, 1.2);
        const dz = rnd(-0.6, 0.6);
        wfAdd(mist, L(DUR), (k) => {
          mist.position.set(s.x + ox + dx * k, 0.6 + 0.3 * k, s.z + oz + dz * k);
          (mist.material as THREE.SpriteMaterial).opacity = 0.45 * Math.sin(Math.PI * clamp(k));
        });
      });
    }
  });
  sfx.whoosh();
  return DUR;
}

// ---------- timeStop (Thời Gian Ngưng Đọng) ----------
let greyStyled = false;
/** Full-screen desaturation pulse (backdrop filter), removed after `ms`. DOM errors are ignored. */
function greyPulse(ms: number): void {
  try {
    if (typeof document === "undefined" || !document.body) return;
    if (!greyStyled) {
      const st = document.createElement("style");
      st.textContent = "@keyframes mm-grey{0%{opacity:0}18%{opacity:1}55%{opacity:.85}100%{opacity:0}}";
      document.head.appendChild(st);
      greyStyled = true;
    }
    const el = document.createElement("div");
    el.style.cssText =
      "position:fixed;inset:0;pointer-events:none;z-index:78;" +
      "backdrop-filter:grayscale(1) contrast(1.08);-webkit-backdrop-filter:grayscale(1) contrast(1.08);" +
      `opacity:0;animation:mm-grey ${Math.max(200, Math.round(ms))}ms ease-out forwards`;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), ms + 80);
  } catch {
    // no DOM: skip the pulse
  }
}

function timeStop(ev: Ev<"spell">, P: XZ): number {
  const DUR = 2.6;
  castLabel(ev, P, 5.6);
  // a clock face opens above the caster; its hand sweeps round fast and slows to a stop
  const root = new THREE.Group();
  root.position.set(P.x, 3.4, P.z);
  const face = flatRing("#f2e6a0", 0.9);
  face.scale.setScalar(1.3);
  const pivot = new THREE.Group();
  const hand = new THREE.Mesh(GEO.shaft, matBasic("#fff3c0", 0.95));
  hand.rotation.x = -Math.PI / 2;
  hand.scale.set(2.2, 0.85, 2.2);
  pivot.add(hand);
  root.add(face, pivot);
  const fMat = face.material as THREE.MeshBasicMaterial;
  const hMat = hand.material as THREE.MeshBasicMaterial;
  wfAdd(root, L(DUR), (k, t) => {
    root.scale.setScalar(Math.max(0.01, easeOutBack(clamp(t / L(0.45)))));
    pivot.rotation.y = easeOut(k) * Math.PI * 6;
    const fade = k > 0.75 ? clamp((1 - k) / 0.25) : 1;
    fMat.opacity = 0.9 * fade;
    hMat.opacity = 0.95 * fade;
  });
  ringWave(P.x, P.z, "#f2e6a0", 7.5, L(1.2));
  later(L(0.25), () => ringWave(P.x, P.z, "#ffffff", 4.6, L(0.9)));
  // the world slows for a moment (piece hops and tweens), then runs at full speed again
  gsap.globalTimeline.timeScale(0.25);
  later(L(0.9), () => gsap.globalTimeline.timeScale(1));
  greyPulse(L(1200));
  sfx.drone();
  later(L(0.3), () => sfx.chime());
  cinematicFocus(P.x, P.z, 13, L(DUR), 0.25);
  return DUR;
}

/** Spells added in the REDESIGN round. Returns the nominal duration; 0.2 for ids this module does not own. */
export function playArcane(ev: Ev<"spell">, g: GameState | null, gStart: GameState | null): number {
  const caster = heroXZ(gStart ?? g, ev.player);
  switch (ev.spell) {
    case "lightning":
      return lightning(ev, ev.targetPlayer, g);
    case "meteor":
      return meteor(ev, ev.targetTile);
    case "empower":
      return empower(ev, caster);
    case "shield":
      return shield(ev, caster);
    case "invisible":
      return invisible(ev, caster, raceOf(g, ev.player));
    case "heal":
      return heal(ev, caster);
    case "hex":
      return hex(ev, ev.targetPlayer, g);
    case "sleep":
      return sleep(ev, ev.targetTile);
    case "teleport":
      return teleport(ev, ev.targetPlayer, g);
    case "charm":
      return charm(ev, ev.targetTile, caster);
    case "fog": {
      const owned: XZ[] = [];
      g?.tiles.forEach((t, i) => {
        if (t.owner === ev.player && owned.length < 4) owned.push(tileCenter(i));
      });
      return fog(ev, caster, owned);
    }
    case "timeStop":
      return timeStop(ev, caster);
    default:
      return 0.2;
  }
}

/** Tax (base + per-house extra): coins fly from the payer to the bank, the amount and the breakdown float above the payer. */
export function playTax(ev: Ev<"tax">, g: GameState | null): number {
  const p = heroXZ(g, ev.player);
  fx.smoke(p.x, 0.8, p.z, 8, "#2a2420");
  const n = clamp(Math.round(ev.amount / 25), 4, 14);
  coinsFly({ x: p.x, y: 1.4, z: p.z }, { x: 0, y: 0.8, z: 0 }, n, {
    arc: 1.6,
    onArrive: () => sfx.coin(),
  });
  popLabel(`Thuế −${ev.amount} ◈`, "#ff9a7a", p.x, 3.6, p.z, { dur: L(2.0), rise: 0.9, big: true });
  const houses = ev.houses ?? 0;
  const extra = ev.extra ?? 0;
  if (houses > 0 || extra > 0) {
    popLabel(`thuế nhà ${ev.base ?? 0} + ${extra} (${houses} nhà)`, "#f4e3b5", p.x, 2.4, p.z, {
      dur: L(2.2),
      rise: 0.6,
      delay: L(0.25),
    });
  }
  later(L(0.9), () => glowAt(0, 1.0, 0, GOLD, 2.4, L(0.5), 2.2));
  return 1.8;
}
