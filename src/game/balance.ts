// All tunable numbers of the war system in one place (see DESIGN-MECHANICS.md, DESIGN-REDESIGN.md and DESIGN-MECHANICS-3.md).
// REDESIGN round: hero level / XP / PP are gone. Names kept for UI compatibility are INERT (see comments).

export const SCOUT_COST = 30; // gold to reveal a defender's stance (Elves scout for free, see scoutsForFree)
/** INERT (redesign): hero level is fixed at 1, so no hero level scouts for free any more. Kept for compatibility. */
export const SCOUT_AUTO_LEVEL = Number.POSITIVE_INFINITY;

// garrison / army capacity
export const GARRISON_BASE = 6;
export const GARRISON_PER_FORT = 4;
/** Field army capacity (fixed, redesign: no hero levels) */
export const ARMY_CAP = 16;

// hero (INERT in the redesign: the level is always 1 and XP is never gained)
export const HERO_MAX_LEVEL = 1;
export const XP_THRESHOLDS = [0];
export const HERO_MULT_PER_LEVEL = 0;

// ultimates (available from the start, then a cooldown)
export const ULTIMATE_MIN_LEVEL = 1; // INERT
export const ULTIMATE_COOLDOWN_ROUNDS = 5;

// battle
export const BATTLE_ROUNDS = 3;
export const FORT_DEFENSE_PER_LEVEL = 0.15;
export const LUCK_BASE = 0.6;
export const LUCK_PER_PIP = 0.07; // applied to the 2d6 sum (2..12)
export const RETREAT_SURVIVOR_FRACTION = 0.5;
/** Power ratio shown as "thế thượng phong" by the UI preview (not used by the AI decision) */
export const AI_INVADE_RATIO = 1.25;
/** AI invades only when its simulated win rate reaches this (0.5 for a Ring bearer) */
export const AI_INVADE_WIN = 0.6;
export const AI_INVADE_WIN_BOLD = 0.5;
/** Local battle simulations per tactic/stance pair when the AI estimates its win rate */
export const AI_WIN_SAMPLES = 24;
/** Per round a side may lose at most this share of its current units (min 1 if it has any) */
export const WAR_MAX_LOSS_SHARE = 0.8;
/** Garrison levy: every owned, unmortgaged street gains this many cheapest local units per round (up to capacity) */
export const GARRISON_LEVY_PER_ROUND = 3;
/** The AI recruits at most this many field-army units per visit to its own tile */
export const ARMY_VISIT_RECRUIT_CAP = 3;
/** Rounds before the same tile can be warded again */
export const WARD_COOLDOWN_ROUNDS = 6;
/** AI: at most one ward per this many of its own turns (wizards: WARD_AI_EVERY_WIZARD) */
export const WARD_AI_EVERY_TURNS = 6;
export const WARD_AI_EVERY_WIZARD = 4;
/** AI: ward only when a rival field army this big is threatening (ward is a rare reaction, not a routine) */
export const WARD_AI_MIN_RIVAL_ARMY = 10;

/** Protection (bảo hộ) after a buy, auction or capture: 1d6 -> ceil(roll/2) rounds, capped here (see war.ts protectionRoundsFor) */
export const PROTECT_MAX_ROUNDS = 3;

// ---------------------------------------------------------------- SPELLS (gold; see DESIGN-MECHANICS-3.md)
/** Base gold cost per spell. Tier 1 minor 60-120, tier 2 medium 150-300, tier 3 major 350-600. */
export const SPELL_COST = {
  // tier 1 (minor)
  ward: 90,
  empower: 110,
  hex: 100,
  fog: 110,
  // tier 2 (medium)
  shield: 170,
  invisible: 180,
  heal: 200,
  eagles: 200,
  charm: 200,
  sleep: 210,
  teleport: 220,
  lightning: 240,
  earthquake: 240,
  dragonfire: 260,
  // tier 3 (major)
  balrog: 380,
  eye: 400,
  timeStop: 500,
  meteor: 580,
} as const;
/** Cooldown per spell per player, in rounds (decremented at each round change) */
export const SPELL_COOLDOWN = {
  ward: 2,
  empower: 2,
  hex: 2,
  fog: 2,
  shield: 3,
  invisible: 3,
  heal: 3,
  eagles: 3,
  charm: 3,
  sleep: 3,
  teleport: 3,
  lightning: 3,
  earthquake: 3,
  dragonfire: 3,
  balrog: 4,
  eye: 4,
  timeStop: 6,
  meteor: 6,
} as const;
/** Cost scaling by target value (multiplier 1 .. 1 + SPELL_TARGET_SCALE_MAX) */
export const SPELL_TARGET_SCALE_MAX = 0.5;
/** Rival field army that adds the full SPELL_TARGET_SCALE_MAX (linear below) */
export const SPELL_TARGET_ARMY_FULL = 40;
/** Tile price that adds the full SPELL_TARGET_SCALE_MAX (linear below) */
export const SPELL_TARGET_PRICE_FULL = 800;
/** Wizard passive: every spell costs this share less gold */
export const WIZARD_SPELL_DISCOUNT = 0.25;
/** Cheapest a spell can get (share of its base cost, after every discount) */
export const SPELL_MIN_COST_SHARE = 0.5;
/** World event moonlight: gold taken off every spell */
export const WORLD_MOON_SPELL_DISCOUNT = 30;

export const BALROG_ARMY_LOSS = 0.35;
export const DRAGONFIRE_GARRISON_LOSS = 0.4;
export const WARD_ROUNDS = 2;
export const EARTHQUAKE_FORT_LOSS = 1; // earthquake: fortress levels removed
export const EYE_SKIP_TURNS = 1; // eye: turns skipped by the target
export const EMPOWER_ROUNDS = 2; // cường hóa: courage duration (owner turn starts)
export const INVISIBLE_ROUNDS = 2; // tàng hình
export const SHIELD_ROUNDS = 2; // lá chắn ma pháp
export const SHIELD_LOSS_MULT = 0.7; // lá chắn: losses taken in battle x0.7 (-30%)
export const FOG_SPELL_ROUNDS = 2; // màn sương (self fog)
export const SLEEP_ROUNDS = 1; // ngủ say: rounds (round changes) the garrison cannot defend
export const LIGHTNING_ARMY_LOSS = 0.2; // điện giật: field army share killed (also dispels blessings)
export const HEX_ROUNDS = 3; // lời nguyền: cursedGold duration (owner turn starts)
export const CHARM_UNITS = 2; // mê hoặc: units switched from a garrison to the caster's army
export const TELEPORT_STEPS = 4; // cổng dịch chuyển: rival hero pushed back this many tiles
export const TIME_STOP_EXTRA_TURNS = 1; // thời gian ngưng đọng: extra turns granted to the caster
export const METEOR_GARRISON_LOSS = 0.6; // mưa sao băng: garrison share killed
export const METEOR_FORT_LOSS = 1; // mưa sao băng: fortress levels removed

// nazgul / ring
export const ORODRUIN_TILE = 34;
export const RING_QUEST_ROUNDS = 3;
/** The Nazgûl exists only while someone holds the Ring; it spawns this many tiles behind the bearer (nazgul.ts syncNazgul) */
export const NAZGUL_SPAWN_BEHIND = 10;
export const NAZGUL_CASH_LOSS = 0.15;
export const NAZGUL_ARMY_LOSS = 0.4;
export const NAZGUL_DROP_CHANCE = 0.1;

// ==================================================================== WAR-CORE additions (units.ts / combat.ts / war.ts)
/** Defender "home ground" multiplier on the garrison (always applies) */
export const WAR_HOME_GROUND = 1.0;
/** Fraction of a fortress bonus that siege units ignore */
export const WAR_SIEGE_FORT_IGNORE = 0.5;
/** Per round a side loses WAR_LOSS_RATE x (opponent power share) x its own raw power */
export const WAR_LOSS_RATE = 1.0;
/** Expected luck of one 2d6 roll (used by estimateBattle): LUCK_BASE + LUCK_PER_PIP x 7 */
export const WAR_EXPECTED_LUCK = LUCK_BASE + LUCK_PER_PIP * 7;
// ==================================================================== end WAR-CORE additions

// ---------------------------------------------------------------- HERO ULTIMATES
export const HOBBIT_STEAL_CAP = 150; // Hobbit ultimate: max gold stolen
export const HOBBIT_STEAL_FRACTION = 0.2; // Hobbit ultimate: share of the target's cash
export const ELF_KILL_FRACTION = 0.25; // Elf ultimate: share of the target's field army killed
export const DWARF_SUMMON_COUNT = 6; // Dwarf ultimate: free units summoned into own army
export const DWARF_SUMMON_UNIT = "dwarf_axe";
export const ORC_SUMMON_COUNT = 8; // Orc ultimate: free units summoned into own army
export const ORC_SUMMON_UNIT = "orc_warrior";
/** Wizard ultimate (Nhịp Tuyệt Đối): the caster may cast ONE extra spell this turn, for free (cost 0, ignores the one-per-turn limit) */
export const WIZARD_ULTIMATE_FREE_CASTS = 1;
export const NAZGUL_QUEST_MULT = 2; // Nazgul speed multiplier while a ring quest runs

// ---------------------------------------------------------------- TAX (scales with the payer's buildings)
/**
 * Tax = base + TAX_PER_HOUSE x houses owned (every street's house level; a fortress/castle counts as 5 levels).
 * The extra part is capped at TAX_EXTRA_CAP. Applies to tax tiles and to tax cards (see tax.ts taxDue).
 */
export const TAX_PER_HOUSE = 4;
export const TAX_EXTRA_CAP = 160;
/** Number of tax tiles on the board (used by the AI to estimate the tax a house costs per lap) */
export const TAX_TILE_COUNT = 2;

// ---------------------------------------------------------------- BUFFS / WORLD EVENTS / RACE PASSIVES (buffs.ts / worldEvents.ts / director.ts)
/** Max stacks of one buff kind (same kind added again stacks up to this) */
export const BUFF_MAX_STACKS = 2;
/** courage: army power +25% per stack */
export const BUFF_COURAGE_MULT = 0.25;
/** shadow: army power -25% and no spells */
export const BUFF_SHADOW_MULT = 0.25;
/** feast: pass-Go income multiplier */
export const BUFF_FEAST_MULT = 1.5;
/** plague: gold paid to the bank at the start of each owner turn, per stack */
export const BUFF_PLAGUE_PER_TURN = 20;
/** haste: extra steps added to each dice move */
export const BUFF_HASTE_STEPS = 1;
/** cursedGold: rent received by the owner is multiplied by this */
export const BUFF_CURSED_RENT_MULT = 0.5;
/** Default duration (owner turn starts) for buffs granted by chance/community cards */
export const CARD_BUFF_ROUNDS = 3;

/** World events last this many rounds */
export const WORLD_EVENT_ROUNDS = 3;
/** Quick-play-only world event: extra gold added to every pass-Go salary. */
export const WORLD_FESTIVAL_GO_BONUS = 100;
/** Quick-play-only world event: event-specific durations; old events use WORLD_EVENT_ROUNDS. */
export const WORLD_EVENT_ROUNDS_BY_ID = {
  festival: WORLD_EVENT_ROUNDS,
  shield: WORLD_EVENT_ROUNDS,
  eruption: 1,
} as const;
/** winter: movement dice step delta and rent multiplier */
export const WORLD_WINTER_STEP_DELTA = -1;
export const WORLD_WINTER_RENT_MULT = 0.8;
/** harvest: rent multiplier */
export const WORLD_HARVEST_RENT_MULT = 1.25;
/** war: recruit cost multiplier */
export const WORLD_WAR_RECRUIT_MULT = 0.7;
/** war world event: extra share of units each side may lose per round (battles are bloodier) */
export const WORLD_WAR_LOSS_CAP_BONUS = 0.1;

/** Game Master (director.ts) */
export const DIRECTOR_LEADER_SHARE = 0.45; // leader owns more than this share of total net worth
export const DIRECTOR_LEADER_BUFF_ROUNDS = 2; // shadow duration granted to the leader
export const DIRECTOR_LEADER_COOLDOWN = 4; // rounds between leader triggers
export const DIRECTOR_POOR_SHARE = 0.35; // poorest player below this share of the average net worth gets aid
export const DIRECTOR_AID_GOLD = 100;
export const DIRECTOR_AID_COURAGE_ROUNDS = 2;
export const DIRECTOR_AID_COOLDOWN = 4; // rounds between aid triggers
export const DIRECTOR_QUIET_ROUNDS = 8; // no director event for this long -> random world event
export const DIRECTOR_NARRATE_CHANCE = 0.4; // chance per round of a narrator line
/** Ring tax of the Game Master's leader tithe: share of cash paid to the bank */
export const DIRECTOR_TITHE_SHARE = 0.1;
/** Director: the Ring bearer (no quest running) is hurried toward Orodruin with haste for this many turns */
export const DIRECTOR_RING_HASTE_ROUNDS = 2;

/** Race passives (RACE_PASSIVE in buffs.ts). Race ids: 0 Hobbit, 1 Elf, 2 Dwarf, 3 Wizard, 4 Orc */
export const HOBBIT_CORRUPTION_MULT = 0.5; // Hobbit: Ring corruption halved
export const HOBBIT_START_JAIL_CARDS = 1; // Hobbit: one free jail escape at the start
export const DWARF_BUILD_MULT = 0.8; // Dwarf: building cost x0.8
export const ORC_MILITIA_PER_ROUND = 1; // Orc: +1 free orc warrior per round (if the army has room)
