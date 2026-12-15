// Báo cáo trận đánh: từng vòng (xúc xắc, sức công/thủ, tổn thất), kết quả và quân còn lại.
// Mở khi có sự kiện `battle` có người chơi con người tham gia, SAU khi cinematic trận đánh kết thúc
// (store.fxBusy về false) để không che hình ảnh. Đóng bằng Esc, bấm nền, hoặc nút "Đóng báo cáo".
import { useEffect, useState } from "react";
import { useStore } from "../store";
import { tileAt } from "../game/board";
import { STANCE_LABEL } from "../game/units";
import type { BattleResult } from "../game/types";
import { S } from "./strings";
import { Corners } from "./Ornaments";
import { PowerBars, SquadList } from "./WarCommon";
import { squadText } from "./warLogic";
import { isTypingTarget } from "./keyGuard";
import { useViewer } from "./viewer";

/** Khoảng nghỉ (ms) sau khi cinematic kết thúc trước khi hiện báo cáo */
const REPORT_DELAY_MS = 400;
/** Dòng tóm tắt cho người không tham gia trận (mạng): hiện rồi tự tắt */
const LINE_MS = 4000;

export function BattleReport() {
  const game = useStore((s) => s.game);
  const busy = useStore((s) => s.fxBusy);
  const v = useViewer();
  const seq = game?.eventSeq ?? 0;
  /** Trận vừa xảy ra, đang chờ cinematic chạy xong */
  const [queued, setQueued] = useState<BattleResult | null>(null);
  const [report, setReport] = useState<BattleResult | null>(null);
  /** Network game, a battle I was not in: one line only, no report */
  const [line, setLine] = useState<string | null>(null);

  useEffect(() => {
    const ev = game?.events.find((e) => e.type === "battle");
    if (!game || !ev || ev.type !== "battle") return;
    const r = ev.result;
    if (!v.isNet) {
      // local game: any battle with a human in it gets the full report (unchanged)
      const humanIn = !game.players[r.attacker].isAI || !game.players[r.defender].isAI;
      if (humanIn) setQueued(r);
    } else {
      // network game: the full report only for the viewer's own battle, the others read one line
      const involved = v.id !== null && !game.players[v.id].isAI && (r.attacker === v.id || r.defender === v.id);
      if (involved) setQueued(r);
      else
        setLine(
          S.viewer.battleLine(
            game.players[r.attacker].name,
            game.players[r.defender].name,
            tileAt(r.tile).name,
            r.captured,
          ),
        );
    }
    // chỉ phản ứng khi có lô sự kiện mới
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seq]);

  useEffect(() => {
    if (!line) return;
    const t = window.setTimeout(() => setLine(null), LINE_MS);
    return () => window.clearTimeout(t);
  }, [line]);

  // Hiện báo cáo khi hàng đợi cinematic đã trống (fxBusy = false), sau một nhịp nghỉ
  useEffect(() => {
    if (!queued || busy) return;
    const t = window.setTimeout(() => {
      setReport(queued);
      setQueued(null);
    }, REPORT_DELAY_MS);
    return () => window.clearTimeout(t);
  }, [queued, busy]);

  // Esc đóng báo cáo
  useEffect(() => {
    if (!report) return;
    const onKey = (e: KeyboardEvent) => {
      if (isTypingTarget(e)) return;
      if (e.key === "Escape") setReport(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [report]);

  if (!game) return null;
  if (!report) {
    return line ? (
      <div className="battle-line" role="status" aria-live="polite">
        {line}
      </div>
    ) : null;
  }
  const att = game.players[report.attacker];
  const def = game.players[report.defender];
  const t = tileAt(report.tile);
  return (
    <div className="modal-mask" onClick={() => setReport(null)}>
      <div
        className="panel modal wu-battle"
        role="dialog"
        aria-modal="true"
        aria-label={S.war.battle.title}
        onClick={(e) => e.stopPropagation()}
      >
        <Corners />
        <h3>⚔️ {S.war.battle.title}</h3>
        <p className="modal-line center">{S.war.battle.subtitle(att.name, def.name, t.name)}</p>
        <p className="wu-battle-meta">
          {S.war.battle.tactic(S.war.tactic[report.tactic])} · {S.war.battle.stance(STANCE_LABEL[report.stance])}
        </p>

        <div className="wu-rounds">
          {report.rounds.map((r, i) => (
            <div key={i} className="wu-round">
              <div className="wu-round-head">
                <b>{S.war.battle.round(i + 1)}</b>
                <span>{S.war.battle.rolls(r.roll[0], r.roll[1])}</span>
              </div>
              <PowerBars attLo={r.attPower} attHi={r.attPower} def={r.defPower} />
              <div className="wu-round-loss">
                <span>
                  {S.war.battle.attLosses}: {squadText(r.attLosses)}
                </span>
                <span>
                  {S.war.battle.defLosses}: {squadText(r.defLosses)}
                </span>
              </div>
            </div>
          ))}
        </div>

        <div className={"wu-verdict " + (report.captured ? "captured" : "held")}>
          {report.captured ? S.war.battle.captured(att.name, t.name) : S.war.battle.held(def.name, t.name)}
        </div>

        <div className="wu-surv-grid">
          <div>
            <h4>{S.war.battle.attSurvivors}</h4>
            <SquadList squads={report.attSurvivors} empty={S.war.battle.none} />
          </div>
          <div>
            <h4>{S.war.battle.defSurvivors}</h4>
            <SquadList squads={report.defSurvivors} empty={S.war.battle.none} />
          </div>
        </div>

        <div className="btn-row">
          <button className="primary" onClick={() => setReport(null)}>
            {S.war.battle.dismiss}
          </button>
        </div>
      </div>
    </div>
  );
}
