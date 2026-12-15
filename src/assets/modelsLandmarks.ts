// Registry of the user-supplied landmark models (public/models/landmark_*.glb, built by _tools/landmark-proc).
// Each file is one merged mesh with one material and vertex colours baked from the original textures, so it
// costs one draw call per instance. Placement on board tiles lives in src/world/frame.tsx (TILE_LANDMARKS).
// Sources and credits: public/CREDITS.md ("Landmarks (user supplied)").
import type { ModelCfg } from "./models";

export const LANDMARK_ROLES = [
  "landmark_helms_deep",
  "landmark_minas_tirith",
  "landmark_barad_dur",
  "landmark_rivendell",
  "landmark_tree_house",
  "landmark_moria_gates",
  "landmark_erebor_gate",
  "landmark_meduseld",
  "landmark_isengard",
  "landmark_bag_end",
  "landmark_cottage",
  "landmark_eye_of_sauron",
] as const;

export type LandmarkRole = (typeof LANDMARK_ROLES)[number];

export const LANDMARK_URL: Record<LandmarkRole, string> = Object.fromEntries(
  LANDMARK_ROLES.map((r) => [r, `${import.meta.env.BASE_URL}models/${r}.glb`]),
) as Record<LandmarkRole, string>;

/** Default height and facing. The board placement (frame.tsx) may override height and fit. */
export const LANDMARK_CFG: Record<LandmarkRole, ModelCfg> = {
  landmark_helms_deep: { height: 2.2, fit: "span" },
  landmark_minas_tirith: { height: 3.0, fit: "span" },
  landmark_barad_dur: { height: 3.6 },
  landmark_rivendell: { height: 2.0, fit: "span" },
  landmark_tree_house: { height: 3.0 },
  landmark_moria_gates: { height: 2.8 },
  landmark_erebor_gate: { height: 3.2 },
  landmark_meduseld: { height: 2.3, fit: "span" },
  landmark_isengard: { height: 4.0 },
  landmark_bag_end: { height: 1.9, fit: "span" },
  landmark_cottage: { height: 1.3 },
  landmark_eye_of_sauron: { height: 3.4 },
};
