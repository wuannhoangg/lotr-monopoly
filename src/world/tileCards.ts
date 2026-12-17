// 2D tile cards, painted into one canvas atlas (ATLAS_PX square). Every cell is packed at its own size (world size
// times PX_PER_UNIT, plus the glow margin): row cells are landscape (TILE_W x ROW_D), corners and column cells are
// wide (CORNER_W x ROW_D / COL_L) and show the image on the left half with the text on the right half.
// Board.tsx draws the atlas on one batched mesh. A cell is repainted only when its key changes (owner, rent,
// mortgage, protection, garrison count, image, font), so an idle frame costs nothing.
import * as THREE from "three";
import { BOARD, GROUP_META, type ZoneId } from "../game/board";
import type { GameState, TileKind } from "../game/types";
import { cellSize } from "../components/positions";
import { GLOW } from "./tileGeo";
import { TILE_IMAGES, tileImageUrl } from "./tileImages";

// Desktop: 4096 px atlas at 144 px/unit. Phones (coarse pointer): 3072 px at 108 px/unit (1.5x the old 72), which is
// still sharper than the screen shows at render DPR 2 but keeps the canvas (36 MB vs 64 MB) and every repaint upload
// light enough for an iPhone. Both sizes pack identically (same 2048:72 ratio), so cellUV stays valid.
const COARSE =
  typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;
export const ATLAS_PX = COARSE ? 3072 : 4096;
export const PX_PER_UNIT = COARSE ? 108 : 144; // atlas pixels per world unit (text is sized in world units, so it scales with the view)
const G = GLOW * PX_PER_UNIT;

const INK = "#1d140b";
const PARCHMENT_TOP = "#f7eed3";
const PARCHMENT_BOT = "#e6d4a4";
const GOLD = "#c9a227";

const ZONE_GLYPH: Record<ZoneId, string> = {
  shire: "🏡",
  eriador: "⛰",
  elven: "🍃",
  dwarven: "⚒",
  rohan: "🐎",
  gondor: "🏰",
  mordor: "🔥",
  citadel: "🗼",
};

/** Special tiles: band colour, glyph and the short price-strip text. */
const SPECIAL: Partial<Record<TileKind, { color: string; glyph: string; strip: string }>> = {
  go: { color: "#d4a72c", glyph: "🏡", strip: "Nhận ◈ 200" },
  community: { color: "#7a4f9e", glyph: "📜", strip: "Rút bài" },
  chance: { color: "#1f5f9a", glyph: "🔮", strip: "Rút bài" },
  tax: { color: "#8a2b25", glyph: "💰", strip: "Thuế" },
  jail: { color: "#4a4650", glyph: "⛓", strip: "Thăm tù" },
  parking: { color: "#8a5a30", glyph: "🍺", strip: "Nghỉ ngơi" },
  gotojail: { color: "#4a0f0c", glyph: "👁", strip: "Vào tù" },
  railroad: { color: "#56687a", glyph: "🚪", strip: "" },
  utility: { color: "#3f7d6e", glyph: "🔨", strip: "" },
};
const UTILITY_GLYPH: Record<number, string> = { 12: "🔨", 28: "🌳" };

/** Name shown on the card: the part before " – " or " (" (Bag End – Khởi hành -> Bag End). */
export function cardName(name: string): string {
  return name.split(/ – | \(/)[0].trim();
}

// ---- packing (pure, computed once) ----------------------------------------------------------------------------

interface Rect {
  x: number;
  y: number;
  cw: number;
  ch: number;
}

/** Shelf packing of every cell (tallest first) into the square atlas. */
function packCells(): Rect[] {
  const sizes = Array.from({ length: 40 }, (_, i) => {
    const s = cellSize(i);
    return { i, cw: Math.ceil((s.w + 2 * GLOW) * PX_PER_UNIT), ch: Math.ceil((s.d + 2 * GLOW) * PX_PER_UNIT) };
  });
  const order = [...sizes].sort((a, b) => b.ch - a.ch || b.cw - a.cw);
  const out: Rect[] = new Array(40);
  let x = 0;
  let y = 0;
  let shelfH = 0;
  for (const s of order) {
    if (x + s.cw > ATLAS_PX) {
      x = 0;
      y += shelfH;
      shelfH = 0;
    }
    if (y + s.ch > ATLAS_PX) throw new Error("tile atlas too small");
    out[s.i] = { x, y, cw: s.cw, ch: s.ch };
    x += s.cw;
    shelfH = Math.max(shelfH, s.ch);
  }
  return out;
}
const PACK = packCells();

/** UV rectangle of a cell (texture is flipY: canvas top = v 1). */
export function cellUV(index: number): { u0: number; u1: number; vTop: number; vBot: number } {
  const r = PACK[index];
  return {
    u0: r.x / ATLAS_PX,
    u1: (r.x + r.cw) / ATLAS_PX,
    vTop: 1 - r.y / ATLAS_PX,
    vBot: 1 - (r.y + r.ch) / ATLAS_PX,
  };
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

const NAME_FONT = (px: number) => `700 ${px}px "Alegreya Sans", Georgia, "Times New Roman", serif`;
const PRICE_FONT = (px: number) => `700 ${px}px Alegreya SC, Georgia, serif`;

/** Largest name size in [minPx, maxPx] that fits on one line, or on two balanced lines, inside maxW x maxH. */
function fitName(g: CanvasRenderingContext2D, text: string, maxW: number, maxH: number, minPx: number, maxPx: number) {
  const words = text.split(" ");
  for (let s = Math.floor(maxPx); s >= minPx; s -= 1) {
    g.font = NAME_FONT(s);
    if (g.measureText(text).width <= maxW && s * 1.05 <= maxH) return { lines: [text], size: s };
    if (words.length < 2 || s * 2.1 > maxH) continue;
    let best: [string, string] | null = null;
    let bestW = Infinity;
    for (let i = 1; i < words.length; i++) {
      const a = words.slice(0, i).join(" ");
      const b = words.slice(i).join(" ");
      const w = Math.max(g.measureText(a).width, g.measureText(b).width);
      if (w < bestW) {
        bestW = w;
        best = [a, b];
      }
    }
    if (best && bestW <= maxW) return { lines: best, size: s };
  }
  g.font = NAME_FONT(minPx);
  let t = text;
  while (t.length > 3 && g.measureText(t + "…").width > maxW) t = t.slice(0, -1);
  return { lines: [t.length < text.length ? t + "…" : t], size: minPx };
}

/** Single-line text shrunk to fit maxW, between minPx and maxPx. */
function fitOne(g: CanvasRenderingContext2D, text: string, font: (px: number) => string, maxW: number, minPx: number, maxPx: number): number {
  for (let s = Math.floor(maxPx); s > minPx; s -= 1) {
    g.font = font(s);
    if (g.measureText(text).width <= maxW) return s;
  }
  return minPx;
}

function strokedText(g: CanvasRenderingContext2D, text: string, x: number, y: number, fill: string, stroke = "rgba(20,14,8,0.85)") {
  g.lineJoin = "round";
  g.lineWidth = Math.max(2, PX_PER_UNIT * 0.05);
  g.strokeStyle = stroke;
  g.strokeText(text, x, y);
  g.fillStyle = fill;
  g.fillText(text, x, y);
}

/** Everything a cell depends on, as a string: a cell is repainted only when this changes. */
function keyOf(game: GameState, i: number, imageReady: boolean, fontVer: number): string {
  const t = BOARD[i];
  const ts = game.tiles[i];
  const owner = ts.owner !== null && game.players[ts.owner] ? game.players[ts.owner] : null;
  const rent = t.rents ? t.rents[Math.min(5, ts.houses)] : 0;
  return [
    t.kind,
    owner ? owner.color : "-",
    rent,
    t.price ?? 0,
    t.taxAmount ?? 0,
    ts.mortgaged ? 1 : 0,
    ts.protectedRounds > 0 ? ts.protectedRounds : 0,
    ts.garrison.reduce((n, s) => n + s.count, 0),
    imageReady ? 1 : 0,
    fontVer,
  ].join("|");
}

/** Paints one card. All sizes are in world units times PX_PER_UNIT (u below). */
function paintCell(g: CanvasRenderingContext2D, index: number, game: GameState, img: HTMLImageElement | null) {
  const r = PACK[index];
  const size = cellSize(index);
  const t = BOARD[index];
  const ts = game.tiles[index];
  const owner = ts.owner !== null && game.players[ts.owner] ? game.players[ts.owner] : null;
  const isStreet = t.kind === "street" && !!t.group;
  const special = !isStreet ? SPECIAL[t.kind] : undefined;
  const zone: ZoneId | null = t.group ? GROUP_META[t.group].zone : null;
  const bandColor = isStreet && t.group ? GROUP_META[t.group].color : special?.color ?? "#8c8273";
  const u = (v: number) => v * PX_PER_UNIT;

  g.save();
  g.clearRect(r.x, r.y, r.cw, r.ch);
  g.translate(r.x + G, r.y + G);
  const W = u(size.w);
  const H = u(size.d);
  const wide = size.kind !== "row";
  const pad = u(0.07);
  const rad = u(0.12);

  // owner glow in the margin: a thick ring at the card edge, blurred outward
  if (owner) {
    g.save();
    g.shadowColor = owner.color;
    g.shadowBlur = u(0.3);
    g.strokeStyle = owner.color;
    g.lineWidth = u(0.16);
    roundRect(g, u(0.03), u(0.03), W - u(0.06), H - u(0.06), rad);
    g.stroke();
    g.restore();
  }

  // card body: ink border, parchment face
  roundRect(g, 0, 0, W, H, rad);
  g.fillStyle = INK;
  g.fill();
  const face = g.createLinearGradient(0, u(0.05), 0, H - u(0.05));
  face.addColorStop(0, PARCHMENT_TOP);
  face.addColorStop(1, PARCHMENT_BOT);
  roundRect(g, u(0.05), u(0.05), W - u(0.1), H - u(0.1), rad * 0.7);
  g.fillStyle = face;
  g.fill();
  if (special) {
    roundRect(g, u(0.12), u(0.12), W - u(0.24), H - u(0.24), rad * 0.5);
    g.strokeStyle = GOLD;
    g.lineWidth = Math.max(1, u(0.03));
    g.stroke();
  }

  g.textAlign = "center";
  g.textBaseline = "middle";
  const name = cardName(t.name);

  // price strip text (bottom), decided first: its height shapes the name area
  const stripH = u(size.kind === "column" ? 0.52 : 0.58);
  let text = "";
  let fill = "#e6d4a4";
  let ink = INK;
  if (ts.mortgaged) {
    text = "Thế chấp";
    fill = "#9aa0ab";
  } else if (owner && t.price) {
    const rent = t.rents ? t.rents[Math.min(5, ts.houses)] : 0;
    text = `Thuê ◈ ${rent}`;
    fill = owner.color;
    ink = "#fff";
  } else if (t.price) {
    text = `◈ ${t.price}`;
    fill = "#e2c674";
  } else if (t.kind === "tax" && t.taxAmount) {
    text = `Thuế ◈ ${t.taxAmount}`;
    fill = "#b74a3c";
    ink = "#fff";
  } else if (special?.strip) {
    text = special.strip;
    fill = "#e9dbb2";
  }

  // text column: the whole card for row cells, the right part for wide cells (image on the left)
  // column cards are short: a narrower image strip leaves room for the name
  const imgW = size.kind === "column" ? u(1.4) : wide ? u(1.95) : 0;
  const tx0 = wide ? pad + imgW + u(0.1) : pad;
  const tw = W - tx0 - pad;
  // row cards: the picture fills the top (bottom edge at imgBottom); the price strip straddles that edge
  const imgBottom = H - u(1.58); // plate top (row cards)


  // image slot (wide cells): the optional 2D artwork, else a zone/special gradient with a glyph
  {
    const ix = pad;
    const iy = pad;
    const iw = wide ? imgW - pad : W - 2 * pad;
    const ih = H - 2 * pad;
    g.save();
    roundRect(g, ix, iy, iw, ih, u(0.06));
    g.clip();
    if (img) {
      const s = Math.max(iw / img.width, ih / img.height);
      g.drawImage(img, ix + (iw - img.width * s) / 2, iy + (ih - img.height * s) / 2, img.width * s, img.height * s);
    } else {
      const grd = g.createLinearGradient(ix, iy, ix, iy + ih);
      const base = special?.color ?? bandColor;
      grd.addColorStop(0, base);
      grd.addColorStop(1, "#2b1d12");
      g.fillStyle = grd;
      g.fillRect(ix, iy, iw, ih);
      g.font = `${u(0.85)}px "Segoe UI Emoji", "Apple Color Emoji", sans-serif`;
      g.textAlign = "center";
      g.textBaseline = "middle";
      const glyph = (t.kind === "utility" ? UTILITY_GLYPH[index] : undefined) ?? special?.glyph ?? (zone ? ZONE_GLYPH[zone] : "✦");
      g.fillStyle = "#fff";
      g.fillText(glyph, ix + iw / 2, iy + ih / 2 + u(0.03));
    }
    if (ts.mortgaged) {
      g.fillStyle = "rgba(70,74,86,0.6)";
      g.fillRect(ix, iy, iw, ih);
      g.save();
      g.translate(ix + iw / 2, iy + ih / 2);
      g.rotate(-0.18);
      g.font = NAME_FONT(u(0.38));
      g.fillStyle = "#e0573c";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText("THẾ CHẤP", 0, 0);
      g.restore();
    }
    g.restore();
    roundRect(g, ix, iy, iw, ih, u(0.06));
    g.strokeStyle = bandColor;
    g.lineWidth = Math.max(2, u(0.06));
    g.stroke();
  }
  if (!wide && ts.mortgaged) {
    g.save();
    g.translate(W / 2, H / 2);
    g.rotate(-0.12);
    g.font = NAME_FONT(u(0.3));
    g.fillStyle = "rgba(224,87,60,0.9)";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText("THẾ CHẤP", 0, u(0.3));
    g.restore();
  }


  if (!wide) {
    // row cards: opaque parchment plate over the lower part of the full-bleed picture (name, price strip on its top edge)
    const pg = g.createLinearGradient(0, imgBottom, 0, H - pad);
    pg.addColorStop(0, "rgba(249,242,220,0.95)");
    pg.addColorStop(1, "rgba(234,218,176,0.98)");
    g.fillStyle = pg;
    g.fillRect(pad, imgBottom, W - 2 * pad, H - pad - imgBottom);
  }

  // name
  const nameTop = wide ? pad + u(0.1) : imgBottom + u(0.28);
  const nameBot = wide ? H - pad - (text ? stripH + u(0.06) : 0) : H - pad - u(0.04);
  const sMax = wide ? (size.d > 2 ? u(0.86) : u(0.76)) : u(0.82);
  const { lines, size: nSize } = fitName(g, name, tw - u(0.16), nameBot - nameTop, u(0.46), sMax);
  const lh = nSize * 1.05;
  const cy0 = nameTop + (nameBot - nameTop - lh * lines.length) / 2 + lh / 2;
  g.font = NAME_FONT(nSize);
  // bold ink with a very subtle light halo so the name stays crisp at oblique camera angles
  g.save();
  g.fillStyle = "#140d06";
  g.shadowColor = "rgba(255,248,224,0.5)";
  g.shadowBlur = u(0.05);
  lines.forEach((ln, k) => g.fillText(ln, tx0 + tw / 2, cy0 + k * lh));
  g.restore();

  // badges: protection rounds and garrison size (no figures on the board)
  const badges: string[] = [];
  if (ts.protectedRounds > 0) badges.push(`🛡${ts.protectedRounds}`);
  const garrisonCount = ts.garrison.reduce((n, s) => n + s.count, 0);
  if (garrisonCount > 0 && owner) badges.push(`⚔${garrisonCount}`);
  if (badges.length) {
    const label = badges.join(" ");
    const bpx = u(0.32);
    g.font = `700 ${bpx}px "Segoe UI Emoji", sans-serif`;
    const bw = g.measureText(label).width + u(0.14);
    const bx = wide ? pad + imgW - pad - bw - u(0.02) : W - pad - bw;
    const by = wide ? pad + u(0.04) : pad + u(0.02);
    roundRect(g, bx, by, bw, u(0.36), u(0.1));
    g.fillStyle = "rgba(29,20,11,0.88)";
    g.fill();
    g.fillStyle = "#f7e7b0";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(label, bx + bw / 2, by + u(0.18));
  }

  // price strip (bottom of the text column)
  const sx = tx0;
  const sw = tw;
  const sy = wide ? H - pad - stripH : imgBottom - stripH / 2;
  roundRect(g, sx, sy, sw, stripH, u(0.08));
  g.fillStyle = fill;
  g.fill();
  g.strokeStyle = INK;
  g.lineWidth = Math.max(1, u(0.025));
  g.stroke();
  if (text) {
    const ps = fitOne(g, text, PRICE_FONT, sw - u(0.12), u(0.42), u(0.66));
    g.font = PRICE_FONT(ps);
    g.textAlign = "center";
    g.textBaseline = "middle";
    if (ink === "#fff") strokedText(g, text, sx + sw / 2, sy + stripH / 2 + 1, "#fff", "rgba(20,14,8,0.8)");
    else {
      g.fillStyle = ink;
      g.fillText(text, sx + sw / 2, sy + stripH / 2 + 1);
    }
  }
  g.restore();
}

/**
 * The atlas: one canvas, one texture. update(game) repaints the cells whose key changed and flags the texture.
 * Images listed in TILE_IMAGES are loaded lazily; a loaded image repaints its own cell.
 */
export class TileAtlas {
  readonly canvas: HTMLCanvasElement;
  readonly texture: THREE.CanvasTexture;
  private ctx: CanvasRenderingContext2D;
  private keys: string[] = new Array(40).fill("");
  private game: GameState | null = null;
  private images = new Map<number, HTMLImageElement>();
  private fontVer = 0;
  private disposed = false;

  constructor() {
    this.canvas = document.createElement("canvas");
    this.canvas.width = ATLAS_PX;
    this.canvas.height = ATLAS_PX;
    this.ctx = this.canvas.getContext("2d") as CanvasRenderingContext2D;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 16;

    for (const i of TILE_IMAGES) {
      const img = new Image();
      img.onload = () => {
        if (this.disposed) return;
        this.images.set(i, img);
        this.keys[i] = "";
        if (this.game) this.update(this.game);
      };
      img.src = tileImageUrl(i);
    }
    // the card text uses the @fontsource faces: repaint once they are in, so the first paint is not a fallback
    const fonts = (document as Document & { fonts?: FontFaceSet }).fonts;
    if (fonts) {
      Promise.all([fonts.load(NAME_FONT(80)), fonts.load(PRICE_FONT(52))])
        .catch(() => {})
        .then(() => {
          if (this.disposed) return;
          this.fontVer++;
          if (this.game) this.update(this.game);
        });
    }
  }

  /** Repaint the cells that changed since the last call. Returns true when anything was repainted. */
  update(game: GameState): boolean {
    this.game = game;
    let dirty = false;
    for (let i = 0; i < 40; i++) {
      const img = this.images.get(i) ?? null;
      const k = keyOf(game, i, !!img, this.fontVer);
      if (k === this.keys[i]) continue;
      this.keys[i] = k;
      paintCell(this.ctx, i, game, img);
      dirty = true;
    }
    if (dirty) this.texture.needsUpdate = true;
    return dirty;
  }

  dispose() {
    this.disposed = true;
    this.texture.dispose();
  }
}
