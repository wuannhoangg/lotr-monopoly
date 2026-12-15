// HUD of "Xem sân giữa": the round button in the top-right cluster (phím T), the caption plate at the bottom centre
// with the "Bỏ qua" button, and the rules that end the tour: a decision for the viewer, the FX director taking the
// camera, the viewer's turn, the end of the game, a camera mode change, Esc, a click or tap anywhere (the HUD buttons
// keep working; a click on one of them ends the tour first). The tour itself is in world/yardTour.ts.
import { useEffect, useRef } from "react";
import { useStore } from "../store";
import { showToast } from "../fx/wfDom";
import { subscribeCameraMode } from "../world/cameraMode";
import { YARD_TOUR_STOPS, startYardTour, stopYardTour, useYardTour } from "../world/yardTour";
import { useViewer } from "./viewer";
import { isTypingTarget } from "./keyGuard";
import { Icon } from "./icons";
import "./YardTour.css";

const LABEL = "Xem sân giữa";

/** Starts the tour, or ends it when it runs. Shared by the button and the T key. */
function useTourControls(disabled: boolean, running: boolean) {
  const disabledRef = useRef(disabled);
  const runningRef = useRef(running);
  useEffect(() => {
    disabledRef.current = disabled;
    runningRef.current = running;
  });
  const begin = () => {
    if (disabledRef.current) return;
    if (runningRef.current) {
      stopYardTour();
      return;
    }
    if (startYardTour() === "off") showToast("Hiệu ứng đang tắt: không xem được sân giữa", "#f2d27a", 1800);
  };
  return begin;
}

export function YardTourButton() {
  const game = useStore((s) => s.game);
  const fxBusy = useStore((s) => s.fxBusy);
  const v = useViewer();
  const tour = useYardTour();
  const running = tour.on && !tour.returning;
  // the button is off while a decision waits for the viewer (a pending buy, auction, siege, debt or a trade offer),
  // while the FX director has the camera, and after the game. In a local game isMyDecision is true for any human
  // actor, so the open decision is checked too.
  const decision = (!!game?.pending || !!game?.trade) && v.isMyDecision;
  const disabled = !game || game.phase === "gameover" || fxBusy || decision;
  const begin = useTourControls(disabled, running);

  // a decision, the FX director or the end of the game ends a running tour at once (it glides back)
  useEffect(() => {
    if (disabled) stopYardTour();
  }, [disabled]);

  // the viewer's own turn (roll, then the actions) ends a running tour, so the roll is never behind it
  const myTurn = v.isMyTurn;
  const wasMyTurn = useRef(myTurn);
  useEffect(() => {
    const was = wasMyTurn.current;
    wasMyTurn.current = myTurn;
    if (myTurn && !was) stopYardTour();
  }, [myTurn]);

  // a camera mode change drops the tour at once: the new mode takes the camera
  useEffect(() => subscribeCameraMode(() => stopYardTour({ instant: true })), []);

  // leaving the game (the HUD unmounts) drops the tour at once
  useEffect(() => () => stopYardTour({ instant: true }), []);

  // T starts or stops the tour (ignored while typing); Esc, a click or a tap anywhere ends a running tour
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTypingTarget(e) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "t" || e.key === "T") begin();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // begin reads the current flags through refs, so the listener is attached once
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!running) return;
    const onKey = (e: KeyboardEvent) => {
      if (isTypingTarget(e)) return;
      if (e.key === "Escape") stopYardTour();
    };
    // capture phase: the skip runs before the click reaches a HUD button (a roll then still happens after the glide starts)
    const onDown = () => stopYardTour();
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onDown, true);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onDown, true);
    };
  }, [running]);

  return (
    <button
      className={"panel mute-btn yt-btn" + (running ? " active" : "")}
      onClick={begin}
      disabled={disabled}
      title={`${LABEL} (nhấn T)`}
      aria-label={LABEL}
      aria-pressed={running}
    >
      <Icon name="tour" size={18} />
    </button>
  );
}

export function YardTourOverlay() {
  const tour = useYardTour();
  const visible = tour.on && !tour.returning;
  const stop = tour.stop >= 0 ? YARD_TOUR_STOPS[tour.stop] : null;
  return (
    <div className={"yt-plate" + (visible ? " is-on" : "")} aria-hidden={!visible}>
      <div className="yt-text" role="status" aria-live="polite">
        <div className={"yt-caption" + (stop && tour.shown ? " is-shown" : "")}>{stop?.caption ?? ""}</div>
        {stop && (
          <div className="yt-step">
            {tour.stop + 1} / {YARD_TOUR_STOPS.length}
          </div>
        )}
      </div>
      <button className="yt-skip" onClick={() => stopYardTour()} tabIndex={visible ? 0 : -1} aria-label="Bỏ qua">
        Bỏ qua
      </button>
    </div>
  );
}
