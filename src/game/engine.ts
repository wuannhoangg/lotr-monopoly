// Game engine: a pure TypeScript state machine. Must not import three/react.
// All actions go through applyAction(state, action, rng), which returns a new state (shallow-clone chain).

import {
  BOARD,
  tileAt,
  groupIndices,
  mortgageValue,
  unmortgageCost,
  JAIL_INDEX,
  JAIL_FINE,
  MAX_JAIL_TURNS,
  AUCTION_INCREMENT,
  RING_CORRUPTION,
} from "./board";
import { CHANCE_CARDS, COMMUNITY_CARDS, type CardDef } from "./cards";
import { bumpStat } from "./ctx";
import { GARRISON_LEVY_PER_ROUND, HOBBIT_START_JAIL_CARDS } from "./balance";

/** Ring corruption multiplier while a ring-destruction quest runs */
const QUEST_CORRUPTION_MULT = 2;
import {
  armyCapacity as heroArmyCapacity,
  armyTotal,
  beginOwnTurn,
  tickUltimateCooldowns,
  ultimate as heroUltimate,
} from "./hero";
import { cast as castSpell, SPELL_IDS, SPELL_META, tickSpellCooldowns } from "./spells";
import { taxBreakdown } from "./tax";
import {
  abortRingQuestIfNeeded,
  declineRingDuel,
  moveNazgul,
  resolveRingDuel,
  startRingDuel,
  startRingQuest,
  syncNazgul,
  tickRingQuest,
} from "./nazgul";
import {
  garrisonCapacity,
  invade,
  zoneOfTile,
  recruit,
  scout,
  setStance,
  shouldOfferSiege,
  startProtection,
  tickProtection,
} from "./war";
import { UNITS, mergeSquad, recruitableUnits, squadsTotal, takeUnits, TACTIC_VS_STANCE } from "./units";
import {
  RACE_ID,
  addBuff,
  buffMoveBonus,
  buffMult,
  buildCostOf,
  corruptionToll,
  hasBuff,
  plaguePerTurn,
  raceRoundStart,
  scoutsForFree,
  tickBuffs,
} from "./buffs";
import {
  startWorldEvent,
  tickWorldEvent,
  worldRecruitMult,
  worldRentMult,
  worldFestivalGoBonus,
  worldInvadeBlocked,
  worldStepDelta,
} from "./worldEvents";
import { directorRoundStart } from "./director";
import { DEFAULT_RULES, rulesOf, type GameRules } from "./rules";
import { checkInstantWin, richestTeamWinner, richestWinner } from "./winRules";
import { defaultTeams, sameTeam, teamName, teamOf } from "./teams";
import { MAX_PLAYERS, MIN_PLAYERS } from "./limits";
import type {
  Action,
  GameEvent,
  GameState,
  Pending,
  Player,
  PlayerConfig,
  Rng,
  Stance,
  TileState,
  TradeOffer,
} from "./types";

// 6 màu phân biệt được cả với người mù màu đỏ/lục: đỏ, lam, vàng, tím, ngọc lam, hồng.
export const PLAYER_COLORS = ["#e74c3c", "#3498db", "#f1c40f", "#9b59b6", "#1abc9c", "#ff7eb6"];

/** Phase check that is not narrowed by an earlier `s.phase = ...` assignment in the same function */
function isGameOver(s: GameState): boolean {
  return s.phase === "gameover";
}

/** Stances a fogged defender may show to an attacker */
const FOG_STANCES: Stance[] = ["shieldwall", "counter", "skirmish"];

// ---------------------------------------------------------------- Setup

function shuffled(n: number, rng: Rng): number[] {
  const arr = Array.from({ length: n }, (_, i) => i);
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function createGame(configs: PlayerConfig[], rng: Rng, rules: GameRules = DEFAULT_RULES): GameState {
  if (configs.length < MIN_PLAYERS || configs.length > MAX_PLAYERS) {
    throw new Error(`Số người chơi phải từ ${MIN_PLAYERS} đến ${MAX_PLAYERS} (nhận ${configs.length}).`);
  }
  const teams = rules.teams ? defaultTeams(configs.length) : null;
  const players: Player[] = configs.map((c, i) => ({
    id: i,
    name: c.name || `Người chơi ${i + 1}`,
    color: PLAYER_COLORS[i % PLAYER_COLORS.length],
    isAI: c.isAI,
    cash: rules.startCash,
    position: 0,
    inJail: false,
    jailTurns: 0,
    jailCards: (c.race ?? i % 5) === RACE_ID.HOBBIT ? HOBBIT_START_JAIL_CARDS : 0,
    bankrupt: false,
    race: c.race ?? i % 5,
    hero: { level: 1, xp: 0 },
    pp: 0,
    army: [],
    castThisTurn: false,
    ultimateReady: true,
    ultimateCooldown: 0,
    spellCooldown: {},
    freeCastsLeft: 0,
    extraTurns: 0,
    woundedUnits: [],
    skipTurns: 0,
    personality: c.ai?.personality,
    buffs: [],
    difficulty: c.ai?.difficulty,
  }));
  return {
    rules,
    ...(teams ? { teams } : {}),
    events: [],
    eventSeq: 0,
    stats: players.map(() => ({ battlesWon: 0, battlesLost: 0, tilesCaptured: 0, rentPaid: 0, rentReceived: 0, spellsCast: 0 })),
    ringBearer: null,
    nazgul: { tile: 0, active: false },
    ringQuest: null,
    lastBattle: null,
    players,
    tiles: BOARD.map(
      (): TileState => ({
        owner: null,
        houses: 0,
        mortgaged: false,
        garrison: [],
        stance: "shieldwall",
        protectedRounds: 0,
        wardCooldown: 0,
      }),
    ),
    current: 0,
    phase: "roll",
    dice: null,
    diceSum: 0,
    doublesCount: 0,
    pending: null,
    trade: null,
    lastCard: null,
    lastMove: null,
    log: [
      `Trò chơi bắt đầu! ${players.length} người chơi, mỗi người ${rules.startCash} vàng.`,
      ...(rules.teams && !teams ? ["Luật đội chỉ hỗ trợ 4 hoặc 6 người; đã tắt luật đội cho ván này."] : []),
    ],
    logSeq: 1,
    winner: null,
    turnNumber: 1,
    rejectedTrades: [],
    chanceDeck: shuffled(CHANCE_CARDS.length, rng),
    communityDeck: shuffled(COMMUNITY_CARDS.length, rng),
    removedCards: { chance: [], community: [] },
    worldEvent: null,
    director: { lastEventTurn: 0, lastAidTurn: -999, lastLeaderTurn: -999, nextTithe: false },
  };
}

// ---------------------------------------------------------------- Helpers

function clone(s: GameState): GameState {
  return {
    ...s,
    players: s.players.map((p) => ({
      ...p,
      hero: { ...p.hero },
      army: p.army.map((q) => ({ ...q })),
      buffs: p.buffs.map((b) => ({ ...b })),
      spellCooldown: p.spellCooldown ? { ...p.spellCooldown } : undefined,
      woundedUnits: p.woundedUnits ? p.woundedUnits.map((q) => ({ ...q })) : undefined,
    })),
    tiles: s.tiles.map((t) => ({ ...t, garrison: t.garrison.map((q) => ({ ...q })) })),
    nazgul: { ...s.nazgul },
    ringQuest: s.ringQuest ? { ...s.ringQuest } : null,
    log: [...s.log],
    events: [...s.events],
    rejectedTrades: [...s.rejectedTrades],
    chanceDeck: [...s.chanceDeck],
    communityDeck: [...s.communityDeck],
    removedCards: s.removedCards
      ? { chance: [...s.removedCards.chance], community: [...s.removedCards.community] }
      : undefined,
    pending: s.pending
      ? s.pending.type === "auction"
        ? { ...s.pending, passed: [...s.pending.passed] }
        : { ...s.pending }
      : null,
    trade: s.trade
      ? { ...s.trade, tilesFrom: [...s.trade.tilesFrom], tilesTo: [...s.trade.tilesTo] }
      : null,
    dice: s.dice ? [...s.dice] : null,
    lastCard: s.lastCard ? { ...s.lastCard } : null,
    lastMove: s.lastMove ? { ...s.lastMove } : null,
    worldEvent: s.worldEvent ? { ...s.worldEvent } : null,
    director: { ...s.director },
    stats: s.stats ? s.stats.map((x) => ({ ...x })) : undefined,
  };
}

function log(s: GameState, msg: string) {
  s.log.push(msg);
  s.logSeq += 1;
  if (s.log.length > 300) s.log.splice(0, s.log.length - 300);
}

/** Append a structured event; the presentation layer reads these instead of parsing the log. */
function emit(s: GameState, ev: GameEvent) {
  s.events.push(ev);
}

export function currentPlayer(s: GameState): Player {
  return s.players[s.current];
}

function alivePlayers(s: GameState): Player[] {
  return s.players.filter((p) => !p.bankrupt);
}

export function ownedTiles(s: GameState, playerId: number): number[] {
  const out: number[] = [];
  s.tiles.forEach((t, i) => {
    if (t.owner === playerId) out.push(i);
  });
  return out;
}

export function ownsGroup(s: GameState, playerId: number, group: string): boolean {
  return groupIndices(group as never).every((i) => s.tiles[i].owner === playerId);
}

function countOwned(s: GameState, playerId: number, kind: "railroad" | "utility"): number {
  return BOARD.filter((t) => t.kind === kind && s.tiles[t.index].owner === playerId).length;
}

/** Net worth: cash + mortgage value of properties + half-price value of buildings */
export function netWorth(s: GameState, p: Player): number {
  let v = p.cash;
  for (const i of ownedTiles(s, p.id)) {
    const t = tileAt(i);
    const ts = s.tiles[i];
    v += mortgageValue(i);
    if (t.kind === "street") {
      const hc = t.houseCost ?? 0;
      // every building level is worth half its build cost; a fortress (5) counts as 5 levels, like maxRaisable
      v += (Math.min(ts.houses, 5) * hc) / 2;
    }
  }
  return v;
}

/** Maximum cash a player can raise in an emergency (half-price buildings + unmortgaged properties) */
export function maxRaisable(s: GameState, p: Player): number {
  let v = 0;
  for (const i of ownedTiles(s, p.id)) {
    const t = tileAt(i);
    const ts = s.tiles[i];
    if (t.kind === "street") {
      const hc = t.houseCost ?? 0;
      const n = ts.houses === 5 ? 5 : ts.houses;
      v += (n * hc) / 2;
      if (!ts.mortgaged) v += mortgageValue(i);
    } else if (!ts.mortgaged) {
      v += mortgageValue(i);
    }
  }
  return v;
}

export function rentOf(s: GameState, tileIndex: number): number {
  const t = tileAt(tileIndex);
  const ts = s.tiles[tileIndex];
  if (ts.owner === null || ts.mortgaged) return 0;
  let rent = 0;
  if (t.kind === "street") {
    const rents = t.rents!;
    if (ts.houses === 0) {
      rent = ownsGroup(s, ts.owner, t.group!) ? rents[0] * 2 : rents[0];
    } else {
      rent = rents[Math.min(ts.houses, 5)];
    }
  } else if (t.kind === "railroad") {
    rent = 25 * 2 ** (countOwned(s, ts.owner, "railroad") - 1);
  } else if (t.kind === "utility") {
    const mult = countOwned(s, ts.owner, "utility") === 2 ? 10 : 4;
    rent = mult * s.diceSum;
  }
  const rentCap = rulesOf(s).rentCap;
  return rentCap === null ? rent : Math.min(rent, rentCap);
}

// ---------------------------------------------------------------- Payments / bankruptcy

/** Credit the receiving party (null = bank) */
function credit(s: GameState, creditorId: number | null, amount: number) {
  if (creditorId !== null) s.players[creditorId].cash += amount;
}

/** Automatic liquidation: when a forced payment cannot be met, sell buildings first, then mortgage (used for non-current players) */
function autoRaise(s: GameState, p: Player, amount: number) {
  let guard = 0;
  while (p.cash < amount && guard++ < 200) {
    const sellable = ownedTiles(s, p.id)
      .filter((i) => canSellHouse(s, p, i))
      .sort((a, b) => (tileAt(b).houseCost ?? 0) - (tileAt(a).houseCost ?? 0));
    if (sellable.length > 0) {
      const idx = sellable[0];
      const t = tileAt(idx);
      s.tiles[idx].houses -= 1;
      p.cash += Math.floor(t.houseCost! / 2);
      emit(s, { type: "sellBuilding", player: p.id, tile: idx, level: s.tiles[idx].houses });
      log(s, `${p.name} bị buộc phải bán một công trình ở ${t.name} để trả nợ.`);
      continue;
    }
    const mortgageable = ownedTiles(s, p.id)
      .filter((i) => canMortgage(s, p, i))
      .sort((a, b) => (tileAt(a).price ?? 0) - (tileAt(b).price ?? 0));
    if (mortgageable.length > 0) {
      const i = mortgageable[0];
      s.tiles[i].mortgaged = true;
      p.cash += mortgageValue(i);
      log(s, `${p.name} bị buộc phải thế chấp ${tileAt(i).name} để trả nợ.`);
      continue;
    }
    break;
  }
}

/**
 * Make payer pay `amount` to creditor (null = bank).
 * With auto=true (forced card payments to non-current players) liquidate automatically and do not
 * suspend a debt; otherwise a shortfall suspends a debt pending manual sales/mortgages, and insolvency
 * bankrupts the player immediately.
 */
function charge(s: GameState, payer: Player, amount: number, creditor: number | null, auto = false) {
  if (amount <= 0) return;
  if (auto && payer.cash < amount) autoRaise(s, payer, amount);
  if (payer.cash >= amount) {
    payer.cash -= amount;
    credit(s, creditor, amount);
    return;
  }
  if (auto || payer.cash + maxRaisable(s, payer) < amount) {
    bankrupt(s, payer, creditor);
    return;
  }
  s.pending = { type: "debt", amount, creditor };
}

/** Bankruptcy liquidation: assets go to the creditor (or back to the bank) */
function bankrupt(s: GameState, p: Player, creditor: number | null) {
  if (s.ringBearer === p.id) loseRing(s);
  p.bankrupt = true;
  p.inJail = false;
  const creditorName = creditor === null ? "Ngân hàng" : s.players[creditor].name;
  log(s, `💥 ${p.name} phá sản, tài sản được chuyển cho ${creditorName}!`);
  emit(s, { type: "bankrupt", player: p.id, creditor });
  if (creditor !== null) {
    s.players[creditor].cash += p.cash;
  }
  p.cash = 0;
  // the field army is disbanded; garrisons are lost with the tiles (the creditor gets empty tiles)
  p.army = [];
  p.buffs = [];
  for (const i of ownedTiles(s, p.id)) {
    const ts = s.tiles[i];
    ts.houses = 0; // all buildings are demolished
    ts.garrison = [];
    ts.stance = "shieldwall";
    if (creditor === null) {
      ts.owner = null;
      ts.mortgaged = false;
      ts.protectedRounds = 0;
    } else {
      ts.owner = creditor; // mortgage status and remaining protection are kept
    }
  }
  s.pending = null;
  checkWinner(s);
}

function declareWinner(
  s: GameState,
  player: number,
  reason: NonNullable<GameState["winReason"]>,
  winnerTeam?: number,
) {
  if (s.winner !== null) return;
  s.winner = player;
  if (winnerTeam !== undefined) s.winnerTeam = winnerTeam;
  s.winReason = reason;
  s.phase = "gameover";
  emit(s, { type: "win", player, reason });
  log(s, `🏆 ${s.players[player].name} đã chiến thắng!`);
}

function checkWinner(s: GameState) {
  const alive = alivePlayers(s);
  if (s.teams) {
    const teams = new Set(alive.map((p) => teamOf(s, p.id)).filter((team): team is number => team !== null));
    if (alive.length > 0 && teams.size === 1) {
      declareWinner(s, alive[0].id, "team", teams.values().next().value as number);
    }
    return;
  }
  if (alive.length === 1 && s.players.length > 1) {
    declareWinner(s, alive[0].id, "bankrupt");
  }
}

/**
 * After a raising action, automatically settle a suspended debt if the player can now pay.
 * Optional debt metadata: `creditorShare` splits the payment between the creditor and the bank (cursed-gold rent),
 * `freesFromJail` releases a player who just paid the jail fine, `jailMoveSteps` moves a player forced out of jail
 * on the third failed roll once the fine is settled.
 */
function settleDebt(s: GameState, p: Player, rng: Rng) {
  if (s.pending?.type !== "debt") return;
  const d = s.pending;
  if (p.cash < d.amount) return;
  p.cash -= d.amount;
  credit(s, d.creditor, d.creditorShare ?? d.amount);
  log(s, `${p.name} đã gom đủ ${d.amount}, khoản nợ được thanh toán.`);
  s.pending = null;
  if (d.freesFromJail && p.inJail) {
    p.inJail = false;
    p.jailTurns = 0;
    emit(s, { type: "freed", player: p.id });
    log(s, `${p.name} đã nộp phạt ${JAIL_FINE} và ra khỏi ngục, có thể gieo xúc xắc.`);
  } else if (d.jailMoveSteps !== undefined && !p.bankrupt) {
    s.phase = "action";
    movePlayer(s, p, d.jailMoveSteps, true, true, rng);
  }
}

// ---------------------------------------------------------------- The One Ring

/** The bearer loses the Ring: it returns to the Chance deck (the card is always re-queued) */
function loseRing(s: GameState) {
  const holder = s.ringBearer;
  if (holder === null) return;
  s.ringBearer = null;
  emit(s, { type: "ring", holder: null, reason: "lost" });
  log(s, `💍 Chiếc Nhẫn rời khỏi ${s.players[holder].name} và trở lại bộ bài Palantír.`);
  abortRingQuestIfNeeded(s);
}

/**
 * Start of the bearer's own turn: pay the corruption toll to the bank, or lose the Ring if unaffordable.
 * The toll is doubled while a ring-destruction quest runs.
 */
function applyRingCorruption(s: GameState) {
  const holder = s.ringBearer;
  if (holder === null) return;
  const p = s.players[holder];
  if (p.inJail) {
    // a jailed player cannot hold the Ring (LUAT-CHOI.md §16); covers old saves / hand-built states
    loseRing(s);
    return;
  }
  const toll = corruptionToll(p, RING_CORRUPTION * (s.ringQuest ? QUEST_CORRUPTION_MULT : 1));
  if (p.cash >= toll) {
    p.cash -= toll;
    emit(s, { type: "ring", holder: p.id, reason: "corruption" });
    log(s, `💍 Chiếc Nhẫn ăn mòn ${p.name}: nộp ${toll} vàng cho Ngân hàng${s.ringQuest ? " (gấp đôi do đang hủy Nhẫn)" : ""}.`);
  } else {
    log(s, `💍 ${p.name} không đủ ${toll} vàng để chịu sự ăn mòn của Chiếc Nhẫn.`);
    loseRing(s);
  }
}

/**
 * Start of a player's own turn: plague is paid to the bank (auto-raising like a forced payment), then every buff
 * loses one turn. Plague bankrupts a player who cannot pay even after liquidation.
 */
function turnStartBuffs(s: GameState, p: Player) {
  const plague = plaguePerTurn(p);
  if (plague > 0 && !p.bankrupt) {
    emit(s, { type: "tax", player: p.id, amount: plague });
    log(s, `🦠 ${p.name} chịu bệnh dịch: nộp ${plague} vàng cho Ngân hàng.`);
    charge(s, p, plague, null, true);
  }
  if (p.bankrupt) return;
  tickBuffs(s, p.id);
}

// ---------------------------------------------------------------- Movement / landing

function sendToJail(s: GameState, p: Player) {
  // Every way into jail (Eye of Sauron, jail cards, three doubles) costs the Ring (LUAT-CHOI.md §16)
  if (s.ringBearer === p.id) loseRing(s);
  const from = p.position;
  p.position = JAIL_INDEX;
  p.inJail = true;
  p.jailTurns = 0;
  s.lastMove = { player: p.id, from, to: JAIL_INDEX };
  s.doublesCount = 0;
  emit(s, { type: "jail", player: p.id });
  log(s, `🚔 ${p.name} bị đưa vào Hầm ngục Dol Guldur!`);
}

function movePlayer(
  s: GameState,
  p: Player,
  steps: number,
  allowGo: boolean,
  viaDice: boolean,
  rng: Rng,
) {
  // dice moves are changed by world events (winter) and by the haste buff
  if (viaDice) steps = Math.max(1, steps + worldStepDelta(s) + buffMoveBonus(p));
  const from = p.position;
  const raw = from + steps;
  const to = ((raw % 40) + 40) % 40;
  p.position = to;
  s.lastMove = { player: p.id, from, to };
  emit(s, {
    type: "move",
    player: p.id,
    from,
    to,
    dice: viaDice && s.dice ? [s.dice[0], s.dice[1]] : null,
  });
  if (allowGo && raw >= 40 && from !== 0) {
    const salary = Math.round((rulesOf(s).passGoSalary + worldFestivalGoBonus(s)) * buffMult(p, "income"));
    p.cash += salary;
    emit(s, { type: "passGo", player: p.id, amount: salary });
    log(s, `${p.name} đi qua Bag End và nhận ${salary} vàng.`);
  }
  resolveLanding(s, p, rng);
  finishLanding(s, p);
}

/** After a landing is fully resolved (no pending choice left), a Ring bearer on the same tile starts a duel. */
function finishLanding(s: GameState, p: Player) {
  if (s.pending || p.inJail || p.bankrupt) return;
  if (s.ringBearer !== null && sameTeam(s, p.id, s.ringBearer)) return;
  startRingDuel(s, p.id);
}

/** Normal rent of the tile the player stands on (half for the Ring bearer). Used by landing and by the payRent action. */
function payRentAt(s: GameState, p: Player) {
  const t = tileAt(p.position);
  const ts = s.tiles[p.position];
  if (ts.owner === null || ts.owner === p.id || sameTeam(s, p.id, ts.owner) || ts.mortgaged) return;
  const owner = s.players[ts.owner];
  let rent = Math.round(rentOf(s, t.index) * worldRentMult(s));
  // sanctuary (buff): the payer owes no rent at all
  rent = Math.round(rent * buffMult(p, "rentPaid"));
  if (rent <= 0) {
    if (buffMult(p, "rentPaid") === 0) log(s, `${p.name} được che chở, không phải trả tiền thuê ở ${t.name}.`);
    return;
  }
  // The Ring grants invisibility: its bearer pays half rent, rounded up
  if (s.ringBearer === p.id) rent = Math.ceil(rent / 2);
  const rentCap = rulesOf(s).rentCap;
  if (rentCap !== null) rent = Math.min(rent, rentCap);
  // cursed gold (buff): the owner receives only a share; the rest goes to the bank
  const received = Math.floor(rent * buffMult(owner, "rentReceived"));
  log(s, `${p.name} dừng chân ở ${t.name}, trả ${rent} vàng tiền thuê cho ${owner.name}.`);
  emit(s, { type: "rent", from: p.id, to: owner.id, tile: t.index, amount: rent });
  bumpStat(s, p.id, "rentPaid", rent);
  bumpStat(s, owner.id, "rentReceived", received);
  if (received === rent) {
    charge(s, p, rent, ts.owner);
  } else if (p.cash >= rent) {
    p.cash -= rent;
    owner.cash += received;
  } else if (p.cash + maxRaisable(s, p) < rent) {
    // insolvent: bankruptcy goes to the creditor (the cursed owner still receives the debtor's assets)
    bankrupt(s, p, received > 0 ? ts.owner : null);
  } else {
    // shortfall with a cursed owner: the full rent is owed to the owner as a debt; the owner's share goes to them
    // and the rest to the bank when the debt is settled (same creditor mechanism as ordinary rent)
    s.pending = {
      type: "debt",
      amount: rent,
      creditor: received > 0 ? ts.owner : null,
      creditorShare: received,
    };
  }
}

function resolveLanding(s: GameState, p: Player, rng: Rng) {
  const t = tileAt(p.position);
  const ts = s.tiles[p.position];
  switch (t.kind) {
    case "go":
    case "jail":
    case "parking":
      break;
    case "gotojail":
      // sendToJail also takes the Ring from a bearer (LUAT-CHOI.md §16)
      sendToJail(s, p);
      break;
    case "tax": {
      // tax tiles scale with the payer's buildings (tax.ts): base + TAX_PER_HOUSE x houses owned
      const q = taxBreakdown(s, p.id, t.taxAmount!);
      log(s, `${p.name} nộp ${t.name}: ${q.total} vàng (cơ bản ${q.base} + thuế công trình ${q.extra} cho ${q.houses} cấp nhà).`);
      emit(s, { type: "tax", player: p.id, amount: q.total, base: q.base, houses: q.houses, perHouse: q.perHouse, extra: q.extra });
      charge(s, p, q.total, null);
      break;
    }
    case "chance":
      drawCard(s, p, "chance", rng);
      break;
    case "community":
      drawCard(s, p, "community", rng);
      break;
    case "street":
    case "railroad":
    case "utility": {
      if (ts.owner === null) {
        if (p.cash >= (t.price ?? 0)) {
          s.pending = { type: "buy", tile: t.index };
        } else {
          log(s, `${p.name} không đủ vàng để mua ${t.name}, tài sản được đem ra đấu giá.`);
          startAuction(s, t.index);
        }
      } else if (ts.owner !== p.id && !sameTeam(s, p.id, ts.owner) && !ts.mortgaged) {
        // Only streets can host garrisons; railroads and utilities always pay rent.
        const owner = ts.owner;
        // sanctuary (buff) on the owner: its tiles cannot be invaded, rent only
        if (t.kind === "street" && !hasBuff(s.players[owner], "sanctuary") && shouldOfferSiege(s, p.id, t.index)) {
          // fog (buff) hides the stance from scouting; elves and heroes of level >= 3 see it for free
          const canSee = scoutsForFree(p) && !hasBuff(s.players[owner], "fog");
          s.pending = {
            type: "siege",
            tile: t.index,
            owner,
            scouted: canSee ? ts.stance : null,
          };
          log(s, `⚔️ ${p.name} đứng trước ${t.name} của ${s.players[owner].name}: trả tiền thuê, do thám hay tấn công?`);
        } else {
          payRentAt(s, p);
        }
      }
      break;
    }
  }
}

// ---------------------------------------------------------------- Cards

function drawCard(s: GameState, p: Player, deck: "chance" | "community", rng: Rng) {
  const queue = deck === "chance" ? s.chanceDeck : s.communityDeck;
  // old saves may lack removedCards; lazily create it on the cloned state
  const removed = s.removedCards ?? (s.removedCards = { chance: [], community: [] });
  const removedList = deck === "chance" ? removed.chance : removed.community;
  if (queue.length === 0) {
    const n = deck === "chance" ? CHANCE_CARDS.length : COMMUNITY_CARDS.length;
    // reshuffling must not reintroduce jail cards already held by a player (they never return to the deck)
    queue.push(...shuffled(n, rng).filter((i) => !removedList.includes(i)));
  }
  const idx = queue.shift()!;
  const card: CardDef = (deck === "chance" ? CHANCE_CARDS : COMMUNITY_CARDS)[idx];
  const deckName = deck === "chance" ? "Palantír" : "Gandalf";
  s.lastCard = { deck, text: card.text };
  emit(s, { type: "card", player: p.id, deck, text: card.text });
  log(s, `🃏 ${p.name} rút thẻ ${deckName}: “${card.text}”`);
  // A jail card leaves the deck for good (held by the player); every other card goes back to the bottom
  if (card.effect.kind === "jailCard") {
    if (!removedList.includes(idx)) removedList.push(idx);
  } else {
    queue.push(idx);
  }

  const e = card.effect;
  switch (e.kind) {
    case "money":
      if (e.amount >= 0) {
        p.cash += e.amount;
      } else {
        charge(s, p, -e.amount, null);
      }
      break;
    case "jail":
      sendToJail(s, p);
      break;
    case "jailCard":
      p.jailCards += 1;
      break;
    case "moveTo": {
      const cur = s.pending; // should not happen; defensive
      if (!cur) movePlayer(s, p, (e.tile - p.position + 40) % 40 || 0, true, false, rng);
      break;
    }
    case "moveBack":
      movePlayer(s, p, -e.steps, false, false, rng);
      break;
    case "taxHouses": {
      // tax cards scale with buildings too (tax.ts): base + perHouse x houses owned
      const q = taxBreakdown(s, p.id, e.base, e.perHouse);
      if (q.total > 0) {
        log(s, `${p.name} phải nộp thuế ${q.total} vàng (cơ bản ${q.base} + ${q.extra} theo ${q.houses} cấp công trình).`);
        emit(s, { type: "tax", player: p.id, amount: q.total, base: q.base, houses: q.houses, perHouse: q.perHouse, extra: q.extra });
        charge(s, p, q.total, null);
      }
      break;
    }
    case "collectEach":
      for (const q of alivePlayers(s)) {
        if (q.id === p.id) continue;
        charge(s, q, e.amount, p.id, true);
      }
      break;
    case "payEach":
      for (const q of alivePlayers(s)) {
        if (q.id === p.id) continue;
        charge(s, p, e.amount, q.id, true);
        if (p.bankrupt) break;
      }
      break;
    case "ring": {
      const holder = s.ringBearer;
      if (holder === null) {
        s.ringBearer = p.id;
        emit(s, { type: "ring", holder: p.id, reason: "found" });
        log(s, `💍 ${p.name} đã nhặt được Chiếc Nhẫn Duy Nhất!`);
      } else if (holder === p.id) {
        log(s, `💍 ${p.name} vẫn đang giữ Chiếc Nhẫn.`);
      } else {
        s.ringBearer = p.id;
        emit(s, { type: "ring", holder: p.id, reason: "stolen" });
        log(s, `💍 ${p.name} đã cướp Chiếc Nhẫn từ tay ${s.players[holder].name}!`);
        abortRingQuestIfNeeded(s); // the previous holder's quest dies with the Ring
      }
      break;
    }
    case "buff":
      addBuff(s, p.id, e.buff, e.rounds, deckName);
      break;
    case "worldEvent":
      startWorldEvent(s, e.id);
      break;
  }
}

// ---------------------------------------------------------------- Auction

function startAuction(s: GameState, tile: number) {
  const next = nextBidder(s, s.players[s.current].id, [], null);
  s.pending = { type: "auction", tile, bid: 0, bidder: null, passed: [], turn: next ?? -1 };
  log(s, `🔨 ${tileAt(tile).name} được đem ra đấu giá!`);
  if (next === null) {
    log(s, "Không ai có thể tham gia đấu giá, tài sản bị bỏ hoang.");
    s.pending = null;
  }
}

function nextBidder(
  s: GameState,
  afterId: number,
  passed: number[],
  bidder: number | null,
): number | null {
  const n = s.players.length;
  for (let k = 1; k <= n; k++) {
    const cand = s.players[(afterId + k) % n];
    if (cand.bankrupt || passed.includes(cand.id)) continue;
    return cand.id;
  }
  return bidder;
}

function resolveAuction(s: GameState, a: Extract<Pending, { type: "auction" }>, rng: Rng) {
  if (a.bidder !== null) {
    const winner = s.players[a.bidder];
    winner.cash -= a.bid;
    s.tiles[a.tile].owner = winner.id;
    emit(s, { type: "buy", player: winner.id, tile: a.tile, price: a.bid });
    log(s, `🔨 ${winner.name} đấu giá thành công ${tileAt(a.tile).name} với ${a.bid} vàng!`);
    startProtection(s, a.tile, rng);
  } else {
    log(s, `${tileAt(a.tile).name} không ai nhận, vẫn thuộc về Ngân hàng.`);
  }
  s.pending = null;
}

// ---------------------------------------------------------------- Build validation

export function canBuild(s: GameState, p: Player, tile: number): boolean {
  const t = tileAt(tile);
  const ts = s.tiles[tile];
  if (t.kind !== "street" || ts.owner !== p.id || ts.houses >= 5) return false;
  if (!ownsGroup(s, p.id, t.group!)) return false;
  const group = groupIndices(t.group!);
  if (group.some((i) => s.tiles[i].mortgaged)) return false;
  const min = Math.min(...group.map((i) => s.tiles[i].houses));
  if (ts.houses !== min) return false; // even building
  if (p.cash < buildCostOf(p, t.houseCost ?? 0)) return false;
  return true;
}

export function canSellHouse(s: GameState, p: Player, tile: number): boolean {
  const t = tileAt(tile);
  const ts = s.tiles[tile];
  if (t.kind !== "street" || ts.owner !== p.id || ts.houses <= 0) return false;
  // even selling, judged over the streets of this group that the player owns (a captured tile may keep its
  // fortress while another player holds the rest of the group)
  const max = Math.max(...groupIndices(t.group!).filter((i) => s.tiles[i].owner === p.id).map((i) => s.tiles[i].houses));
  return ts.houses === max;
}

export function canMortgage(s: GameState, p: Player, tile: number): boolean {
  const t = tileAt(tile);
  const ts = s.tiles[tile];
  if (ts.owner !== p.id || ts.mortgaged) return false;
  if (t.kind === "street" && groupIndices(t.group!).some((i) => s.tiles[i].owner === p.id && s.tiles[i].houses > 0))
    return false; // the player's own buildings in the group must be sold first
  return true;
}

// ---------------------------------------------------------------- War helpers

/**
 * Build/sell/mortgage/unmortgage: allowed in the roll and action phases (before or after the dice, as in standard
 * Monopoly and matching the HUD buttons), or while raising funds for a suspended debt (e.g. the jail fine).
 * Refused when the game is over, the current player is bankrupt, a trade is pending, or another decision is pending
 * (buy / auction / siege / ringDuel); a pending debt is the only pending state that still allows asset management.
 */
function canManageAssets(s: GameState): boolean {
  if (s.phase === "gameover" || currentPlayer(s).bankrupt) return false;
  if (s.trade) return false;
  if (s.pending && s.pending.type !== "debt") return false;
  return s.phase === "roll" || s.phase === "action" || s.pending?.type === "debt";
}

/** Why the current player cannot take a hero action right now (null = allowed). */
function actionGate(s: GameState, allowTimeUp = false): string | null {
  if (allowTimeUp) {
    return s.phase === "setup" || s.phase === "gameover" ? "Ván chưa bắt đầu hoặc đã kết thúc." : null;
  }
  if (s.pending) return "Đang có lựa chọn chờ xử lý.";
  if (s.trade) return "Đang có đề nghị giao dịch chờ xử lý.";
  if (s.phase !== "action") return "Chỉ làm việc này được trong lượt hành động.";
  if (currentPlayer(s).bankrupt) return "Người chơi đã phá sản.";
  return null;
}

/**
 * Advances to the next living player and starts their turn. Handles the round change (protection, Nazgûl, ring
 * quest) when the turn order wraps around, and consumes Eye-of-Sauron skips (a skipped player gets no PP and
 * no corruption; the loop keeps going until a player who may act is found).
 */
function advanceTurn(s: GameState, rng: Rng): void {
  // a card belongs to the turn that drew it: never leak it into the next turn (CardToast reads events, CardModal lastCard)
  s.lastCard = null;
  const n = s.players.length;
  let from = s.current;
  for (let guard = 0; guard < n * 10; guard++) {
    let idx = from;
    for (let k = 1; k <= n; k++) {
      const cand = (from + k) % n;
      if (!s.players[cand].bankrupt) {
        idx = cand;
        break;
      }
    }
    if (idx <= from) {
      // a full round has passed
      s.turnNumber += 1;
      tickProtection(s);
      tickSpellCooldowns(s);
      tickUltimateCooldowns(s);
      tickWorldEvent(s);
      garrisonLevy(s);
      moveNazgul(s, rng); // one 2d6 move per round change; quest and darkness multiply the total
      tickRingQuest(s);
      if (s.phase === "gameover") return;
      raceRoundStart(s);
      directorRoundStart(s, rng);
    }
    const next = s.players[idx];
    if (next.skipTurns > 0) {
      next.skipTurns -= 1;
      log(s, `${next.name} bị Thị Kiến Palantír, mất lượt này.`);
      from = idx;
      continue;
    }
    s.current = idx;
    s.phase = "roll";
    s.dice = null;
    s.doublesCount = 0;
    s.jailFreedByDouble = false;
    s.rejectedTrades = [];
    log(s, `—— Đến lượt ${next.name} (vòng ${s.turnNumber}) ——`);
    beginOwnTurn(s, idx);
    // Ring corruption is charged at the start of the bearer's own turn
    if (s.ringBearer === idx) applyRingCorruption(s);
    // timed effects: plague is paid, then every buff loses one of its turns
    if (isGameOver(s)) return;
    turnStartBuffs(s, next);
    if (isGameOver(s)) return;
    if (next.bankrupt) {
      from = idx;
      continue; // bankrupted by plague: pass the turn on
    }
    return;
  }
}

/**
 * Local militia: at every round change each owned, unmortgaged street whose garrison is below capacity gains
 * GARRISON_LEVY_PER_ROUND of the cheapest unit of its biome (up to capacity). Paid recruiting still buys better units.
 */
function garrisonLevy(s: GameState): void {
  let tiles = 0;
  let units = 0;
  s.tiles.forEach((t, i) => {
    if (t.owner === null || t.mortgaged) return;
    const zone = zoneOfTile(i);
    if (!zone) return;
    const room = garrisonCapacity(t.houses) - squadsTotal(t.garrison);
    if (room <= 0) return;
    const cheapest = recruitableUnits(zone).slice().sort((a, b) => a.cost - b.cost)[0];
    const n = Math.min(GARRISON_LEVY_PER_ROUND, room);
    t.garrison = mergeSquad(t.garrison, cheapest.id, n);
    emit(s, { type: "recruit", player: t.owner, tile: i, unit: cheapest.id, count: n, to: "garrison" });
    tiles += 1;
    units += n;
  });
  if (tiles > 0) log(s, `🛡️ Dân quân địa phương bổ sung ${units} binh cho ${tiles} đồn trú.`);
}

/**
 * Garrisons that exceed their fortress capacity (after a sale, an earthquake or a bankruptcy) shed the overflow:
 * the units return to the field army while it has room, the rest are disbanded. Also clears garrisons of unowned tiles.
 */
function trimOverflow(s: GameState): void {
  for (const t of s.tiles) {
    if (t.owner === null) {
      if (t.garrison.length) t.garrison = [];
      continue;
    }
    const total = squadsTotal(t.garrison);
    const cap = garrisonCapacity(t.houses);
    if (total <= cap) continue;
    const p = s.players[t.owner];
    const { left, taken } = takeUnits(t.garrison, total - cap, false);
    t.garrison = left;
    const overflow = squadsTotal(taken);
    const room = Math.max(0, heroArmyCapacity() - squadsTotal(p.army));
    const back = Math.min(overflow, room);
    const kept = takeUnits(taken, overflow - back, false).left;
    for (const q of kept) p.army = mergeSquad(p.army, q.unit, q.count);
    log(s, `${p.name}: đồn trú vượt sức chứa, ${back} binh quay về đạo quân, ${overflow - back} binh giải tán.`);
  }
}

/** Validates an invade order against the pending siege; returns the refusal reason or null. */
function invadeGate(s: GameState, p: Player, tactic: string): string | null {
  if (worldInvadeBlocked(s)) return "Hiệp ước Elrond đang có hiệu lực: không ai được xâm lược ô của người khác.";
  const pd = s.pending;
  if (pd?.type !== "siege") return "Không có cuộc vây hãm để tấn công.";
  if (!(tactic in TACTIC_VS_STANCE)) return "Thế công không hợp lệ.";
  if (p.position !== pd.tile) return "Phải đứng trên ô bị vây hãm.";
  const ts = s.tiles[pd.tile];
  if (ts.owner !== pd.owner || ts.owner === p.id) return "Ô này không còn thuộc đối thủ.";
  if (sameTeam(s, p.id, pd.owner)) return "Không thể xâm lược đất của đồng đội.";
  if (ts.protectedRounds > 0 || ts.mortgaged) return "Ô đang được bảo hộ hoặc thế chấp.";
  if (armyTotal(p.army) < 1) return "Đạo quân của bạn trống.";
  return null;
}

/** After a siege is settled (rent paid or captured), a Ring bearer standing on the same tile starts a duel. */
function afterSiege(s: GameState, p: Player) {
  finishLanding(s, p);
}

// ---------------------------------------------------------------- Main dispatch

const SPELL_IDS_OK: readonly string[] = SPELL_IDS;
const STANCES_OK: readonly string[] = ["shieldwall", "counter", "skirmish"];
const TACTICS_OK: readonly string[] = ["charge", "flank", "barrage"];

/** Tile index on the 40-tile board */
function isTileIndex(n: unknown): n is number {
  return typeof n === "number" && Number.isInteger(n) && n >= 0 && n < 40;
}

/** Shape check of an action: malformed input (out-of-range tile, NaN amount, unknown id) is ignored, never applied. */
function isWellFormed(a: Action): boolean {
  switch (a.type) {
    case "buy":
      return a.houses === undefined || (Number.isInteger(a.houses) && a.houses >= 0 && a.houses <= 4);
    case "timeUp":
      return true;
    case "auctionBid":
      return Number.isInteger(a.amount) && Math.abs(a.amount) < 1e9;
    case "build":
    case "sellHouse":
    case "mortgage":
    case "unmortgage":
      return isTileIndex(a.tile);
    case "recruit":
      return (
        Object.prototype.hasOwnProperty.call(UNITS, a.unit) &&
        Number.isInteger(a.count) &&
        a.count >= 1 &&
        a.count <= 99 &&
        (a.to === "army" || a.to === "garrison")
      );
    case "setStance":
      return STANCES_OK.includes(a.stance);
    case "invade":
      return TACTICS_OK.includes(a.tactic);
    case "cast":
      return (
        SPELL_IDS_OK.includes(a.spell) &&
        (a.targetTile === undefined || isTileIndex(a.targetTile)) &&
        (a.targetPlayer === undefined || Number.isInteger(a.targetPlayer))
      );
    case "ultimate":
      return a.targetPlayer === undefined || Number.isInteger(a.targetPlayer);
    case "proposeTrade": {
      const o = a.offer as Partial<TradeOffer> | null | undefined;
      if (!o || typeof o !== "object") return false;
      const money = (x: unknown) => typeof x === "number" && Number.isInteger(x) && x >= 0 && x < 1e9;
      return (
        Number.isInteger(o.from) &&
        Number.isInteger(o.to) &&
        money(o.cashFrom) &&
        money(o.cashTo) &&
        Array.isArray(o.tilesFrom) &&
        Array.isArray(o.tilesTo) &&
        o.tilesFrom.every(isTileIndex) &&
        o.tilesTo.every(isTileIndex)
      );
    }
    default:
      return true;
  }
}

/** The state fields that are bookkeeping only: a refused action still resets `events` and appends a log line. */
function stateFingerprint(s: GameState): string {
  return JSON.stringify({ ...s, events: [], eventSeq: 0, log: [], logSeq: 0 });
}

/**
 * True when `next` differs from `prev` in gameplay state (the action was accepted and had an effect).
 * Ignores the per-action event batch (events / eventSeq) and the log bookkeeping (log / logSeq), so a refused
 * action (which returns a fresh copy with the events reset and a refusal line logged) reports false.
 * Use this instead of comparing whole-state JSON in the AI guard, the network host and tests.
 */
export function actionChangedState(prev: GameState, next: GameState): boolean {
  if (prev === next) return false;
  return stateFingerprint(prev) !== stateFingerprint(next);
}

export function applyAction(prev: GameState, action: Action, rng: Rng): GameState {
  if (prev.phase === "gameover") return prev;
  const s = clone(prev);
  s.events = []; // events describe only this action
  if (!isWellFormed(action)) return s; // malformed input: nothing happens
  const p = currentPlayer(s);

  switch (action.type) {
    case "timeUp": {
      if (!s.rules || s.rules.gameMinutes === null) {
        log(s, "Ván này không giới hạn thời gian.");
        break;
      }
      const gate = actionGate(s, true);
      if (gate) {
        log(s, gate);
        break;
      }
      if (s.teams) {
        const winner = richestTeamWinner(s);
        declareWinner(s, winner.player, "timeUp", winner.team);
        log(s, `⏱️ Hết giờ ván đấu, ${teamName(winner.team)} có tổng tài sản ròng cao nhất chiến thắng.`);
      } else {
        declareWinner(s, richestWinner(s), "timeUp");
        log(s, "⏱️ Hết giờ ván đấu, người có tài sản ròng cao nhất chiến thắng.");
      }
      break;
    }

    case "roll": {
      if (s.phase !== "roll" || s.pending || s.trade) break;
      if (p.bankrupt) {
        // a bankrupt player cannot roll: their turn passes at once so the table keeps moving
        advanceTurn(s, rng);
        break;
      }
      // the previous turn's card must not stay on screen once the next roll starts
      s.lastCard = null;
      const d1 = 1 + Math.floor(rng() * 6);
      const d2 = 1 + Math.floor(rng() * 6);
      s.dice = [d1, d2];
      s.diceSum = d1 + d2;
      const isDouble = d1 === d2;
      log(s, `🎲 ${p.name} tung ${d1} + ${d2}${isDouble ? " (đôi)" : ""}`);

      if (p.inJail) {
        if (isDouble) {
          p.inJail = false;
          p.jailTurns = 0;
          s.jailFreedByDouble = true; // escaping by doubles moves the player but gives no extra roll (standard Monopoly)
          emit(s, { type: "freed", player: p.id });
          log(s, `${p.name} tung được đôi, thoát khỏi ngục!`);
          s.phase = "action";
          movePlayer(s, p, d1 + d2, true, true, rng);
        } else {
          p.jailTurns += 1;
          if (p.jailTurns >= MAX_JAIL_TURNS) {
            log(s, `${p.name} ba lần không tung được đôi, bắt buộc nộp phạt ${JAIL_FINE} để ra tù.`);
            p.inJail = false;
            p.jailTurns = 0;
            emit(s, { type: "freed", player: p.id });
            charge(s, p, JAIL_FINE, null);
            if (p.bankrupt) {
              if (s.winner === null) s.phase = "action"; // let the turn end normally (a decided game stays over)
            } else {
              s.phase = "action";
              const debt = s.pending as Pending | null; // charge may suspend a debt; avoid TS narrowing
              if (debt?.type === "debt") {
                // the fine is owed: the forced move happens once the debt is settled (see settleDebt)
                debt.jailMoveSteps = d1 + d2;
              } else {
                movePlayer(s, p, d1 + d2, true, true, rng);
              }
            }
          } else {
            log(s, `${p.name} chưa tung được đôi (lần ${p.jailTurns}), tiếp tục chịu giam.`);
            // one roll per jail turn: a failed attempt ends the roll phase (the turn moves on via endTurn)
            s.phase = "action";
          }
        }
        break;
      }

      if (isDouble) {
        s.doublesCount += 1;
        if (s.doublesCount >= 3) {
          log(s, `${p.name} tung đôi liên tiếp ba lần, bị đưa vào ngục!`);
          sendToJail(s, p);
          s.phase = "action";
          break;
        }
      } else {
        s.doublesCount = 0;
      }
      s.phase = "action";
      movePlayer(s, p, d1 + d2, true, true, rng);
      break;
    }

    case "buy": {
      if (s.pending?.type !== "buy") break;
      const t = tileAt(s.pending.tile);
      const houses = rulesOf(s).buyWithHouses ? (action.houses ?? 0) : 0;
      if (houses > 0) {
        if (t.kind !== "street") break;
        const firstRound = s.turnNumber <= alivePlayers(s).length;
        if (houses > (firstRound ? 2 : 4)) break;
      }
      const totalPrice = (t.price ?? 0) + houses * (t.houseCost ?? 0);
      if (p.cash < totalPrice) break;
      p.cash -= totalPrice;
      s.tiles[t.index].owner = p.id;
      s.tiles[t.index].houses = houses;
      emit(s, { type: "buy", player: p.id, tile: t.index, price: totalPrice });
      log(
        s,
        houses > 0
          ? `🏠 ${p.name} mua ${t.name} và xây ${houses} cấp với tổng giá ${totalPrice} vàng.`
          : `🏠 ${p.name} mua ${t.name} với giá ${t.price} vàng.`,
      );
      s.pending = null;
      startProtection(s, t.index, rng);
      break;
    }

    case "declineBuy": {
      if (s.pending?.type !== "buy") break;
      const tile = s.pending.tile;
      log(s, `${p.name} từ chối mua ${tileAt(tile).name}.`);
      startAuction(s, tile);
      break;
    }

    case "auctionBid": {
      if (s.pending?.type !== "auction") break;
      const a = s.pending;
      const bidder = s.players[a.turn];
      if (!bidder || bidder.bankrupt) break;
      const min = a.bid + AUCTION_INCREMENT;
      const amount = Math.max(action.amount, min);
      if (bidder.cash < amount) break;
      a.bid = amount;
      a.bidder = bidder.id;
      log(s, `${bidder.name} trả giá ${amount}.`);
      const next = nextBidder(s, bidder.id, a.passed, a.bidder);
      if (next === null || next === bidder.id) {
        resolveAuction(s, a, rng);
      } else {
        a.turn = next;
      }
      break;
    }

    case "auctionPass": {
      if (s.pending?.type !== "auction") break;
      const a = s.pending;
      const passer = s.players[a.turn];
      if (!passer) break;
      a.passed.push(passer.id);
      log(s, `${passer.name} bỏ cuộc đấu giá.`);
      const remaining = alivePlayers(s).filter((q) => !a.passed.includes(q.id));
      if (remaining.length === 0 || (remaining.length === 1 && a.bidder === remaining[0].id)) {
        resolveAuction(s, a, rng);
      } else {
        const next = nextBidder(s, passer.id, a.passed, a.bidder);
        if (next === null || (a.bidder === null && remaining.every((q) => a.passed.includes(q.id)))) {
          resolveAuction(s, a, rng);
        } else if (next !== null) {
          a.turn = next;
        }
      }
      break;
    }

    case "build": {
      // allowed before or after the dice (roll/action); no building while a debt is pending either
      if (!canManageAssets(s)) break;
      if (p.bankrupt || s.pending || s.trade) break;
      if (!canBuild(s, p, action.tile)) break;
      const t = tileAt(action.tile);
      const cost = buildCostOf(p, t.houseCost!);
      p.cash -= cost;
      s.tiles[action.tile].houses += 1;
      const level = s.tiles[action.tile].houses;
      const what = level === 5 ? "khách sạn (thành trì)" : "công trình";
      emit(s, { type: "build", player: p.id, tile: action.tile, level });
      log(s, `🏗️ ${p.name} xây một ${what} ở ${t.name} (chi ${cost} vàng).`);
      settleDebt(s, p, rng);
      break;
    }

    case "sellHouse": {
      if (!canManageAssets(s)) break;
      if (!canSellHouse(s, p, action.tile)) break;
      const t = tileAt(action.tile);
      s.tiles[action.tile].houses -= 1;
      p.cash += Math.floor(t.houseCost! / 2);
      emit(s, { type: "sellBuilding", player: p.id, tile: action.tile, level: s.tiles[action.tile].houses });
      log(s, `${p.name} bán một công trình ở ${t.name} (thu về ${Math.floor(t.houseCost! / 2)} vàng).`);
      settleDebt(s, p, rng);
      break;
    }

    case "mortgage": {
      if (!canManageAssets(s)) break;
      if (!canMortgage(s, p, action.tile)) break;
      s.tiles[action.tile].mortgaged = true;
      p.cash += mortgageValue(action.tile);
      log(s, `📜 ${p.name} thế chấp ${tileAt(action.tile).name}, nhận ${mortgageValue(action.tile)} vàng.`);
      settleDebt(s, p, rng);
      break;
    }

    case "unmortgage": {
      if (!canManageAssets(s)) break;
      const ts = s.tiles[action.tile];
      if (ts.owner !== p.id || !ts.mortgaged || s.pending) break;
      const cost = unmortgageCost(action.tile);
      if (p.cash < cost) break;
      p.cash -= cost;
      ts.mortgaged = false;
      log(s, `${p.name} chuộc lại ${tileAt(action.tile).name} (trả ${cost} vàng).`);
      settleDebt(s, p, rng);
      break;
    }

    case "payJailFine": {
      if (s.phase !== "roll" || !p.inJail || s.pending) break;
      charge(s, p, JAIL_FINE, null);
      if (p.bankrupt) break;
      const raisedDebt = s.pending as Pending | null; // charge may suspend a debt; avoid TS narrowing
      if (raisedDebt?.type === "debt") {
        // the fine is suspended as a debt: the player is released once it is settled (see settleDebt)
        raisedDebt.freesFromJail = true;
      } else {
        p.inJail = false;
        p.jailTurns = 0;
        emit(s, { type: "freed", player: p.id });
        log(s, `${p.name} nộp phạt ${JAIL_FINE} và ra khỏi ngục, có thể gieo xúc xắc.`);
      }
      break;
    }

    case "useJailCard": {
      if (s.phase !== "roll" || !p.inJail || p.jailCards <= 0 || s.pending) break;
      p.jailCards -= 1;
      p.inJail = false;
      p.jailTurns = 0;
      emit(s, { type: "freed", player: p.id });
      log(s, `${p.name} dùng thẻ thoát ngục để ra khỏi ngục.`);
      break;
    }

    case "proposeTrade": {
      if (s.pending || s.trade) break;
      if (validTrade(s, action.offer)) {
        s.trade = action.offer;
        log(
          s,
          `🤝 ${s.players[action.offer.from].name} đề nghị giao dịch với ${s.players[action.offer.to].name}.`,
        );
      }
      break;
    }

    case "acceptTrade": {
      if (!s.trade) break;
      // the offer was checked when proposed; re-check (cash and ownership) before moving anything
      if (validTrade(s, s.trade)) executeTrade(s, s.trade);
      else log(s, "Đề nghị giao dịch không còn hợp lệ và bị hủy.");
      s.trade = null;
      break;
    }

    case "rejectTrade": {
      if (!s.trade) break;
      log(s, `${s.players[s.trade.to].name} từ chối giao dịch.`);
      s.rejectedTrades.push(tradeKey(s.trade));
      s.trade = null;
      break;
    }

    case "endTurn": {
      if (s.phase !== "action" || s.pending || s.trade) break;
      s.lastCard = null;
      // doubles and not jailed -> roll again (but escaping jail with doubles gives no extra roll)
      if (s.dice && s.dice[0] === s.dice[1] && !p.inJail && !p.bankrupt && !s.jailFreedByDouble) {
        s.phase = "roll";
        log(s, `${p.name} tung đôi, được đi thêm một lượt!`);
        break;
      }
      // Thời Gian Ngưng Đọng: an extra turn right away (no round change, no plague/buff tick)
      if ((p.extraTurns ?? 0) > 0 && !p.bankrupt) {
        p.extraTurns = (p.extraTurns ?? 0) - 1;
        s.phase = "roll";
        s.dice = null;
        s.doublesCount = 0;
        s.jailFreedByDouble = false;
        beginOwnTurn(s, p.id);
        log(s, `⏳ ${p.name} đi thêm một lượt nhờ Thời Gian Ngưng Động.`);
        break;
      }
      advanceTurn(s, rng);
      break;
    }

    // ---- war system (DESIGN-MECHANICS.md sections 2-8). Refusals log a Vietnamese reason and leave the game unchanged.

    case "recruit": {
      const gate = actionGate(s);
      if (gate) {
        log(s, gate);
        break;
      }
      // war (world event): recruit prices are discounted. The discount is credited before recruit() checks and pays,
      // so the net payment is the discounted price; it is taken back if the recruit is refused.
      const unitCost = UNITS[action.unit]?.cost ?? 0;
      const count = Math.max(0, Math.floor(action.count));
      const discount = Math.floor(unitCost * count * (1 - worldRecruitMult(s)));
      p.cash += discount;
      const err = recruit(s, p.id, action.unit, action.count, action.to);
      if (err) {
        p.cash -= discount;
        log(s, err);
      }
      break;
    }

    case "setStance": {
      const err = actionGate(s) ?? setStance(s, p.id, action.stance);
      if (err) log(s, err);
      break;
    }

    case "scout": {
      if (s.pending?.type !== "siege") {
        log(s, "Không có cuộc vây hãm để do thám.");
        break;
      }
      if (hasBuff(s.players[s.pending.owner], "fog")) {
        log(s, "Sương mù che khuất thế trận, không thể do thám.");
        break;
      }
      const err = scout(s, p.id);
      if (err) log(s, err);
      break;
    }

    case "payRent": {
      const pd = s.pending;
      if (pd?.type !== "siege") {
        log(s, "Không có cuộc vây hãm để trả tiền thuê.");
        break;
      }
      if (p.position !== pd.tile) {
        log(s, "Phải đứng trên ô bị vây hãm.");
        break;
      }
      s.pending = null;
      payRentAt(s, p);
      afterSiege(s, p);
      break;
    }

    case "invade": {
      const pd = s.pending;
      const err = invadeGate(s, p, action.tactic);
      if (err || pd?.type !== "siege") {
        log(s, err ?? "Không có cuộc vây hãm để tấn công.");
        break;
      }
      // fog (buff) on the defender: the attacker faces a random stance; the real one is restored if the tile holds
      const tileState = s.tiles[pd.tile];
      const realStance = tileState.stance;
      const fogged = hasBuff(s.players[pd.owner], "fog");
      if (fogged) tileState.stance = FOG_STANCES[Math.floor(rng() * FOG_STANCES.length)];
      let outcome;
      try {
        outcome = invade(s, p.id, action.tactic, rng);
      } catch (e) {
        tileState.stance = realStance;
        log(s, (e as Error).message);
        break;
      }
      if (fogged && outcome.outcome === "held") tileState.stance = realStance;
      if (outcome.rentDue) {
        // the attacker's hero stays on the tile and pays rent
        s.pending = null;
        payRentAt(s, p);
      }
      afterSiege(s, p);
      break;
    }

    case "cast": {
      // refuse before any shadow handling: a pending choice (siege, buy, debt...) must not be skipped by advancing the turn
      if (s.pending || s.trade || (s.phase !== "roll" && s.phase !== "action")) break;
      if (hasBuff(p, "shadow")) {
        // Bóng Mordor: the spell fizzles and the hero's turn is lost (ends at once, so no action can loop)
        log(s, `${p.name} chịu Bóng Mordor, phép thuật tan biến và mất nốt lượt này.`);
        advanceTurn(s, rng);
        break;
      }
      const spellMeta = SPELL_META[action.spell];
      const teammateTarget =
        (spellMeta?.targetKind === "player" && action.targetPlayer !== undefined && sameTeam(s, p.id, action.targetPlayer)) ||
        (spellMeta?.targetKind === "enemyTile" &&
          action.targetTile !== undefined &&
          s.tiles[action.targetTile]?.owner !== null &&
          sameTeam(s, p.id, s.tiles[action.targetTile].owner as number));
      if (teammateTarget) {
        log(s, "Không thể niệm phép gây hại lên đồng đội.");
        break;
      }
      const hadRolled = s.phase === "action";
      // gold price, cooldown and the one-cast limit are checked (and paid) inside castSpell
      const { landed, error } = castSpell(s, p.id, action.spell, action.targetPlayer, action.targetTile, rng);
      if (error) {
        log(s, error);
        break;
      }
      if (landed !== null) {
        // Eagles: the hero flew to `landed` (no pass-Go reward); resolve that landing like any other.
        // Without a roll this turn, a utility rent is charged on a fresh 2d6 roll (there are no dice to reuse).
        if (!hadRolled) s.diceSum = 2 + Math.floor(rng() * 6) + Math.floor(rng() * 6);
        s.phase = "action";
        resolveLanding(s, p, rng);
        finishLanding(s, p);
      }
      break;
    }

    case "ultimate": {
      if (s.pending || s.trade) {
        log(s, "Đang có lựa chọn chờ xử lý.");
        break;
      }
      const err = heroUltimate(s, p.id, action.targetPlayer, rng);
      if (err) log(s, err);
      break;
    }

    case "duelForRing": {
      if (s.pending?.type !== "ringDuel") {
        log(s, "Không có thách đấu giành Chiếc Nhẫn.");
        break;
      }
      resolveRingDuel(s, p.id, rng);
      break;
    }

    case "declineRingDuel": {
      if (!declineRingDuel(s)) log(s, "Không có thách đấu giành Chiếc Nhẫn.");
      break;
    }

    case "destroyRing": {
      const err = actionGate(s) ?? startRingQuest(s, p.id);
      if (err) log(s, err);
      break;
    }
  }
  if (s.winner === null) {
    const instant = checkInstantWin(s);
    if (instant !== null) declareWinner(s, instant.player, instant.reason, instant.team);
  } else if (s.winReason === undefined && s.events.some((event) => event.type === "ringDestroyed")) {
    s.winReason = "ring";
    const winEvent = s.events.find((event): event is Extract<GameEvent, { type: "win" }> => event.type === "win");
    if (winEvent) winEvent.reason = "ring";
  }
  // safety net: a suspended debt whose debtor can now pay (cash arrived by trade, card, aid...) settles at once,
  // otherwise nothing would ever clear it (no pay action exists, only the raising actions settle it)
  if (s.pending?.type === "debt" && !s.players[s.current].bankrupt) settleDebt(s, s.players[s.current], rng);
  syncNazgul(s); // the Nazgûl spawns when a Ring bearer appears and despawns when the Ring is gone
  trimOverflow(s);
  if (s.winner !== null && s.teams && s.winnerTeam === undefined) s.winnerTeam = s.teams[s.winner]; // ring win etc.: the team wins too
  if (s.winner !== null) s.phase = "gameover"; // a decided game never resumes play
  if (s.events.length) s.eventSeq += 1;
  return s;
}

// ---------------------------------------------------------------- Trading

export function validTrade(s: GameState, o: TradeOffer): boolean {
  const from = s.players[o.from];
  const to = s.players[o.to];
  if (!from || !to || from.bankrupt || to.bankrupt || o.from === o.to) return false;
  if (from.cash < o.cashFrom || to.cash < o.cashTo) return false;
  const okTiles = (ids: number[], owner: number) =>
    ids.every(
      (i) =>
        s.tiles[i].owner === owner &&
        !s.tiles[i].mortgaged &&
        s.tiles[i].houses === 0 &&
        groupIndices(tileAt(i).group ?? ("__none__" as never)).every(
          (g) => s.tiles[g].houses === 0,
        ),
    );
  return okTiles(o.tilesFrom, o.from) && okTiles(o.tilesTo, o.to);
}

function executeTrade(s: GameState, o: TradeOffer) {
  const from = s.players[o.from];
  const to = s.players[o.to];
  from.cash -= o.cashFrom;
  to.cash += o.cashFrom;
  to.cash -= o.cashTo;
  from.cash += o.cashTo;
  for (const i of o.tilesFrom) s.tiles[i].owner = o.to;
  for (const i of o.tilesTo) s.tiles[i].owner = o.from;
  log(s, `🤝 Giao dịch hoàn tất: ${from.name} và ${to.name} đã trao đổi.`);
}

export function tradeKey(o: TradeOffer): string {
  const t = (a: number[]) => [...a].sort((x, y) => x - y).join(",");
  return `${o.from}>${o.to}:${o.cashFrom}/${o.cashTo}:${t(o.tilesFrom)}:${t(o.tilesTo)}`;
}
