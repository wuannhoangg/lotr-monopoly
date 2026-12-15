// Hộp thoại "Luật chơi": bảng hiệu ứng, sự kiện thế giới, thiên phú chủng tộc, khắc chế chiến tranh, bảo hộ.
// Mọi bảng đều đọc từ các bảng META đã export (không chép tay) để không bao giờ lỗi thời.
import { useEffect } from "react";
import { BUFF_META, RACE_PASSIVE } from "../game/buffs";
import { WORLD_EVENT_IDS, WORLD_EVENT_META } from "../game/worldEvents";
import {
  CLASS_LABEL,
  CLASS_MULT,
  STANCE_LABEL,
  TACTIC_LABEL,
  TACTIC_VS_STANCE,
} from "../game/units";
import type { BuffKind, Stance, Tactic, UnitClass } from "../game/types";
import { BUFF_ICON, PIECE_INFO, S, WORLD_ICON } from "./strings";
import { Corners, RuneDivider } from "./Ornaments";

const BUFF_ORDER: BuffKind[] = Object.keys(BUFF_META) as BuffKind[];
const TACTICS = Object.keys(TACTIC_LABEL) as Tactic[];
const STANCES = Object.keys(STANCE_LABEL) as Stance[];
const CLASSES = Object.keys(CLASS_MULT) as UnitClass[];

/** Lớp đơn vị và các lớp nó khắc chế (hệ số >= 1.5), đọc từ CLASS_MULT */
function classCounters(cls: UnitClass): string {
  if (cls === "siege") return "";
  const list = CLASSES.filter((d) => CLASS_MULT[cls][d] >= 1.5).map((d) => CLASS_LABEL[d]);
  return list.join(", ");
}

/** Phím tắt đang có trong App.tsx, BattleReport.tsx và các hộp thoại */
const SHORTCUTS: [string, string][] = [
  ["F", "Mở/đóng bảng Thành trì (đứng trên đất của bạn để xây và chiêu mộ)"],
  ["H", "Mở/đóng bảng Anh hùng (đội quân, sách phép bằng vàng, đại chiêu)"],
  ["M", "Bật/tắt âm thanh"],
  ["C", "Đổi góc nhìn bàn cờ (Cố định / Tự do)"],
  ["T", "Xem sân giữa: bay qua bản đồ Trung Địa (Esc hoặc nhấn chuột để bỏ qua)"],
  ["Esc", "Đóng bảng, hộp thoại, báo cáo trận đánh hoặc hướng dẫn"],
  ["← →  Enter", "Trong hướng dẫn: lùi, tiếp, bắt đầu chơi"],
];

export function RulesModal({ onClose, onTutorial }: { onClose: () => void; onTutorial?: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="modal-mask" onClick={onClose}>
      <div
        className="panel modal wide rules-modal"
        role="dialog"
        aria-modal="true"
        aria-label={S.rules.title}
        onClick={(e) => e.stopPropagation()}
      >
        <Corners />
        <h3>{S.rules.title}</h3>

        <section className="rules-sec">
          <h4>{S.rules.buffsHeading}</h4>
          <p className="rules-note">{S.rules.buffsNote}</p>
          <ul className="rules-list">
            {BUFF_ORDER.map((k) => {
              const m = BUFF_META[k];
              return (
                <li key={k} className={"rules-item " + (m.tag === "curse" ? "curse" : "blessing")}>
                  <span className="rules-icon" aria-hidden="true">
                    {BUFF_ICON[k]}
                  </span>
                  <span>
                    <b>{m.label}</b> <span className="rules-tag">{m.tag === "curse" ? "lời nguyền" : "ân huệ"}</span>
                    <br />
                    {m.desc}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>

        <RuneDivider />

        <section className="rules-sec">
          <h4>{S.rules.worldHeading}</h4>
          <p className="rules-note">{S.rules.worldNote}</p>
          <ul className="rules-list">
            {WORLD_EVENT_IDS.map((id) => (
              <li key={id} className="rules-item">
                <span className="rules-icon" aria-hidden="true">
                  {WORLD_ICON[id]}
                </span>
                <span>
                  <b>{WORLD_EVENT_META[id].label}</b>
                  <br />
                  {WORLD_EVENT_META[id].desc}
                </span>
              </li>
            ))}
          </ul>
        </section>

        <RuneDivider />

        <section className="rules-sec">
          <h4>{S.rules.raceHeading}</h4>
          <p className="rules-note">{S.rules.raceNote}</p>
          <ul className="rules-list">
            {PIECE_INFO.map((info, i) => {
              const r = RACE_PASSIVE[i];
              if (!r) return null;
              return (
                <li key={i} className="rules-item">
                  <span className="rules-icon" aria-hidden="true">
                    {info.icon}
                  </span>
                  <span>
                    <b>{info.name}</b> · {r.name}
                    <br />
                    {r.desc}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>

        <RuneDivider />

        <section className="rules-sec">
          <h4>{S.rules.warHeading}</h4>
          <p className="rules-note">{S.rules.warNote}</p>
          <table className="wu-wheel rules-wheel">
            <thead>
              <tr>
                <th></th>
                {STANCES.map((st) => (
                  <th key={st}>{STANCE_LABEL[st]}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {TACTICS.map((t) => (
                <tr key={t}>
                  <th scope="row">{TACTIC_LABEL[t]}</th>
                  {STANCES.map((st) => {
                    const v = TACTIC_VS_STANCE[t][st];
                    return (
                      <td key={st} className={v > 1 ? "good" : v < 1 ? "bad" : ""}>
                        ×{v}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <ul className="rules-list rules-units">
            {CLASSES.map((cls) => (
              <li key={cls} className="rules-item-plain">
                {cls === "siege" ? (
                  <>
                    <b>{CLASS_LABEL[cls]}</b> ➜ {S.rules.unitsSiege}
                  </>
                ) : (
                  <>
                    <b>{CLASS_LABEL[cls]}</b> ➜{" "}
                    {classCounters(cls) || S.rules.unitsNone}
                  </>
                )}
              </li>
            ))}
          </ul>
        </section>

        <RuneDivider />

        <section className="rules-sec">
          <h4>Phím tắt</h4>
          <ul className="rules-list rules-keys">
            {SHORTCUTS.map(([k, d]) => (
              <li key={k} className="rules-item-plain">
                <kbd>{k}</kbd> {d}
              </li>
            ))}
          </ul>
        </section>

        <RuneDivider />

        <section className="rules-sec">
          <h4>{S.rules.protectHeading}</h4>
          <p className="rules-note">
            {S.rules.protectText}
            <br />
            {S.rules.wardHint}
          </p>
        </section>

        <div className="btn-row rules-foot">
          {onTutorial && <button onClick={onTutorial}>📖 Xem lại hướng dẫn</button>}
          <button className="primary" onClick={onClose}>
            {S.rules.close}
          </button>
        </div>
      </div>
    </div>
  );
}
