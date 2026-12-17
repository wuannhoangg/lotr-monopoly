// Start screen: epic title, player count, AI difficulty, human/AI toggles with AI personality, race (piece) picker
// with race passives, and region legend. Two columns (players | race picker) with the start button pinned in a footer,
// so the panel fits 1440x810.
import { useMemo, useState } from "react";
import { peekSave, useStore } from "../store";
import { PLAYER_COLORS } from "../game/engine";
import { ZONE_META } from "../game/board";
import { RACE_PASSIVE } from "../game/buffs";
import { DIFFICULTIES, PERSONALITIES } from "../game/aiWeights";
import type { AiDifficulty, PersonalityId } from "../game/types";
import { PIECE_INFO, S } from "./strings";
import { MAX_PLAYERS, MIN_PLAYERS } from "../game/limits";
import { Corners, RingIcon, RuneDivider } from "./Ornaments";
import { SettingsModal } from "./Settings";
import "./phone-setup.css";
import { DEFAULT_RULES, type GameRules } from "../game/rules";
import { RulesPanel } from "./RulesPanel";

interface Entry {
  name: string;
  isAI: boolean;
  piece: number;
  /** AI seats only; undefined = tự động (round-robin theo ghế) */
  personality?: PersonalityId;
}

/** Tàn lửa bay lên (vị trí/độ trễ cố định, chỉ CSS animation) */
const EMBERS = Array.from({ length: 24 }, (_, i) => ({
  left: (i * 37) % 100,
  delay: ((i * 0.73) % 9).toFixed(2),
  duration: (7 + ((i * 1.3) % 6)).toFixed(2),
  size: 2 + (i % 3),
}));

/** Màn chơi một mình (cấu hình ván). onBack: quay lại menu chính (chỉ hiện khi có). */
export function Setup({ onBack }: { onBack?: () => void } = {}) {
  const newGame = useStore((s) => s.newGame);
  const continueGame = useStore((s) => s.continueGame);
  const hasSave = useStore((s) => s.hasSave);
  /** Ván đã lưu (nếu có) để hiện nút "Tiếp tục" */
  const save = useMemo(() => (hasSave ? peekSave() : null), [hasSave]);
  /** Đang hỏi xác nhận trước khi xóa ván đã lưu */
  const [confirmNew, setConfirmNew] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [entries, setEntries] = useState<Entry[]>([
    { name: S.setup.defaultHumanName, isAI: false, piece: 0 },
    { name: S.setup.defaultAiName(1), isAI: true, piece: 1 },
    { name: S.setup.defaultAiName(2), isAI: true, piece: 2 },
    { name: S.setup.defaultAiName(3), isAI: true, piece: 3 },
  ]);
  /** Độ khó chung cho mọi ghế AI (mặc định Vừa) */
  const [difficulty, setDifficulty] = useState<AiDifficulty>(1);
  const [rules, setRules] = useState<GameRules>(DEFAULT_RULES);
  /** Người chơi đang được chọn chủng tộc (dòng có viền sáng) */
  const [target, setTarget] = useState(0);
  const activeTarget = Math.min(target, entries.length - 1);

  const setCount = (n: number) => {
    setEntries((prev) => {
      const next = [...prev];
      while (next.length < n) {
        const used = next.map((e) => e.piece);
        const free = PIECE_INFO.findIndex((_, k) => !used.includes(k));
        next.push({
          name: S.setup.defaultAiName(next.length),
          isAI: true,
          piece: free >= 0 ? free : next.length % PIECE_INFO.length,
        });
      }
      return next.slice(0, n);
    });
  };

  const startNew = () =>
    newGame(
      entries.map((e) => ({
        name: e.name,
        isAI: e.isAI,
        ai: e.isAI ? { personality: e.personality, difficulty } : undefined,
      })),
      entries.map((e) => e.piece),
      rules,
    );

  const setPiece = (i: number, piece: number) =>
    setEntries((prev) => prev.map((x, k) => (k === i ? { ...x, piece } : x)));

  return (
    <div className="setup-screen">
      <div className="setup-backdrop" aria-hidden="true" />
      <div className="embers" aria-hidden="true">
        {EMBERS.map((e, i) => (
          <span
            key={i}
            className="ember"
            style={{
              left: `${e.left}%`,
              width: e.size,
              height: e.size,
              animationDelay: `${e.delay}s`,
              animationDuration: `${e.duration}s`,
            }}
          />
        ))}
      </div>

      <div className="panel setup-panel">
        <Corners size={40} />
        {onBack && (
          <button className="setup-back" onClick={onBack} title="Về menu chính" aria-label="Về menu chính">
            ← Menu
          </button>
        )}
        <button
          className="setup-gear"
          onClick={() => setSettingsOpen(true)}
          title="Thiết lập"
          aria-label="Thiết lập"
        >
          ⚙
        </button>
        <header className="setup-head">
          <h1 className="setup-title">
            <RingIcon size={24} />
            {S.app.title}
          </h1>
          <RuneDivider />
          <p className="setup-sub">{S.app.subtitle}</p>
          <p className="setup-tagline">{S.setup.tagline}</p>
        </header>

        <div className="setup-body">
          <section className="setup-main">
            <div className="block-head">{S.setup.zonesHeading}</div>
            <div className="setup-zones">
              {Object.values(ZONE_META).map((z) => (
                <span key={z.label}>
                  <i className="zone-dot" style={{ background: z.color, color: z.color }} />
                  {z.label}
                </span>
              ))}
            </div>

            <div className="setup-row">
              <span className="row-label">{S.setup.playerCount}</span>
              {Array.from({ length: MAX_PLAYERS - MIN_PLAYERS + 1 }, (_, i) => MIN_PLAYERS + i).map((n) => (
                <button
                  key={n}
                  className={entries.length === n ? "primary" : ""}
                  onClick={() => setCount(n)}
                >
                  {n}
                </button>
              ))}
            </div>

            <div className="setup-row">
              <span className="row-label">{S.setup.aiDifficulty}</span>
              {DIFFICULTIES.map((d) => (
                <button
                  key={d.id}
                  className={difficulty === d.id ? "primary" : ""}
                  title={d.desc}
                  aria-pressed={difficulty === d.id}
                  onClick={() => setDifficulty(d.id)}
                >
                  {d.name}
                </button>
              ))}
            </div>

            {entries.map((e, i) => (
              <div
                key={i}
                className={"setup-row player-row" + (activeTarget === i ? " targeted" : "")}
              >
                <span
                  className="zone-dot seat"
                  style={{
                    background: PLAYER_COLORS[i % PLAYER_COLORS.length],
                    color: PLAYER_COLORS[i % PLAYER_COLORS.length],
                  }}
                />
                <input
                  value={e.name}
                  placeholder={S.setup.namePlaceholder}
                  onChange={(ev) =>
                    setEntries((prev) =>
                      prev.map((x, k) => (k === i ? { ...x, name: ev.target.value } : x)),
                    )
                  }
                />
                <button
                  className={"piece-btn" + (activeTarget === i ? " targeted" : "")}
                  title={S.setup.changeRace}
                  onClick={() => setTarget(i)}
                >
                  <span aria-hidden="true">{PIECE_INFO[e.piece].icon}</span>{" "}
                  {PIECE_INFO[e.piece].name}
                </button>
                <button
                  className="toggle-btn"
                  onClick={() =>
                    setEntries((prev) =>
                      prev.map((x, k) => (k === i ? { ...x, isAI: !x.isAI } : x)),
                    )
                  }
                >
                  {e.isAI ? `🤖 ${S.setup.ai}` : `🧑 ${S.setup.human}`}
                </button>
                {e.isAI && (
                  <select
                    className="personality-select"
                    aria-label={S.setup.aiPersonality}
                    title={S.setup.aiPersonality}
                    value={e.personality ?? ""}
                    onChange={(ev) =>
                      setEntries((prev) =>
                        prev.map((x, k) =>
                          k === i
                            ? {
                                ...x,
                                personality: (ev.target.value || undefined) as PersonalityId | undefined,
                              }
                            : x,
                        ),
                      )
                    }
                  >
                    <option value="">{S.setup.personalityAuto}</option>
                    {PERSONALITIES.map((p) => (
                      <option key={p.id} value={p.id} title={p.desc}>
                        {p.emoji} {p.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            ))}

            <aside className="setup-rules">
              <RulesPanel rules={rules} onChange={setRules} playerCount={entries.length} />
            </aside>
          </section>

          <aside className="setup-side">
            <div className="block-head">{S.setup.pickRaceFor(entries[activeTarget].name)}</div>
            <div className="piece-grid">
              {PIECE_INFO.map((info, k) => {
                const passive = RACE_PASSIVE[k];
                // Duplicates are allowed only once every race is already claimed by another seat.
                const others = entries.filter((_, i) => i !== activeTarget).map((e) => e.piece);
                const hasFreeRace = PIECE_INFO.some((_, r) => !others.includes(r));
                const taken = hasFreeRace && k !== entries[activeTarget].piece && others.includes(k);
                return (
                  <button
                    key={k}
                    className={"piece-card" + (entries[activeTarget].piece === k ? " selected" : "")}
                    disabled={taken}
                    title={taken ? "Đã có người chọn chủng tộc này" : undefined}
                    onClick={() => setPiece(activeTarget, k)}
                  >
                    <span className="piece-card-icon" aria-hidden="true">
                      {info.icon}
                    </span>
                    <span className="piece-card-name">{info.name}</span>
                    <span className="piece-card-flavour">{info.flavour}</span>
                    {passive && (
                      <span className="piece-card-passive">
                        <b>{S.setup.passive}:</b> {passive.name}. {passive.desc}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </aside>
        </div>

        <footer className="setup-foot">
          {save && !confirmNew && (
            <p className="setup-save">
              <b>Ván đang chơi:</b> vòng {save.round} · {save.players.map((p) => p.name).join(", ")}
            </p>
          )}
          {save && !confirmNew && (
            <div className="setup-foot-btns">
              <button className="primary big start-btn" onClick={() => continueGame()}>
                Tiếp tục ván đang chơi
              </button>
              <button className="big" onClick={() => setConfirmNew(true)}>
                Ván mới
              </button>
            </div>
          )}
          {save && confirmNew && (
            <div className="setup-confirm" role="alertdialog" aria-label="Xác nhận ván mới">
              <span>Ván đang chơi sẽ bị xóa. Bắt đầu ván mới?</span>
              <div className="setup-foot-btns">
                <button className="primary" onClick={startNew}>
                  Xác nhận
                </button>
                <button onClick={() => setConfirmNew(false)}>Hủy</button>
              </div>
            </div>
          )}
          {!save && (
            <button className="primary big start-btn" onClick={startNew}>
              {S.setup.start}
            </button>
          )}
        </footer>
      </div>
      {settingsOpen && <SettingsModal onClose={() => setSettingsOpen(false)} />}
    </div>
  );
}
