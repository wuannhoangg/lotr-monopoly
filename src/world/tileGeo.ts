// Shared board constants for the rectangle. The 40 tiles are flat 2D cards, all drawn from one canvas atlas
// (tileCards.ts) and batched into one mesh in Board.tsx. A card lies on the slab; its quad is GLOW wider on every
// side so the owner glow can spill into the gap between neighbours.
import { HX, HZ, RING_HX, RING_HZ } from "../components/positions";

export const GLOW = 0.14; // world margin around each card (owner glow, not part of the printed card)
export const SLAB_TOP = 0.2; // top surface of the oak slab
export const CARD_Y = 0.24; // cards sit just above the slab
/** Stone pads at the four corners: centre offset from the corner cell centre, and radius. */
export const PAD_R = 1.3;
export const PAD_X = HX + 2.25 + 0.9; // corner pad centre (x), just outside the corner cell
export const PAD_Z = HZ + 1.25 + 0.9;
/** The box the fixed camera must contain: ring, corner landmarks and their pads (y 0 .. FRAME_TOP). */
export const FRAME_HX = PAD_X + PAD_R;
export const FRAME_HZ = PAD_Z + PAD_R;
/** Half size of the oak slab / plinth (the houses on the outer lot sit inside it). */
export const SLAB_HX = FRAME_HX + 0.35;
export const SLAB_HZ = FRAME_HZ + 0.35;
export const RING_EDGE_X = RING_HX;
export const RING_EDGE_Z = RING_HZ;

/** Fade factor for hover / focus labels, set once per frame by Board.tsx during battle cinematics. */
export const labelFade = { value: 1 };
