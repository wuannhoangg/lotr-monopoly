import { useMemo, useState } from "react";
import { RULE_PRESETS, normalizeRules, type GameRules } from "../game/rules";
import { teamModeLabel, teamModeSupported } from "../game/teams";
import "./rulesPanel.css";

/** Returns the named preset only when every table rule is exactly the same. */
export function detectPreset(input: GameRules): "standard" | "quick" | "custom" {
  const rules = normalizeRules(input);
  for (const id of ["standard", "quick"] as const) {
    if (JSON.stringify(rules) === JSON.stringify(RULE_PRESETS[id])) return id;
  }
  return "custom";
}

export function sameRules(a: GameRules, b: GameRules): boolean {
  return JSON.stringify(normalizeRules(a)) === JSON.stringify(normalizeRules(b));
}

export function copyRules(rules: GameRules): GameRules {
  return normalizeRules({ ...rules, win: { ...rules.win } });
}

export interface RulesPanelProps {
  rules: GameRules;
  onChange?: (rules: GameRules) => void;
  readOnly?: boolean;
  playerCount?: number;
}

const winOptions = [
  ["fullSide", "Trọn một cạnh", "Sở hữu toàn bộ 10 ô mua được trên một cạnh."],
  ["threeGroups", "Đủ 3 nhóm màu", "Hoàn thành ba nhóm màu bất kỳ để thắng ngay."],
  ["fourStations", "Đủ 4 bến", "Sở hữu cả bốn bến đường sắt."],
] as const;

function formatMinutes(value: number | null): string {
  return value === null ? "Không giới hạn" : `${value} phút`;
}

function formatSeconds(value: number | null): string {
  return value === null ? "Không" : `${value}s`;
}

function summary(rules: GameRules, playerCount: number): string[] {
  return [
    `${formatMinutes(rules.gameMinutes)} · lượt ${formatSeconds(rules.turnSeconds)}`,
    `Khởi điểm ${rules.startCash.toLocaleString("vi-VN")} · qua Khởi hành ${rules.passGoSalary.toLocaleString("vi-VN")}`,
    rules.buyWithHouses ? "Được mua kèm nhà" : "Mua đất theo luật thường",
    rules.teams ? teamModeLabel(playerCount) ?? "Đấu đội" : "Đấu tự do",
  ];
}

export function RulesPanel({ rules, onChange, readOnly = false, playerCount = 0 }: RulesPanelProps) {
  const normalized = useMemo(() => normalizeRules(rules), [rules]);
  const [details, setDetails] = useState(false);
  const preset = detectPreset(normalized);

  const update = (patch: Partial<GameRules>) => {
    if (!onChange || readOnly) return;
    onChange(normalizeRules({ ...normalized, ...patch, preset: "custom" }));
  };
  const updateWin = (key: (typeof winOptions)[number][0], checked: boolean) => {
    update({ win: { ...normalized.win, [key]: checked } });
  };

  if (readOnly) {
    return (
      <section className="rules-panel rules-readonly" aria-label="Luật bàn">
        <header className="rules-heading">
          <div><span className="rules-kicker">Bản đồ cuộc chơi</span><h3>Luật bàn</h3></div>
          <span className="rules-badge">{preset === "quick" ? "Chơi nhanh" : preset === "standard" ? "Tiêu chuẩn" : "Tuỳ chỉnh"}</span>
        </header>
        <div className="rules-summary">{summary(normalized, playerCount).map((line) => <span key={line}>{line}</span>)}</div>
      </section>
    );
  }

  return (
    <section className="rules-panel" aria-label="Luật bàn">
      <header className="rules-heading">
        <div><span className="rules-kicker">Bản đồ cuộc chơi</span><h3>Luật bàn</h3></div>
        <button type="button" className="rules-details" aria-expanded={details} onClick={() => setDetails((v) => !v)}>
          {details ? "Thu gọn" : "Chi tiết"}
        </button>
      </header>
      <p className="rules-intro">Chọn nhịp chơi trước khi mở cổng. Chủ phòng quyết định.</p>
      <div className="rules-presets" role="radiogroup" aria-label="Bộ luật">
        <button type="button" role="radio" aria-checked={preset === "standard"} className={preset === "standard" ? "active" : ""} onClick={() => onChange?.({ ...RULE_PRESETS.standard, win: { ...RULE_PRESETS.standard.win } })}>Tiêu chuẩn</button>
        <button type="button" role="radio" aria-checked={preset === "quick"} className={preset === "quick" ? "active" : ""} onClick={() => onChange?.({ ...RULE_PRESETS.quick, win: { ...RULE_PRESETS.quick.win } })}>Chơi nhanh <small>· 30′</small></button>
        <button type="button" role="radio" aria-checked={preset === "custom"} className={preset === "custom" ? "active" : ""} onClick={() => update({})}>Tuỳ chỉnh</button>
      </div>
      <div className="rules-summary rules-summary-edit">{summary(normalized, playerCount).map((line) => <span key={line}>{line}</span>)}</div>
      {details && (
        <div className="rules-fields">
          <RuleSelect label="Thời lượng ván" hint="Hết giờ, người giàu nhất thắng." value={normalized.gameMinutes ?? "none"} options={[["none", "Không giới hạn"], [20, "20 phút"], [30, "30 phút"], [60, "60 phút"], [90, "90 phút"]]} onValue={(value) => update({ gameMinutes: value === "none" ? null : Number(value) })} />
          <RuleSelect label="Thời gian mỗi lượt" hint="Hết giờ lượt, host sẽ tự đi giúp." value={normalized.turnSeconds ?? "none"} options={[["none", "Không"], [30, "30s"], [45, "45s"], [60, "60s"]]} onValue={(value) => update({ turnSeconds: value === "none" ? null : Number(value) })} />
          <RuleSelect label="Tiền khởi điểm" hint="Ví tiền khi đoàn rời Khởi hành." value={normalized.startCash} options={[1000, 1500, 2000, 3000].map((value) => [value, value.toLocaleString("vi-VN")])} onValue={(value) => update({ startCash: Number(value) })} />
          <RuleSelect label="Lương qua Khởi hành" hint="Khoản nhận khi đi qua ô Khởi hành." value={normalized.passGoSalary} options={[100, 200, 300, 400].map((value) => [value, value.toLocaleString("vi-VN")])} onValue={(value) => update({ passGoSalary: Number(value) })} />
          <RuleSelect label="Trần tiền thuê" hint="Giới hạn số tiền thuê mỗi lần thu." value={normalized.rentCap ?? "none"} options={[["none", "Không"], [200, "200"], [400, "400"], [800, "800"]]} onValue={(value) => update({ rentCap: value === "none" ? null : Number(value) })} />
          <fieldset className="rules-checks"><legend>Cách thắng nhanh</legend>{winOptions.map(([key, label, hint]) => <label key={key} title={hint}><input type="checkbox" checked={normalized.win[key]} onChange={(event) => updateWin(key, event.target.checked)} />{label}</label>)}</fieldset>
          <label className="rules-toggle"><input type="checkbox" checked={normalized.buyWithHouses} onChange={(event) => update({ buyWithHouses: event.target.checked })} /><span><b>Mua kèm nhà khi mua đất</b><small>Trả thêm tiền để dựng nhà ngay lúc mua.</small></span></label>
          <label className="rules-toggle"><input type="checkbox" checked={normalized.teams} onChange={(event) => update({ teams: event.target.checked })} /><span><b>{teamModeLabel(playerCount) ?? "Đấu đội"}</b><small>Đất của đồng đội cùng tính; cần đủ 4 hoặc 6 người (2 đấu 2 hoặc 3 đấu 3).</small></span></label>
          {normalized.teams && !teamModeSupported(playerCount) && <p className="rules-warning" role="alert">⚠ Cần đủ 4 hoặc 6 người để bật chế độ đội</p>}
        </div>
      )}
    </section>
  );
}

function RuleSelect({ label, hint, value, options, onValue }: { label: string; hint: string; value: string | number; options: readonly (readonly [string | number, string])[]; onValue: (value: string) => void }) {
  return <label className="rules-field"><span><b>{label}</b><small>{hint}</small></span><select value={String(value)} onChange={(event) => onValue(event.target.value)}>{options.map(([option, text]) => <option key={String(option)} value={String(option)}>{text}</option>)}</select></label>;
}
