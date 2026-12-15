// Chiếc Nhẫn: băng nhiệm vụ Orodruin và vị trí Nazgûl, hộp thoại tranh đoạt Nhẫn, nút hủy Nhẫn.
import { useStore } from "../store";
import { useFxSettled } from "./useFxSettled";
import { currentPlayer } from "../game/engine";
import { ORODRUIN_TILE } from "../game/balance";
import { tileAt } from "../game/board";
import { S } from "./strings";
import { Corners, RingIcon } from "./Ornaments";
import { gateOf } from "./warLogic";
import { useViewer } from "./viewer";

/** Băng trên cùng: nhiệm vụ hủy Nhẫn (nếu đang chạy) và vị trí Nazgûl */
export function RingBanners() {
  const game = useStore((s) => s.game);
  if (!game || game.phase === "gameover") return null;
  const q = game.ringQuest;
  const bearer = q ? game.players[q.bearer] : null;
  return (
    <div className="wu-banners" role="status" aria-live="polite">
      {q && bearer && (
        <div className="wu-banner quest">
          <RingIcon size={16} /> {S.war.hud.questBanner(q.roundsLeft, bearer.name)}
        </div>
      )}
      {game.nazgul.active && (
        <div className="wu-banner nazgul">🦇 {S.war.hud.nazgulBanner(tileAt(game.nazgul.tile).name)}</div>
      )}
    </div>
  );
}

/** Hộp thoại khi người chơi đứng cùng ô với người đang giữ Nhẫn */
export function RingDuelModal() {
  const game = useStore((s) => s.game);
  const dispatch = useStore((s) => s.dispatch);
  const pd = game?.pending;
  const v = useViewer();
  const ready = useFxSettled(pd?.type === "ringDuel");
  if (!game || !pd || pd.type !== "ringDuel" || !ready || !v.isMyDecision) return null;
  const cur = currentPlayer(game);
  const bearer = game.players[pd.bearer];
  return (
    <div className="modal-mask">
      <div className="panel modal wu-duel" role="dialog" aria-modal="true" aria-label={S.war.ring.duelTitle}>
        <Corners />
        <h3>
          <RingIcon size={18} /> {S.war.ring.duelTitle}
        </h3>
        <p className="modal-line">{S.war.ring.duelBody(cur.name, bearer.name)}</p>
        <p className="modal-line center wu-duel-levels">{S.war.ring.duelRule}</p>
        <div className="btn-row">
          <button className="primary" onClick={() => dispatch({ type: "duelForRing" })}>
            {S.war.ring.duelFight}
          </button>
          <button onClick={() => dispatch({ type: "declineRingDuel" })}>{S.war.ring.duelSkip}</button>
        </div>
      </div>
    </div>
  );
}

/** Nút "Hủy Nhẫn tại Orodruin": chỉ hiện khi người chơi đang giữ Nhẫn, đứng trên ô 34, và đến lượt */
export function DestroyRingButton() {
  const game = useStore((s) => s.game);
  const dispatch = useStore((s) => s.dispatch);
  const v = useViewer();
  if (!game) return null;
  const me = v.player;
  if (!me) return null;
  const gate = gateOf(game, me);
  const holding = game.ringBearer === me.id && me.position === ORODRUIN_TILE;
  if (!holding || !gate.action) return null;
  const quest = game.ringQuest;
  return (
    <button
      className="primary wu-destroy"
      disabled={quest !== null}
      onClick={() => dispatch({ type: "destroyRing" })}
    >
      <RingIcon size={14} />{" "}
      {quest ? S.war.hud.destroyRingBusy(quest.roundsLeft) : S.war.hud.destroyRing}
    </button>
  );
}
