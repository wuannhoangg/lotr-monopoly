import { useEffect, useState } from "react";
import { actorOf } from "../game/ai";
import { autoAct } from "../game/autoAct";
import { rulesOf } from "../game/rules";
import { useLobby, useNetGame } from "../net/lobbyStore";
import { useStore } from "../store";
import type { GameState } from "../game/types";

interface ClockState {
  game: GameState | null;
  gameStartedAt: number;
  turnKey: string;
  turnStartedAt: number;
  lastPhase: GameState["phase"] | null;
  gameTimerSent: boolean;
  autoTurnKey: string | null;
  /** Khoá (lượt:người) mà máy vừa tự đi giúp; null = chưa có */
  afkKey: string | null;
  lastNow: number;
}

// Shared because GameClockChip and TurnTimerBar are commonly mounted together.
// Without this small shared scheduler, two hook instances could dispatch the
// same timeout action before Zustand has rendered the first result.
const clock: ClockState = {
  game: null,
  gameStartedAt: 0,
  turnKey: "",
  turnStartedAt: 0,
  lastPhase: null,
  gameTimerSent: false,
  autoTurnKey: null,
  afkKey: null,
  lastNow: 0,
};

/** Mỗi quyết định (đổi phase, loại pending, lần tung đôi) có hạn giờ riêng. */
function turnKeyOf(game: GameState): string {
  const p = game.pending;
  // Đấu giá chuyển lượt qua từng người và từng mức giá: mỗi bước là một quyết định mới.
  const auction = p?.type === "auction" ? `${p.turn}:${p.bid}:${p.passed.length}` : "";
  return `${game.turnNumber}:${game.current}:${game.phase}:${p?.type ?? "-"}:${game.doublesCount}:${actorOf(game).id}:${auction}`;
}

/** Người bị tự đi giúp được nhận diện theo (lượt, người), để người khác cùng lượt vẫn có đủ giờ. */
function afkKeyOf(game: GameState): string {
  return `${game.turnNumber}:${actorOf(game).id}`;
}

/** Sau khi máy đã tự đi một lần trong lượt này, các bước còn lại chỉ chờ tối đa AFK_STEP_SECONDS. */
const AFK_STEP_SECONDS = 10;
function limitSeconds(game: GameState, turnSeconds: number): number {
  return clock.afkKey === afkKeyOf(game) ? Math.min(turnSeconds, AFK_STEP_SECONDS) : turnSeconds;
}

const ELAPSED_KEY = "tdtp.gameclock.v1";
const ELAPSED_TTL_MS = 3 * 60 * 60 * 1000;

/** Thời gian đã chơi của chính ván này (tải lại trang không được đặt lại đồng hồ ván). */
function restoredElapsed(game: GameState, guest: boolean): number {
  if (game.startedAt === undefined) return 0;
  // Khách chỉ hiển thị: tính từ mã ván do host gửi (giờ máy gần đúng), không cần bản lưu riêng.
  if (guest) return Math.min(Math.max(0, Date.now() - game.startedAt), 3 * 60 * 60 * 1000);
  try {
    const raw = JSON.parse(globalThis.localStorage?.getItem(ELAPSED_KEY) ?? "null") as { id?: unknown; elapsed?: unknown; at?: unknown } | null;
    // chỉ để tải lại giữa ván không bị đặt lại giờ; bỏ quá lâu (3 giờ, cùng hạn với thẻ ghế online) thì coi như ván mới
    const fresh = raw !== null && typeof raw.at === "number" && Date.now() - raw.at < ELAPSED_TTL_MS;
    if (raw && fresh && raw.id === game.startedAt && typeof raw.elapsed === "number" && raw.elapsed > 0) return raw.elapsed;
  } catch {
    // bộ nhớ bị chặn hoặc hỏng: coi như ván mới
  }
  return 0;
}

let lastElapsedSave = 0;
function saveElapsed(game: GameState, now: number): void {
  if (game.startedAt === undefined || now - lastElapsedSave < 2_000) return;
  lastElapsedSave = now;
  try {
    globalThis.localStorage?.setItem(ELAPSED_KEY, JSON.stringify({ id: game.startedAt, elapsed: Math.max(0, now - clock.gameStartedAt), at: Date.now() }));
  } catch {
    // không lưu được thì thôi
  }
}

function syncClock(game: GameState | null, now: number, paused = false, guest = false): void {
  if (!game) {
    clock.game = null;
    clock.gameStartedAt = 0;
    clock.turnKey = "";
    clock.turnStartedAt = 0;
    clock.lastPhase = null;
    clock.gameTimerSent = false;
    clock.autoTurnKey = null;
    clock.afkKey = null;
    clock.lastNow = 0;
    return;
  }

  if (paused && clock.game === game && clock.lastNow > 0) {
    const elapsed = Math.max(0, now - clock.lastNow);
    // Chỉ đồng hồ lượt dừng khi có hoạt hình; đồng hồ ván chạy theo giờ thực để ván không dài hơn mức đã hứa.
    clock.turnStartedAt += elapsed;
  }

  // Ván mới = một state khác hẳn, trông như vừa tạo, trong khi state trước đó đã có diễn biến.
  const isFresh = (g: GameState) => g.turnNumber === 1 && g.current === 0 && g.eventSeq === 0 && g.logSeq === 1;
  const looksLikeNewGame =
    clock.game !== null && clock.game !== game && game.phase !== "gameover" && isFresh(game) && !isFresh(clock.game);
  if (clock.game === null || looksLikeNewGame || clock.game.phase === "gameover") {
    clock.gameStartedAt = now - restoredElapsed(game, guest);
    clock.turnKey = turnKeyOf(game);
    clock.turnStartedAt = now;
    clock.gameTimerSent = false;
    clock.autoTurnKey = null;
    clock.afkKey = null;
  } else {
    const nextTurnKey = turnKeyOf(game);
    const extraTurn = clock.lastPhase === "action" && game.phase === "roll";
    if (nextTurnKey !== clock.turnKey || extraTurn) {
      clock.turnKey = nextTurnKey;
      clock.turnStartedAt = now;
      clock.autoTurnKey = null;
    }
  }
  clock.game = game;
  clock.lastPhase = game.phase;
  clock.lastNow = now;
}

function humanDecisionActor(game: GameState): number | null {
  if (game.phase === "gameover" || game.trade) return null;
  const actor = actorOf(game);
  if (actor.bankrupt || actor.isAI) return null;
  return actor.id;
}

/**
 * Local display/timeout scheduler. Timestamps are intentionally local and
 * approximate for guests; only local games and the host may dispatch timeout
 * actions, while AI turns remain owned by the existing AI scheduler.
 */
export function useGameClock() {
  const game = useStore((s) => s.game);
  const mode = useStore((s) => s.mode);
  const fxBusy = useStore((s) => s.fxBusy);
  const dispatch = useStore((s) => s.dispatch);
  const { myPlayerId } = useNetGame();
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const tick = () => {
      const current = Date.now();
      syncClock(game, current, fxBusy, mode === "client");
      setNow(current);

      if (!game || game.phase === "gameover") return;
      const rules = rulesOf(game);
      if (mode === "local" || mode === "host") saveElapsed(game, current);
      const canHostAct = mode === "local" || (mode === "host" && myPlayerId !== null);

      if (canHostAct && rules.gameMinutes !== null && current - clock.gameStartedAt >= rules.gameMinutes * 60_000) {
        if (!clock.gameTimerSent) {
          clock.gameTimerSent = true;
          dispatch({ type: "timeUp" });
        }
        return;
      }

      const actorId = humanDecisionActor(game);
      // Máy chủ phòng đi giúp cả ghế khách (qua cầu hostApplyFor); khách không tự đi.
      const actorIsMine = mode === "local" || mode === "host";
      if (
        !fxBusy &&
        actorId !== null &&
        actorIsMine &&
        rules.turnSeconds !== null &&
        current - clock.turnStartedAt >= limitSeconds(game, rules.turnSeconds) * 1_000 &&
        clock.autoTurnKey !== clock.turnKey
      ) {
        const action = autoAct(game, Math.random);
        clock.autoTurnKey = clock.turnKey;
        clock.afkKey = afkKeyOf(game);
        if (action) {
          if (mode === "host" && actorId !== myPlayerId) useLobby.getState().hostApplyFor(actorId, action);
          else dispatch(action);
        }
      }
    };

    syncClock(game, Date.now(), fxBusy, mode === "client");
    tick();
    const timer = globalThis.setInterval(tick, 250);
    return () => globalThis.clearInterval(timer);
  }, [dispatch, fxBusy, game, mode, myPlayerId]);

  const rules = game ? rulesOf(game) : null;
  const gameSecondsLeft =
    game && rules?.gameMinutes !== null && rules
      ? Math.max(0, Math.ceil((rules.gameMinutes * 60_000 - (now - clock.gameStartedAt)) / 1_000))
      : null;
  const actorId = game ? humanDecisionActor(game) : null;
  const turnSecondsLeft =
    game && rules?.turnSeconds !== null && rules
      ? Math.max(0, Math.ceil((limitSeconds(game, rules.turnSeconds) * 1_000 - (now - clock.turnStartedAt)) / 1_000))
      : null;
  const turnProgress =
    rules?.turnSeconds !== null && rules && turnSecondsLeft !== null
      ? Math.max(0, Math.min(1, turnSecondsLeft / (game ? limitSeconds(game, rules.turnSeconds) : rules.turnSeconds)))
      : 0;

  return {
    gameSecondsLeft,
    turnSecondsLeft: actorId === null ? null : turnSecondsLeft,
    gameProgress:
      rules?.gameMinutes !== null && rules && gameSecondsLeft !== null
        ? Math.max(0, Math.min(1, gameSecondsLeft / (rules.gameMinutes * 60)))
        : 0,
    turnProgress: actorId === null ? 0 : turnProgress,
    turnActorId: actorId,
  };
}
