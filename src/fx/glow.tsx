// Big soft-light effects that particles cannot do well: additive glow sprites (world-size, so they
// scale with distance), flat shockwave rings on the ground, light beams and floating text.
// Each kind is a fixed pool of objects created once; nothing is allocated per frame.
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";

const easeOut = (k: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, k)), 3);

let glowTex: THREE.CanvasTexture | null = null;
function getGlowTex(): THREE.CanvasTexture {
  if (glowTex) return glowTex;
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const x = c.getContext("2d");
  if (x) {
    const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(0.25, "rgba(255,255,255,0.8)");
    g.addColorStop(0.6, "rgba(255,255,255,0.18)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    x.fillStyle = g;
    x.fillRect(0, 0, 128, 128);
  }
  glowTex = new THREE.CanvasTexture(c);
  return glowTex;
}

let beamTex: THREE.CanvasTexture | null = null;
function getBeamTex(): THREE.CanvasTexture {
  if (beamTex) return beamTex;
  const c = document.createElement("canvas");
  c.width = 8;
  c.height = 256;
  const x = c.getContext("2d");
  if (x) {
    // canvas top maps to the top of the cylinder: transparent up high, bright near the ground
    const g = x.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, "rgba(255,255,255,0)");
    g.addColorStop(0.5, "rgba(255,255,255,0.55)");
    g.addColorStop(1, "rgba(255,255,255,1)");
    x.fillStyle = g;
    x.fillRect(0, 0, 8, 256);
  }
  beamTex = new THREE.CanvasTexture(c);
  return beamTex;
}

// ---------- pools ----------
interface Slot {
  t: number;
  life: number;
  on: boolean;
  r0: number;
  r1: number;
  boost: number;
}

// glow sprites
const GLOW_N = 16;
const glowSlots: Slot[] = [];
const glowSprites: THREE.Sprite[] = [];
for (let i = 0; i < GLOW_N; i++) {
  const mat = new THREE.SpriteMaterial({
    map: getGlowTex(),
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    opacity: 0,
  });
  const s = new THREE.Sprite(mat);
  s.visible = false;
  glowSprites.push(s);
  glowSlots.push({ t: 0, life: 1, on: false, r0: 1, r1: 1, boost: 1 });
}
let glowHead = 0;

// shockwave rings lying on the ground
const RING_N = 10;
const ringGeo = new THREE.RingGeometry(0.93, 1, 64);
const ringSlots: Slot[] = [];
const rings: THREE.Mesh[] = [];
for (let i = 0; i < RING_N; i++) {
  const mat = new THREE.MeshBasicMaterial({
    color: "#ffffff",
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const m = new THREE.Mesh(ringGeo, mat);
  m.rotation.x = -Math.PI / 2;
  m.visible = false;
  rings.push(m);
  ringSlots.push({ t: 0, life: 1, on: false, r0: 1, r1: 1, boost: 1 });
}
let ringHead = 0;

// light beams (open cylinders, additive, bright at the bottom)
const BEAM_N = 3;
const beamSlots: Slot[] = [];
const beams: THREE.Mesh[] = [];
const beamGeo = new THREE.CylinderGeometry(0.5, 0.75, 1, 24, 1, true);
for (let i = 0; i < BEAM_N; i++) {
  const mat = new THREE.MeshBasicMaterial({
    color: "#ffffff",
    map: getBeamTex(),
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const m = new THREE.Mesh(beamGeo, mat);
  m.visible = false;
  beams.push(m);
  beamSlots.push({ t: 0, life: 1, on: false, r0: 1, r1: 1, boost: 1 });
}
let beamHead = 0;

// floating text (e.g. "+150 ◈")
const TEXT_N = 4;
interface TextSlot {
  t: number;
  life: number;
  on: boolean;
  x: number;
  y: number;
  z: number;
  rise: number;
}
const textSlots: TextSlot[] = [];
const texts: THREE.Sprite[] = [];
const textCanvases: { c: HTMLCanvasElement; tex: THREE.CanvasTexture }[] = [];
for (let i = 0; i < TEXT_N; i++) {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 128;
  const tex = new THREE.CanvasTexture(c);
  textCanvases.push({ c, tex });
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, depthTest: false, opacity: 0 });
  const s = new THREE.Sprite(mat);
  s.renderOrder = 10;
  s.visible = false;
  texts.push(s);
  textSlots.push({ t: 0, life: 1, on: false, x: 0, y: 0, z: 0, rise: 2 });
}
let textHead = 0;

function claim(slots: { on: boolean }[], head: number): number {
  for (let k = 0; k < slots.length; k++) {
    const i = (head + k) % slots.length;
    if (!slots[i].on) return i;
  }
  return head % slots.length; // all busy: overwrite the oldest-by-index
}

/**
 * Additive light bloom at a point. `radius` is in world units (the sprite is that big at its peak);
 * `boost` multiplies the colour above 1 so the Bloom pass picks it up.
 */
export function glowAt(x: number, y: number, z: number, color: string, radius = 2, life = 0.45, boost = 2.2): void {
  const i = claim(glowSlots, glowHead);
  glowHead = (i + 1) % GLOW_N;
  const s = glowSprites[i];
  s.position.set(x, y, z);
  (s.material as THREE.SpriteMaterial).color.set(color).multiplyScalar(boost);
  s.visible = true;
  glowSlots[i] = { t: 0, life, on: true, r0: radius * 0.45, r1: radius, boost };
}

/** Expanding ring of light on the ground around (x, z); radius grows from ~0 to `maxR`. */
export function ringWave(x: number, z: number, color = "#ffe9a8", maxR = 4, life = 0.8): void {
  const i = claim(ringSlots, ringHead);
  ringHead = (i + 1) % RING_N;
  const m = rings[i];
  m.position.set(x, 0.45, z);
  (m.material as THREE.MeshBasicMaterial).color.set(color).multiplyScalar(2);
  m.visible = true;
  ringSlots[i] = { t: 0, life, on: true, r0: 0.3, r1: maxR, boost: 1 };
}

/** Tall light column rising from (x, z); grows in, holds, fades out. */
export function beamColumn(x: number, z: number, height = 26, color = "#ffe08a", life = 2.6): void {
  const i = claim(beamSlots, beamHead);
  beamHead = (i + 1) % BEAM_N;
  const m = beams[i];
  m.position.set(x, 0, z);
  (m.material as THREE.MeshBasicMaterial).color.set(color).multiplyScalar(0.85);
  m.visible = true;
  beamSlots[i] = { t: 0, life, on: true, r0: 0, r1: height, boost: 1 };
}

/** Text that rises and fades above (x, y, z). Drawn once per call (not per frame). */
export function floatText(x: number, y: number, z: number, text: string, color = "#ffd65a", life = 2.2): void {
  const i = claim(textSlots, textHead);
  textHead = (i + 1) % TEXT_N;
  const { c, tex } = textCanvases[i];
  const g = c.getContext("2d");
  if (g) {
    g.clearRect(0, 0, c.width, c.height);
    g.font = '700 84px Alegreya SC, "Times New Roman", serif';
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.lineWidth = 16;
    g.strokeStyle = "rgba(30,18,4,1)";
    g.strokeText(text, 256, 68);
    g.fillStyle = color;
    g.fillText(text, 256, 68);
    tex.needsUpdate = true;
  }
  // Alegreya SC may still be loading the first time: redraw once it is ready
  if (typeof document !== "undefined" && document.fonts) {
    document.fonts.load('700 84px Alegreya SC').then(() => {
      if (!g) return;
      g.clearRect(0, 0, c.width, c.height);
      g.strokeText(text, 256, 68);
      g.fillText(text, 256, 68);
      tex.needsUpdate = true;
    }, () => undefined);
  }
  const s = texts[i];
  s.position.set(x, y, z);
  s.visible = true;
  textSlots[i] = { t: 0, life, on: true, x, y, z, rise: 1.0 };
}

/** Cancel every pending glow (used when the director unmounts). */
export function clearGlow(): void {
  for (const s of glowSlots) s.on = false;
  for (const s of ringSlots) s.on = false;
  for (const s of beamSlots) s.on = false;
  for (const s of textSlots) s.on = false;
  glowSprites.forEach((s) => (s.visible = false));
  rings.forEach((m) => (m.visible = false));
  beams.forEach((m) => (m.visible = false));
  texts.forEach((s) => (s.visible = false));
}

function stepGlow(dt: number): void {
  for (let i = 0; i < GLOW_N; i++) {
    const sl = glowSlots[i];
    if (!sl.on) continue;
    sl.t += dt;
    const k = sl.t / sl.life;
    const s = glowSprites[i];
    if (k >= 1) {
      sl.on = false;
      s.visible = false;
      continue;
    }
    const r = sl.r0 + (sl.r1 - sl.r0) * easeOut(k * 2.2);
    s.scale.set(r * 2, r * 2, 1);
    const mat = s.material as THREE.SpriteMaterial;
    mat.opacity = Math.min(1, k * 14) * Math.pow(1 - k, 1.4);
  }
  for (let i = 0; i < RING_N; i++) {
    const sl = ringSlots[i];
    if (!sl.on) continue;
    sl.t += dt;
    const k = sl.t / sl.life;
    const m = rings[i];
    if (k >= 1) {
      sl.on = false;
      m.visible = false;
      continue;
    }
    m.scale.setScalar(sl.r0 + (sl.r1 - sl.r0) * easeOut(k));
    (m.material as THREE.MeshBasicMaterial).opacity = Math.min(1, k * 10) * Math.pow(1 - k, 1.6);
  }
  for (let i = 0; i < BEAM_N; i++) {
    const sl = beamSlots[i];
    if (!sl.on) continue;
    sl.t += dt;
    const k = sl.t / sl.life;
    const m = beams[i];
    if (k >= 1) {
      sl.on = false;
      m.visible = false;
      continue;
    }
    const grow = easeOut(k * 4);
    const h = sl.r1 * grow;
    m.scale.set(1, Math.max(0.001, h), 1);
    m.position.y = h / 2;
    const fade = k < 0.7 ? 1 : (1 - k) / 0.3;
    (m.material as THREE.MeshBasicMaterial).opacity = 0.7 * Math.min(1, k * 8) * fade;
  }
  for (let i = 0; i < TEXT_N; i++) {
    const sl = textSlots[i];
    if (!sl.on) continue;
    sl.t += dt;
    const k = sl.t / sl.life;
    const s = texts[i];
    if (k >= 1) {
      sl.on = false;
      s.visible = false;
      continue;
    }
    s.position.set(sl.x, sl.y + sl.rise * easeOut(k * 1.6), sl.z);
    const pop = 0.6 + 0.4 * easeOut(k * 6) + 0.12 * Math.sin(Math.min(1, k * 6) * Math.PI);
    s.scale.set(3.6 * pop, 0.9 * pop, 1);
    (s.material as THREE.SpriteMaterial).opacity = k < 0.6 ? 1 : (1 - k) / 0.4;
  }
}

/** Mount once inside the Canvas (FxLayer includes it). */
export function GlowLayer() {
  useFrame((_s, dt) => {
    stepGlow(Math.min(dt, 1 / 30));
  });
  return (
    <>
      {glowSprites.map((o, i) => <primitive key={`g${i}`} object={o} />)}
      {rings.map((o, i) => <primitive key={`r${i}`} object={o} />)}
      {beams.map((o, i) => <primitive key={`b${i}`} object={o} />)}
      {texts.map((o, i) => <primitive key={`t${i}`} object={o} />)}
    </>
  );
}
