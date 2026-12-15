// Throttles the sun's shadow-map pass. Re-rendering every shadow caster each frame was the biggest GPU cost on
// med/high (about 16-21 % of the frame), but a still scene does not need it. The shadow map refreshes
//   - every frame while something is moving (fxBusy: piece hops, dice, battles, spells, cinematics) and for a short
//     tail afterwards, and for the first frames after (re)mount, a tier/size change or a tab coming back;
//   - otherwise every STILL_EVERY frames, which keeps ambient sway and idle bobbing alive without a visible lag.
// ?shadowfull in the URL restores the old every-frame behaviour (for A/B measurements).
import { useEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { useStore } from "../store";
import { useQuality } from "./quality";

/** idle refresh period in frames (about 12-15 Hz at 50-60 FPS) */
export const SHADOW_STILL_EVERY = 4;
/** frames of every-frame updates after the last busy frame */
export const SHADOW_TAIL_FRAMES = 40;
/** frames of every-frame updates after mount / tier change / resize / visibility change */
export const SHADOW_WARMUP_FRAMES = 90;

export function ShadowCadence() {
  const gl = useThree((s) => s.gl);
  const size = useThree((s) => s.size);
  const { preset: q, level } = useQuality();
  const frame = useRef(0);
  const warm = useRef(SHADOW_WARMUP_FRAMES);
  const tail = useRef(0);
  const full = useRef(typeof location !== "undefined" && location.search.includes("shadowfull"));

  // anything that rebuilds the light or changes the view forces a few full-rate frames
  useEffect(() => { warm.current = SHADOW_WARMUP_FRAMES; }, [q.shadows, q.shadowMap, level, size.width, size.height]);
  useEffect(() => {
    const on = () => { if (!document.hidden) warm.current = SHADOW_WARMUP_FRAMES; };
    document.addEventListener("visibilitychange", on);
    return () => document.removeEventListener("visibilitychange", on);
  }, []);
  useEffect(() => {
    if (full.current) return;
    gl.shadowMap.autoUpdate = false;
    gl.shadowMap.needsUpdate = true;
    return () => { gl.shadowMap.autoUpdate = true; gl.shadowMap.needsUpdate = true; };
  }, [gl]);

  useFrame(() => {
    if (full.current || !q.shadows) return;
    const f = frame.current++;
    const busy = useStore.getState().fxBusy;
    if (busy) tail.current = SHADOW_TAIL_FRAMES; else if (tail.current > 0) tail.current--;
    if (warm.current > 0) warm.current--;
    if (busy || tail.current > 0 || warm.current > 0 || f % SHADOW_STILL_EVERY === 0) gl.shadowMap.needsUpdate = true;
  });
  return null;
}
