// Bảng "Thành trì" (dock bên phải): pháo đài, đồn trú, thế trận, chiêu mộ và đạo quân.
import { useState, type CSSProperties } from "react";
import { useStore } from "../store";
import { canBuild, canSellHouse } from "../game/engine";
import { GROUP_META, ZONE_META, tileAt } from "../game/board";
import { canRecruit, garrisonCapacity, zoneOfTile } from "../game/war";
import { ARMY_CAP } from "../game/balance";
import { STANCE_LABEL, recruitableUnits, squadsTotal } from "../game/units";
import { money, S } from "./strings";
import { ClassBadge, Pips, SquadList } from "./WarCommon";
import { STANCES, counterText, gateOf, stanceEdges, tacticList } from "./warLogic";
import { useViewer } from "./viewer";
import "./phone-war.css";

export function FortressContent() {
  const game = useStore((s) => s.game);
  const dispatch = useStore((s) => s.dispatch);
  const v = useViewer();
  const [to, setTo] = useState<"garrison" | "army">("garrison");
  if (!game) return null;
  // the viewer's own fortress and army (never the player on turn's)
  const me = v.player;
  if (!me) return null;
  const gate = gateOf(game, me);
  const tile = me.position;
  const t = tileAt(tile);
  const ts = game.tiles[tile];
  const own = ts.owner === me.id;
  const editable = own && gate.action;
  const zone = zoneOfTile(tile);
  const units = zone ? recruitableUnits(zone) : [];
  const garCap = garrisonCapacity(ts.houses);
  const garUsed = squadsTotal(ts.garrison);
  const armCap = ARMY_CAP;
  const armUsed = squadsTotal(me.army);
  const color = t.group ? GROUP_META[t.group].color : "#5a6b8f";
  const note = !own ? S.war.fort.notOwn : !gate.action ? S.war.fort.notAction : null;
  const refund = Math.floor((t.houseCost ?? 0) / 2);
  const buildable = editable && canBuild(game, me, tile);
  const sellable = editable && canSellHouse(game, me, tile);

  const recruitBlock = (unitId: string, n: number): string | null => {
    if (!editable) return note ?? S.war.fort.notAction;
    return canRecruit(game, me.id, unitId, n, to);
  };

  return (
    <div className="wu-fort">
      <div className="wu-deed-mini" style={{ ["--zone" as string]: color } as CSSProperties}>
        <b>{t.name}</b>
        {zone && <span>{ZONE_META[zone].label}</span>}
      </div>
      {note && <p className="wu-note">{note}</p>}

      {own && (
        <>
          <section className="wu-sec">
            <div className="wu-row">
              <span className="wu-lv">{S.war.fort.level(ts.houses)}</span>
            </div>
            <div className="btn-row">
              {buildable && (
                <button className="primary" onClick={() => dispatch({ type: "build", tile })}>
                  {ts.houses >= 4 ? S.war.fort.upgradeFortress(t.houseCost ?? 0) : S.war.fort.build(t.houseCost ?? 0)}
                </button>
              )}
              {sellable && (
                <button onClick={() => dispatch({ type: "sellHouse", tile })}>{S.war.fort.sell(refund)}</button>
              )}
            </div>
          </section>

          <section className="wu-sec">
            <h4>
              {S.war.fort.garrison} · {S.war.fort.slots(garUsed, garCap)}
            </h4>
            <Pips used={garUsed} cap={garCap} />
            <SquadList squads={ts.garrison} empty={S.war.fort.emptyGarrison} />
          </section>

          <section className="wu-sec">
            <h4>{S.war.fort.stance}</h4>
            <p className="wu-note">{S.war.fort.stanceNote}</p>
            <div className="wu-stances">
              {STANCES.map((st) => {
                const e = stanceEdges(st);
                const active = ts.stance === st;
                return (
                  <button
                    key={st}
                    className={"wu-stance" + (active ? " sel" : "")}
                    disabled={!editable}
                    aria-pressed={active}
                    onClick={() => {
                      if (!active) dispatch({ type: "setStance", stance: st });
                    }}
                  >
                    <b>{STANCE_LABEL[st]}</b>
                    <small>{S.war.fort.stanceDesc[st]}</small>
                    <small className="wu-edge-line">
                      {S.war.fort.stanceBeats}: {tacticList(e.beats)} · {S.war.fort.stanceLosesTo}:{" "}
                      {tacticList(e.losesTo)}
                    </small>
                  </button>
                );
              })}
            </div>
            <div className={"wu-prot" + (ts.protectedRounds > 0 ? " on" : "")}>
              {ts.protectedRounds > 0 ? S.war.fort.protection(ts.protectedRounds) : S.war.fort.noProtection}
            </div>
          </section>

          <section className="wu-sec">
            <h4>{S.war.fort.recruit}</h4>
            {!zone || units.length === 0 ? (
              <p className="wu-note">{zone ? S.war.fort.noUnits : S.war.fort.notInZone}</p>
            ) : (
              <>
                <div className="wu-seg" role="group" aria-label={S.war.fort.recruitTo}>
                  <button className={to === "garrison" ? "on" : ""} onClick={() => setTo("garrison")}>
                    {S.war.fort.toGarrison}
                  </button>
                  <button className={to === "army" ? "on" : ""} onClick={() => setTo("army")}>
                    {S.war.fort.toArmy}
                  </button>
                </div>
                {units.map((u) => {
                  const b1 = recruitBlock(u.id, 1);
                  const b5 = recruitBlock(u.id, 5);
                  return (
                    <div key={u.id} className="wu-unit-row">
                      <span className="wu-unit-icon" aria-hidden="true">
                        {u.icon}
                      </span>
                      <div className="wu-unit-info">
                        <div className="wu-unit-title">
                          <b>{u.name}</b> <ClassBadge cls={u.cls} />
                          {u.elite && <span className="wu-elite">{S.war.fort.elite}</span>}
                        </div>
                        <small>
                          {S.war.fort.power} {u.power} · {S.war.fort.cost} {money(u.cost)}
                        </small>
                        <small className="wu-counter">{counterText(u.cls)}</small>
                      </div>
                      <div className="wu-recruit-btns">
                        <button
                          disabled={b1 !== null}
                          title={b1 ?? ""}
                          onClick={() => dispatch({ type: "recruit", unit: u.id, count: 1, to })}
                        >
                          +1
                        </button>
                        <button
                          disabled={b5 !== null}
                          title={b5 ?? ""}
                          onClick={() => dispatch({ type: "recruit", unit: u.id, count: 5, to })}
                        >
                          +5
                        </button>
                      </div>
                    </div>
                  );
                })}
              </>
            )}
          </section>
        </>
      )}

      <section className="wu-sec">
        <h4>
          {S.war.fort.army} · {S.war.fort.slots(armUsed, armCap)}
        </h4>
        <Pips used={armUsed} cap={armCap} />
        <SquadList squads={me.army} empty={S.war.fort.emptyArmy} />
      </section>
    </div>
  );
}
