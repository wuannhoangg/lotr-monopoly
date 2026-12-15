// Xem sân giữa: a guided fly-over of the miniature Middle-earth yard in the middle of the board.
// The camera glides through the stops at a low oblique angle, holds on each one with a caption, then glides back to
// the pose the viewer had when the tour started. The tour only writes a pose override (cameraApi.setTourPose), which
// CameraRig reads every frame like a cinematic; the game state, the network and the other players are not touched.
// Pace follows the FX speed setting: durations are scaled by 0.6 / multiplier, so "Thường" (0.6x, the default) runs the
// nominal times below (about 22 s in all), "Chậm" is slower, "Nhanh" and "Rất nhanh" faster. "Tắt" does not start.
// The HUD (button, caption plate, skip rules) is in src/ui/YardTour.tsx.
import { useSyncExternalStore } from "react";
import { gsap } from "gsap";
import { speedMultiplier } from "../fx/speed";
import { getRigPose, setTourHandoff, setTourPose, type TourPose } from "./cameraApi";
import {
  ENT,
  HOLES,
  LAKE,
  ORC_CAMP,
  PASTURE,
  SHIP,
  WEATHERTOP,
  WHITE_TREE_GONDOR,
  WINDMILL,
  type Place,
} from "./yardLayout";

/** Elevation of the tour camera above the yard (degrees): a low oblique view, models seen from the side. */
const ELEVATION_DEG = 40;
/** Height of the look-at point above the board (the fixed view's target height). */
const LOOK_Y = 0.6;
/** Nominal seconds (at the default pace): hold per stop, glide between stops, glide to and from the first and last. */
const HOLD_S = 2.2;
const TRAVEL_S = 0.9;
const EDGE_TRAVEL_S = 1.0;
/** Pace of the default setting "Thường" (0.6x): the nominal times above are used as they are. */
const DEFAULT_MULT = 0.6;

/** Centre of a group of yard items (world x, z). */
function centre(list: Place[]): { x: number; z: number } {
  const n = list.length;
  return {
    x: list.reduce((s, p) => s + p.x, 0) / n,
    z: list.reduce((s, p) => s + p.z, 0) / n,
  };
}

export interface TourStop {
  caption: string;
  /** Point of the yard the camera looks at (world x, z). */
  x: number;
  z: number;
  /** Distance from the look-at point (world units) before the portrait widening. */
  dist: number;
  /** Compass angle of the camera around the stop, degrees (0 = the +z side, 180 = behind). Picked so that no
   *  nearby tall piece (the Gondor tower, the plaza volcano) hides the stop's model. */
  az?: number;
}

const shire = centre([...HOLES, WINDMILL]);
const rohan = { x: (PASTURE.x0 + PASTURE.x1) / 2, z: (PASTURE.z0 + PASTURE.z1) / 2 };
const havens = { x: (LAKE.x + SHIP.x) / 2, z: (LAKE.z + SHIP.z) / 2 };

/** The seven stops, in order. The tour returns to the starting pose after the last one. */
export const YARD_TOUR_STOPS: readonly TourStop[] = [
  { caption: "Xứ Shire", x: shire.x, z: shire.z, dist: 15 },
  { caption: "Rohan", x: rohan.x, z: rohan.z, dist: 13 },
  { caption: "Cảng Xám (Grey Havens)", x: havens.x, z: havens.z, dist: 14 },
  { caption: "Cây Trắng của Gondor", x: WHITE_TREE_GONDOR.x, z: WHITE_TREE_GONDOR.z, dist: 12, az: 55 },
  { caption: "Weathertop", x: WEATHERTOP.x, z: WEATHERTOP.z, dist: 11 },
  { caption: "Rừng Fangorn", x: ENT.x, z: ENT.z, dist: 12, az: 180 },
  { caption: "Trại Orc ở Mordor", x: ORC_CAMP.x, z: ORC_CAMP.z, dist: 13 },
];

// ---- state for the HUD -------------------------------------------------------------------------------------------

export interface YardTourState {
  /** A tour is running, or gliding back to the starting pose. */
  on: boolean;
  /** Gliding back to the starting pose (no caption). */
  returning: boolean;
  /** Index of the stop whose caption is shown (-1 before the first stop). */
  stop: number;
  /** The caption is visible (during a hold). */
  shown: boolean;
}

const OFF: YardTourState = { on: false, returning: false, stop: -1, shown: false };
let state: YardTourState = OFF;
const listeners = new Set<() => void>();

function setState(next: YardTourState): void {
  state = next;
  listeners.forEach((l) => l());
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

export function getYardTourState(): YardTourState {
  return state;
}

/** React hook: the tour state, re-rendering on every change. */
export function useYardTour(): YardTourState {
  return useSyncExternalStore(subscribe, getYardTourState, getYardTourState);
}

// ---- camera path ------------------------------------------------------------------------------------------------

/** Seconds scale for the current FX speed (1 at "Thường"; "Tắt" is never running, so the fallback is only a guard). */
function pace(): number {
  const m = speedMultiplier();
  return m > 0 ? DEFAULT_MULT / m : 1;
}

/** Portrait and narrow screens see less width per unit of distance, so the camera backs off to keep a stop in view. */
function widthScale(): number {
  const aspect = window.innerWidth / Math.max(1, window.innerHeight);
  return Math.min(2.2, Math.max(1, 0.9 / Math.max(0.05, aspect)));
}

function shotAt(stop: TourStop): TourPose {
  const d = stop.dist * widthScale();
  const el = (ELEVATION_DEG * Math.PI) / 180;
  const az = ((stop.az ?? 0) * Math.PI) / 180;
  const flat = Math.cos(el) * d;
  return {
    lx: stop.x,
    ly: LOOK_Y,
    lz: stop.z,
    px: stop.x + Math.sin(az) * flat,
    py: LOOK_Y + Math.sin(el) * d,
    pz: stop.z + Math.cos(az) * flat, // default: the +z side, as in the normal views
  };
}

interface Session {
  /** The pose to return to (the pose the viewer had when the tour first started). */
  snap: TourPose;
  /** The live pose: CameraRig reads it every frame through setTourPose. */
  pose: TourPose;
  tl: gsap.core.Timeline | null;
  ret: gsap.core.Tween | null;
}

let session: Session | null = null;

/** Ends the session (camera back to the mode pose) and resets the state. */
function finish(s: Session): void {
  if (session !== s) return;
  session = null;
  setTourHandoff({ ...s.snap });
  setTourPose(null);
  setState(OFF);
}

function buildTimeline(s: Session): gsap.core.Timeline {
  const p = pace();
  const tl = gsap.timeline({ onComplete: () => finish(s) });
  YARD_TOUR_STOPS.forEach((stop, i) => {
    tl.to(s.pose, { ...shotAt(stop), duration: (i === 0 ? EDGE_TRAVEL_S : TRAVEL_S) * p, ease: "power1.inOut" });
    tl.call(() => setState({ on: true, returning: false, stop: i, shown: true }));
    tl.to({}, { duration: HOLD_S * p });
    tl.call(() => setState({ ...state, shown: false }));
  });
  // back to the starting pose, then the mode pose takes over (see finish)
  tl.to(s.pose, { ...s.snap, duration: EDGE_TRAVEL_S * p, ease: "power1.inOut" });
  return tl;
}

export type TourStart = "started" | "off" | "unready";

/**
 * Starts the tour (or, when it is gliding back, takes it over from where it is and keeps the original starting pose).
 * "off": the FX speed is Tắt. "unready": the first frame after the intro has not been rendered yet.
 */
export function startYardTour(): TourStart {
  if (speedMultiplier() === 0) return "off";
  if (!session) {
    const snap = getRigPose();
    if (!snap) return "unready";
    session = { snap, pose: { ...snap }, tl: null, ret: null };
  }
  const s = session;
  s.ret?.kill();
  s.ret = null;
  s.tl?.kill();
  setTourPose(s.pose);
  s.tl = buildTimeline(s);
  setState({ on: true, returning: false, stop: -1, shown: false });
  return "started";
}

/**
 * Ends the tour. By default the camera glides back to the starting pose (skip, Esc, a decision, the viewer's turn,
 * the game ending). `instant` drops the override at once, used when the camera mode changes or the HUD unmounts.
 */
export function stopYardTour(opts?: { instant?: boolean }): void {
  const s = session;
  if (!s) return;
  s.tl?.kill();
  s.tl = null;
  if (opts?.instant) {
    s.ret?.kill();
    session = null;
    setTourPose(null);
    setState(OFF);
    return;
  }
  if (state.returning) return; // already gliding back
  s.ret?.kill();
  s.ret = gsap.to(s.pose, {
    ...s.snap,
    duration: EDGE_TRAVEL_S * pace(),
    ease: "power1.inOut",
    onComplete: () => finish(s),
  });
  setState({ on: true, returning: true, stop: -1, shown: false });
}
