// Chọn chủng tộc (Hobbit, Elf, Người Lùn, Phù Thủy, Orc). Dùng PIECE_INFO và thiên phú RACE_PASSIVE.
import { RACE_PASSIVE } from "../../game/buffs";
import { PIECE_INFO } from "../strings";

export function RacePicker({
  value,
  taken = [],
  onPick,
  disabled,
  compact,
}: {
  value: number;
  /** Chủng tộc đã có người khác chọn (không chọn được) */
  taken?: number[];
  onPick: (race: number) => void;
  disabled?: boolean;
  compact?: boolean;
}) {
  // Chỉ khoá chủng tộc đã có người lấy khi vẫn còn loại trống; hết cả 5 loại (6 người) thì cho trùng.
  const hasFreeRace = PIECE_INFO.some((_, i) => !taken.includes(i));
  return (
    <div className={"race-grid" + (compact ? " compact" : "")} role="radiogroup" aria-label="Chủng tộc">
      {PIECE_INFO.map((info, i) => {
        const isTaken = hasFreeRace && taken.includes(i) && i !== value;
        const passive = RACE_PASSIVE[i];
        return (
          <button
            key={i}
            type="button"
            role="radio"
            aria-checked={value === i}
            className={"race-card" + (value === i ? " on" : "")}
            disabled={disabled || isTaken}
            title={isTaken ? "Đã có người chọn chủng tộc này" : info.flavour}
            onClick={() => onPick(i)}
          >
            <span className="race-icon" aria-hidden="true">
              {info.icon}
            </span>
            <span className="race-name">{info.name}</span>
            {!compact && passive && <span className="race-passive">{passive.name}</span>}
          </button>
        );
      })}
    </div>
  );
}
