import { useMemo } from "react";
import { autoAct } from "../game/autoAct";
import { rulesOf } from "../game/rules";
import type { GameState } from "../game/types";
import { useStore } from "../store";
import { useGameClock } from "./useGameClock";
import { useViewer } from "./viewer";
import "./gameclock.css";

function formatClock(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(safe / 60);
  return `${String(minutes).padStart(2, "0")}:${String(safe % 60).padStart(2, "0")}`;
}

function urgency(seconds: number): string {
  if (seconds < 10) return " critical";
  if (seconds < 60) return " warning";
  return "";
}

/** Centre-board game countdown. It is absent for unlimited standard games. */
export function GameClockChip() {
  const game = useStore((s) => s.game);
  const { gameSecondsLeft } = useGameClock();
  if (!game || game.phase === "gameover" || rulesOf(game).gameMinutes === null || gameSecondsLeft === null) return null;

  return (
    <div
      className={`game-clock-chip${urgency(gameSecondsLeft)}`}
      role="timer"
      aria-label={`Thời gian còn lại ${formatClock(gameSecondsLeft)}`}
    >
      <span className="game-clock-time">{formatClock(gameSecondsLeft)}</span>
      <span className="game-clock-round">Vòng {game.turnNumber}</span>
    </div>
  );
}

/** Máy sẽ làm gì khi hết giờ lượt, nói bằng lời để người chơi biết trước điều gì sắp xảy ra. */
function autoActionHint(game: GameState): string {
  const action = autoAct(game, () => 0.5);
  switch (action?.type) {
    case "roll":
      return "tự gieo xúc xắc";
    case "payJailFine":
      return "tự nộp phạt ra tù";
    case "useJailCard":
      return "tự dùng thẻ thoát ngục";
    case "buy":
      return "tự mua đất";
    case "declineBuy":
      return "bỏ qua việc mua";
    case "auctionPass":
      return "bỏ qua đấu giá";
    case "declineRingDuel":
      return "từ chối thách đấu Nhẫn";
    case "endTurn":
      return "tự kết thúc lượt";
    case "sellHouse":
    case "mortgage":
      return "tự bán nhà hoặc thế chấp để trả nợ";
    default:
      return "đi giúp bạn";
  }
}

/** Dải đếm ngược lượt cho người đang phải quyết: số giây, việc máy sẽ tự làm, và thanh còn lại. */
export function TurnTimerBar() {
  const game = useStore((s) => s.game);
  const v = useViewer();
  const { turnSecondsLeft, turnProgress, turnActorId } = useGameClock();
  const turnSeconds = game ? rulesOf(game).turnSeconds : null;
  const hint = useMemo(() => (game && turnActorId !== null ? autoActionHint(game) : ""), [game, turnActorId]);
  if (!game || turnSeconds === null || turnSecondsLeft === null || turnActorId === null) return null;

  const actor = game.players[turnActorId];
  const mine = !v.isNet || v.id === turnActorId;
  const text = mine ? `Hết giờ máy sẽ ${hint}` : `Lượt của ${actor.name}`;
  return (
    <div
      className={`turn-timer-bar${urgency(turnSecondsLeft)}`}
      role="timer"
      aria-label={`${text}, còn ${turnSecondsLeft} giây`}
    >
      <div className="turn-timer-label">
        <strong>{turnSecondsLeft}s</strong>
        <span>{text}</span>
      </div>
      <div className="turn-timer-track" aria-hidden="true">
        <div className="turn-timer-fill" style={{ width: `${turnProgress * 100}%` }} />
      </div>
    </div>
  );
}

/** Đồng hồ ván và dải đếm lượt xếp chung một hàng; đặt trong `.hud-stack` để không đè lên băng sự kiện. */
export function GameClockRow() {
  return (
    <div className="game-clock-row">
      <GameClockChip />
      <TurnTimerBar />
    </div>
  );
}
