// Pure type definitions. Must not import three/react.

import type { GameRules } from "./rules";

export type ColorGroup =
  | "brown"
  | "lightblue"
  | "pink"
  | "orange"
  | "red"
  | "yellow"
  | "green"
  | "darkblue";

export type TileKind =
  | "go"
  | "street"
  | "railroad"
  | "utility"
  | "tax"
  | "chance"
  | "community"
  | "jail"
  | "parking"
  | "gotojail";

export interface Tile {
  index: number;
  kind: TileKind;
  name: string;
  group?: ColorGroup;
  price?: number;
  /** Street rent table: [empty, 1 house, 2 houses, 3 houses, 4 houses, hotel] */
  rents?: number[];
  houseCost?: number;
  taxAmount?: number;
}

// ------------------------------------------------------------------ WAR SYSTEM (see DESIGN-MECHANICS.md)

/** Unit class — rock/paper/scissors-like counters live in src/game/units.ts */
export type UnitClass = "inf" | "spear" | "archer" | "cav" | "siege";
/** A stack of identical units. `unit` is an id from UNITS in src/game/units.ts */
export interface Squad {
  unit: string;
  count: number;
}
/** Defender stance of a fortified tile (chosen by the owner, hidden from attackers unless scouted) */
export type Stance = "shieldwall" | "counter" | "skirmish";
/** Attacker tactic (chosen when invading) */
export type Tactic = "charge" | "flank" | "barrage";

/** Spell ids (gold cost, see spells.ts SPELL_META). Original six: eagles, earthquake, eye, balrog, ward, dragonfire. */
export type SpellId =
  | "eagles"
  | "earthquake"
  | "eye"
  | "balrog"
  | "ward"
  | "dragonfire"
  | "empower"
  | "lightning"
  | "invisible"
  | "heal"
  | "hex"
  | "sleep"
  | "teleport"
  | "timeStop"
  | "meteor"
  | "charm"
  | "fog"
  | "shield";

// ------------------------------------------------------------------ BUFFS / WORLD EVENTS (see DESIGN-MECHANICS-2.md WP-A)

/** Timed status effect kinds (rules and Vietnamese labels live in src/game/buffs.ts BUFF_META) */
export type BuffKind = "courage" | "shadow" | "fog" | "feast" | "plague" | "sanctuary" | "haste" | "cursedGold" | "invisible" | "shield";
/** A timed effect on a player. `id` equals `kind` (one buff per kind per player; same kinds merge). */
export interface Buff {
  id: string;
  kind: BuffKind;
  tag: "blessing" | "curse";
  /** Owner's turn starts left (ticks down at the start of each of the owner's turns) */
  rounds: number;
  /** 1..BUFF_MAX_STACKS, incremented when the same kind is added again */
  stacks: number;
  /** Who/what granted it (card deck name, director, ...) */
  source: string;
}

/** Global rule modifiers, see src/game/worldEvents.ts */
export type WorldEventId =
  | "winter"
  | "harvest"
  | "war"
  | "darkness"
  | "moonlight"
  | "festival"
  | "shield"
  | "eruption";

export interface HeroState {
  level: number; // 1-5
  xp: number;
}

/** One simulated round of a battle (a battle has up to 3). Used by the cinematic. */
export interface BattleRound {
  roll: [number, number]; // two d6 (attacker, defender)
  attPower: number;
  defPower: number;
  attLosses: Squad[]; // units lost this round
  defLosses: Squad[];
}
export interface BattleResult {
  tile: number;
  attacker: number; // player id
  defender: number; // player id
  tactic: Tactic;
  stance: Stance;
  rounds: BattleRound[];
  winner: "attacker" | "defender";
  attSurvivors: Squad[];
  defSurvivors: Squad[];
  captured: boolean;
}

export interface TileState {
  owner: number | null; // player id
  houses: number; // 0-4 houses, 5 = hotel  (== fortress level 0-5; also drives rent)
  mortgaged: boolean;
  /** Units garrisoned on this tile (only meaningful when owned) */
  garrison: Squad[];
  /** Defensive formation of the garrison */
  stance: Stance;
  /** Remaining FULL ROUNDS during which the tile cannot be invaded (rent must be paid). 0 = vulnerable. */
  protectedRounds: number;
  /** Rounds until the tile may be warded again (Kết Giới). 0 = ready. */
  wardCooldown: number;
  /** Ngủ Say: round changes left during which the garrison cannot defend (defence power 0). Optional, undefined = awake. */
  asleepRounds?: number;
}

export interface Player {
  id: number;
  name: string;
  color: string;
  isAI: boolean;
  cash: number;
  position: number; // 0-39
  inJail: boolean;
  jailTurns: number;
  jailCards: number; // number of get-out-of-jail cards
  bankrupt: boolean;
  /** Race of the hero: 0 Hobbit, 1 Elf, 2 Dwarf, 3 Wizard, 4 Orc (same ids as the piece models) */
  race: number;
  /** Hero (the player's piece) */
  hero: HeroState;
  /** INERT since the redesign: Palantír power is gone, always 0. */
  pp: number;
  /** Mobile field army carried by the hero; used to invade */
  army: Squad[];
  /** True once a spell was cast this turn (max 1 per turn, except the wizard's free cast) */
  castThisTurn: boolean;
  /** Hero ultimate available (available from the start; after use it recharges for ULTIMATE_COOLDOWN_ROUNDS rounds) */
  ultimateReady: boolean;
  /** Rounds left until the ultimate is ready again (0 when ready). Optional: missing = 0. */
  ultimateCooldown?: number;
  /** Per-spell cooldown in rounds (missing / 0 = ready). Optional: missing = none. */
  spellCooldown?: Partial<Record<SpellId, number>>;
  /** Free extra casts left this turn (wizard ultimate). Optional: missing = 0. */
  freeCastsLeft?: number;
  /** Extra turns to play right away (Thời Gian Ngưng Đọng). Optional: missing = 0. */
  extraTurns?: number;
  /** Units lost by this player's side in its latest battle, restored by Chữa Lành. Optional: missing = none. */
  woundedUnits?: Squad[];
  /** Turns to skip (Eye of Sauron) */
  skipTurns: number;
  /** AI personality (AI seats only; undefined = round-robin by seat) */
  personality?: PersonalityId;
  /** AI difficulty (AI seats only; undefined = 1 Vừa) */
  difficulty?: AiDifficulty;
  /** Active timed effects (buffs / curses), see src/game/buffs.ts */
  buffs: Buff[];
}

export type Phase = "setup" | "roll" | "action" | "gameover";

export type Pending =
  | { type: "buy"; tile: number }
  | {
      type: "auction";
      tile: number;
      bid: number;
      bidder: number | null;
      passed: number[]; // player ids
      turn: number; // player id whose bid turn it is
    }
  | {
      type: "debt";
      amount: number;
      creditor: number | null; // null = bank
      /** Optional portion of `amount` paid to the creditor; the rest goes to the bank (cursed-gold rent). Default = amount. */
      creditorShare?: number;
      /** Optional: the debt is the jail fine; the payer leaves jail when it is settled (used at roll phase). */
      freesFromJail?: boolean;
      /** Optional: forced move (steps) after the third failed jail roll, executed once the fine debt is settled. */
      jailMoveSteps?: number;
    }
  /**
   * The current player stands on an opponent's UNPROTECTED tile: must choose payRent or invade.
   * `scouted` = the defender stance if it was revealed (by action `scout`, hero level>=3 or a spell), else null.
   */
  | { type: "siege"; tile: number; owner: number; scouted: Stance | null }
  /** Hero duel for the Ring: current player stands on the tile of the Ring bearer */
  | { type: "ringDuel"; bearer: number };

export interface TradeOffer {
  from: number;
  to: number;
  cashFrom: number; // cash paid by the `from` side
  cashTo: number; // cash paid by the `to` side
  tilesFrom: number[]; // tiles given by the `from` side
  tilesTo: number[]; // tiles given by the `to` side
}

export interface CardInfo {
  deck: "chance" | "community";
  text: string;
}

/**
 * Sự kiện có cấu trúc do engine phát ra sau MỖI applyAction (state.events bị thay mới mỗi action).
 * Lớp trình diễn (3D FX / âm thanh / animation) đọc `events` + `eventSeq`, KHÔNG parse text log.
 * eventSeq tăng đơn điệu mỗi khi có >=1 event mới; UI dùng nó để biết "có event mới chưa xử lý".
 */
export type GameEvent =
  | { type: "move"; player: number; from: number; to: number; dice: [number, number] | null }
  | { type: "passGo"; player: number; amount: number }
  | { type: "buy"; player: number; tile: number; price: number }
  | { type: "build"; player: number; tile: number; level: number } // level 1-4 nhà, 5 = khách sạn/thành trì
  | { type: "sellBuilding"; player: number; tile: number; level: number }
  | { type: "rent"; from: number; to: number; tile: number; amount: number }
  | { type: "tax"; player: number; amount: number; base?: number; houses?: number; perHouse?: number; extra?: number } // tax breakdown, see tax.ts
  | { type: "card"; player: number; deck: "chance" | "community"; text: string }
  | { type: "jail"; player: number }
  | { type: "freed"; player: number }
  | { type: "ring"; holder: number | null; reason: "found" | "stolen" | "lost" | "corruption" }
  | { type: "bankrupt"; player: number; creditor: number | null }
  | { type: "win"; player: number; reason?: "bankrupt" | "side" | "groups" | "stations" | "timeUp" | "ring" | "team" }
  // ---- war system
  | { type: "protect"; tile: number; player: number; roll: number; rounds: number } // d6 roll -> 1-3 rounds
  | { type: "recruit"; player: number; tile: number; unit: string; count: number; to: "army" | "garrison" }
  | { type: "stance"; player: number; tile: number; stance: Stance }
  | { type: "scout"; player: number; tile: number; stance: Stance }
  | { type: "battle"; result: BattleResult }
  | { type: "capture"; player: number; tile: number; from: number }
  /** INERT since the redesign (never emitted). Kept for compatibility. */
  | { type: "levelUp"; player: number; level: number }
  /**
   * One cast. cost = gold paid. value = main magnitude (units killed/moved, levels removed, destination tile...),
   * rounds = duration (0 when none). Per-spell payloads: DESIGN-MECHANICS-3.md.
   */
  | { type: "spell"; player: number; spell: SpellId; targetPlayer: number | null; targetTile: number | null; cost: number; value: number; rounds: number }
  | { type: "ultimate"; player: number; targetPlayer: number | null; cooldown: number }
  /** Nazgûl: roams only while the Ring is held. roll = its 2d6 at a round change; spawn/despawn mark appearance/removal (from = to = tile). attacked = player id hit, if any */
  | { type: "nazgul"; from: number; to: number; attacked: number | null; roll?: [number, number]; spawn?: boolean; despawn?: boolean }
  | { type: "ringQuest"; bearer: number; roundsLeft: number } // started or ticked
  | { type: "ringDuel"; challenger: number; bearer: number; winner: number }
  | { type: "ringDestroyed"; player: number }
  // ---- buffs / world events / game master
  | { type: "buff"; player: number; kind: BuffKind; rounds: number; added: boolean } // added=false: expired or cancelled
  | { type: "worldEvent"; id: WorldEventId; roundsLeft: number; started: boolean } // started=false: ended
  | { type: "aid"; player: number; amount: number } // Gandalf viện trợ: gold handed to the poorest player
  | { type: "narrate"; text: string }; // Game Master narrator line (Vietnamese)

/**
 * Per-player summary for the victory screen (GameState.stats, index = player id). Engine-maintained, additive.
 * battlesWon / battlesLost count every battle the player took part in (attacker or defender).
 * rentPaid / rentReceived are the rent amounts actually owed (after world/buff modifiers).
 */
export interface PlayerStats {
  battlesWon: number;
  battlesLost: number;
  tilesCaptured: number;
  rentPaid: number;
  rentReceived: number;
  spellsCast: number;
}

export interface GameState {
  /** Table rules; optional so older saved games still load as standard. */
  rules?: GameRules;
  /** Game id (creation time, ms). The game clock stores its elapsed play time under it so a reload cannot reset it. */
  startedAt?: number;
  /** Team id by player id; team mode uses [0, 1, 1, 0] for 4 players (2v2) or [0, 1, 1, 0, 0, 1] for 6 (3v3). */
  teams?: number[];
  /** Summary counters per player (see PlayerStats). Optional so that older saved states still load. */
  stats?: PlayerStats[];
  /** Sự kiện của action vừa xử lý (reset mỗi action) */
  events: GameEvent[];
  /** Số thứ tự tăng đơn điệu của lô event gần nhất */
  eventSeq: number;
  /** Người đang giữ Chiếc Nhẫn Duy Nhất (null = chưa ai giữ) */
  ringBearer: number | null;
  /** Nazgûl: roams the board, hunts the Ring bearer. */
  nazgul: { tile: number; active: boolean }; // active = spawned (a Ring bearer exists); missing in old saves = false
  /** Active ring-destruction quest (bearer reached Orodruin) or null */
  ringQuest: { bearer: number; roundsLeft: number } | null;
  /** Result of the latest battle (for UI) */
  lastBattle: BattleResult | null;
  players: Player[];
  tiles: TileState[]; // 40 entries, indexed by board position
  current: number; // index of the current player in the players array
  phase: Phase;
  dice: [number, number] | null;
  diceSum: number;
  doublesCount: number;
  pending: Pending | null;
  trade: TradeOffer | null;
  lastCard: CardInfo | null;
  lastMove: { player: number; from: number; to: number } | null;
  log: string[];
  /** Monotonically increasing log counter (the log has a length cap, so liveness checks must use this) */
  logSeq: number;
  winner: number | null;
  winnerTeam?: number;
  winReason?: "bankrupt" | "side" | "groups" | "stations" | "timeUp" | "ring" | "team";
  turnNumber: number;
  /** Keys of trades rejected this turn, to stop the AI from re-proposing them */
  rejectedTrades: string[];
  chanceDeck: number[]; // remaining card index queue
  communityDeck: number[];
  /** Card indices permanently removed from each deck (drawn get-out-of-jail cards held by players). Optional: missing = none. */
  removedCards?: { chance: number[]; community: number[] };
  /** Set when the current player escaped jail by rolling doubles this turn: no extra roll from that double. Optional. */
  jailFreedByDouble?: boolean;
  /** Active global world event (3 rounds) or null */
  worldEvent: { id: WorldEventId; roundsLeft: number } | null;
  /** Game Master bookkeeping: turn numbers of its last triggers (see src/game/director.ts) */
  director: { lastEventTurn: number; lastAidTurn: number; lastLeaderTurn: number; nextTithe: boolean };
}

export type Rng = () => number;

/** AI personality (see src/game/aiWeights.ts PERSONALITIES) */
export type PersonalityId = "warrior" | "merchant" | "mage" | "turtle";
/** AI difficulty: 0 Dễ (noisy), 1 Vừa, 2 Khó (champion weights, no noise) */
export type AiDifficulty = 0 | 1 | 2;

export interface PlayerConfig {
  name: string;
  isAI: boolean;
  /** Hero race 0-4 (defaults to the player index) */
  race?: number;
  /** Optional AI settings for AI seats (defaults: personality by seat index round-robin, difficulty 1) */
  ai?: { personality?: PersonalityId; difficulty?: AiDifficulty };
}

export type Action =
  | { type: "roll" }
  | { type: "buy"; houses?: number }
  | { type: "timeUp" }
  | { type: "declineBuy" }
  | { type: "auctionBid"; amount: number }
  | { type: "auctionPass" }
  | { type: "build"; tile: number }
  | { type: "sellHouse"; tile: number }
  | { type: "mortgage"; tile: number }
  | { type: "unmortgage"; tile: number }
  | { type: "payJailFine" }
  | { type: "useJailCard" }
  | { type: "proposeTrade"; offer: TradeOffer }
  | { type: "acceptTrade" }
  | { type: "rejectTrade" }
  | { type: "endTurn" }
  // ---- war system
  /** Buy units (unit id must be recruitable in the biome of the tile the player stands on, which must be owned by them) */
  | { type: "recruit"; unit: string; count: number; to: "army" | "garrison" }
  | { type: "setStance"; stance: Stance } // on own tile where the hero stands
  | { type: "scout" } // pending siege: pay SCOUT_COST to reveal the defender stance
  | { type: "payRent" } // pending siege: pay rent instead of invading
  | { type: "invade"; tactic: Tactic } // pending siege
  | { type: "cast"; spell: SpellId; targetPlayer?: number; targetTile?: number }
  | { type: "ultimate"; targetPlayer?: number }
  | { type: "duelForRing" } // pending ringDuel
  | { type: "declineRingDuel" }
  | { type: "destroyRing" }; // only when standing on the Orodruin tile with the Ring
