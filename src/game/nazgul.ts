// Nazgûl and the One Ring (DESIGN-MECHANICS-3.md "Nazgûl"). The Nazgûl exists only while someone holds the Ring.
// Pure: functions MUTATE the GameState in place and emit events. Ring loss/gain helpers are local to this file.
import {
  NAZGUL_ARMY_LOSS,
  NAZGUL_CASH_LOSS,
  NAZGUL_DROP_CHANCE,
  NAZGUL_QUEST_MULT,
  NAZGUL_SPAWN_BEHIND,
  ORODRUIN_TILE,
  RING_QUEST_ROUNDS,
} from "./balance";
import { BOARD } from "./board";
import { emit, log, d6 } from "./ctx";
import { takeFraction } from "./hero";
import { worldNazgulDouble } from "./worldEvents";
import type { GameState, Rng } from "./types";

/** Give the Ring away (or back to the Chance deck) without a holder. Emits ring/lost and aborts a quest. */
function dropRing(s: GameState): void {
  const holder = s.ringBearer;
  if (holder === null) return;
  s.ringBearer = null;
  emit(s, { type: "ring", holder: null, reason: "lost" });
  log(s, `💍 Chiếc Nhẫn rời khỏi ${s.players[holder].name} và trở lại bộ bài Palantír.`);
  abortRingQuestIfNeeded(s);
}

/** Nazgûl strike on the Ring bearer: cash and army losses, then a chance to drop the Ring. */
function nazgulStrike(s: GameState, bearerId: number, rng: Rng): void {
  const p = s.players[bearerId];
  const cashLoss = Math.floor(p.cash * NAZGUL_CASH_LOSS);
  p.cash -= cashLoss;
  const armyLost = takeFraction(p.army, NAZGUL_ARMY_LOSS);
  log(s, `🦇 Nazgûl tấn công ${p.name}: mất ${cashLoss} vàng và ${armyLost} binh sĩ.`);
  if (rng() < NAZGUL_DROP_CHANCE) {
    dropRing(s);
  }
}

/** Nazgûl exists (active) only while a Ring bearer exists and the game is running (see syncNazgul). */
function nazgulAt(s: GameState, bearerId: number): number {
  return s.players[bearerId].position;
}

/**
 * Spawn / despawn the Nazgûl to match the Ring. Called once at the end of every action, so every path that changes the
 * Ring holder (card, duel, drop, bankruptcy, quest win) is covered.
 * - Ring held and the Nazgûl inactive: it spawns on the tile NAZGUL_SPAWN_BEHIND tiles behind the bearer (event spawn:true).
 * - No Ring (or game over) and the Nazgûl active: it despawns (event despawn:true).
 * A Ring changing hands while active keeps the Nazgûl hunting the new bearer (no respawn).
 */
export function syncNazgul(s: GameState): void {
  const n = BOARD.length;
  const hunting = s.ringBearer !== null && s.phase !== "gameover";
  const active = s.nazgul.active === true;
  if (hunting && !active) {
    const bearer = s.players[s.ringBearer as number];
    const tile = (((bearer.position - NAZGUL_SPAWN_BEHIND) % n) + n) % n;
    s.nazgul = { tile, active: true };
    emit(s, { type: "nazgul", from: tile, to: tile, attacked: null, spawn: true });
    log(s, `🦇 Nazgûl xuất hiện tại ${BOARD[tile].name}, lần theo dấu ${bearer.name}.`);
  } else if (!hunting && active) {
    const tile = s.nazgul.tile;
    s.nazgul = { tile, active: false };
    emit(s, { type: "nazgul", from: tile, to: tile, attacked: null, despawn: true });
    log(s, "🦇 Nazgûl biến mất khỏi Trung Địa.");
  }
}

/**
 * Called at every round change (turnNumber increments). While the Nazgûl is active it rolls 2d6 and moves that many
 * tiles toward the Ring bearer (shorter direction). The total is doubled by the ring quest (NAZGUL_QUEST_MULT) and by
 * the darkness world event. It attacks as soon as it reaches or passes the bearer's tile. Inactive: does nothing.
 */
export function moveNazgul(s: GameState, rng: Rng): void {
  const bearerId = s.ringBearer;
  if (!s.nazgul.active || bearerId === null) return;
  const n = BOARD.length;
  const from = s.nazgul.tile;
  const roll: [number, number] = [d6(rng), d6(rng)];
  const mult = (s.ringQuest ? NAZGUL_QUEST_MULT : 1) * (worldNazgulDouble(s) ? 2 : 1);
  const step = (roll[0] + roll[1]) * mult;

  const target = nazgulAt(s, bearerId);
  const fwd = (target - from + n) % n; // steps needed going forward
  const forward = fwd <= n - fwd; // ties go forward
  const dist = forward ? fwd : n - fwd;

  if (step >= dist) {
    // reaches or passes the bearer: strikes on the bearer's tile
    s.nazgul.tile = target;
    emit(s, { type: "nazgul", from, to: target, attacked: bearerId, roll });
    log(s, `🦇 Nazgûl (${roll[0]}+${roll[1]}) đuổi kịp ${s.players[bearerId].name} ở ${BOARD[target].name}!`);
    nazgulStrike(s, bearerId, rng);
    return;
  }

  const to = (((from + (forward ? step : -step)) % n) + n) % n;
  s.nazgul.tile = to;
  emit(s, { type: "nazgul", from, to, attacked: null, roll });
  log(s, `🦇 Nazgûl (${roll[0]}+${roll[1]}) truy đuổi ${s.players[bearerId].name}, đến ${BOARD[to].name}.`);
}

/**
 * Start the ring quest: the Ring bearer must stand on Orodruin (Gorgoroth) and no quest may be running.
 * Returns an error reason or null.
 */
export function startRingQuest(s: GameState, playerId: number): string | null {
  const p = s.players[playerId];
  if (!p || p.bankrupt) return "Người chơi không hợp lệ.";
  if (s.ringBearer !== playerId) return "Chỉ người giữ Chiếc Nhẫn mới có thể hủy Nhẫn.";
  if (p.inJail) return "Không thể hủy Nhẫn khi đang bị giam.";
  if (p.position !== ORODRUIN_TILE) return "Phải đứng tại Orodruin (Gorgoroth) để hủy Nhẫn.";
  if (s.ringQuest) return "Nhiệm vụ hủy Nhẫn đang diễn ra.";
  s.ringQuest = { bearer: playerId, roundsLeft: RING_QUEST_ROUNDS };
  emit(s, { type: "ringQuest", bearer: playerId, roundsLeft: RING_QUEST_ROUNDS });
  log(s, `🔥 ${p.name} bắt đầu hủy Chiếc Nhẫn tại Orodruin! Còn ${RING_QUEST_ROUNDS} vòng.`);
  return null;
}

/**
 * Cancel the ring quest if the bearer no longer holds the Ring or is bankrupt.
 * Returns true if a quest was cancelled.
 */
export function abortRingQuestIfNeeded(s: GameState): boolean {
  const q = s.ringQuest;
  if (!q) return false;
  const bearer = s.players[q.bearer];
  if (s.ringBearer !== q.bearer || !bearer || bearer.bankrupt || bearer.inJail) {
    s.ringQuest = null;
    log(s, `🔥 Nhiệm vụ hủy Nhẫn của ${bearer ? bearer.name : "?"} bị hủy bỏ.`);
    return true;
  }
  return false;
}

/**
 * Called at every round change: the quest loses one round. At zero the bearer wins
 * (ringDestroyed + win events, phase gameover). Aborts first if the bearer lost the Ring.
 */
export function tickRingQuest(s: GameState): void {
  if (!s.ringQuest) return;
  const bearer = s.players[s.ringQuest.bearer];
  if (bearer?.inJail && s.ringBearer === bearer.id) {
    // entering jail forfeits the Ring (LUAT-CHOI.md §16); a jailed bearer can never finish the quest
    dropRing(s);
  }
  if (!s.ringQuest || abortRingQuestIfNeeded(s)) return;
  const bearerId = s.ringQuest.bearer;
  const roundsLeft = s.ringQuest.roundsLeft - 1;
  emit(s, { type: "ringQuest", bearer: bearerId, roundsLeft });
  if (roundsLeft > 0) {
    s.ringQuest = { bearer: bearerId, roundsLeft };
    log(s, `🔥 Hủy Nhẫn: còn ${roundsLeft} vòng.`);
    return;
  }
  s.ringQuest = null;
  s.winner = bearerId;
  s.phase = "gameover";
  emit(s, { type: "ringDestroyed", player: bearerId });
  emit(s, { type: "win", player: bearerId });
  log(s, `🏆 ${s.players[bearerId].name} đã hủy Chiếc Nhẫn và chiến thắng!`);
}

/**
 * Landing on the same tile as the Ring bearer (another player) opens a ringDuel pending for `challenger`.
 * Returns true if the pending was set.
 */
export function startRingDuel(s: GameState, challenger: number): boolean {
  if (s.pending) return false;
  const bearerId = s.ringBearer;
  if (bearerId === null || bearerId === challenger) return false;
  const c = s.players[challenger];
  const b = s.players[bearerId];
  if (!c || !b || c.bankrupt || b.bankrupt) return false;
  if (c.inJail || b.inJail) return false;
  if (c.position !== b.position) return false;
  s.pending = { type: "ringDuel", bearer: bearerId };
  log(s, `💍 ${c.name} gặp ${b.name} trên ${BOARD[b.position].name}: thách đấu giành Chiếc Nhẫn!`);
  return true;
}

/**
 * Resolve the pending ring duel: each side rolls a plain d6 (no level term since the redesign); the challenger wins only with a strictly higher roll.
 * The winner holds the Ring (ring/stolen if it changes hands). Returns the winner id, or null if no duel was pending.
 */
export function resolveRingDuel(s: GameState, challenger: number, rng: Rng): number | null {
  const pend = s.pending;
  if (!pend || pend.type !== "ringDuel") return null;
  const bearerId = s.ringBearer;
  if (bearerId === null || bearerId !== pend.bearer || bearerId === challenger) {
    s.pending = null;
    return null;
  }
  const c = s.players[challenger];
  const b = s.players[bearerId];
  const cRoll = d6(rng);
  const bRoll = d6(rng);
  const winner = cRoll > bRoll ? challenger : bearerId;
  s.pending = null;
  emit(s, { type: "ringDuel", challenger, bearer: bearerId, winner });
  log(s, `⚔️ Thách đấu Nhẫn: ${c.name} (${cRoll}) đấu ${b.name} (${bRoll}). ${s.players[winner].name} giành Chiếc Nhẫn.`);
  if (winner === challenger) {
    s.ringBearer = challenger;
    emit(s, { type: "ring", holder: challenger, reason: "stolen" });
    abortRingQuestIfNeeded(s);
  }
  return winner;
}

/** Decline a pending ring duel. Returns true if a ringDuel pending was cleared. */
export function declineRingDuel(s: GameState): boolean {
  if (s.pending?.type !== "ringDuel") return false;
  s.pending = null;
  log(s, `${s.players[s.current].name} từ chối thách đấu giành Chiếc Nhẫn.`);
  return true;
}
