// Logic thuần cho giao diện chiến tranh: tra cứu đơn vị, dự báo trận đánh, khắc chế, khung bảng bên.
// Tách khỏi WarCommon.tsx (chỉ export component) để Fast Refresh hoạt động đúng.
import { currentPlayer } from "../game/engine";
import { estimateBattle, type BattleInput } from "../game/combat";
import { AI_INVADE_RATIO } from "../game/balance";
import {
  CLASS_LABEL,
  CLASS_MULT,
  STANCE_LABEL,
  TACTIC_VS_STANCE,
  UNITS,
  type UnitDef,
} from "../game/units";
import type { GameState, Pending, Player, Squad, Stance, Tactic, UnitClass } from "../game/types";
import { S } from "./strings";

export type DockKind = "fort" | "hero";
export type SiegePending = Extract<Pending, { type: "siege" }>;

export const TACTICS: readonly Tactic[] = ["charge", "flank", "barrage"];
export const STANCES: readonly Stance[] = ["shieldwall", "counter", "skirmish"];

/** Đơn vị an toàn: id lạ (ví dụ engine triệu hồi) chỉ hiện "❔" thay vì làm vỡ giao diện */
export function unitOf(id: string): UnitDef {
  return (
    UNITS[id] ?? { id, name: id, cls: "inf", power: 0, hp: 0, cost: 0, zones: [], icon: "❔" }
  );
}

/** Người chơi con người đang được điều khiển: người có lượt, hoặc người người đầu tiên còn sống */
export function humanOf(game: GameState): Player | null {
  const cur = currentPlayer(game);
  if (!cur.isAI && !cur.bankrupt) return cur;
  return game.players.find((p) => !p.isAI && !p.bankrupt) ?? null;
}

/** Cổng kiểm soát: có phải lượt của `me` và có đang chờ lựa chọn nào không */
export function gateOf(game: GameState, me: Player) {
  const myTurn = currentPlayer(game).id === me.id && !me.isAI && !me.bankrupt && game.phase !== "gameover";
  const busy = game.pending !== null || game.trade !== null;
  return { myTurn, busy, canAct: myTurn && !busy, action: myTurn && !busy && game.phase === "action" };
}

// ---------------------------------------------------------------- Dự báo

export type Band = "up" | "even" | "down";
export type BandView = Band | "unclear";

/** Ngưỡng thế trận: >= AI_INVADE_RATIO là thế thượng phong, dưới 0.8 là bất lợi */
export function bandOf(ratio: number): Band {
  if (ratio >= AI_INVADE_RATIO) return "up";
  if (ratio >= 0.8) return "even";
  return "down";
}

export function fmtRatio(r: number): string {
  return Number.isFinite(r) ? r.toFixed(2) : "∞";
}

export interface Forecast {
  attLo: number;
  attHi: number; // equal to attLo when the stance is known
  def: number;
  ratioLo: number;
  ratioHi: number;
  known: boolean;
}

/**
 * Dự báo cho một đòn đánh. Khi thế trận chưa rõ, tính trên cả 3 thế trận để ra khoảng,
 * không lộ thông tin thật của phòng thủ.
 */
export function forecastFor(
  base: Omit<BattleInput, "tactic" | "stance">,
  tactic: Tactic,
  stance: Stance | null,
): Forecast | null {
  try {
    let attLo = Infinity;
    let attHi = -Infinity;
    let def = 0;
    let ratioLo = Infinity;
    let ratioHi = -Infinity;
    for (const st of stance ? [stance] : STANCES) {
      const e = estimateBattle({ ...base, tactic, stance: st });
      attLo = Math.min(attLo, e.attPower);
      attHi = Math.max(attHi, e.attPower);
      ratioLo = Math.min(ratioLo, e.ratio);
      ratioHi = Math.max(ratioHi, e.ratio);
      def = e.defPower;
    }
    return { attLo, attHi, def, ratioLo, ratioHi, known: stance !== null };
  } catch {
    // đơn vị chưa được định nghĩa trong UNITS: không dự báo được
    return null;
  }
}

export function bandView(f: Forecast): BandView {
  const a = bandOf(f.ratioLo);
  const b = bandOf(f.ratioHi);
  return a === b ? a : "unclear";
}

/** Đòn đánh này mạnh/yếu với những thế trận nào (luật tĩnh, không lộ đội hình thật) */
export function tacticEdges(t: Tactic): { strong: Stance[]; weak: Stance[] } {
  return {
    strong: STANCES.filter((s) => TACTIC_VS_STANCE[t][s] > 1),
    weak: STANCES.filter((s) => TACTIC_VS_STANCE[t][s] < 1),
  };
}

/** Thế trận này khắc chế (bị đánh yếu bởi) những đòn nào và bị khắc bởi đòn nào */
export function stanceEdges(s: Stance): { beats: Tactic[]; losesTo: Tactic[] } {
  return {
    beats: TACTICS.filter((t) => TACTIC_VS_STANCE[t][s] < 1),
    losesTo: TACTICS.filter((t) => TACTIC_VS_STANCE[t][s] > 1),
  };
}

/** Đòn đánh khắc chế thế trận `s` (hệ số cao nhất) */
export function bestTactic(s: Stance): Tactic {
  return TACTICS.reduce((a, b) => (TACTIC_VS_STANCE[b][s] > TACTIC_VS_STANCE[a][s] ? b : a));
}

export function tacticList(list: Tactic[]): string {
  return list.map((t) => S.war.tactic[t]).join(", ") || S.war.fort.none;
}

export function stanceList(list: Stance[]): string {
  return list.map((s) => STANCE_LABEL[s]).join(", ") || S.war.fort.none;
}

/** Lớp đơn vị này đánh mạnh (>=1.5) vào lớp nào */
export function counterText(cls: UnitClass): string {
  if (cls === "siege") return S.war.fort.siegeUnit;
  const list = (Object.keys(CLASS_MULT[cls]) as UnitClass[])
    .filter((d) => CLASS_MULT[cls][d] >= 1.5)
    .map((d) => CLASS_LABEL[d]);
  return list.length ? S.war.fort.counter(list.join(", ")) : S.war.fort.noCounter;
}

export function squadText(sq: Squad[]): string {
  return (
    sq
      .filter((q) => q.count > 0)
      .map((q) => `${q.count} ${unitOf(q.unit).name}`)
      .join(", ") || S.war.battle.none
  );
}

// ---------------------------------------------------------------- Thành phần hiển thị
