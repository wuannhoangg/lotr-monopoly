// Painted textures of the centre yard. The ground is ONE canvas texture (no geometry cost): grass with soft colour
// washes for each region (Shire green, Mordor ash, Fangorn forest floor, Rohan gold, Gondor pale stone, the field
// with its furrows), plus the lava-crack and river-water textures used by animated overlays. Textures are cached at
// module level: they are shared by every mount of the board and never disposed.
import * as THREE from "three";
import { FIELD, MORDOR, YARD_HX, YARD_HZ, rng } from "./yardLayout";

const GW = 1280;
const GH = Math.round((GW * 2 * YARD_HZ) / (2 * YARD_HX)); // keeps the canvas aspect equal to the yard
const SX = GW / (2 * YARD_HX);
const SY = GH / (2 * YARD_HZ);

/** World (x, z) to canvas pixels. The canvas top row is the far (-z) edge, as the plane is laid flat. */
function px(x: number, z: number): [number, number] {
  return [(x + YARD_HX) * SX, (z + YARD_HZ) * SY];
}

/** Soft elliptical wash of colour (rgba string, fading to transparent at the rim). */
function wash(g: CanvasRenderingContext2D, x: number, z: number, rx: number, rz: number, rgba: string) {
  const [cx, cy] = px(x, z);
  g.save();
  g.translate(cx, cy);
  g.scale(rx * SX, rz * SY);
  const grd = g.createRadialGradient(0, 0, 0, 0, 0, 1);
  grd.addColorStop(0, rgba);
  grd.addColorStop(1, rgba.replace(/[\d.]+\)$/, "0)"));
  g.fillStyle = grd;
  g.beginPath();
  g.arc(0, 0, 1, 0, Math.PI * 2);
  g.fill();
  g.restore();
}

let groundTex: THREE.CanvasTexture | null = null;
/** The yard ground: grass base, speckle, and the painted regions. */
export function yardGroundTexture(): THREE.CanvasTexture {
  if (groundTex) return groundTex;
  const c = document.createElement("canvas");
  c.width = GW;
  c.height = GH;
  const g = c.getContext("2d");
  if (g) {
    const r = rng(77);
    g.fillStyle = "#7f9c52";
    g.fillRect(0, 0, GW, GH);
    // broad light and dark patches of grass
    const blobs = ["rgba(176,200,110,0.30)", "rgba(70,100,44,0.28)", "rgba(110,140,70,0.22)", "rgba(190,170,110,0.14)"];
    for (let i = 0; i < 60; i++) {
      const x = r() * GW;
      const y = r() * GH;
      const rad = 60 + r() * 150;
      const grd = g.createRadialGradient(x, y, 0, x, y, rad);
      const col = blobs[Math.floor(r() * blobs.length)];
      grd.addColorStop(0, col);
      grd.addColorStop(1, col.replace(/[\d.]+\)$/, "0)"));
      g.fillStyle = grd;
      g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
    // regions, echoing the tiles around the ring
    wash(g, 8.6, 3.2, 5.0, 3.8, "rgba(150,196,84,0.42)"); // Shire: lush green
    wash(g, 9.6, -4.2, 4.6, 3.0, "rgba(84,74,46,0.66)"); // Mordor: ash and dust
    wash(g, 10.5, -5.5, 2.6, 1.6, "rgba(60,52,34,0.45)");
    wash(g, -0.5, -5.4, 3.8, 1.9, "rgba(38,68,34,0.62)"); // Fangorn: forest floor
    wash(g, -9.0, -5.3, 4.4, 1.6, "rgba(206,186,96,0.36)"); // Rohan: gold plains
    wash(g, -10.5, -0.4, 2.4, 2.6, "rgba(124,172,142,0.34)"); // Rivendell: silver-green
    wash(g, 3.0, -4.9, 2.6, 1.4, "rgba(232,222,176,0.30)"); // Gondor: pale ground
    wash(g, -4.4, 2.4, 1.7, 1.4, "rgba(124,92,50,0.36)"); // camp dirt
    wash(g, -10.3, 3.4, 1.9, 1.9, "rgba(150,140,118,0.34)"); // Weathertop: rock
    // the field: wheat with furrows
    const [fx, fy] = px(FIELD.x - FIELD.w / 2, FIELD.z - FIELD.d / 2);
    const fw = FIELD.w * SX;
    const fh = FIELD.d * SY;
    g.fillStyle = "#c9b35a";
    g.fillRect(fx, fy, fw, fh);
    g.fillStyle = "rgba(120,140,50,0.55)";
    for (let k = 0; k < 6; k++) g.fillRect(fx, fy + ((k + 0.5) * fh) / 6, fw, fh / 12);
    g.strokeStyle = "rgba(70,50,20,0.5)";
    g.lineWidth = 3;
    g.strokeRect(fx, fy, fw, fh);
    // fine speckle
    for (let i = 0; i < 5000; i++) {
      g.fillStyle = r() > 0.5 ? `rgba(200,220,130,${r() * 0.14})` : `rgba(30,50,18,${r() * 0.16})`;
      g.fillRect(r() * GW, r() * GH, 2 + r() * 3, 2 + r() * 3);
    }
    // the lava cracks, baked (static glow on every tier)
    const [mx, my] = px(MORDOR.x0, MORDOR.z0);
    g.globalAlpha = 0.55;
    g.drawImage(lavaCanvas(), mx, my, (MORDOR.x1 - MORDOR.x0) * SX, (MORDOR.z1 - MORDOR.z0) * SY);
    g.globalAlpha = 1;
  }
  groundTex = new THREE.CanvasTexture(c);
  groundTex.colorSpace = THREE.SRGBColorSpace;
  groundTex.anisotropy = 4;
  return groundTex;
}

let lavaCan: HTMLCanvasElement | null = null;
/** Lava cracks on transparent (the Mordor zone). Baked into the ground once; the medium and high tiers also overlay them. */
function lavaCanvas(): HTMLCanvasElement {
  if (lavaCan) return lavaCan;
  const W = 512;
  const H = Math.round((W * (MORDOR.z1 - MORDOR.z0)) / (MORDOR.x1 - MORDOR.x0));
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  lavaCan = c;
  const g = c.getContext("2d");
  if (g) {
    const r = rng(404);
    g.lineCap = "round";
    g.lineJoin = "round";
    for (let k = 0; k < 11; k++) {
      let x = r() * W;
      let y = r() * H;
      let a = r() * Math.PI * 2;
      const steps = 6 + Math.floor(r() * 7);
      const pts: [number, number][] = [[x, y]];
      for (let s = 0; s < steps; s++) {
        a += (r() - 0.5) * 1.3;
        const len = 18 + r() * 26;
        x += Math.cos(a) * len;
        y += Math.sin(a) * len;
        pts.push([x, y]);
      }
      const strokePath = () => {
        g.beginPath();
        pts.forEach(([px_, py_], i) => (i ? g.lineTo(px_, py_) : g.moveTo(px_, py_)));
        g.stroke();
      };
      g.strokeStyle = "rgba(255,110,30,0.4)";
      g.lineWidth = 4.5;
      g.shadowColor = "#ff6a1a";
      g.shadowBlur = 8;
      strokePath();
      g.strokeStyle = "rgba(255,226,130,0.85)";
      g.lineWidth = 1.4;
      g.shadowBlur = 0;
      strokePath();
    }
    // fade the cracks out toward the edges of the zone (no hard rectangle)
    g.globalCompositeOperation = "destination-in";
    const fade = g.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, W * 0.56);
    fade.addColorStop(0, "rgba(0,0,0,1)");
    fade.addColorStop(0.7, "rgba(0,0,0,0.85)");
    fade.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = fade;
    g.fillRect(0, 0, W, H);
    g.globalCompositeOperation = "source-over";
  }
  return c;
}

let lavaTex: THREE.CanvasTexture | null = null;
/** The lava cracks as a texture for the animated overlay (additive, pulsing opacity). */
export function lavaTexture(): THREE.CanvasTexture {
  if (lavaTex) return lavaTex;
  lavaTex = new THREE.CanvasTexture(lavaCanvas());
  lavaTex.colorSpace = THREE.SRGBColorSpace;
  lavaTex.wrapS = lavaTex.wrapT = THREE.ClampToEdgeWrapping;
  return lavaTex;
}

let waterTex: THREE.CanvasTexture | null = null;
/** Seamless river water: blue with light streaks (scrolled by the river mesh). */
export function waterTexture(): THREE.CanvasTexture {
  if (waterTex) return waterTex;
  const S = 256;
  const c = document.createElement("canvas");
  c.width = S;
  c.height = S;
  const g = c.getContext("2d");
  if (g) {
    const r = rng(31);
    g.fillStyle = "#2f88c4";
    g.fillRect(0, 0, S, S);
    for (let i = 0; i < 70; i++) {
      const x = r() * S;
      const y = r() * S;
      const w = 14 + r() * 30;
      g.strokeStyle = r() < 0.6 ? "rgba(170,225,255,0.45)" : "rgba(20,80,140,0.35)";
      g.lineWidth = 1.5 + r() * 1.5;
      // wrap the streak so the texture tiles seamlessly
      for (const dx of [-S, 0, S])
        for (const dy of [-S, 0, S]) {
          g.beginPath();
          g.moveTo(x + dx, y + dy);
          g.quadraticCurveTo(x + dx + w / 2, y + dy - 3, x + dx + w, y + dy);
          g.stroke();
        }
    }
  }
  waterTex = new THREE.CanvasTexture(c);
  waterTex.colorSpace = THREE.SRGBColorSpace;
  waterTex.wrapS = waterTex.wrapT = THREE.RepeatWrapping;
  return waterTex;
}

let dirtTex: THREE.CanvasTexture | null = null;
/** Packed dirt for the paths and roads. */
export function dirtTexture(): THREE.CanvasTexture {
  if (dirtTex) return dirtTex;
  const S = 256;
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const g = c.getContext("2d");
  if (g) {
    const r = rng(9);
    g.fillStyle = "#a6926c";
    g.fillRect(0, 0, S, S);
    for (let i = 0; i < 900; i++) {
      g.fillStyle = r() < 0.5 ? `rgba(90,66,36,${r() * 0.25})` : `rgba(220,198,150,${r() * 0.25})`;
      g.fillRect(r() * S, r() * S, 1 + r() * 2, 1 + r() * 2);
    }
  }
  dirtTex = new THREE.CanvasTexture(c);
  dirtTex.colorSpace = THREE.SRGBColorSpace;
  dirtTex.wrapS = dirtTex.wrapT = THREE.RepeatWrapping;
  return dirtTex;
}

/** A flat ribbon along a curve (XZ), width `w`, at height `y`. The uv runs along the ribbon (v) and across it (u). */
export function ribbonGeometry(curve: THREE.CatmullRomCurve3, w: number, y: number, n = 80): THREE.BufferGeometry {
  const pts = curve.getSpacedPoints(n);
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  let along = 0;
  for (let i = 0; i <= n; i++) {
    const p = pts[i];
    const a = pts[Math.max(0, i - 1)];
    const b = pts[Math.min(n, i + 1)];
    const tx = b.x - a.x;
    const tz = b.z - a.z;
    const len = Math.hypot(tx, tz) || 1;
    if (i > 0) along += Math.hypot(p.x - pts[i - 1].x, p.z - pts[i - 1].z);
    const nx = (-tz / len) * (w / 2);
    const nz = (tx / len) * (w / 2);
    pos.push(p.x + nx, y, p.z + nz, p.x - nx, y, p.z - nz);
    uv.push(0, along / 2, 1, along / 2);
    if (i < n) {
      const k = i * 2;
      idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
