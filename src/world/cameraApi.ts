// Module-level camera API. Callers (FX / pieces) import these functions; CameraRig reads the
// state every frame. Kept outside React so it can be called from event handlers and GSAP timelines.
import { tileCenter } from "../components/positions";

interface ShakeState {
  amp: number; // peak offset in world units
  t0: number; // start time (seconds, performance clock)
  dur: number; // duration in seconds
}

interface FocusState {
  x: number;
  z: number;
  t0: number;
  dur: number;
}

const now = () => performance.now() / 1000;

let shake: ShakeState | null = null;
let focus: FocusState | null = null;

/** Shake the camera. Intensity is in world units (≈0.2 light tap, ≈0.6 heavy impact). Overlapping shakes keep the stronger one. */
export function shakeCamera(intensity: number, duration: number): void {
  if (!(intensity > 0) || !(duration > 0)) return;
  const t = now();
  const cur = shake ? shake.amp * Math.max(0, 1 - (t - shake.t0) / shake.dur) : 0;
  shake = { amp: Math.max(cur, intensity), t0: t, dur: duration };
}

/** Pan the camera target to tile `index` for `duration` seconds, then resume following the current player. */
export function focusOnTile(index: number, duration = 1.2): void {
  const c = tileCenter(index);
  focus = { x: c.x * 0.3, z: c.z * 0.3, t0: now(), dur: Math.max(0.05, duration) };
}

/** Internal: current focus target, or null when no focus is active. Used by CameraRig. */
export function getActiveFocus(): { x: number; z: number; blend: number } | null {
  if (!focus) return null;
  const t = now() - focus.t0;
  if (t >= focus.dur) {
    focus = null;
    return null;
  }
  // blend in quickly, hold, fade out in the last 25% so the handoff back to follow is smooth
  const k = t / focus.dur;
  const blend = Math.min(1, t / 0.35) * Math.min(1, (1 - k) / 0.25);
  return { x: focus.x, z: focus.z, blend };
}

/** Internal: current shake offset magnitude envelope (0 when idle). Used by CameraRig. */
export function getShakeEnvelope(): { amp: number; t: number } | null {
  if (!shake) return null;
  const t = now();
  const k = (t - shake.t0) / shake.dur;
  if (k >= 1) {
    shake = null;
    return null;
  }
  return { amp: shake.amp * (1 - k) * (1 - k), t };
}

// ---------- cinematic dolly ----------
// A cinematic pulls the camera in on an action (world x, z), at `distance` from it, for `duration`
// seconds, optionally orbiting `orbit` rad/s. It expires by itself, so a missed release cannot leave
// the camera stuck. CameraRig blends in and out smoothly and hands control back to OrbitControls.
export interface Cinematic {
  x: number;
  z: number;
  dist: number;
  orbit: number;
}
interface CinState extends Cinematic {
  until: number;
}
let cin: CinState | null = null;

/** Dolly the camera onto (x, z). A new call replaces the current cinematic (no stacking). */
export function cinematicFocus(x: number, z: number, distance = 16, duration = 2.5, orbit = 0): void {
  if (![x, z, distance, duration, orbit].every(Number.isFinite)) return;
  cin = {
    x,
    z,
    dist: Math.min(60, Math.max(6, distance)),
    orbit,
    until: now() + Math.max(0.2, duration),
  };
}

/** End the current cinematic now; the camera eases back to the user's orbit. */
export function cinematicRelease(): void {
  cin = null;
}

/** Internal: the active cinematic, or null once it has expired. Used by CameraRig. */
export function getCinematic(): Cinematic | null {
  if (!cin) return null;
  if (now() >= cin.until) {
    cin = null;
    return null;
  }
  return cin;
}

// ---------- yard tour pose (see world/yardTour.ts) ----------
// While a tour pose is set, CameraRig puts the camera at it (position and look-at point) and skips the mode pose.
// Clearing it hands the camera back to the mode pose. The rig publishes its live pose every frame, so the tour can
// return to exactly the pose the viewer had when it started.
export interface TourPose {
  px: number;
  py: number;
  pz: number; // camera position
  lx: number;
  ly: number;
  lz: number; // look-at point
}

let tourPose: TourPose | null = null;

/** Set the tour pose (null clears it). The tour tweens the fields of the object it passes in. */
export function setTourPose(p: TourPose | null): void {
  tourPose = p;
}

/** Internal: the tour pose, or null when no tour is driving the camera. Used by CameraRig. */
export function getTourPose(): TourPose | null {
  return tourPose;
}

let tourHandoff: TourPose | null = null;

/** The tour ended on this exact pose: CameraRig applies it once before it samples the mode pose (the last frame the
 *  rig rendered during the glide can be a little short of the end). */
export function setTourHandoff(p: TourPose): void {
  tourHandoff = p;
}

/** Internal: the pending hand-off pose (taken once), or null. Used by CameraRig. */
export function takeTourHandoff(): TourPose | null {
  const h = tourHandoff;
  tourHandoff = null;
  return h;
}

const rigPose: TourPose = { px: 0, py: 0, pz: 0, lx: 0, ly: 0, lz: 0 };
let rigReady = false;

/** Internal: CameraRig publishes the pose it rendered (after the intro). */
export function publishRigPose(pos: { x: number; y: number; z: number }, look: { x: number; y: number; z: number }): void {
  rigPose.px = pos.x;
  rigPose.py = pos.y;
  rigPose.pz = pos.z;
  rigPose.lx = look.x;
  rigPose.ly = look.y;
  rigPose.lz = look.z;
  rigReady = true;
}

/** A copy of the last published pose, or null before the intro has finished. */
export function getRigPose(): TourPose | null {
  return rigReady ? { ...rigPose } : null;
}

// DEV only: window.__mmRigPose() returns the rendered camera pose (the yard tour test compares it before and after)
if (import.meta.env.DEV) (globalThis as unknown as { __mmRigPose: unknown }).__mmRigPose = getRigPose;
