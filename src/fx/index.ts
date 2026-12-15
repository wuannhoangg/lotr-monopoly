// Public surface of the presentation FX layer.
// Mount <FxLayer/> inside the R3F Canvas (Scene.tsx, owned by the WORLD agent).
export { FxLayer } from "./layer";
export { FxDirector } from "./director";
export { fxBus, ATTACK_IMPACT } from "./bus";
export type { PieceCmd } from "./bus";
export { fx, coinsFly, later } from "./particles";
export { glowAt, ringWave, beamColumn, floatText } from "./glow";
export { sfx, setAmbient, initSound } from "./sound";
export { shakeCamera, focusOnTile, cinematicFocus, cinematicRelease } from "./camera";
export { skipCinematic } from "./wfDom";
export { getFxSpeed, setFxSpeed, speedFor, hopSeconds, moveDur, speedMultiplier, useFxSpeed, SPEED_OPTIONS } from "./speed";
export type { FxSpeedLevel, FxSpeedSetting } from "./speed";
export { setMasterVolume } from "./sound";
export { cinematicLevel } from "./cinematic";
