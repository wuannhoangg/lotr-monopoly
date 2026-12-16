// Hộp thoại vây hãm: hiện khi người chơi con người đứng trên lãnh địa đối thủ không được bảo hộ.
import { useStore } from "../store";
import { useFxSettled } from "./useFxSettled";
import { currentPlayer, rentOf } from "../game/engine";
import { GROUP_META, ZONE_META, tileAt } from "../game/board";
import { SCOUT_COST } from "../game/balance";
import { scoutsForFree } from "../game/buffs";
import { STANCE_LABEL, squadsTotal } from "../game/units";
import type { GameState } from "../game/types";
import { S } from "./strings";
import { Corners } from "./Ornaments";
import { CounterWheel, PowerBars, SquadList } from "./WarCommon";
import { useViewer } from "./viewer";
import "./phone-war.css";
import { TACTICS, bandView, bestTactic, fmtRatio, forecastFor, stanceList, tacticEdges, type BandView, type SiegePending } from "./warLogic";

export function SiegeModal() {
  const game = useStore((s) => s.game);
  const pd = game?.pending;
  const v = useViewer();
  const ready = useFxSettled(pd?.type === "siege");
  if (!game || !pd || pd.type !== "siege" || !ready || !v.isMyDecision) return null;
  const cur = currentPlayer(game);
  if (cur.bankrupt) return null;
  return <SiegeBody game={game} pd={pd} />;
}

function SiegeBody({ game, pd }: { game: GameState; pd: SiegePending }) {
  const dispatch = useStore((s) => s.dispatch);
  const cur = currentPlayer(game);
  const t = tileAt(pd.tile);
  const ts = game.tiles[pd.tile];
  const owner = game.players[pd.owner];
  const zone = t.group ? ZONE_META[GROUP_META[t.group].zone] : null;
  const known = pd.scouted; // Stance | null: chỉ có khi đã do thám
  const hasArmy = squadsTotal(cur.army) > 0;
  const canInvade = hasArmy && ts.protectedRounds === 0 && !ts.mortgaged;
  const free = scoutsForFree(cur); // Elves scout for free (engine rule)
  const scoutCost = free ? 0 : SCOUT_COST;
  const canScout = known === null && cur.cash >= scoutCost;
  const rent = rentOf(game, pd.tile);
  const base = {
    tile: pd.tile,
    attacker: cur.id,
    defender: owner.id,
    attArmy: cur.army,
    defGarrison: ts.garrison,
    fortLevel: ts.houses,
    attHeroLevel: cur.hero.level,
    defHeroLevel: owner.hero.level,
  };

  return (
    <div className="modal-mask">
      <div className="panel modal wu-siege" role="dialog" aria-modal="true" aria-label={S.war.siege.title}>
        <Corners />
        <h3>⚔️ {S.war.siege.title}</h3>
        <p className="wu-intro">{S.war.siege.intro(t.name)}</p>

        <header className="wu-deed" style={{ ["--zone" as string]: zone?.color ?? "#5a6b8f" }}>
          <div className="wu-deed-main">
            <b>{t.name}</b>
            {zone && <span className="wu-deed-zone">{zone.label}</span>}
          </div>
          <div className="wu-deed-meta">
            <span>{S.war.siege.owner(owner.name)}</span>
            <span>{S.war.siege.fortLevel(ts.houses)}</span>
            <span className={"wu-prot-chip" + (ts.protectedRounds > 0 ? " on" : "")}>
              {ts.protectedRounds > 0 ? S.war.siege.protectedFor(ts.protectedRounds) : S.war.siege.unprotected}
            </span>
          </div>
        </header>

        <div className="wu-siege-body">
        <div className="wu-siege-grid">
          <div className="wu-col">
            <section className="wu-sec">
              <h4>{S.war.siege.garrison}</h4>
              <SquadList squads={ts.garrison} empty={S.war.siege.garrisonEmpty} />
              {squadsTotal(ts.garrison) > 0 && (
                <div className="wu-line">{S.war.siege.garrisonTotal(squadsTotal(ts.garrison))}</div>
              )}
              <div className={"wu-line wu-stance-line" + (known ? "" : " unknown")}>
                {known ? S.war.siege.stanceKnown(STANCE_LABEL[known]) : S.war.siege.stanceUnknown}
              </div>
            </section>

            <section className="wu-sec">
              <h4>{S.war.siege.army}</h4>
              <SquadList squads={cur.army} empty={S.war.siege.noArmy} />
              {hasArmy && <div className="wu-line">{S.war.siege.armyTotal(squadsTotal(cur.army))}</div>}
            </section>

            <section className="wu-sec">
              <h4>{S.war.siege.wheelTitle}</h4>
              <CounterWheel stance={known} />
              <p className="wu-note">{known ? S.war.siege.wheelNote : S.war.siege.wheelUnknown}</p>
            </section>
          </div>

          <div className="wu-col">
            <section className="wu-sec">
              <h4>{S.war.siege.forecast}</h4>
              <p className="wu-note">{S.war.siege.forecastNote}</p>
              {TACTICS.map((tac) => {
                const f = forecastFor(base, tac, known);
                const view: BandView = f ? bandView(f) : "unclear";
                const edges = tacticEdges(tac);
                const blockedReason = canInvade ? "" : S.war.siege.noArmy;
                return (
                  <div key={tac} className={"wu-fc " + view}>
                    <button
                      className="primary wu-tac-btn"
                      disabled={!canInvade}
                      title={blockedReason}
                      onClick={() => dispatch({ type: "invade", tactic: tac })}
                    >
                      {S.war.tactic[tac]}
                    </button>
                    <div className="wu-fc-body">
                      {f ? (
                        <>
                          <PowerBars attLo={f.attLo} attHi={f.attHi} def={f.def} />
                          <div className="wu-fc-foot">
                            {f.attHi <= 0 ? (
                              <span className="wu-band unclear">{S.war.siege.noForce}</span>
                            ) : (
                              <>
                                <span className="wu-ratio">
                                  {f.known
                                    ? S.war.siege.ratio(fmtRatio(f.ratioLo))
                                    : S.war.siege.ratioRange(fmtRatio(f.ratioLo), fmtRatio(f.ratioHi))}
                                </span>
                                <span className={"wu-band " + view}>{S.war.siege.band[view]}</span>
                              </>
                            )}
                          </div>
                        </>
                      ) : (
                        <div className="wu-empty">—</div>
                      )}
                      <div className="wu-edge">
                        {edges.strong.length > 0 && <span>{S.war.siege.beats(stanceList(edges.strong))}</span>}
                        {edges.weak.length > 0 && <span>{S.war.siege.losesTo(stanceList(edges.weak))}</span>}
                      </div>
                    </div>
                  </div>
                );
              })}
              {known && (
                <p className="wu-note wu-counter-hint">
                  {S.war.siege.counterHint(S.war.tactic[bestTactic(known)], STANCE_LABEL[known])}
                </p>
              )}
            </section>
          </div>
        </div>
        </div>

        <div className="btn-row wu-siege-actions">
          <button disabled={!canScout} onClick={() => dispatch({ type: "scout" })}>
            {known !== null
              ? S.war.siege.scouted
              : free
                ? S.war.siege.scoutFree
                : S.war.siege.scout(SCOUT_COST)}
          </button>
          <button className="primary" onClick={() => dispatch({ type: "payRent" })}>
            {S.war.siege.payRent(rent)}
          </button>
        </div>
      </div>
    </div>
  );
}
