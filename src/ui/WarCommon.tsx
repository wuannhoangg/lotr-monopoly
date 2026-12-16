// Thành phần dùng chung cho giao diện chiến tranh: bảng đơn vị, thanh sức mạnh, bảng khắc chế,
// dự báo trận đánh (estimateBattle) và khung bảng bên (dock). Chỉ đọc state, không đổi luật chơi.
import type { ReactNode } from "react";
import { CLASS_LABEL, STANCE_LABEL, TACTIC_VS_STANCE } from "../game/units";
import type { Squad, Stance, UnitClass } from "../game/types";
import { S } from "./strings";
import { STANCES, TACTICS, bestTactic, unitOf } from "./warLogic";
import "./phone-war.css";

export function ClassBadge({ cls }: { cls: UnitClass }) {
  return <span className={`wu-cls wu-cls-${cls}`}>{CLASS_LABEL[cls]}</span>;
}

export function SquadList({ squads, empty }: { squads: Squad[]; empty: string }) {
  const rows = squads.filter((q) => q.count > 0);
  if (rows.length === 0) return <div className="wu-empty">{empty}</div>;
  return (
    <ul className="wu-squads">
      {rows.map((q) => {
        const u = unitOf(q.unit);
        return (
          <li key={q.unit}>
            <span className="wu-unit-icon" aria-hidden="true">
              {u.icon}
            </span>
            <span className="wu-unit-name">{u.name}</span>
            <ClassBadge cls={u.cls} />
            <b className="wu-unit-count">×{q.count}</b>
          </li>
        );
      })}
    </ul>
  );
}

/** Ô sức chứa: mỗi ô là một chỗ; ô tô sáng là đã dùng */
export function Pips({ used, cap }: { used: number; cap: number }) {
  const n = Math.max(cap, used);
  return (
    <div className="wu-pips" role="img" aria-label={`${used}/${cap}`}>
      {Array.from({ length: n }, (_, i) => (
        <i key={i} className={i < used ? (i < cap ? "on" : "over") : ""} />
      ))}
    </div>
  );
}

/** Hai thanh sức công (có dải khi chưa rõ đội hình) và sức thủ */
export function PowerBars({ attLo, attHi, def }: { attLo: number; attHi: number; def: number }) {
  const max = Math.max(attHi, def, 1);
  const pct = (v: number) => `${Math.max(0, Math.min(100, (v / max) * 100))}%`;
  const ranged = attHi - attLo > 0.5;
  return (
    <div className="wu-bars">
      <div className="wu-bar-row">
        <span className="wu-bar-label">{S.war.siege.attackPower}</span>
        <div className="wu-bar att">
          <i className="solid" style={{ width: pct(attLo) }} />
          {ranged && <i className="range" style={{ left: pct(attLo), width: pct(attHi - attLo) }} />}
        </div>
        <b className="wu-bar-val">
          {Math.round(attLo)}
          {ranged ? `–${Math.round(attHi)}` : ""}
        </b>
      </div>
      <div className="wu-bar-row">
        <span className="wu-bar-label">{S.war.siege.defensePower}</span>
        <div className="wu-bar def">
          <i className="solid" style={{ width: pct(def) }} />
        </div>
        <b className="wu-bar-val">{Math.round(def)}</b>
      </div>
    </div>
  );
}

/** Bảng khắc chế 3×3: hàng = đòn, cột = thế trận, số = hệ số sức công của bên công */
export function CounterWheel({ stance }: { stance: Stance | null }) {
  const best = stance ? bestTactic(stance) : null;
  return (
    <table className="wu-wheel">
      <thead>
        <tr>
          <th scope="col" />
          {STANCES.map((s) => (
            <th key={s} scope="col" className={stance === s ? "col-sel" : ""}>
              {STANCE_LABEL[s]}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {TACTICS.map((t) => (
          <tr key={t}>
            <th scope="row">{S.war.tactic[t]}</th>
            {STANCES.map((s) => {
              const v = TACTIC_VS_STANCE[t][s];
              const cls = [
                v > 1 ? "good" : v < 1 ? "bad" : "",
                stance === s ? "col-sel" : "",
                stance === s && best === t ? "best" : "",
              ]
                .filter(Boolean)
                .join(" ");
              return (
                <td key={s} className={cls}>
                  {v.toFixed(2)}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Khung bảng bên phải: tiêu đề, thu gọn, đóng */
export function DockFrame({
  icon,
  title,
  collapsed,
  onToggle,
  onClose,
  children,
}: {
  icon: string;
  title: string;
  collapsed: boolean;
  onToggle: () => void;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <section className={"panel wu-dock" + (collapsed ? " collapsed" : "")} aria-label={title}>
      <header className="wu-dock-head">
        <span className="wu-dock-icon" aria-hidden="true">
          {icon}
        </span>
        <h4>{title}</h4>
        <button
          className="wu-dock-btn"
          onClick={onToggle}
          title={collapsed ? S.war.hud.dockExpand : S.war.hud.dockCollapse}
          aria-label={collapsed ? S.war.hud.dockExpand : S.war.hud.dockCollapse}
        >
          {collapsed ? "▴" : "▾"}
        </button>
        <button className="wu-dock-btn" onClick={onClose} title={S.war.hud.dockClose} aria-label={S.war.hud.dockClose}>
          ✕
        </button>
      </header>
      {!collapsed && <div className="wu-dock-body">{children}</div>}
    </section>
  );
}
