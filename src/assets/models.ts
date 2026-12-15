// Registry of the poly.pizza models copied to public/models/<role>.glb.
// Source ids and licences: public/CREDITS.md. Clip regexes come from src/assets/models.report.txt.
// Roles without a regex play no animation (most static meshes have no clips at all).
export const MODEL_ROLES = [
  // heroes
  "hero_hobbit", "hero_elf", "hero_dwarf", "hero_wizard", "hero_orc",
  // units (sword/spear/cav/archer/siege for the Free Peoples; goblin/uruk/troll/warg for Mordor)
  "unit_knight", "unit_knight_plate", "unit_king", "unit_goblin_spear", "unit_goblin",
  "unit_ogre", "unit_horse_white", "unit_horse", "unit_warg", "unit_archer", "unit_siege", "unit_catapult",
  // monsters
  "monster_dragon", "monster_fellbeast", "monster_nazgul", "monster_eagle", "monster_hawk",
  "monster_balrog", "monster_gollum", "monster_mumak",
  // props: towers and walls
  "prop_tower_guard", "prop_tower_wood", "prop_tower_stone", "prop_tower_round", "prop_wall_gate",
  // props: buildings
  "prop_house_inn", "prop_house_tall", "prop_house_sawmill", "prop_house_small",
  "prop_house_stable", "prop_house_cottage", "prop_hut_thatch",
  // props: landmarks
  "prop_volcano", "prop_volcano_big",
  // props: vegetation
  "prop_tree_a", "prop_tree_b", "prop_tree_c", "prop_tree_dead",
  "prop_pine", "prop_oak", "prop_mountain", "prop_rock",
  // props: camp, craft, loot
  "prop_tent", "prop_gate", "prop_forge", "prop_banner", "prop_torch",
  "prop_chest", "prop_coins", "prop_crown", "prop_ring", "prop_throne",
  "prop_windmill", "prop_bridge", "prop_ruins", "prop_fortress", "prop_sword", "prop_shield",
] as const;

export type ModelRole = (typeof MODEL_ROLES)[number];

/** Animation state names a caller can ask for. */
export type ClipKey = "idle" | "walk" | "attack" | "die" | "cast" | "fly";

export type ModelCfg = {
  /** Target world height in units (board tile is about 3 units wide). */
  height: number;
  /** "y" (default): `height` is the vertical extent. "span": `height` is the largest horizontal extent (wings, rows, walls). */
  fit?: "y" | "span";
  /** Extra rotation around Y, radians. */
  yaw?: number;
} & Partial<Record<ClipKey, RegExp>>;

export const MODEL_URL: Record<ModelRole, string> = Object.fromEntries(
  MODEL_ROLES.map((r) => [r, `${import.meta.env.BASE_URL}models/${r}.glb`]),
) as Record<ModelRole, string>;

const IDLE = /(^|\|)Idle$/;
const WALK = /(^|\|)Walk$/;
const DEATH = /(^|\|)Death$/;

export const MODEL_CFG: Partial<Record<ModelRole, ModelCfg>> = {
  // heroes: hobbit/elf/dwarf/orc are static realistic meshes (no clips, procedural gait in Piece.tsx).
  // hero_wizard is still the animated poly.pizza model: the Gandalf mesh keeps its wooden base and was not usable.
  hero_hobbit: { height: 1.9 },
  hero_elf: { height: 1.9 },
  hero_dwarf: { height: 1.7 },
  hero_wizard: { height: 2.1, idle: IDLE, walk: WALK, attack: /(^|\|)Staff_Attack$/, die: DEATH, cast: /(^|\|)Spell1$/ },
  hero_orc: { height: 1.9 },

  // units: static meshes, 3500 tris each. Figures are scaled by FieldArmy / garrison / wfWar.
  unit_knight: { height: 1.1 }, // Gondor sword infantry
  unit_knight_plate: { height: 1.15 }, // Gondor spearman (300 Spartans, plate armour)
  unit_king: { height: 1.3, idle: IDLE, walk: WALK, attack: /(^|\|)Sword_Slash$/, die: DEATH },
  unit_goblin_spear: { height: 1.0 }, // uruk spearman
  unit_goblin: { height: 1.0 }, // orc infantry
  unit_ogre: { height: 1.6 }, // armoured troll (heavy)
  unit_horse_white: { height: 1.3 }, // armoured knight on horse (cavalry)
  unit_horse: { height: 1.3 },
  unit_warg: { height: 1.0 },
  unit_archer: { height: 1.1 }, // elf archer
  unit_siege: { height: 1.1, fit: "span" }, // trebuchet
  unit_catapult: { height: 1.1, fit: "span" }, // troll catapult

  // monsters
  monster_dragon: { height: 5 },
  monster_fellbeast: { height: 3.4, fit: "span" },
  monster_nazgul: { height: 2.6 }, // Witch-king (rider on the fell beast)
  monster_balrog: { height: 4.2, fit: "span" }, // spell Balrog (wings span the width)
  monster_gollum: { height: 0.9 }, // prop, no slot wired yet
  monster_mumak: { height: 3.0, fit: "span" }, // prop, no slot wired yet
  monster_eagle: { height: 2.2, fit: "span" },
  monster_hawk: { height: 1.6, fit: "span", fly: /(^|\|)Fly$/ },

  // towers and walls
  prop_tower_guard: { height: 3.2 },
  prop_tower_wood: { height: 2.6 },
  prop_tower_stone: { height: 3.0 },
  prop_tower_round: { height: 2.6 },
  prop_wall_gate: { height: 3.0, fit: "span" },

  // buildings
  prop_house_inn: { height: 2.2 },
  prop_house_tall: { height: 2.2 },
  prop_house_sawmill: { height: 1.7 },
  prop_house_small: { height: 1.5 },
  prop_house_stable: { height: 1.7 },
  prop_house_cottage: { height: 1.6 },
  prop_hut_thatch: { height: 1.4 },

  // landmarks
  prop_volcano: { height: 6 },
  prop_volcano_big: { height: 7 },

  // vegetation
  prop_tree_a: { height: 2.4 },
  prop_tree_b: { height: 2.2 },
  prop_tree_c: { height: 2.6 },
  prop_tree_dead: { height: 2.4 },
  prop_pine: { height: 2.4 },
  prop_oak: { height: 2.2 },
  prop_mountain: { height: 2.6 },
  prop_rock: { height: 1.2 },

  // camp, craft, loot
  prop_tent: { height: 1.2 },
  prop_gate: { height: 2.2 },
  prop_forge: { height: 2.0 },
  prop_banner: { height: 2.2 },
  prop_torch: { height: 0.9 },
  prop_chest: { height: 0.6 },
  prop_coins: { height: 0.5 },
  prop_crown: { height: 0.5 },
  prop_ring: { height: 0.7, fit: "span" },
  prop_throne: { height: 1.8 },
  prop_windmill: { height: 3.4 },
  prop_bridge: { height: 2.8, fit: "span" },
  prop_ruins: { height: 2.4 },
  prop_fortress: { height: 2.8 },
  prop_sword: { height: 1.0 },
  prop_shield: { height: 0.9 },
};
