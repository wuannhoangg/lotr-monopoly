// Camera mode: 'fixed' = locked angled view from above that frames the whole rectangular board between the top HUD
// and the bottom action bar (pinch / drag zoom and pan allowed, no rotation; cinematics still move the camera and
// then return here), 'free' = the orbit camera (orbit, pan, zoom).
//
// API (UI-agnostic):
//   getCameraMode()           -> "fixed" | "free"
//   setCameraMode(mode)       -> change and save (localStorage "mm.cameraMode", default "fixed")
//   subscribeCameraMode(cb)   -> cb on every change; returns an unsubscribe function
//   useCameraMode()           -> React hook, re-renders on change
//   fixedFit(w, h, fovY)      -> distance and lens shift that frame the board in the viewport (used by CameraRig)
import { useSyncExternalStore } from "react";
import * as THREE from "three";
import { FRAME_HX, FRAME_HZ } from "./tileGeo";

export type CameraMode = "fixed" | "free";

const STORAGE_KEY = "mm.cameraMode";

function readSaved(): CameraMode {
  try {
    return globalThis.localStorage?.getItem(STORAGE_KEY) === "free" ? "free" : "fixed";
  } catch {
    return "fixed"; // storage blocked: default view
  }
}

function writeSaved(m: CameraMode) {
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, m);
  } catch {
    /* storage blocked: the choice lasts for this page only */
  }
}

let mode: CameraMode = readSaved();
const listeners = new Set<() => void>();

export function getCameraMode(): CameraMode {
  return mode;
}

export function setCameraMode(next: CameraMode): void {
  if (next !== "fixed" && next !== "free") return;
  if (next === mode) return;
  mode = next;
  writeSaved(next);
  listeners.forEach((l) => l());
}

export function subscribeCameraMode(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

export function useCameraMode(): CameraMode {
  return useSyncExternalStore(subscribeCameraMode, getCameraMode, getCameraMode);
}

// Lets a test or the console switch modes without a button (harmless in production).
(globalThis as unknown as { __mmCamera: unknown }).__mmCamera = { set: setCameraMode, get: getCameraMode };

// ---- fixed pose -------------------------------------------------------------------------------------------

/** Elevation of the fixed camera above the board plane (degrees). */
export const FIXED_PITCH_DEG = 76;
/** Tallest point the fixed view must contain (the Barad-dur / Minas Tirith tops). */
const FRAME_TOP = 4.5;
const TARGET = new THREE.Vector3(0, 0.6, 0);
/** Screen insets (px) kept clear of the HUD / action bar / player panel in landscape and portrait. */
export const INSETS_LANDSCAPE = { left: 24, right: 24, top: 70, bottom: 92 };
export const INSETS_PORTRAIT = { left: 8, right: 8, top: 290, bottom: 150 }; // top clears the HUD and the chronicle panel
/**
 * Phone in landscape (see ui/phone.css). Left: player strip 6 + 52 px. Right: action rail 6 + 66 px plus the chronicle
 * tab 6 + 40 px. Top: the turn pill is a translucent line over the board's top margin (the board starts at 30 px). Bottom: the board may run to the screen edge (the rail and the icons keep the
 * home-indicator inset). The notch-side safe area (--sal / --sar) is added at fit time.
 */
export const INSETS_PHONE_LANDSCAPE = { left: 64, right: 118, top: 44, bottom: 0 };
/**
 * Very small landscape phones (width <= 720 and height <= 400: 568x320, 667x375, 700x300). The compact HUD
 * (src/ui/phone-hud.css) shrinks the left strip to 42 px, the right action rail to 56 px (+ 32 px folded
 * chronicle tab) and the turn bar to 28 px; these smaller insets let the fixed camera fit use those freed margins
 * so the board grows ~7-12 % (slab width: 568x320 363 -> 406 px, 667x375 455 -> 497 px, 700x300 404 -> 433 px). All other viewports
 * keep INSETS_PHONE_LANDSCAPE unchanged.
 */
export const INSETS_PHONE_LANDSCAPE_COMPACT = { left: 44, right: 90, top: 26, bottom: 0 };

/** True on the very small landscape phones that get the compact HUD (matches the CSS media query). */
export function isCompactPhoneLandscape(width: number, height: number): boolean {
  return width > height && width <= 720 && height <= 400;
}

/** True for a short landscape viewport, which is where a phone in landscape lands (also short desktop windows). */
export function isPhoneLandscape(width: number, height: number): boolean {
  if (height > width) return false;
  try {
    return globalThis.matchMedia?.("(max-height: 500px) and (orientation: landscape)").matches ?? height <= 500;
  } catch {
    return height <= 500;
  }
}

/** A safe-area inset in px, read from the CSS variable --sal / --sar (env(safe-area-inset-*) in ui/phone.css). */
function safePx(side: "left" | "right"): number {
  try {
    const el = document.createElement("div");
    el.style.cssText = `position:fixed;top:0;${side}:0;height:0;width:var(--${side === "left" ? "sal" : "sar"},0px);visibility:hidden;pointer-events:none`;
    document.body.appendChild(el);
    const w = el.getBoundingClientRect().width || 0;
    el.remove();
    return w;
  } catch {
    return 0;
  }
}

export interface FixedFit {
  /** Camera offset from TARGET (before any user zoom). */
  offset: THREE.Vector3;
  /** Distance of the fit (zoom limits are set from it). */
  dist: number;
  /** Lens shift in px, passed as x / y of camera.setViewOffset(W, H, shiftX, shiftY, W, H). */
  shiftX: number;
  shiftY: number;
  /** True when the portrait insets were used (narrow or tall viewport). */
  portrait: boolean;
}

const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();

/**
 * Distance and lens shift so the board frame (ring, corner landmarks and pads) fills the area between the HUD insets
 * and is centred there. Landscape viewports use the small insets (the player panel may overlap the margins); tall
 * portrait viewports use the larger top / bottom insets and the frame is fitted to the width.
 */
export function fixedFit(width: number, height: number, fovY: number): FixedFit {
  const phoneLandscape = isPhoneLandscape(width, height);
  const portrait = height > width || (width < 720 && !phoneLandscape);
  const phoneBase = isCompactPhoneLandscape(width, height) ? INSETS_PHONE_LANDSCAPE_COMPACT : INSETS_PHONE_LANDSCAPE;
  const ins = portrait
    ? INSETS_PORTRAIT
    : phoneLandscape
      ? { ...phoneBase, left: phoneBase.left + safePx("left"), right: phoneBase.right + safePx("right") }
      : INSETS_LANDSCAPE;
  const aspect = Math.max(0.05, width / Math.max(1, height));
  const pitch = THREE.MathUtils.degToRad(FIXED_PITCH_DEG);
  _fwd.set(0, -Math.sin(pitch), -Math.cos(pitch));
  _right.set(1, 0, 0);
  _up.crossVectors(_right, _fwd);
  const tanY = Math.tan(THREE.MathUtils.degToRad(fovY) / 2);
  const tanX = tanY * aspect;
  // usable rectangle in NDC of the full viewport
  const cx = ((ins.left - ins.right) / width);
  const cy = ((ins.bottom - ins.top) / height);
  const halfX = (width - ins.left - ins.right) / width;
  const halfY = (height - ins.top - ins.bottom) / height;
  const corners: THREE.Vector3[] = [];
  for (const sx of [-1, 1]) for (const sy of [0, FRAME_TOP]) for (const sz of [-1, 1]) {
    corners.push(new THREE.Vector3(sx * FRAME_HX, sy, sz * FRAME_HZ).sub(TARGET));
  }
  // projected extents of the frame at distance d (unshifted NDC)
  const extents = (d: number) => {
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const c of corners) {
      const depth = c.dot(_fwd) + d;
      if (depth <= 0.1) return null;
      const nx = c.dot(_right) / (depth * tanX);
      const ny = c.dot(_up) / (depth * tanY);
      minX = Math.min(minX, nx); maxX = Math.max(maxX, nx);
      minY = Math.min(minY, ny); maxY = Math.max(maxY, ny);
    }
    return { minX, maxX, minY, maxY };
  };
  const fits = (d: number): boolean => {
    const e = extents(d);
    if (!e) return false;
    return (e.maxX - e.minX) / 2 <= halfX * 0.98 && (e.maxY - e.minY) / 2 <= halfY * 0.98;
  };
  let lo = 4;
  let hi = 600;
  for (let k = 0; k < 50; k++) {
    const mid = (lo + hi) / 2;
    if (fits(mid)) hi = mid;
    else lo = mid;
  }
  const dist = hi;
  const e = extents(dist) ?? { minX: 0, maxX: 0, minY: 0, maxY: 0 };
  // shift so the frame's centre sits at the centre of the usable rectangle (NDC: +x right, +y up)
  const ndcShiftX = cx - (e.minX + e.maxX) / 2;
  const ndcShiftY = cy - (e.minY + e.maxY) / 2;
  // setViewOffset(x): content moves by -x; so x < 0 moves the board right, y > 0 moves it down
  const shiftX = -(ndcShiftX * width) / 2;
  const shiftY = (ndcShiftY * height) / 2;
  return {
    offset: new THREE.Vector3(0, Math.sin(pitch) * dist, Math.cos(pitch) * dist),
    dist,
    shiftX,
    shiftY,
    portrait,
  };
}

/** The look-at target of the fixed view. */
export const FIXED_TARGET = TARGET;
/** How far the fixed view may be panned from the centre (world units). */
export const FIXED_PAN_LIMIT = 12;
