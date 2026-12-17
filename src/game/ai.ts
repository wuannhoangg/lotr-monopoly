// AI decisions: given a state, produce the next Action for the AI player who must act.
// Pure function (the optional rng drives stance rolls and difficulty noise); shared by the UI scheduler and the headless simulation.
// Every war/spell action is validated with the engine's own checks (canRecruit, canCast, ...) before it is returned,
// so the AI never emits an action the engine would refuse (which would stall the game).
// Tunable numbers live in aiWeights.ts (AiWeights); each player's profile (personality + difficulty) is resolved per decision.

import { tileAt, groupIndices, AUCTION_INCREMENT, GROUP_META } from "./board";
import {
  AI_WIN_SAMPLES,
  ARMY_VISIT_RECRUIT_CAP,
  HOBBIT_STEAL_FRACTION,
  ORODRUIN_TILE,
  TAX_PER_HOUSE,
  TAX_TILE_COUNT,
  WARD_AI_EVERY_TURNS,
  WARD_AI_EVERY_WIZARD,
  WARD_AI_MIN_RIVAL_ARMY,
} from "./balance";
import {
  canBuild,
  canMortgage,
  canSellHouse,
  currentPlayer,
  netWorth,
  ownsGroup,
  ownedTiles,
  rentOf,
  tradeKey,
} from "./engine";
import { armyTotal } from "./hero";
import { resolveBattle, type BattleInput } from "./combat";
import { canCast, spellCost } from "./spells";
import { actionChangedState, applyAction } from "./engine";
import { armyCapacity, canRecruit, garrisonCapacity, zoneOfTile } from "./war";
import { recruitableUnits, squadsTotal } from "./units";
import { profileOf, type AiProfile, type AiWeights, type ProfileResolver } from "./aiWeights";
import { buildCostOf, hasBuff, buffMult, RACE_ID, scoutsForFree } from "./buffs";
import { battleModifiers } from "./war";
import { worldInvadeBlocked, worldRecruitMult, worldRentMult } from "./worldEvents";
import { sameTeam } from "./teams";
import type {
  Action,
  ColorGroup,
  GameState,
  Pending,
  Player,
  Rng,
  SpellId,
  Stance,
  Tactic,
  TradeOffer,
} from "./types";

const BUY_FLOOR = 60; // cash kept after buying ordinary land once the buy buffer no longer applies
const TRADE_MIN_CASH = 250; // cash the AI keeps after paying a premium for a colour-group tile
const JAIL_GAMBLE_TURNS = 2; // after this many jail turns the AI pays the fine with little cash
const JAIL_GAMBLE_CASH = 60;
const REDEEM_LEFT = 250; // cash that must remain after redeeming a mortgage
const SCOUT_MIN_CASH = 300;
const WARD_MIN_RIVAL_ARMY = 6; // a rival field army this big makes the AI cast defensive/offensive spells
const THREAT_RANGE = 6; // a rival hero this many tiles behind makes the AI react (shield, invisibility, ward...)
const DRAGONFIRE_MIN_GARRISON = 4; // dragonfire is only worth it against a garrison of four or more units
const EARTHQUAKE_MIN_FORT = 2; // earthquake only against fortresses of level 2 or more
const METEOR_MIN_FORT = 3; // meteor only against fortresses of level 3 or more
const HEAL_MIN_WOUNDED = 3; // heal only when at least this many units were lost in the last battle
const HEX_MIN_RATIO = 1.5; // hex / eye only against a rival holding this many times our cash
const EMPOWER_MIN_ARMY = 8; // courage only for a field army of this size
const SLEEP_MIN_GARRISON = 4; // sleep only before an attack on a garrison of four or more
const CHARM_MIN_GARRISON = 3;
const PLAGUE_EXTRA_BUFFER = 60; // extra cash kept while plagued
const RENT_BURDEN = 0.3; // a rent above this share of cash makes the attack more attractive
const RENT_BURDEN_RELIEF = 0.05; // invade threshold reduction when the rent is a heavy burden
const STANCE_COUNTER = 0.35; // stance roll weights (shieldwall weight comes from AiWeights.stanceShield)
const STANCE_SKIRMISH = 0.25;
const TACTICS: Tactic[] = ["charge", "flank", "barrage"];
/** Order in which the AI tries its spells: the first one that has a useful target, fits the budget and passes canCast wins */
type CastAction = Extract<Action, { type: "cast" }>;

const SPELL_PRIORITY: SpellId[] = [
  "heal",
  "timeStop",
  "invisible",
  "shield",
  "lightning",
  "balrog",
  "eye",
  "hex",
  "teleport",
  "meteor",
  "dragonfire",
  "earthquake",
  "sleep",
  "charm",
  "empower",
  "ward",
  "fog",
  "eagles",
];

// race ids (same as hero.ts / piece models)
const RACE_HOBBIT = 0;
const RACE_ELF = 1;
const RACE_DWARF = 2;
const RACE_WIZARD = 3;
const RACE_ORC = 4;

/** Subjective value of a tile to the AI */
function tileValue(s: GameState, p: Player, tile: number, w: AiWeights): number {
  const t = tileAt(tile);
  const price = t.price ?? 0;
  if (t.kind === "street" && t.group) {
    const group = groupIndices(t.group);
    const mine = group.filter((i) => s.tiles[i].owner === p.id).length;
    if (mine === group.length - 1) return price * w.monopolyMult;
    if (mine > 0) return price * w.partialMult;
  }
  if (t.kind === "railroad") {
    const owned = ownedTiles(s, p.id).filter((i) => tileAt(i).kind === "railroad").length;
    return price * (w.railBase + owned * w.railPerOwned);
  }
  if (t.kind === "utility") return price * w.utilityMult;
  return price;
}

/** Valuation jitter for difficulty noise (1 when the profile is exact; draws from rng only when noisy) */
function jitter(prof: AiProfile, rng: Rng): number {
  return prof.noise > 0 ? 1 + prof.noise * (2 * rng() - 1) : 1;
}

function decideBuy(s: GameState, p: Player, tile: number, w: AiWeights, jit: number): boolean {
  const t = tileAt(tile);
  const price = t.price ?? 0;
  if (p.cash < price) return false;
  const value = tileValue(s, p, tile, w) * jit;
  if (value >= price) return true; // monopoly pieces and synergies are always bought
  // Ordinary property: keep a cash buffer (more with plague: the bank takes 20 per level each turn)
  const buffer = s.turnNumber > w.buyLateTurn ? BUY_FLOOR : w.buyCashBuffer + (hasBuff(p, "plague") ? PLAGUE_EXTRA_BUFFER : 0);
  return p.cash - price >= buffer;
}

/** Acting player of the current decision (auction bidder, trade counterparty, or the current player) */
export function actorOf(s: GameState): Player {
  if (s.pending?.type === "auction") return s.players[s.pending.turn];
  if (s.trade) return s.players[s.trade.to];
  return currentPlayer(s);
}

/**
 * Returns the next action the current AI player should take; null when no AI action is needed.
 * `resolve` maps a player to its weights and misplay chance (default: personality + difficulty of the player).
 */
export function nextAiAction(s: GameState, rng: Rng = Math.random, resolve: ProfileResolver = profileOf): Action | null {
  const action = decideAction(s, rng, resolve);
  if (!action) return null;
  const profile: AiProfile = resolve(actorOf(s));
  const chosen = profile.misplay > 0 && rng() < profile.misplay ? (misplay(s, action) ?? action) : action;
  // legality guard: never hand the engine something it would refuse (the host would otherwise stall on it)
  if (accepts(s, chosen)) return chosen;
  for (const alt of SAFE_FALLBACKS) if (accepts(s, alt)) return alt;
  return null;
}

/** Fixed rng for the dry run, so checking a proposal never consumes the game's random stream. */
const DRY_RUN_RNG: Rng = () => 0.5;

/**
 * The engine's own verdict: a refused action leaves the gameplay state unchanged (it only resets `events` and
 * appends a log line), so compare with the engine's actionChangedState helper, not the whole-state JSON.
 */
function accepts(s: GameState, a: Action): boolean {
  const next = applyAction(s, a, DRY_RUN_RNG);
  return actionChangedState(s, next);
}

/** Harmless choices tried in order when a proposal is refused. */
const SAFE_FALLBACKS: Action[] = [
  { type: "endTurn" },
  { type: "roll" },
  { type: "declineBuy" },
  { type: "auctionPass" },
  { type: "rejectTrade" },
  { type: "declineRingDuel" },
  { type: "payRent" },
];

/** Difficulty noise: swap a decision for a plausible, legal, suboptimal one (null = keep the original) */
function misplay(s: GameState, a: Action): Action | null {
  switch (a.type) {
    case "buy":
      return { type: "declineBuy" };
    case "declineBuy": {
      const price = s.pending?.type === "buy" ? (tileAt(s.pending.tile).price ?? 0) : Infinity;
      return currentPlayer(s).cash >= price ? { type: "buy" } : null;
    }
    case "auctionBid":
      return { type: "auctionPass" };
    case "acceptTrade":
      return { type: "rejectTrade" };
    case "invade":
    case "scout":
      return { type: "payRent" };
    case "duelForRing":
      return { type: "declineRingDuel" };
    case "recruit":
    case "build":
    case "cast":
    case "ultimate":
    case "proposeTrade":
    case "setStance":
      return s.phase === "action" && !s.pending && !s.trade ? { type: "endTurn" } : null;
    default:
      return null;
  }
}

function decideAction(s: GameState, rng: Rng, resolve: ProfileResolver): Action | null {
  if (s.phase === "gameover") return null;
  const p = currentPlayer(s);

  // 1) Auction: the AI bids when it is its turn
  if (s.pending?.type === "auction") {
    const a = s.pending;
    const bidder = s.players[a.turn];
    if (!bidder.isAI) return null;
    const bprof = resolve(bidder);
    const w = bprof.weights;
    const value = tileValue(s, bidder, a.tile, w) * w.auctionCap * jitter(bprof, rng);
    const nextBid = a.bid + AUCTION_INCREMENT;
    const floor = w.buyCashBuffer * 0.5; // an auction never drains the bidder completely
    if (nextBid <= value && bidder.cash - nextBid >= floor) {
      return { type: "auctionBid", amount: nextBid };
    }
    return { type: "auctionPass" };
  }

  // Trade proposal addressed to an AI: the counterparty answers at once, whoever's turn it is (a human may propose to an AI).
  // Must run before the current-player checks below, otherwise a human proposer would leave the AI target stuck.
  if (s.trade) {
    const target = s.players[s.trade.to];
    if (!target.isAI || target.bankrupt) return null; // a human target decides in the dialog
    return evaluateTrade(s, target, resolve(target).weights) ? { type: "acceptTrade" } : { type: "rejectTrade" };
  }

  if (!p.isAI || p.bankrupt) {
    // The current player went bankrupt during their own turn (rent/tax wiped them out): end the turn to keep the game moving
    if (p.bankrupt && s.phase === "action" && !s.pending && !s.trade) {
      return { type: "endTurn" };
    }
    return null;
  }

  const prof = resolve(p);
  const w = prof.weights;

  // 2) Debt outstanding: sell buildings / mortgage to raise funds (the engine already bankrupts when raising is impossible, so this is best effort)
  if (s.pending?.type === "debt") {
    return raiseFunds(s, p); // null = cannot recover (the engine has usually already bankrupted the player)
  }

  // 3) Opponent's tile: pay rent, scout, or invade
  if (s.pending?.type === "siege") {
    return decideSiege(s, p, s.pending, w, jitter(prof, rng));
  }

  // 4) Ring bearer on the same tile: duel when the hero is strong enough
  if (s.pending?.type === "ringDuel") {
    return w.ringAmbition >= 0 ? { type: "duelForRing" } : { type: "declineRingDuel" };
  }

  // 5) Buy decision
  if (s.pending?.type === "buy") {
    return decideBuy(s, p, s.pending.tile, w, jitter(prof, rng)) ? { type: "buy" } : { type: "declineBuy" };
  }


  // 7) Start of turn: roll / jail decisions
  if (s.phase === "roll") {
    if (p.inJail) {
      if (p.jailCards > 0) return { type: "useJailCard" };
      // With plenty of cash, pay the fine to get out and buy land; otherwise gamble on doubles
      if (p.cash >= w.jailPayCash || (p.jailTurns >= JAIL_GAMBLE_TURNS && p.cash >= JAIL_GAMBLE_CASH)) {
        return { type: "payJailFine" };
      }
      return { type: "roll" };
    }
    return { type: "roll" };
  }

  // 8) Action phase: Ring/hero/war actions first, then win-win trades, development, and finally end the turn
  if (s.phase === "action") {
    const war = warAction(s, p, rng, w);
    if (war) return war;
    const tr = findWinWinTrade(s, p, resolve);
    if (tr) return tr;
    const dev = develop(s, p, w);
    if (dev) return dev;
    return { type: "endTurn" };
  }

  return null;
}

// ---------------------------------------------------------------- War

/** Invade threshold after the personality's risk appetite (bold attackers need less certainty) */
function invadeThreshold(p: Player, s: GameState, w: AiWeights): number {
  const bold = s.ringBearer === p.id;
  const base = bold ? w.invadeWinBold : w.invadeWin;
  // courage/shadow are already in the simulated win rate (battleModifiers), so only risk appetite shifts the bar
  return base - (w.riskAppetite - 0.5) * 0.2;
}

/**
 * Pending siege on an opponent's tile. Scouts expensive unscouted tiles first, then invades with the tactic of
 * the best expected win rate (averaged over the stances still possible) when it reaches the threshold,
 * otherwise pays the rent.
 */
function decideSiege(
  s: GameState,
  p: Player,
  pd: Extract<Pending, { type: "siege" }>,
  w: AiWeights,
  jit: number,
): Action {
  if (worldInvadeBlocked(s)) return { type: "payRent" };
  const t = s.tiles[pd.tile];
  const defender = s.players[pd.owner];
  const price = tileAt(pd.tile).price ?? 0;
  // Fog hides the stance: the engine refuses scouting then, so the AI must not try it
  const canScout = !hasBuff(defender, "fog");
  if (
    canScout &&
    pd.scouted === null &&
    price >= w.scoutMinPrice &&
    p.cash >= SCOUT_MIN_CASH &&
    !scoutsForFree(p)
  ) {
    return { type: "scout" };
  }
  // Rent actually due (world rent event and our own rent buffs), relative to our cash
  const rentDue = rentOf(s, pd.tile) * worldRentMult(s) * buffMult(p, "rentPaid");
  const relief = rentDue > p.cash * RENT_BURDEN ? RENT_BURDEN_RELIEF : 0;
  const base = {
    tile: pd.tile,
    attacker: p.id,
    defender: defender.id,
    attArmy: p.army,
    defGarrison: t.garrison,
    fortLevel: t.houses,
    attHeroLevel: 1,
    defHeroLevel: 1,
    // courage/shadow army multipliers, shield, sleeping garrisons and the war world event's loss cap, as the engine applies them
    ...battleModifiers(s, p.id, defender.id, pd.tile),
  };
  const stanceWeights: [Stance, number][] = pd.scouted
    ? [[pd.scouted, 1]]
    : [
        ["shieldwall", w.stanceShield],
        ["counter", STANCE_COUNTER],
        ["skirmish", STANCE_SKIRMISH],
      ];
  const total = stanceWeights.reduce((acc, [, x]) => acc + x, 0);
  let bestTactic: Tactic = "flank";
  let bestWin = -1;
  let seed = (s.turnNumber * 131 + pd.tile * 7 + p.id) >>> 0;
  for (const tactic of TACTICS) {
    let win = 0;
    for (const [stance, weight] of stanceWeights) {
      win += (weight / total) * winRate({ ...base, tactic, stance }, seed);
      seed += 1;
    }
    if (win > bestWin) {
      bestWin = win;
      bestTactic = tactic;
    }
  }
  // Valuation jitter (difficulty noise) scales the simulated win rate
  if (bestWin * jit >= invadeThreshold(p, s, w) - relief) return { type: "invade", tactic: bestTactic };
  return { type: "payRent" };
}

/** Share of AI_WIN_SAMPLES local battles won by the attacker. Uses its own seeded rng; the game rng is untouched. */
function winRate(input: BattleInput, seed: number): number {
  let a = seed | 0;
  const rng = (): number => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  let wins = 0;
  for (let i = 0; i < AI_WIN_SAMPLES; i++) if (resolveBattle(input, rng).captured) wins++;
  return wins / AI_WIN_SAMPLES;
}

/** Hero/war actions available in the action phase, in priority order. Returns null when there is nothing to do. */
function warAction(s: GameState, p: Player, rng: Rng, w: AiWeights): Action | null {
  if (s.ringBearer === p.id && p.position === ORODRUIN_TILE && s.ringQuest === null) {
    return { type: "destroyRing" };
  }
  if (p.ultimateReady) {
    const u = ultimateAction(s, p, w);
    if (u) return u;
  }
  const c = castAction(s, p, w);
  if (c) return c;
  const r = recruitAction(s, p, w);
  if (r) return r;
  return stanceAction(s, p, rng, w);
}

function rivalsOf(s: GameState, p: Player): Player[] {
  return s.players.filter((q) => q.id !== p.id && !q.bankrupt && !sameTeam(s, p.id, q.id));
}

function maxBy<T>(xs: T[], key: (x: T) => number): T | undefined {
  let best: T | undefined;
  for (const x of xs) if (best === undefined || key(x) > key(best)) best = x;
  return best;
}

function ultimateAction(s: GameState, p: Player, w: AiWeights): Action | null {
  const rivals = rivalsOf(s, p).filter((q) => !hasBuff(q, "invisible"));
  switch (p.race) {
    case RACE_HOBBIT: {
      const t = maxBy(rivals, (q) => q.cash);
      return t && Math.floor(t.cash * HOBBIT_STEAL_FRACTION) > 0 ? { type: "ultimate", targetPlayer: t.id } : null;
    }
    case RACE_ELF: {
      const t = maxBy(rivals, (q) => armyTotal(q.army));
      return t && armyTotal(t.army) > 0 ? { type: "ultimate", targetPlayer: t.id } : null;
    }
    case RACE_DWARF:
    case RACE_ORC:
      return armyCapacity() - armyTotal(p.army) > 0 ? { type: "ultimate" } : null;
    case RACE_WIZARD:
      // Nhịp Tuyệt Đối: a free extra spell this turn; worth it only with cash to spend on spells
      return p.cash >= w.reserve ? { type: "ultimate" } : null;
    default:
      return null;
  }
}

/** Rivals whose field army is at least `minArmy` and whose hero stands 1..range tiles behind p */
function threateningRivals(s: GameState, p: Player, minArmy: number, range: number): Player[] {
  return rivalsOf(s, p).filter((q) => {
    const d = (p.position - q.position + 40) % 40;
    return armyTotal(q.army) >= minArmy && d >= 1 && d <= range;
  });
}

/** Tiles from `from` forward to `to` */
function tilesAhead(from: number, to: number): number {
  return (to - from + 40) % 40;
}

/**
 * Gold-spending AI (REDESIGN): at most one cast per turn (a wizard's free cast costs nothing and skips the budget).
 * Budget = spare cash (cash above w.reserve) x w.spellEagerness, so a mage (high eagerness) spends freely and a merchant
 * (low eagerness) only on cheap spells. Spells are tried in SPELL_PRIORITY; the first with a useful target, a price
 * inside the budget and canCast === null is cast.
 */
function castAction(s: GameState, p: Player, w: AiWeights): CastAction | null {
  if (hasBuff(p, "shadow")) return null;
  const free = (p.freeCastsLeft ?? 0) > 0;
  if (p.castThisTurn && !free) return null;
  const budget = free ? Infinity : (p.cash - w.reserve) * w.spellEagerness;
  if (budget <= 0) return null;
  for (const spell of SPELL_PRIORITY) {
    const action = spellTargetFor(s, p, spell, w);
    if (!action) continue;
    if (spellCost(s, p.id, spell, { player: action.targetPlayer, tile: action.targetTile }) > budget && !free) continue;
    if (canCast(s, p.id, spell, action.targetPlayer, action.targetTile) === null) return action;
  }
  return null;
}

/** The cast the AI would make with `spell` right now (null = no useful target). Does not check price or canCast. */
function spellTargetFor(s: GameState, p: Player, spell: SpellId, w: AiWeights): CastAction | null {
  const rivals = rivalsOf(s, p);
  const wizard = p.race === RACE_ID.WIZARD;
  const cast = (targetPlayer?: number, targetTile?: number): CastAction => ({ type: "cast", spell, targetPlayer, targetTile });
  const enemyTiles = s.tiles
    .map((t, i) => ({ t, i }))
    .filter(
      ({ t }) =>
        t.owner !== null &&
        t.owner !== p.id &&
        !sameTeam(s, p.id, t.owner) &&
        t.protectedRounds === 0 &&
        !s.players[t.owner].bankrupt,
    )
    .map(({ i }) => i);
  const bestEnemy = (pred: (i: number) => boolean, score: (i: number) => number): number | undefined => {
    let best: number | undefined;
    for (const i of enemyTiles) {
      if (!pred(i)) continue;
      if (best === undefined || score(i) > score(best)) best = i;
    }
    return best;
  };
  const visible = rivals.filter((q) => !hasBuff(q, "invisible"));
  const ahead = (i: number) => tilesAhead(p.position, i);

  switch (spell) {
    case "heal":
      return squadsTotal(p.woundedUnits ?? []) >= HEAL_MIN_WOUNDED ? cast() : null;
    case "timeStop":
      // an extra turn: rush the Ring to Orodruin, or simply when rich
      return (s.ringBearer === p.id && s.ringQuest === null) || p.cash - w.reserve > 1000 ? cast() : null;
    case "invisible":
      return !hasBuff(p, "invisible") && (s.ringBearer === p.id || threateningRivals(s, p, WARD_MIN_RIVAL_ARMY, THREAT_RANGE).length > 0)
        ? cast()
        : null;
    case "shield":
      return armyTotal(p.army) >= WARD_MIN_RIVAL_ARMY && !hasBuff(p, "shield") && threateningRivals(s, p, WARD_MIN_RIVAL_ARMY, THREAT_RANGE).length > 0
        ? cast()
        : null;
    case "lightning": {
      const t = maxBy(visible, (q) => armyTotal(q.army));
      return t && armyTotal(t.army) >= WARD_AI_MIN_RIVAL_ARMY ? cast(t.id) : null;
    }
    case "balrog": {
      const t = maxBy(visible, (q) => armyTotal(q.army));
      return t && armyTotal(t.army) >= WARD_MIN_RIVAL_ARMY ? cast(t.id) : null;
    }
    case "eye": {
      const t = maxBy(
        rivals.filter((q) => q.skipTurns === 0),
        (q) => q.cash,
      );
      return t && t.cash > p.cash * HEX_MIN_RATIO ? cast(t.id) : null;
    }
    case "hex": {
      const t = maxBy(
        visible.filter((q) => !hasBuff(q, "cursedGold") && !hasBuff(q, "sanctuary")),
        (q) => q.cash,
      );
      return t && t.cash > p.cash * HEX_MIN_RATIO ? cast(t.id) : null;
    }
    case "teleport": {
      // push the Ring bearer back when it is close to Orodruin
      const b = s.ringBearer !== null && s.ringBearer !== p.id ? s.players[s.ringBearer] : null;
      return b && !b.bankrupt && !b.inJail && !hasBuff(b, "invisible") && tilesAhead(b.position, ORODRUIN_TILE) <= 10
        ? cast(b.id)
        : null;
    }
    case "meteor": {
      const i = bestEnemy((k) => s.tiles[k].houses >= METEOR_MIN_FORT, (k) => rentOf(s, k));
      return i !== undefined ? cast(undefined, i) : null;
    }
    case "dragonfire": {
      const i = bestEnemy((k) => squadsTotal(s.tiles[k].garrison) >= DRAGONFIRE_MIN_GARRISON, (k) => rentOf(s, k));
      return i !== undefined ? cast(undefined, i) : null;
    }
    case "earthquake": {
      const i = bestEnemy((k) => s.tiles[k].houses >= EARTHQUAKE_MIN_FORT, (k) => s.tiles[k].houses * 1000 + rentOf(s, k));
      return i !== undefined ? cast(undefined, i) : null;
    }
    case "sleep": {
      // before an attack: a garrison ahead of our army cannot defend this round
      if (armyTotal(p.army) < WARD_MIN_RIVAL_ARMY / 2) return null;
      const i = bestEnemy((k) => ahead(k) >= 1 && ahead(k) <= 6 && squadsTotal(s.tiles[k].garrison) >= SLEEP_MIN_GARRISON && (s.tiles[k].asleepRounds ?? 0) === 0, (k) => rentOf(s, k));
      return i !== undefined ? cast(undefined, i) : null;
    }
    case "charm": {
      if (armyTotal(p.army) >= armyCapacity()) return null;
      const i = bestEnemy((k) => ahead(k) >= 1 && ahead(k) <= 6 && squadsTotal(s.tiles[k].garrison) >= CHARM_MIN_GARRISON, (k) => squadsTotal(s.tiles[k].garrison));
      return i !== undefined ? cast(undefined, i) : null;
    }
    case "ward": {
      // threat: a rival with a big field army whose hero stands within range behind the tile; rare by design
      const threatening = rivals.filter((q) => armyTotal(q.army) >= WARD_AI_MIN_RIVAL_ARMY);
      if (threatening.length === 0) return null;
      if ((s.turnNumber + p.id) % (wizard ? WARD_AI_EVERY_WIZARD : WARD_AI_EVERY_TURNS) !== 0) return null;
      const threatened = (i: number) =>
        threatening.some((q) => (i - q.position + 40) % 40 > 0 && (i - q.position + 40) % 40 <= 2);
      const own = s.tiles
        .map((t, i) => ({ t, i }))
        .filter(({ t, i }) => t.owner === p.id && t.protectedRounds === 0 && tileAt(i).kind === "street" && (tileAt(i).price ?? 0) >= w.wardMinPrice && threatened(i))
        .sort((a, b) => (tileAt(b.i).price ?? 0) - (tileAt(a.i).price ?? 0));
      return own.length > 0 ? cast(undefined, own[0].i) : null;
    }
    case "empower":
      return armyTotal(p.army) >= EMPOWER_MIN_ARMY && !hasBuff(p, "courage") ? cast() : null;
    case "fog":
      return ownedTiles(s, p.id).length >= 4 && !hasBuff(p, "fog") && threateningRivals(s, p, WARD_MIN_RIVAL_ARMY, THREAT_RANGE).length > 0 ? cast() : null;
    case "eagles": {
      // jump onto the most expensive unowned street we can afford (the landing offers to buy it)
      const free = s.tiles
        .map((t, i) => ({ t, i }))
        .filter(({ t, i }) => t.owner === null && tileAt(i).kind === "street" && i !== p.position)
        .filter(({ i }) => (tileAt(i).price ?? 0) <= p.cash - w.reserve)
        .sort((a, b) => (tileAt(b.i).price ?? 0) - (tileAt(a.i).price ?? 0));
      return free.length > 0 ? cast(undefined, free[0].i) : null;
    }
  }
  return null;
}

/** Recruit on an owned tile where the hero stands: garrison or field army (order by garrisonBias), up to the army target. */
function recruitAction(s: GameState, p: Player, w: AiWeights): Action | null {
  const t = s.tiles[p.position];
  if (t.owner !== p.id || t.mortgaged) return null;
  const zone = zoneOfTile(p.position);
  if (!zone) return null;
  const units = recruitableUnits(zone);
  if (units.length === 0) return null;
  const best = units.slice().sort((a, b) => b.power / b.cost - a.power / a.cost)[0];
  // war event: recruit prices are discounted; the effective unit price is what we compare with our spare cash
  const unitPrice = best.cost * worldRecruitMult(s);
  const spare = p.cash - w.reserve;
  if (spare < unitPrice) return null;

  const garRoom = garrisonCapacity(t.houses) - squadsTotal(t.garrison);
  const armyRoom = Math.round(armyCapacity(p.hero.level) * w.armyShare) - squadsTotal(p.army);
  const options: ["army" | "garrison", number][] = [];
  const garrisonLow = squadsTotal(t.garrison) * 2 < garrisonCapacity(t.houses);
  // orcs garrison first (passive: endless army feeds the garrisons)
  const garrisonFirst =
    garRoom > 0 && (w.garrisonBias >= 0.5 || p.race === RACE_ID.ORC || t.houses > 0 || garrisonLow);
  if (garrisonFirst) options.push(["garrison", garRoom]);
  if (armyRoom > 0) options.push(["army", armyRoom]);
  if (garRoom > 0 && !garrisonFirst) options.push(["garrison", garRoom]);
  for (const [to, room] of options) {
    const count = Math.min(room, Math.floor((spare * w.recruitSpend) / unitPrice));
    const capped = to === "army" ? Math.min(count, ARMY_VISIT_RECRUIT_CAP) : count;
    if (capped >= 1 && canRecruit(s, p.id, best.id, capped, to) === null) {
      return { type: "recruit", unit: best.id, count: capped, to };
    }
  }
  return null;
}

/** Stance roll weighted by the personality's stance weights; only acts when the roll differs from the current stance. */
function stanceAction(s: GameState, p: Player, rng: Rng, w: AiWeights): Action | null {
  const t = s.tiles[p.position];
  if (t.owner !== p.id || t.garrison.length === 0) return null;
  const weights: [Stance, number][] = [
    ["shieldwall", w.stanceShield],
    ["counter", STANCE_COUNTER],
    ["skirmish", STANCE_SKIRMISH],
  ];
  const total = weights.reduce((acc, [, x]) => acc + x, 0);
  const r = rng() * total;
  let acc = 0;
  let pick: Stance = "skirmish";
  for (const [st, x] of weights) {
    acc += x;
    if (r < acc) {
      pick = st;
      break;
    }
  }
  return pick !== t.stance ? { type: "setStance", stance: pick } : null;
}

// ---------------------------------------------------------------- Economy

/** Rent yield of a tile (base rent / price): low-yield property is sold or mortgaged first */
function yieldOf(i: number): number {
  const t = tileAt(i);
  const base = t.kind === "street" ? (t.rents?.[0] ?? 0) : t.kind === "railroad" ? 25 : 4;
  return base / Math.max(1, t.price ?? 1);
}

/** Raise funds: sell houses of the lowest-yield streets first, then mortgage the lowest-yield property (monopolies last) */
function raiseFunds(s: GameState, p: Player): Action | null {
  if (s.pending?.type !== "debt") return null;
  const need = s.pending.amount - p.cash;
  if (need <= 0) return null;

  const sellable = ownedTiles(s, p.id)
    .filter((i) => canSellHouse(s, p, i))
    .sort((a, b) => yieldOf(a) - yieldOf(b));
  if (sellable.length > 0) return { type: "sellHouse", tile: sellable[0] };

  const mortgageable = ownedTiles(s, p.id)
    .filter((i) => canMortgage(s, p, i))
    .sort((a, b) => {
      const ga = tileAt(a).group;
      const gb = tileAt(b).group;
      const groupA = ga && ownsGroup(s, p.id, ga) ? 1 : 0;
      const groupB = gb && ownsGroup(s, p.id, gb) ? 1 : 0;
      return groupA - groupB || yieldOf(a) - yieldOf(b);
    });
  if (mortgageable.length > 0) return { type: "mortgage", tile: mortgageable[0] };
  return null;
}

/**
 * Tax-aware building (tax.ts): one more house adds rent (next level minus this level) but also TAX_PER_HOUSE gold to
 * every tax tile the player lands on (TAX_TILE_COUNT of them, each about once per lap). Build only if the rent gain
 * covers that tax.
 */
function buildPaysTax(s: GameState, tile: number): boolean {
  const t = tileAt(tile);
  const ts = s.tiles[tile];
  const rents = t.rents;
  if (!rents || ts.houses >= 5) return false;
  const rentGain = rents[ts.houses + 1] - rents[ts.houses];
  return rentGain - TAX_PER_HOUSE * TAX_TILE_COUNT >= 0;
}

/** Development: when cash allows, redeem mortgages and build on the most valuable groups */
function develop(s: GameState, p: Player, w: AiWeights): Action | null {
  if (p.cash > w.unmortgageCash) {
    const mortgaged = ownedTiles(s, p.id).filter((i) => s.tiles[i].mortgaged);
    if (mortgaged.length > 0) {
      const t = mortgaged[0];
      const cost = Math.ceil(((tileAt(t).price ?? 0) / 2) * 1.1);
      if (p.cash - cost > REDEEM_LEFT) return { type: "unmortgage", tile: t };
    }
  }
  const buildable = ownedTiles(s, p.id).filter((i) => canBuild(s, p, i) && buildPaysTax(s, i));
  if (buildable.length > 0) {
    buildable.sort((a, b) => (tileAt(b).price ?? 0) - (tileAt(a).price ?? 0));
    const t = tileAt(buildable[0]);
    // dwarves pay less for buildings (buildCostOf applies the passive)
    if (p.cash - buildCostOf(p, t.houseCost ?? 0) >= w.buildBuffer) {
      return { type: "build", tile: buildable[0] };
    }
  }
  return null;
}

/** AI evaluates a trade: accept if what it receives is clearly worth more than what it gives up */
function evaluateTrade(s: GameState, p: Player, w: AiWeights): boolean {
  const tr = s.trade!;
  let gain = tr.cashFrom;
  let loss = tr.cashTo;
  for (const i of tr.tilesFrom) gain += tileValue(s, p, i, w);
  for (const i of tr.tilesTo) loss += tileValue(s, p, i, w) * w.tradeKeep;
  // Net worth must not drop too much
  if (netWorth(s, p) <= 0) return false;
  return gain > loss * w.tradeMargin;
}

/**
 * Find a win-win trade: when the AI is one property short of a monopoly, offer a cash premium to the holder of the
 * missing tile. The offer is only made when the AI gains more than the premium (by its own valuation) AND the holder
 * would accept it under its own evaluation, so the proposal does not cause back-and-forth haggling.
 */
function findWinWinTrade(s: GameState, p: Player, resolve: ProfileResolver): Action | null {
  if (s.turnNumber < 3) return null;
  const w = resolve(p).weights;
  for (const group of Object.keys(GROUP_META) as ColorGroup[]) {
    const idxs = groupIndices(group);
    if (idxs.some((i) => s.tiles[i].houses > 0 || s.tiles[i].mortgaged)) continue;
    const mine = idxs.filter((i) => s.tiles[i].owner === p.id);
    if (mine.length !== idxs.length - 1) continue;
    const missing = idxs.find((i) => s.tiles[i].owner !== null && s.tiles[i].owner !== p.id);
    if (missing === undefined) continue;
    const sellerId = s.tiles[missing].owner!;
    const seller = s.players[sellerId];
    if (seller.bankrupt) continue;
    if (sameTeam(s, p.id, sellerId)) continue;
    // Seller still holds other properties in this group: unwilling to sell cheaply, skip
    if (idxs.some((i) => i !== missing && s.tiles[i].owner === sellerId)) continue;
    const price = Math.ceil(((tileAt(missing).price ?? 0) * w.tradePremium) / 10) * 10;
    if (p.cash - price < TRADE_MIN_CASH) continue;
    if (price > tileValue(s, p, missing, w)) continue; // the premium must be worth it to us
    const offer: TradeOffer = {
      from: p.id,
      to: sellerId,
      cashFrom: price,
      cashTo: 0,
      tilesFrom: [],
      tilesTo: [missing],
    };
    if (s.rejectedTrades.includes(tradeKey(offer))) continue;
    // The holder must accept under its own evaluation (the same rule the engine's AI uses)
    const hypothetical: GameState = { ...s, trade: offer };
    if (!evaluateTrade(hypothetical, seller, resolve(seller).weights)) continue;
    return { type: "proposeTrade", offer };
  }
  return null;
}
