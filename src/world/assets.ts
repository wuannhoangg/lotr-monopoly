// Shared procedural assets for the Middle-earth diorama: canvas textures, materials and geometries.
// Everything is generated in code and cached at module level, so 40 tiles share a handful of GPU resources.
import * as THREE from "three";

const texCache = new Map<string, THREE.CanvasTexture>();
const matCache = new Map<string, THREE.Material>();
const geoCache = new Map<string, THREE.BufferGeometry>();

/** Cached material by key. The factory runs once per key. */
export function mat<M extends THREE.Material>(key: string, make: () => M): M {
  let m = matCache.get(key);
  if (!m) {
    m = make();
    matCache.set(key, m);
  }
  return m as M;
}

/** Cached geometry by key. */
export function geo<G extends THREE.BufferGeometry>(key: string, make: () => G): G {
  let g = geoCache.get(key);
  if (!g) {
    g = make();
    geoCache.set(key, g);
  }
  return g as G;
}

/** Cached canvas texture by key. */
function tex(key: string, make: () => HTMLCanvasElement, repeat = 1): THREE.CanvasTexture {
  let t = texCache.get(key);
  if (!t) {
    t = new THREE.CanvasTexture(make());
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat, repeat);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    texCache.set(key, t);
  }
  return t;
}

/** Deterministic PRNG so textures look identical on every reload. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvas(w: number, h = w): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

/** Ashlar stone blocks with mortar lines and speckle. Grey base; tint with material.color. */
export function stoneTexture(seed = 7): THREE.CanvasTexture {
  return tex(`stone:${seed}`, () => {
    const c = canvas(256);
    const g = c.getContext("2d")!;
    const r = rng(seed);
    g.fillStyle = "#b9b4a8";
    g.fillRect(0, 0, 256, 256);
    const rows = 6;
    const rh = 256 / rows;
    for (let row = 0; row < rows; row++) {
      let x = -r() * 60;
      while (x < 256) {
        const w = 50 + r() * 60;
        const shade = r() * 0.14 - 0.07;
        g.fillStyle = shade >= 0 ? `rgba(255,255,255,${shade})` : `rgba(0,0,0,${-shade})`;
        g.fillRect(x, row * rh, w, rh);
        g.strokeStyle = "rgba(40,34,28,0.5)";
        g.lineWidth = 3;
        g.strokeRect(x, row * rh, w, rh);
        x += w;
      }
    }
    for (let i = 0; i < 900; i++) {
      g.fillStyle = `rgba(30,26,20,${r() * 0.25})`;
      g.fillRect(r() * 256, r() * 256, 1 + r() * 2, 1 + r() * 2);
    }
    return c;
  });
}

/** Dark oak planks with grain lines. */
export function woodTexture(seed = 3): THREE.CanvasTexture {
  return tex(`wood:${seed}`, () => {
    const c = canvas(256);
    const g = c.getContext("2d")!;
    const r = rng(seed);
    g.fillStyle = "#c2a07a";
    g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 70; i++) {
      const y0 = r() * 256;
      g.strokeStyle = `rgba(60,36,18,${0.1 + r() * 0.25})`;
      g.lineWidth = 0.8 + r() * 2.2;
      g.beginPath();
      g.moveTo(0, y0);
      for (let x = 0; x <= 256; x += 32) {
        g.lineTo(x, y0 + Math.sin(x * 0.03 + i) * (2 + r() * 4));
      }
      g.stroke();
    }
    // plank seams
    g.strokeStyle = "rgba(30,18,8,0.6)";
    g.lineWidth = 3;
    for (let y = 0; y <= 256; y += 64) {
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(256, y);
      g.stroke();
    }
    return c;
  });
}

/** Transparent strip of carved runes (gold). Used on the plinth band. */
export function runeTexture(): THREE.CanvasTexture {
  return tex("runes", () => {
    const c = canvas(1024, 96);
    const g = c.getContext("2d")!;
    const r = rng(99);
    g.lineCap = "round";
    for (let gi = 0; gi < 48; gi++) {
      const cx = 10 + gi * 21 + r() * 4;
      const cy = 48;
      const strokes = 2 + Math.floor(r() * 3);
      for (const pass of [0, 1]) {
        g.strokeStyle = pass === 0 ? "rgba(20,12,6,0.85)" : "rgba(242,210,122,0.95)";
        g.lineWidth = pass === 0 ? 6 : 3;
        g.beginPath();
        g.moveTo(cx + (pass ? 0 : 1.5), cy - 26 + (pass ? 0 : 2));
        g.lineTo(cx + (pass ? 0 : 1.5), cy + 26 + (pass ? 0 : 2));
        for (let s = 0; s < strokes; s++) {
          const y = cy - 26 + r() * 52;
          const dx = (r() - 0.5) * 22;
          g.moveTo(cx, y + (pass ? 0 : 2));
          g.lineTo(cx + dx + (pass ? 0 : 1.5), y - 8 + (pass ? 0 : 2));
        }
        g.stroke();
      }
    }
    return c;
  }, 1);
}

/** Soft cloudy mist blob for ground fog sprites. */
export function mistTexture(): THREE.CanvasTexture {
  return tex("mist", () => {
    const c = canvas(256);
    const g = c.getContext("2d")!;
    const r = rng(5);
    for (let i = 0; i < 26; i++) {
      const x = 90 + r() * 76;
      const y = 90 + r() * 76;
      const rad = 40 + r() * 60;
      const grd = g.createRadialGradient(x, y, 0, x, y, rad);
      grd.addColorStop(0, "rgba(255,240,220,0.22)");
      grd.addColorStop(1, "rgba(255,240,220,0)");
      g.fillStyle = grd;
      g.fillRect(0, 0, 256, 256);
    }
    return c;
  });
}

/** White radial falloff, used for additive glow sprites. */
export function glowTexture(): THREE.CanvasTexture {
  return tex("glow", () => {
    const c = canvas(128);
    const g = c.getContext("2d")!;
    const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grd.addColorStop(0, "rgba(255,255,255,1)");
    grd.addColorStop(0.35, "rgba(255,255,255,0.35)");
    grd.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grd;
    g.fillRect(0, 0, 128, 128);
    return c;
  });
}

/** Grassy earth with noise, tiled. */
export function grassTexture(): THREE.CanvasTexture {
  return tex("grass", () => {
    const c = canvas(256);
    const g = c.getContext("2d")!;
    const r = rng(21);
    g.fillStyle = "#6f8a45";
    g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 2600; i++) {
      const l = r();
      g.fillStyle = l > 0.5 ? `rgba(180,200,110,${r() * 0.25})` : `rgba(40,60,20,${r() * 0.28})`;
      g.fillRect(r() * 256, r() * 256, 1 + r() * 3, 1 + r() * 3);
    }
    return c;
  }, 6);
}

/** Faint engraved rune marks on a transparent square (overlaid on the stone plates). */
export function engravingTexture(): THREE.CanvasTexture {
  return tex("engrave", () => {
    const c = canvas(512);
    const g = c.getContext("2d")!;
    const r = rng(42);
    g.lineCap = "round";
    const glyph = (x: number, y: number, s: number) => {
      // a simple staff with two or three branches, like a carved rune
      const branches = 2 + Math.floor(r() * 2);
      const pts: [number, number, number, number][] = [];
      pts.push([x, y - s, x, y + s]);
      for (let b = 0; b < branches; b++) {
        const by = y - s + (b + 1) * ((2 * s) / (branches + 1));
        const dir = r() < 0.5 ? -1 : 1;
        pts.push([x, by, x + dir * s * 0.7, by - s * 0.35]);
      }
      for (const [dx0, dy0, dx1, dy1] of pts) {
        g.beginPath();
        g.moveTo(dx0, dy0);
        g.lineTo(dx1, dy1);
        g.strokeStyle = "rgba(255,244,214,0.16)";
        g.lineWidth = 4;
        g.stroke();
        g.beginPath();
        g.moveTo(dx0 + 1.5, dy0 + 1.5);
        g.lineTo(dx1 + 1.5, dy1 + 1.5);
        g.strokeStyle = "rgba(34,22,10,0.3)";
        g.lineWidth = 3;
        g.stroke();
      }
    };
    for (let gy = 0; gy < 4; gy++)
      for (let gx = 0; gx < 4; gx++) {
        if (r() < 0.25) continue;
        glyph(64 + gx * 128 + 20 + r() * 20, 64 + gy * 128 + r() * 16, 22 + r() * 6);
      }
    // thin engraved frame
    g.strokeStyle = "rgba(34,22,10,0.28)";
    g.lineWidth = 4;
    g.strokeRect(22, 22, 468, 468);
    g.strokeStyle = "rgba(255,244,214,0.14)";
    g.lineWidth = 2;
    g.strokeRect(26, 26, 460, 460);
    return c;
  });
}

// ---- Tile labels (canvas text, Alegreya SC) --------------------------------------------

export type LabelLine = { text: string; size: number; color: string; wrap?: boolean };

const LABEL_FONT = "Alegreya SC";
const labelCanvases = new Map<string, { c: HTMLCanvasElement; lines: LabelLine[] }>();
/** Max cached info-card labels (each is a 1024x512 canvas + GPU texture); oldest entries are disposed beyond this. */
const LABEL_CACHE_LIMIT = 16;

function fontStr(size: number, weight = 700): string {
  return `${weight} ${size}px ${LABEL_FONT}, "Times New Roman", serif`;
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

/** Lay out text rows so each fits `maxW`: shrink first, then wrap (only for lines flagged `wrap`). */
function layoutRows(g: CanvasRenderingContext2D, lines: LabelLine[], maxW: number) {
  const rows: { text: string; size: number; color: string }[] = [];
  const width = (t: string, s: number) => {
    g.font = fontStr(s);
    return g.measureText(t).width;
  };
  for (const l of lines) {
    let done = false;
    for (let s = l.size; s >= 22 && !done; s -= 2) {
      if (width(l.text, s) <= maxW) {
        rows.push({ text: l.text, size: s, color: l.color });
        done = true;
      }
    }
    if (done) continue;
    // wrap into two rows at the word boundary that balances the widths best
    const words = l.text.split(" ");
    let best: [string, string] | null = null;
    let bestW = Infinity;
    for (let i = 1; i < words.length; i++) {
      const a = words.slice(0, i).join(" ");
      const b = words.slice(i).join(" ");
      const w = Math.max(width(a, l.size), width(b, l.size));
      if (w < bestW) {
        bestW = w;
        best = [a, b];
      }
    }
    if (best) {
      let s = l.size;
      while (s > 20 && Math.max(width(best[0], s), width(best[1], s)) > maxW) s -= 2;
      rows.push({ text: best[0], size: s, color: l.color }, { text: best[1], size: s, color: l.color });
    } else {
      rows.push({ text: l.text, size: 20, color: l.color });
    }
  }
  return rows;
}

function drawLabel(c: HTMLCanvasElement, lines: LabelLine[]) {
  const g = c.getContext("2d")!;
  const W = c.width;
  const H = c.height;
  const sc = W / 512;
  g.clearRect(0, 0, W, H);
  // dark parchment-ink plate with a crisp gold border and an inner hairline
  const pad = 5 * sc;
  const rad = 26 * sc;
  roundRect(g, pad, pad, W - 2 * pad, H - 2 * pad, rad);
  g.fillStyle = "rgba(15,10,6,0.92)";
  g.fill();
  g.lineWidth = 3 * sc;
  g.strokeStyle = "rgba(224,182,62,0.95)";
  g.stroke();
  const inset = pad + 5 * sc;
  roundRect(g, inset, inset, W - 2 * inset, H - 2 * inset, Math.max(0, rad - 5 * sc));
  g.lineWidth = Math.max(1, 1 * sc);
  g.strokeStyle = "rgba(224,182,62,0.42)";
  g.stroke();

  const maxW = W - 64 * sc;
  let rows = layoutRows(g, lines, maxW);
  const lineH = (r: { size: number }) => r.size * 1.12;
  // keep the block inside the canvas height
  while (rows.reduce((h, r) => h + lineH(r), 0) > H - 24 * sc && rows.some((r) => r.size > 18)) {
    rows = rows.map((r) => ({ ...r, size: Math.max(18, r.size - 2) }));
  }
  const total = rows.reduce((h, r) => h + lineH(r), 0);
  let y = (H - total) / 2;
  g.textAlign = "center";
  g.textBaseline = "top";
  for (const r of rows) {
    g.font = fontStr(r.size);
    const cy = y + lineH(r) / 2 - r.size / 2;
    g.shadowColor = "rgba(0,0,0,0.9)";
    g.shadowBlur = 5 * sc;
    g.lineJoin = "round";
    g.lineWidth = Math.max(3 * sc, r.size / 7);
    g.strokeStyle = "rgba(10,7,4,0.95)";
    g.strokeText(r.text, W / 2, cy);
    g.shadowBlur = 0;
    g.fillStyle = r.color;
    g.fillText(r.text, W / 2, cy);
    y += lineH(r);
  }
}

/**
 * Canvas text texture for a tile label, cached by key in LRU order (bounded). Drawn immediately with whatever font
 * is available, then redrawn once the Alegreya SC subset needed for this text has loaded. Only one info card is on
 * screen at a time, so evicting the oldest entries and disposing their GPU texture keeps the texture count flat
 * across a long game (the key changes whenever owner/rent/mortgage changes).
 */
export function labelTexture(key: string, w: number, h: number, lines: LabelLine[]): THREE.CanvasTexture {
  const hit = texCache.get(key);
  if (hit) {
    // touch: move to the most-recent end of both maps (the visible label must not be evicted next)
    const entry = labelCanvases.get(key);
    if (entry) {
      labelCanvases.delete(key);
      labelCanvases.set(key, entry);
      texCache.delete(key);
      texCache.set(key, hit);
    }
    return hit;
  }
  const c = canvas(w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 16;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  texCache.set(key, t);
  labelCanvases.set(key, { c, lines });
  drawLabel(c, lines);
  t.needsUpdate = true;
  // Evict the oldest label entries and release their GPU texture/canvas.
  while (labelCanvases.size > LABEL_CACHE_LIMIT) {
    const oldest = labelCanvases.keys().next().value as string | undefined;
    if (oldest === undefined) break;
    labelCanvases.delete(oldest);
    const old = texCache.get(oldest);
    if (old) {
      texCache.delete(oldest);
      old.dispose();
    }
  }
  const sample = lines.map((l) => l.text).join(" ");
  const fonts = (document as Document & { fonts?: FontFaceSet }).fonts;
  if (fonts && !fonts.check(fontStr(40), sample)) {
    fonts
      .load(fontStr(40), sample)
      .then(() => {
        const e = labelCanvases.get(key);
        if (!e || e.c !== c) return; // evicted (or replaced) while the font was loading
        drawLabel(e.c, e.lines);
        t.needsUpdate = true;
      })
      .catch(() => {});
  }
  return t;
}

// ---- Common materials ----------------------------------------------------

export function stoneMat(tint: string, seed = 7, roughness = 0.9): THREE.MeshStandardMaterial {
  return mat(`stoneMat:${tint}:${seed}:${roughness}`, () => {
    return new THREE.MeshStandardMaterial({
      color: tint,
      map: stoneTexture(seed),
      roughness,
      metalness: 0.02,
    });
  });
}

export function woodMat(tint: string, seed = 3): THREE.MeshStandardMaterial {
  return mat(`woodMat:${tint}:${seed}`, () => {
    return new THREE.MeshStandardMaterial({ color: tint, map: woodTexture(seed), roughness: 0.85 });
  });
}

/** Flat matte colour material (shared by key). */
export function solid(color: string, roughness = 0.8, metalness = 0): THREE.MeshStandardMaterial {
  return mat(`solid:${color}:${roughness}:${metalness}`, () => {
    return new THREE.MeshStandardMaterial({ color, roughness, metalness });
  });
}

/** Self-lit material (emissive glow), shared by key. */
export function glowing(color: string, intensity = 1.2): THREE.MeshStandardMaterial {
  return mat(`glow:${color}:${intensity}`, () => {
    return new THREE.MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity: intensity,
      roughness: 0.5,
    });
  });
}

export function gold(): THREE.MeshStandardMaterial {
  return mat("gold", () => new THREE.MeshStandardMaterial({ color: "#d9a92c", metalness: 0.85, roughness: 0.28, emissive: "#6a4a10", emissiveIntensity: 0.25 }));
}

/** Shared unit geometries used across the world. */
export const G = {
  box: () => geo("box", () => new THREE.BoxGeometry(1, 1, 1)),
  cyl: (seg = 12) => geo(`cyl:${seg}`, () => new THREE.CylinderGeometry(1, 1, 1, seg)),
  cone: (seg = 4) => geo(`cone:${seg}`, () => new THREE.ConeGeometry(1, 1, seg)),
  sphere: (seg = 12) => geo(`sphere:${seg}`, () => new THREE.SphereGeometry(1, seg, Math.max(6, seg / 2))),
  ico: () => geo("ico", () => new THREE.IcosahedronGeometry(1, 0)),
};
