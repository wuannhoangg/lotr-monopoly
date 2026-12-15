// Camera: intro fly-in to the framed pose, then either the FIXED view (angled view that frames the rectangular board
// between the HUD and the action bar; lens shift centres it; pinch / drag zoom and pan, no rotation; see
// world/cameraMode.ts) or the FREE OrbitControls camera. Cinematics (battles, rent, wins) blend the camera toward the
// action and back to the current mode's pose. Shake and focus hooks come from src/world/cameraApi.ts.
import { useEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import * as THREE from "three";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import { useStore } from "../store";
import { tileCenter } from "./positions";
import { getActiveFocus, getShakeEnvelope, getCinematic, cinematicFocus, getTourPose, takeTourHandoff, publishRigPose } from "../world/cameraApi";
import { FIXED_PAN_LIMIT, FIXED_TARGET, fixedFit, getCameraMode, type FixedFit } from "../world/cameraMode";

const INTRO_DURATION = 3.4; // seconds
const FOLLOW_LERP = 0.03;
// cinematic: camera elevation above the board (radians); about 24 degrees gives a low, dramatic angle
const CIN_ELEVATION = 0.42;
const CIN_BLEND_RATE = 3.2; // exponential blend speed in and out (1/s)
const ORBIT_MIN_DISTANCE = 22;
const CIN_MIN_DISTANCE = 4;

// DEV only: window.__mmCine(x, z, distance, seconds) dollies the camera onto a point (close-ups for checks)
if (import.meta.env.DEV) (globalThis as unknown as { __mmCine: unknown }).__mmCine = cinematicFocus;

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

export function CameraRig() {
  const controlsRef = useRef<OrbitControlsImpl>(null);
  // fixed mode: the pose is rebuilt from the fit distance times a zoom ratio that only a user gesture may change
  const fixedZoom = useRef(1);
  const gesture = useRef(false);
  useEffect(() => {
    const d = controlsRef.current as unknown as {
      addEventListener(t: string, f: () => void): void;
      removeEventListener(t: string, f: () => void): void;
    } | null;
    if (!d) return;
    const on = () => {
      gesture.current = true;
    };
    const off = () => {
      gesture.current = false;
    };
    d.addEventListener("start", on);
    d.addEventListener("end", off);
    return () => {
      d.removeEventListener("start", on);
      d.removeEventListener("end", off);
    };
  }, []);
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const target = useRef(FIXED_TARGET.clone());
  const followCur = useRef(FIXED_TARGET.clone());
  const shakeOffset = useRef(new THREE.Vector3());
  const shakeWant = useRef(new THREE.Vector3());
  const introStart = useRef<number | null>(null);
  const introDone = useRef(false);
  // framed fit for the current viewport (recomputed only when the size or fov change)
  const fit = useRef<FixedFit | null>(null);
  const home = useRef(new THREE.Vector3(0, 30, 40));
  const homeKey = useRef("");
  const appliedMode = useRef<"fixed" | "free" | null>(null);
  const viewKey = useRef("");
  // cinematic state: w = blend weight (0 = mode pose, 1 = cinematic shot)
  const cinW = useRef(0);
  const cinAngle = useRef(0);
  const cinTgt = useRef(new THREE.Vector3());
  const cinGoal = useRef(new THREE.Vector3());
  const cinDist = useRef(16);
  const orbitOffset = useRef(new THREE.Vector3(0, 30, 40)); // camera-minus-target vector of the mode pose
  const orbitPos = useRef(new THREE.Vector3());
  const camPos = useRef(new THREE.Vector3());
  const tgtBlend = useRef(new THREE.Vector3());

  useFrame(({ clock }, dt) => {
    const c = controlsRef.current;
    if (!c) return;
    const t = clock.elapsedTime;
    const cam = camera as THREE.PerspectiveCamera;

    // the framed fit for this viewport (fixed mode and the intro end here; free mode starts from it)
    const key = `${size.width}|${size.height}|${cam.fov}`;
    if (key !== homeKey.current) {
      homeKey.current = key;
      fit.current = fixedFit(size.width, size.height, cam.fov);
      if (import.meta.env.DEV) (globalThis as unknown as { __mmFit: unknown }).__mmFit = { w: size.width, h: size.height, fov: cam.fov, dist: fit.current.dist, sx: fit.current.shiftX, sy: fit.current.shiftY, portrait: fit.current.portrait };
      home.current.copy(fit.current.offset);
      fixedZoom.current = 1;
      if (appliedMode.current === "fixed") orbitOffset.current.copy(home.current);
    }
    const f = fit.current;
    if (!f) return;
    const fixed = getCameraMode() === "fixed";

    // Intro fly-in: glide from a high wide shot to the framed pose, then hand control to the mode.
    if (!introDone.current) {
      if (introStart.current === null) introStart.current = t;
      const k = Math.min(1, (t - introStart.current) / INTRO_DURATION);
      const from = home.current.clone().multiplyScalar(1.5);
      camera.position.lerpVectors(from.add(FIXED_TARGET), home.current.clone().add(FIXED_TARGET), easeOutCubic(k));
      c.target.copy(FIXED_TARGET);
      camera.lookAt(FIXED_TARGET);
      if (k >= 1) introDone.current = true;
      return;
    }

    // the pose rendered last frame: the yard tour returns to it when it ends (see world/yardTour.ts)
    publishRigPose(camera.position, c.target);

    // mode switch: reset the pan target and the offset, set the controls for the mode, the lens shift for fixed
    if (appliedMode.current !== (fixed ? "fixed" : "free")) {
      appliedMode.current = fixed ? "fixed" : "free";
      target.current.copy(FIXED_TARGET);
      followCur.current.copy(FIXED_TARGET);
      c.target.copy(FIXED_TARGET);
      if (fixed) {
        fixedZoom.current = 1;
        orbitOffset.current.copy(home.current);
      }
      c.enableRotate = !fixed;
      c.mouseButtons = fixed
        ? { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN }
        : { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
      c.touches = fixed
        ? { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_PAN }
        : { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
    }
    const vk = `${fixed ? "f" : "x"}|${key}`;
    if (vk !== viewKey.current) {
      viewKey.current = vk;
      if (fixed) cam.setViewOffset(size.width, size.height, f.shiftX, f.shiftY, size.width, size.height);
      else cam.clearViewOffset();
      cam.updateProjectionMatrix();
    }
    const step = Math.min(dt, 1 / 30);

    // 1. undo last frame's shake translation so it never accumulates
    c.target.sub(shakeOffset.current);
    camera.position.sub(shakeOffset.current);

    // The mode pose is sampled while no cinematic is active, so it survives a cinematic intact and carries the
    // user's zoom (fixed) or orbit (free).
    const cin = getCinematic();
    const tp = getTourPose();
    // the tour's exact end pose, once (the mode pose is then sampled from it, see world/yardTour.ts)
    const ho = takeTourHandoff();
    if (ho) camera.position.set(ho.px, ho.py, ho.pz);
    if (!cin && cinW.current === 0 && !tp) {
      if (fixed && !gesture.current) {
        orbitOffset.current.copy(f.offset).multiplyScalar(fixedZoom.current);
      } else {
        orbitOffset.current.copy(camera.position).sub(c.target);
        if (fixed) fixedZoom.current = orbitOffset.current.length() / f.dist;
      }
    }

    // 2. follow: free mode follows the current player (or a focused tile) with a soft lerp; fixed mode follows the
    // controls' pan target directly, clamped to the board neighbourhood
    if (fixed) {
      if (c.target.x - FIXED_TARGET.x !== 0 || c.target.z - FIXED_TARGET.z !== 0) {
        const dx = c.target.x - FIXED_TARGET.x;
        const dz = c.target.z - FIXED_TARGET.z;
        const len = Math.hypot(dx, dz);
        if (len > FIXED_PAN_LIMIT) {
          const k = FIXED_PAN_LIMIT / len;
          c.target.x = FIXED_TARGET.x + dx * k;
          c.target.z = FIXED_TARGET.z + dz * k;
        }
      }
      followCur.current.copy(c.target);
    } else {
      const g = useStore.getState().game;
      let gx = 0;
      let gz = 0;
      if (g) {
        const p = g.players[g.current];
        if (p && !p.bankrupt) {
          const a = tileCenter(p.position);
          gx = a.x * 0.3;
          gz = a.z * 0.3;
        }
      }
      const focus = getActiveFocus();
      if (focus) {
        gx += (focus.x - gx) * focus.blend;
        gz += (focus.z - gz) * focus.blend;
      }
      target.current.set(gx, FIXED_TARGET.y, gz);
      // frozen during the yard tour, so the follow point the tour returns to is the one the viewer had
      if (!tp) followCur.current.lerp(target.current, FOLLOW_LERP);
    }

    // 3. cinematic dolly: blend between the mode pose and the cinematic shot
    const goal = cin ? 1 : 0;
    cinW.current += (goal - cinW.current) * (1 - Math.exp(-step * CIN_BLEND_RATE));
    if (cinW.current < 0.002 && goal === 0) cinW.current = 0;
    if (cin) {
      // glide between cinematic targets and distances (jump only when starting from the mode pose)
      const kk = cinW.current < 0.05 ? 1 : 1 - Math.exp(-step * 2.4);
      cinGoal.current.set(cin.x, 0.9, cin.z);
      cinTgt.current.lerp(cinGoal.current, kk);
      cinDist.current += (cin.dist - cinDist.current) * kk;
      cinAngle.current += cin.orbit * step;
    } else if (cinW.current === 0) {
      cinAngle.current = 0;
    }
    const w = cinW.current;
    if (w > 0) {
      // while a cinematic runs (or blends out), the user's controls input is ignored
      c.enabled = false;
      c.minDistance = CIN_MIN_DISTANCE;
      const az = Math.atan2(orbitOffset.current.x, orbitOffset.current.z) + cinAngle.current;
      const cosEl = Math.cos(CIN_ELEVATION);
      const d = cinDist.current;
      camPos.current.set(
        cinTgt.current.x + Math.sin(az) * cosEl * d,
        cinTgt.current.y + Math.sin(CIN_ELEVATION) * d,
        cinTgt.current.z + Math.cos(az) * cosEl * d,
      );
      orbitPos.current.copy(followCur.current).add(orbitOffset.current);
      camera.position.lerpVectors(orbitPos.current, camPos.current, w);
      tgtBlend.current.lerpVectors(followCur.current, cinTgt.current, w);
      c.target.copy(tgtBlend.current);
    } else {
      // fixed: pinch / drag zoom and pan within limits; free: OrbitControls take over
      c.enabled = true;
      c.minDistance = fixed ? f.dist * 0.45 : ORBIT_MIN_DISTANCE;
      c.maxDistance = fixed ? f.dist * 1.1 : 120;
      c.target.copy(followCur.current);
      // keep the mode's offset (controls.update below re-derives the pose from it)
      camera.position.copy(followCur.current).add(orbitOffset.current);
    }

    // 3b. yard tour: its shot replaces the pose while it runs. The controls are not updated and their target is kept,
    // so the mode pose is intact when the tour hands the camera back.
    if (tp) {
      c.enabled = false;
      shakeOffset.current.set(0, 0, 0);
      camera.position.set(tp.px, tp.py, tp.pz);
      camera.lookAt(tp.lx, tp.ly, tp.lz);
      return;
    }

    // 4. shake: pure translation of camera + target so the orbit angle is preserved
    const env = getShakeEnvelope();
    const sw = shakeWant.current.set(0, 0, 0);
    if (env) {
      const s = env.amp;
      sw.set(Math.sin(env.t * 53.1) * s, Math.sin(env.t * 41.7 + 1.3) * s * 0.5, Math.cos(env.t * 47.9) * s);
    }
    c.target.add(sw);
    camera.position.add(sw);
    shakeOffset.current.copy(sw);

    c.update();
  });

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enableDamping
      dampingFactor={0.08}
      minPolarAngle={0.15}
      maxPolarAngle={Math.PI / 2.15} // never below the board plane
      minDistance={ORBIT_MIN_DISTANCE}
      maxDistance={120}
    />
  );
}
