// Camera hooks for presentation effects. The WORLD agent owns the camera; these re-export its API.
// Intensity for shakeCamera is in world units (about 0.2 light tap, 0.6 heavy impact).
// cinematicFocus is gated: the director only allows camera moves for the events that earn them (battle, capture,
// targeted spells, ultimates, ring events, win). Other events still play their visuals, without moving the camera.
import {
  shakeCamera,
  focusOnTile,
  cinematicFocus as focusCore,
  cinematicRelease,
} from "../world/cameraApi";

export { shakeCamera, focusOnTile, cinematicRelease };

let cameraAllowed = true;

/** Director switch: false while an event that does not earn a camera move plays. */
export function setCameraAllowed(on: boolean): void {
  cameraAllowed = on;
}

/** Dolly the camera onto (x, z); no-op while the director has the camera gate closed. */
export function cinematicFocus(x: number, z: number, distance?: number, duration?: number, orbit?: number): void {
  if (!cameraAllowed) return;
  focusCore(x, z, distance, duration, orbit);
}
