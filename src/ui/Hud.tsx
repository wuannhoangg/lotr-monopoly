// HUD: left player list (collapsible), top turn bar, bottom action bar (collapsible, icon buttons), top-right tools.
// Layout choices are remembered per browser (uiPrefs.ts). Phone-sized screens start with the side panel folded.
import { useEffect, useRef, useState } from "react";
import { TeamChip } from "./TeamChip";
import { GameClockRow } from "./GameClock";
import { EmoteDock } from "./Emotes";
import { teamColor } from "./teamInfo";
import { useStore } from "../store";
import { currentPlayer, netWorth } from "../game/engine";
import { JAIL_FINE, tileAt } from "../game/board";
import { BUFF_META } from "../game/buffs";
import { PERSONALITIES, PERSONALITY_ORDER } from "../game/aiWeights";
import type { Player } from "../game/types";
import { squadsTotal } from "../game/units";
import { BUFF_ICON, PIECE_INFO, S, money } from "./strings";
import { RingIcon } from "./Ornaments";
import { DestroyRingButton, RingBanners } from "./RingUi";
import { NarratorCaption, WorldEventBanner } from "./Director";
import { RulesModal } from "./RulesModal";
import type { DockKind } from "./warLogic";
import { useViewer } from "./viewer";
import { DecisionBanner } from "./DecisionBanner";
import { Icon, type IconName } from "./icons";
import { isSmallScreen, useUiFlag } from "./uiPrefs";
import { CameraToggle } from "./CameraToggle";
import { YardTourButton, YardTourOverlay } from "./YardTour";
import { useFxSettled } from "./useFxSettled";
import { useVoice } from "../net/voiceStore";
import { useLobby } from "../net/lobbyStore";
import "./phone-hud.css";

/** Tính cách của ghế AI: đã chọn, hoặc theo thứ tự vòng tròn như engine (profileOf) */
function personaOf(p: Player) {
  const id = p.personality ?? PERSONALITY_ORDER[p.id % PERSONALITY_ORDER.length];
  return PERSONALITIES.find((x) => x.id === id) ?? null;
}

/** Số tiền gọn cho dải thu gọn: 1 234 → 1.2k */
const short = (n: number) => (Math.abs(n) >= 1000 ? `${(n / 1000).toFixed(1).replace(/\.0$/, "")}k` : String(n));

export function Hud({
  onManage,
  onTrade,
  onBackpack,
  onCard,
  onSettings,
  onTutorial,
  dock,
  onDock,
}: {
  onManage: () => void;
  onTrade: () => void;
  onBackpack: () => void;
  onCard: () => void;
  onSettings: () => void;
  onTutorial: () => void;
  dock: DockKind | null;
  onDock: (k: DockKind) => void;
}) {
  const game = useStore((s) => s.game);
  const pieces = useStore((s) => s.pieces);
  const dispatch = useStore((s) => s.dispatch);
  const muted = useStore((s) => s.muted);
  const toggleMute = useStore((s) => s.toggleMute);
  // the debt banner waits for the move and rent cinematic that caused it (see useFxSettled)
  const debtReady = useFxSettled(game?.pending?.type === "debt");
  const [helpOpen, setHelpOpen] = useState(false);
  const [leftOpen, setLeftOpen] = useUiFlag("left-open", () => {
    // 5-6 thẻ đầy đủ không vừa chiều cao điện thoại ngang: mặc định dùng thẻ rút gọn (bấm mũi tên để mở)
    const crowdedShortScreen = (useStore.getState().game?.players.length ?? 0) > 4 && globalThis.innerHeight <= 450;
    return !isSmallScreen() && !crowdedShortScreen;
  });
  const [barOpen, setBarOpen] = useUiFlag("bar-open", true);
  const leftRef = useRef<HTMLDivElement>(null);
  const activeId = game?.current ?? null;
  const playerCount = game?.players.length ?? 0;
  // Portrait phone: the player strip is a horizontal scroller, so bring the active player's card to its centre.
  useEffect(() => {
    const strip = leftRef.current;
    if (!strip) return;
    if (strip.scrollWidth <= strip.clientWidth + 1) return;
    const card = strip.querySelector<HTMLElement>(".player-card.active");
    if (!card) return;
    const stripRect = strip.getBoundingClientRect();
    const cardRect = card.getBoundingClientRect();
    const left = strip.scrollLeft + cardRect.left - stripRect.left - (stripRect.width - cardRect.width) / 2;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    strip.scrollTo({ left: Math.max(0, left), behavior: reduce ? "auto" : "smooth" });
  }, [activeId, leftOpen, playerCount]);
  // voice: the speaking ring goes on the player whose seat is talking (seats map to player ids in network games)
  const speakingSeats = useVoice((s) => s.speakingSeats);
  const gameSeats = useLobby((s) => s.gameSeats);
  const v = useViewer();
  if (!game) return null;
  const cur = currentPlayer(game);
  // Hạng theo tài sản ròng (người đã phá sản xếp cuối)
  const worth = game.players.map((p) => (p.bankrupt ? -1 : netWorth(game, p)));
  const rankOf = (id: number) => 1 + worth.filter((w) => w > worth[id]).length;
  const busy = !!game.pending || !!game.trade;
  // "my turn" is the viewer's: in a network game only the seat on turn sees the turn badge and may act
  const humanTurn = v.isMyTurn;
  const canAct = humanTurn && !busy;
  const bearer = game.ringBearer !== null ? game.players[game.ringBearer] : null;
  // the viewer's own tile and holdings (info panels), never the player on turn's
  const me = v.player;
  const onOwnTile = !!me && game.tiles[me.position].owner === me.id;

  return (
    <>
      {/* Left player list: full cards, or a thin strip of avatars and cash when folded */}
      <div ref={leftRef} className={"hud-left" + (leftOpen ? "" : " collapsed")}>
        <div className="panel oak hud-title">
          {leftOpen && (
            <span className="hud-title-text">
              <span className="hud-title-glyph" aria-hidden="true">
                <Icon name="players" size={16} />
              </span>
              {S.hud.gameTitle}
            </span>
          )}
          <button
            className="hud-fold"
            onClick={() => setLeftOpen(!leftOpen)}
            aria-expanded={leftOpen}
            title={leftOpen ? "Thu gọn bảng người chơi" : "Mở bảng người chơi"}
            aria-label={leftOpen ? "Thu gọn bảng người chơi" : "Mở bảng người chơi"}
          >
            <Icon name={leftOpen ? "chevLeft" : "chevRight"} size={16} />
          </button>
        </div>
        {game.players.map((p) => {
          const info = PIECE_INFO[(pieces[p.id] ?? p.id) % PIECE_INFO.length];
          const isBearer = game.ringBearer === p.id;
          const persona = p.isAI ? personaOf(p) : null;
          const activeBuffs = p.buffs.filter((b) => b.rounds > 0);
          const active = game.current === p.id && game.phase !== "gameover";
          const talking = gameSeats[p.id] !== undefined && speakingSeats.includes(gameSeats[p.id]);
          // "Bạn" marks the viewer's own card in a network game; "active" marks whose turn it is
          const isMe = v.isNet && v.id === p.id;
          const teamId = game.teams?.[p.id];
          const cls =
            "panel player-card" +
            (teamId !== undefined ? " has-team" : "") +
            (active ? " active" : "") +
            (isMe ? " is-me" : "") +
            (p.bankrupt ? " dead" : "") +
            (talking ? " voice-speaking" : "");
          if (!leftOpen) {
            return (
              <div key={p.id} className={cls + " mini"} style={teamId !== undefined ? ({ ["--team" as string]: teamColor(teamId) } as React.CSSProperties) : undefined} title={`${p.name}: ${money(p.cash)}${isMe ? ` · ${S.viewer.you}` : ""}`}>
                <div className="avatar" style={{ borderColor: p.color }}>
                  {info.icon}
                </div>
                <span className="mini-cash">{short(p.cash)}</span>
                {isBearer && <span className="mini-ring"><RingIcon size={12} title={S.hud.ringTag} /></span>}
              </div>
            );
          }
          return (
            <div key={p.id} className={cls} style={teamId !== undefined ? ({ ["--team" as string]: teamColor(teamId) } as React.CSSProperties) : undefined}>
              <div className="avatar" style={{ borderColor: p.color }}>
                {info.icon}
              </div>
              <div className="player-meta">
                <div className="player-name" style={{ color: p.color }}>
                  {p.name}
                  {p.isAI ? ` · ${S.hud.aiMark}` : ""}
                  {isMe && <span className="you-tag">{` · ${S.viewer.you}`}</span>}
                  {persona && (
                    <span className="player-persona" title={persona.desc}>
                      {" "}
                      <span aria-hidden="true">{persona.emoji}</span>
                    </span>
                  )}
                  {p.inJail && (
                    <span className="inline-icon" title="Đang bị giam">
                      <Icon name="jail" size={13} />
                    </span>
                  )}
                  {p.bankrupt && " 💀"}
                  {isBearer && (
                    <span className="bearer-ring" title={S.hud.ringBearer(p.name)}>
                      <RingIcon size={14} title={S.hud.ringTag} />
                    </span>
                  )}
                </div>
                <div className="player-cash">
                  {money(p.cash)}
                  {!p.bankrupt && <span className="player-rank" title="Hạng theo tài sản ròng">{`Hạng ${rankOf(p.id)}/${game.players.length}`}</span>}
                  {teamId !== undefined && <TeamChip team={teamId} />}
                </div>
                <div className="player-sub">
                  {S.hud.netWorth} {money(netWorth(game, p))}
                  {p.jailCards > 0 && ` · ${S.hud.jailCards(p.jailCards)}`}
                </div>
                {activeBuffs.length > 0 && (
                  <div className="buff-row">
                    {activeBuffs.map((b) => {
                      const m = BUFF_META[b.kind];
                      const tip = `${m.label}: ${m.desc} (${S.hud.roundsLeft(b.rounds)})`;
                      return (
                        <span
                          key={b.kind}
                          className={"buff-chip " + (m.tag === "curse" ? "curse" : "blessing")}
                          title={tip}
                          aria-label={tip}
                        >
                          <span aria-hidden="true">{BUFF_ICON[b.kind]}</span>
                          {b.rounds}
                          {b.stacks > 1 && <sup>×{b.stacks}</sup>}
                        </span>
                      );
                    })}
                  </div>
                )}
                <div className="wu-stats">
                  <span title={S.war.hud.army}>⚔ {squadsTotal(p.army)}</span>
                  {p.skipTurns > 0 && <span className="wu-eye">👁 {S.war.hud.eyeSkip}</span>}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Top turn bar */}
      <div className={"panel hud-top" + (humanTurn ? " my-turn" : "")}>
        {game.phase === "gameover" ? (
          <b>{S.hud.gameOverTitle}</b>
        ) : (
          <>
            <span className="hud-round">{S.hud.round(game.turnNumber)}</span>
            {humanTurn && <span className="your-turn-badge">{S.hud.yourTurn}</span>}
            <span className="hud-turnof">
              {S.hud.turnOf} <b style={{ color: cur.color }}>{cur.name}</b>
              {cur.isAI && ` ${S.hud.aiThinking}`}
            </span>
            {game.dice && (
              <span className="dice-info">
                <Icon name="roll" size={14} /> {game.dice[0]} + {game.dice[1]}
                {game.doublesCount > 0 && game.dice[0] === game.dice[1] && ` ${S.hud.doubles}`}
              </span>
            )}
            {!cur.bankrupt && <span className="hud-loc">📍 {tileAt(cur.position).name}</span>}
            {bearer && (
              <span className="ring-chip">
                <RingIcon size={14} /> {S.hud.ring}: {bearer.name}
              </span>
            )}
          </>
        )}
      </div>

      {/* Dưới thanh lượt: băng sự kiện thế giới, rồi băng nhiệm vụ Nhẫn và vị trí Nazgûl */}
      <div className="hud-stack">
        <GameClockRow />
        <WorldEventBanner />
        <RingBanners />
        <DecisionBanner />
      </div>

      {/* Lời dẫn chuyện (Gandalf) phía dưới giữa màn hình */}
      <NarratorCaption />
      {/* Xem sân giữa: caption plate and its skip button (the button is in the tools below) */}
      <YardTourOverlay />

      {/* Top-right tools: centre-yard tour, camera mode, rules, sound, settings */}
      <div className="hud-tools">
        <YardTourButton />
        <CameraToggle />
        <button className="panel mute-btn help-btn" onClick={() => setHelpOpen(true)} title={S.hud.help} aria-label={S.hud.help}>
          <Icon name="help" size={18} />
        </button>
        <button
          className="panel mute-btn wiki-btn"
          onClick={() => useStore.getState().setWikiOpen(true)}
          title="Sổ địa danh (xem mọi vùng đất)"
          aria-label="Sổ địa danh"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M3 6.5c2.8-1.2 5.7-1.2 9 .6 3.3-1.8 6.2-1.8 9-.6v12c-2.8-1.2-5.7-1.2-9 .6-3.3-1.8-6.2-1.8-9-.6z" />
            <path d="M12 7.1v12" />
            <path d="M6.2 10.2c1.3-.4 2.4-.4 3.6-.1M6.2 13.4c1.3-.4 2.4-.4 3.6-.1M14.2 10.1c1.2-.3 2.3-.3 3.6.1M14.2 13.3c1.2-.3 2.3-.3 3.6.1" />
          </svg>
        </button>
        <button
          className="panel mute-btn"
          onClick={toggleMute}
          title={muted ? S.hud.unmute : S.hud.mute}
          aria-label={muted ? S.hud.unmute : S.hud.mute}
        >
          <Icon name={muted ? "mute" : "sound"} size={18} />
        </button>
        <EmoteDock className="in-tools" />
        <button className="panel mute-btn settings-btn" onClick={onSettings} title="Thiết lập" aria-label="Thiết lập">
          <Icon name="settings" size={18} />
        </button>
      </div>

      {helpOpen && (
        <RulesModal
          onClose={() => setHelpOpen(false)}
          onTutorial={() => {
            setHelpOpen(false);
            onTutorial();
          }}
        />
      )}

      {/* Bottom action bar (collapsible to a handle). Hotkeys: F fortress, H hero, M mute, C camera, T yard tour, Esc close. */}
      {game.phase !== "gameover" &&
        (barOpen ? (
          <div className="panel oak action-bar" role="toolbar" aria-label="Hành động">
            <button
              className="action-fold"
              onClick={() => setBarOpen(false)}
              title="Thu gọn thanh hành động"
              aria-label="Thu gọn thanh hành động"
              aria-expanded={true}
            >
              <Icon name="chevDown" size={14} />
            </button>
            {game.phase === "action" && canAct ? (
              <ActionButton primary icon="end" label={S.hud.endTurn} onClick={() => dispatch({ type: "endTurn" })} />
            ) : (
              <ActionButton
                primary
                icon="roll"
                label={S.hud.rollDice}
                disabled={!canAct || game.phase !== "roll" || cur.inJail}
                onClick={() => dispatch({ type: "roll" })}
              />
            )}
            <ActionButton icon="card" label={S.hud.card} onClick={onCard} />
            <ActionButton icon="trade" label={S.hud.trade} disabled={!canAct} onClick={onTrade} />
            {/* during a debt the owed money is raised by mortgage or demolition in this panel (the engine refuses new buildings) */}
            <ActionButton
              icon="build"
              label={S.hud.build}
              disabled={!canAct && !(humanTurn && game.pending?.type === "debt")}
              onClick={onManage}
            />
            <ActionButton
              icon="fort"
              label={S.war.hud.fortress}
              hint="F"
              pressed={dock === "fort"}
              disabled={!onOwnTile && dock !== "fort"}
              title={onOwnTile ? S.war.hud.fortOpen : S.war.hud.needOwnTile}
              onClick={() => onDock("fort")}
            />
            <ActionButton
              icon="hero"
              label={S.war.hud.hero}
              hint="H"
              pressed={dock === "hero"}
              disabled={!me}
              title={S.war.hud.heroOpen}
              onClick={() => onDock("hero")}
            />
            <ActionButton icon="backpack" label={S.hud.backpack} onClick={onBackpack} />
          </div>
        ) : (
          <button
            className="panel action-handle"
            onClick={() => setBarOpen(true)}
            title="Mở thanh hành động"
            aria-label="Mở thanh hành động"
            aria-expanded={false}
          >
            <Icon name="chevUp" size={14} />
            <span>Hành động</span>
          </button>
        ))}

      {/* Jail options + debt banner + destroy ring (above the action bar) */}
      <div className={"above-bar" + (barOpen ? "" : " bar-folded")}>
        {canAct && game.phase === "roll" && cur.inJail && (
          <div className="panel jail-pop">
            <span className="jail-header">🔒 {S.hud.jailHeader}</span>
            <button onClick={() => dispatch({ type: "roll" })}>{S.hud.jailRoll}</button>
            <button disabled={cur.cash < JAIL_FINE} onClick={() => dispatch({ type: "payJailFine" })}>
              {S.hud.jailPay(JAIL_FINE)}
            </button>
            {cur.jailCards > 0 && (
              <button onClick={() => dispatch({ type: "useJailCard" })}>{S.hud.jailCard}</button>
            )}
          </div>
        )}
        <DestroyRingButton />
        {game.pending?.type === "debt" && v.isMyDecision && debtReady && (
          <div className="debt-banner">
            ⚠️ {S.hud.debt(game.pending.amount)}
            {game.pending.creditor !== null &&
              ` ${S.hud.debtCreditor(game.players[game.pending.creditor].name)}`}
            . {S.hud.debtHint}
          </div>
        )}
      </div>
    </>
  );
}

function ActionButton({
  icon,
  label,
  onClick,
  disabled,
  primary,
  pressed,
  hint,
  title,
}: {
  icon: IconName;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  primary?: boolean;
  pressed?: boolean;
  hint?: string;
  title?: string;
}) {
  return (
    <button
      className={"action-btn" + (primary ? " primary" : "") + (pressed ? " pressed" : "")}
      disabled={disabled}
      onClick={onClick}
      aria-pressed={pressed === undefined ? undefined : pressed}
      title={title ?? (hint ? `${label} (${hint})` : label)}
    >
      <Icon name={icon} size={19} />
      <span className="action-label">{label}</span>
      {hint && <kbd className="action-key">{hint}</kbd>}
    </button>
  );
}
