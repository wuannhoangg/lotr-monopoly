// Shared helpers for the war cinematics: canvas labels and dice, procedural meshes, easing and world lookups.
// Geometries are module-level and shared; every material and texture is created per object, so the stage can
// dispose it when the object is removed (see wfStage.disposeTree).
import * as THREE from "three";
import type { GameState, Player, Stance } from "../game/types";
import { tileAnchor } from "../components/positions";
import type { ModelRole } from "../assets/models";
import { wfAdd } from "./wfStage";
import { later } from "./particles";

export const GOLD = "#ffd54a";
export const HERO_ROLE: readonly ModelRole[] = ["hero_hobbit", "hero_elf", "hero_dwarf", "hero_wizard", "hero_orc"];
export const STANCE_ICON: Record<Stance, string> = { shieldwall: "🛡️", counter: "⚔️", skirmish: "🏹" };

export const clamp = (v: number, lo = 0, hi = 1): number => Math.min(hi, Math.max(lo, v));
export const lerp = (a: number, b: number, k: number): number => a + (b - a) * k;
export const easeOut = (k: number): number => 1 - Math.pow(1 - clamp(k), 3);
export const easeIn = (k: number): number => clamp(k) * clamp(k);
export const easeInOut = (k: number): number => {
  const x = clamp(k);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
};
export const easeOutBack = (k: number): number => {
  const x = clamp(k) - 1;
  return 1 + 2.4 * x * x * x + 1.4 * x * x;
};

export interface XZ {
  x: number;
  z: number;
}

export function playerOf(g: GameState | null, id: number | null | undefined): Player | undefined {
  if (!g || id === null || id === undefined) return undefined;
  return g.players.find((p) => p.id === id);
}

/** Player colour (CSS colour string), falling back to parchment. */
export function colorOf(g: GameState | null, id: number | null | undefined): string {
  return playerOf(g, id)?.color ?? "#e8d9b0";
}

/** Ground position under a player's hero (their tile, with the piece's slot offset). */
export function heroXZ(g: GameState | null, id: number | null | undefined): XZ {
  const p = playerOf(g, id);
  if (!p) return { x: 0, z: 0 };
  const a = tileAnchor(p.position, p.id);
  return { x: a.x, z: a.z };
}

/** Hero model role by race id (0 Hobbit, 1 Elf, 2 Dwarf, 3 Wizard, 4 Orc). */
export function heroRole(race: number): ModelRole {
  return HERO_ROLE[((Math.trunc(race) % 5) + 5) % 5];
}

// ---------- shared geometry ----------
const SHARED = {
  dome: new THREE.SphereGeometry(1, 40, 20, 0, Math.PI * 2, 0, Math.PI / 2),
  ring: new THREE.RingGeometry(0.92, 1, 80),
  plane: new THREE.PlaneGeometry(1, 1),
  shaft: new THREE.CylinderGeometry(0.035, 0.035, 1, 6),
  tip: new THREE.ConeGeometry(0.08, 0.24, 6),
  crack: new THREE.PlaneGeometry(0.16, 1).translate(0, 0.5, 0),
  orb: new THREE.SphereGeometry(1, 20, 14),
  veil: new THREE.CylinderGeometry(1, 1, 0.2, 28, 1, true),
};
export const GEO = SHARED;

// ---------- materials ----------
export function matBasic(color: string, opacity: number, additive = true, side: THREE.Side = THREE.DoubleSide): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity,
    depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    side,
  });
}

export function domeMesh(color: string, opacity: number): THREE.Mesh {
  return new THREE.Mesh(SHARED.dome, matBasic(color, opacity));
}

/** Flat ring on the ground (or at its own y after the caller moves it). Radius 1 before scaling. */
export function flatRing(color: string, opacity: number, additive = true): THREE.Mesh {
  const m = new THREE.Mesh(SHARED.ring, matBasic(color, opacity, additive));
  m.rotation.x = -Math.PI / 2;
  return m;
}

/** Dark ground ring that expands from (x, z) to `maxR` over `life` seconds (Nazgûl shockwave, quake rings). */
export function darkShock(x: number, z: number, maxR: number, life: number, color = "#1a0a06"): void {
  const m = flatRing(color, 0.85, false);
  m.position.set(x, 0.1, z);
  m.scale.setScalar(0.2);
  wfAdd(m, life, (k) => {
    m.scale.setScalar(Math.max(0.05, maxR * easeOut(k)));
    (m.material as THREE.MeshBasicMaterial).opacity = 0.85 * (1 - k);
  });
}

export function crackMesh(color = "#140803", opacity = 0.95): THREE.Mesh {
  const m = new THREE.Mesh(SHARED.crack, matBasic(color, opacity, false));
  m.rotation.x = -Math.PI / 2;
  return m;
}

/** Soft radial light sprite (additive). Its texture is cached once. */
let glowTexCache: THREE.CanvasTexture | null = null;
export function glowSprite(color: string, radius: number, opacity: number): THREE.Sprite {
  if (!glowTexCache) {
    const { c, g } = canvas(128, 128);
    if (g) {
      const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
      grd.addColorStop(0, "rgba(255,255,255,1)");
      grd.addColorStop(0.3, "rgba(255,255,255,0.5)");
      grd.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = grd;
      g.fillRect(0, 0, 128, 128);
    }
    glowTexCache = new THREE.CanvasTexture(c);
  }
  const mat = new THREE.SpriteMaterial({
    map: glowTexCache,
    color,
    transparent: true,
    opacity,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const s = new THREE.Sprite(mat);
  s.scale.set(radius * 2, radius * 2, 1);
  return s;
}

// ---------- canvas helpers ----------
function canvas(w: number, h: number): { c: HTMLCanvasElement; g: CanvasRenderingContext2D | null } {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return { c, g: c.getContext("2d") };
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

/** Text pill (Vietnamese labels, damage numbers). World size 3.4 x 0.85 (4.4 x 1.1 when big). */
export function labelSprite(text: string, color: string, big = false): THREE.Sprite {
  const { c, g } = canvas(512, 128);
  const font = (px: number) => `700 ${px}px Alegreya SC, "Times New Roman", serif`;
  if (g) {
    let px = big ? 76 : 58;
    g.font = font(px);
    while (g.measureText(text).width > 440 && px > 26) {
      px -= 4;
      g.font = font(px);
    }
    const w = Math.min(496, g.measureText(text).width + 60);
    const x0 = (512 - w) / 2;
    g.fillStyle = "rgba(20,12,6,0.84)";
    roundRect(g, x0, 22, w, 84, 42);
    g.fill();
    g.lineWidth = 5;
    g.strokeStyle = color;
    roundRect(g, x0, 22, w, 84, 42);
    g.stroke();
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillStyle = color;
    g.shadowColor = "rgba(0,0,0,0.9)";
    g.shadowBlur = 6;
    g.fillText(text, 256, 66);
  }
  const tex = new THREE.CanvasTexture(c);
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, depthTest: false });
  const s = new THREE.Sprite(mat);
  s.renderOrder = 30;
  const sc = big ? 4.4 : 3.4;
  s.scale.set(sc, sc / 4, 1);
  return s;
}

/**
 * A label that rises from (x, y, z), pops in and fades out over `dur` seconds (floating text for cinematics).
 * `delay` postpones it by that many seconds.
 */
export function popLabel(
  text: string,
  color: string,
  x: number,
  y: number,
  z: number,
  opts: { dur?: number; rise?: number; big?: boolean; delay?: number; scale?: number } = {},
): void {
  const dur = opts.dur ?? 1.8;
  const rise = opts.rise ?? 0.9;
  const k0 = opts.scale ?? 1;
  const add = () => {
    const s = labelSprite(text, color, opts.big ?? false);
    const base = s.scale.clone().multiplyScalar(k0);
    s.position.set(x, y, z);
    const mat = s.material as THREE.SpriteMaterial;
    mat.opacity = 0;
    wfAdd(s, dur, (k, t) => {
      const pop = 0.75 + 0.25 * easeOut(t / 0.22);
      s.scale.set(base.x * pop, base.y * pop, 1);
      s.position.y = y + rise * easeOut(t / dur);
      mat.opacity = clamp(t / 0.16) * (k > 0.7 ? clamp((1 - k) / 0.3) : 1);
    });
  };
  if (opts.delay && opts.delay > 0) later(opts.delay, add);
  else add();
}

const PIPS: number[][] = [[], [4], [0, 8], [0, 4, 8], [0, 2, 6, 8], [0, 2, 4, 6, 8], [0, 2, 3, 5, 6, 8]];

export interface WfDie {
  sprite: THREE.Sprite;
  /** Show face `v` (1-6). Redraws only when the value changes. */
  set: (v: number) => void;
}

/** A d6 drawn on a canvas billboard (parchment face, pips, border in `color`). */
export function dieSprite(color: string): WfDie {
  const { c, g } = canvas(128, 128);
  const tex = new THREE.CanvasTexture(c);
  const draw = (v: number) => {
    if (!g) return;
    g.clearRect(0, 0, 128, 128);
    g.fillStyle = "#f4e6c2";
    roundRect(g, 8, 8, 112, 112, 22);
    g.fill();
    g.lineWidth = 9;
    g.strokeStyle = color;
    roundRect(g, 8, 8, 112, 112, 22);
    g.stroke();
    g.fillStyle = "#2b1d12";
    for (const i of PIPS[v] ?? []) {
      g.beginPath();
      g.arc(36 + (i % 3) * 28, 36 + Math.floor(i / 3) * 28, 8, 0, Math.PI * 2);
      g.fill();
    }
    tex.needsUpdate = true;
  };
  draw(1);
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.renderOrder = 31;
  sprite.scale.set(0.55, 0.55, 1);
  let cur = 1;
  return {
    sprite,
    set: (v: number) => {
      if (v !== cur) {
        cur = v;
        draw(v);
      }
    },
  };
}

/** A two-dice total (2-12) on a parchment card: one side's battle roll. Redraws only when the value changes. */
export function sumDieSprite(color: string): WfDie {
  const { c, g } = canvas(128, 128);
  const tex = new THREE.CanvasTexture(c);
  const draw = (v: number) => {
    if (!g) return;
    g.clearRect(0, 0, 128, 128);
    g.fillStyle = "#f4e6c2";
    roundRect(g, 8, 8, 112, 112, 22);
    g.fill();
    g.lineWidth = 9;
    g.strokeStyle = color;
    roundRect(g, 8, 8, 112, 112, 22);
    g.stroke();
    g.fillStyle = "#2b1d12";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.font = '700 70px Alegreya SC, "Times New Roman", serif';
    g.fillText(String(v), 64, 66);
    tex.needsUpdate = true;
  };
  draw(2);
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.renderOrder = 31;
  sprite.scale.set(0.55, 0.55, 1);
  let cur = 2;
  return {
    sprite,
    set: (v: number) => {
      if (v !== cur) {
        cur = v;
        draw(v);
      }
    },
  };
}

/** Glowing eye (Palantír / Eye of Sauron), additive, always facing the camera. */
export function eyeSprite(): THREE.Sprite {
  const { c, g } = canvas(256, 128);
  if (g) {
    const almond = () => {
      g.beginPath();
      g.moveTo(6, 64);
      g.quadraticCurveTo(128, -14, 250, 64);
      g.quadraticCurveTo(128, 142, 6, 64);
      g.closePath();
    };
    almond();
    g.fillStyle = "#1a0000";
    g.fill();
    g.save();
    almond();
    g.clip();
    const grd = g.createRadialGradient(128, 64, 4, 128, 64, 58);
    grd.addColorStop(0, "#fff4d0");
    grd.addColorStop(0.3, "#ffb040");
    grd.addColorStop(0.7, "#e02a10");
    grd.addColorStop(1, "#5a0000");
    g.fillStyle = grd;
    g.beginPath();
    g.arc(128, 64, 58, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#050000";
    g.beginPath();
    g.ellipse(128, 64, 9, 44, 0, 0, Math.PI * 2);
    g.fill();
    g.restore();
    almond();
    g.strokeStyle = "#ff8a3a";
    g.lineWidth = 4;
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
  });
  const s = new THREE.Sprite(mat);
  s.renderOrder = 25;
  s.scale.set(6, 3, 1);
  return s;
}

export interface WfBanner {
  group: THREE.Group;
  pole: THREE.Mesh;
  cloth: THREE.Mesh;
}

/** Standard on a pole, cloth in the player colour. Pose it with pole.scale.y and cloth.position. */
export function bannerGroup(color: string): WfBanner {
  const group = new THREE.Group();
  const pole = new THREE.Mesh(SHARED.shaft, new THREE.MeshStandardMaterial({ color: "#4a3420", roughness: 0.8 }));
  pole.scale.set(1.4, 1, 1.4);
  const cloth = new THREE.Mesh(SHARED.plane, matBasic(color, 1, false));
  cloth.scale.set(0.75, 0.5, 1);
  group.add(pole, cloth);
  return { group, pole, cloth };
}

/** Arrow with its tip at +Y (rotate the group by PI to fall tip-first). */
export function arrowMesh(): THREE.Group {
  const g = new THREE.Group();
  const shaft = new THREE.Mesh(SHARED.shaft, new THREE.MeshStandardMaterial({ color: "#6b4a2a", roughness: 0.8 }));
  shaft.scale.set(1.4, 1.4, 1.4);
  const tip = new THREE.Mesh(SHARED.tip, new THREE.MeshStandardMaterial({ color: "#d8dde4", metalness: 0.6, roughness: 0.3 }));
  tip.position.y = 0.8;
  g.add(shaft, tip);
  return g;
}

/** Golden (or any colour) hemisphere dome, scaled by the caller. */
export function shieldDomeMesh(color: string, opacity: number): THREE.Mesh {
  return domeMesh(color, opacity);
}

/** Small glowing orb (palantír crystal). */
export function orbMesh(color: string, opacity: number, radius: number): THREE.Mesh {
  const m = new THREE.Mesh(SHARED.orb, matBasic(color, opacity));
  m.scale.setScalar(radius);
  return m;
}

/** Veil cylinder (scouting), open-ended, radius 1 before scaling. */
export function veilMesh(color: string, opacity: number): THREE.Mesh {
  return new THREE.Mesh(SHARED.veil, matBasic(color, opacity, false));
}
