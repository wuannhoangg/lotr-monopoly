// Bảng "Anh hùng" (dock bên phải): đại chiêu, đội quân và Sách Phép (giá vàng, thời gian hồi, mô tả ngắn).
// Không còn cấp độ, kinh nghiệm hay PP (luật mới: phép tốn vàng).
import { useState } from "react";
import { useStore } from "../store";
import { BOARD, tileAt } from "../game/board";
import { ARMY_CAP } from "../game/balance";
import { SPELL_IDS, SPELL_META, canCast, spellCooldownLeft, spellCost, type SpellMeta } from "../game/spells";
import type { GameState, Player, SpellId } from "../game/types";
import { squadsTotal } from "../game/units";
import { PIECE_INFO, S, money } from "./strings";
import { Icon, spellIcon } from "./icons";
import { SquadList, Pips } from "./WarCommon";
import { gateOf } from "./warLogic";
import { useViewer } from "./viewer";
import "./phone-hero.css";

const TIER_LABEL: Record<1 | 2 | 3, string> = {
  1: "Phép nhỏ",
  2: "Phép vừa",
  3: "Phép lớn",
};

/** Đối thủ còn sống */
function rivalsOf(game: GameState, me: Player): Player[] {
  return game.players.filter((p) => p.id !== me.id && !p.bankrupt);
}

/** Ô hợp lệ cho phép (kiểm tra bằng chính canCast, không lặp luật) */
function validTiles(game: GameState, me: Player, id: SpellId): number[] {
  return BOARD.map((_, i) => i).filter((i) => canCast(game, me.id, id, undefined, i) === null);
}

function validRivals(game: GameState, me: Player, id: SpellId): Player[] {
  return rivalsOf(game, me).filter((r) => canCast(game, me.id, id, r.id) === null);
}

/** Phép có thể chọn trên thẻ hay không (đã tính luật tương ứng với loại mục tiêu), kèm lý do nếu không */
function spellAvail(game: GameState, me: Player, myTurn: boolean, m: SpellMeta): { ok: boolean; reason: string | null } {
  if (!myTurn) return { ok: false, reason: S.war.hero.notMyTurn };
  if (game.pending || game.trade) return { ok: false, reason: S.war.hero.busy };
  if (m.targetKind === "player") {
    if (validRivals(game, me, m.id).length > 0) return { ok: true, reason: null };
    return { ok: false, reason: canCast(game, me.id, m.id) ?? S.war.hero.noTargets };
  }
  if (m.targetKind === "enemyTile" || m.targetKind === "ownTile" || m.targetKind === "anyTile") {
    if (validTiles(game, me, m.id).length > 0) return { ok: true, reason: null };
    return { ok: false, reason: canCast(game, me.id, m.id) ?? S.war.hero.noTargets };
  }
  const r = canCast(game, me.id, m.id);
  return { ok: r === null, reason: r };
}

const needsPlayer = (m: SpellMeta) => m.targetKind === "player";
const needsTile = (m: SpellMeta) => m.targetKind === "enemyTile" || m.targetKind === "ownTile" || m.targetKind === "anyTile";

export function HeroContent() {
  const game = useStore((s) => s.game);
  const dispatch = useStore((s) => s.dispatch);
  const [spell, setSpell] = useState<SpellId | null>(null);
  const [tPlayer, setTPlayer] = useState<number | null>(null);
  const [tTile, setTTile] = useState<number | null>(null);
  const [ultTarget, setUltTarget] = useState<number | null>(null);
  const v = useViewer();
  if (!game) return null;
  // the viewer's own hero, army and spells (never the player on turn's)
  const me = v.player;
  if (!me) return null;
  const gate = gateOf(game, me);
  const rivals = rivalsOf(game, me);
  const race = PIECE_INFO[me.race] ?? PIECE_INFO[0];
  const needsRival = me.race === 0 || me.race === 1; // Hobbit & Elf ultimates need a target
  const ultCd = me.ultimateCooldown ?? 0;
  const ultReady = me.ultimateReady && ultCd === 0;
  const ultTargetOk = !needsRival || (ultTarget !== null && rivals.some((r) => r.id === ultTarget));
  const ultCanUse = gate.canAct && ultReady && ultTargetOk;
  const armUsed = squadsTotal(me.army);
  const free = (me.freeCastsLeft ?? 0) > 0;

  const pick = (id: SpellId) => {
    const m = SPELL_META[id];
    if (!m) return;
    setSpell(id);
    setTPlayer(needsPlayer(m) ? (validRivals(game, me, id)[0]?.id ?? null) : null);
    setTTile(needsTile(m) ? (validTiles(game, me, id)[0] ?? null) : null);
  };

  const meta = spell ? SPELL_META[spell] : undefined;
  let castReason: string | null = null;
  let castCost = 0;
  if (meta && spell) {
    if (!gate.myTurn) castReason = S.war.hero.notMyTurn;
    else if (needsPlayer(meta) && tPlayer === null) castReason = S.war.hero.noTargets;
    else if (needsTile(meta) && tTile === null) castReason = S.war.hero.noTargets;
    else castReason = canCast(game, me.id, spell, tPlayer ?? undefined, tTile ?? undefined);
    castCost = free ? 0 : spellCost(game, me.id, spell, { player: tPlayer ?? undefined, tile: tTile ?? undefined });
  }

  const byTier = ([1, 2, 3] as const).map((t) => ({
    tier: t,
    items: SPELL_IDS.map((id) => SPELL_META[id]).filter((m) => m.tier === t),
  }));

  return (
    <div className="wu-hero">
      <header className="wu-hero-head">
        <span className="wu-hero-icon" aria-hidden="true">
          {race.icon}
        </span>
        <div>
          <b className="wu-hero-name" style={{ color: game.players[me.id].color }}>
            {race.name}
          </b>
          <div className="wu-hero-sub">Anh hùng · {money(me.cash)}</div>
        </div>
      </header>

      <div className="wu-stats-row">
        <div>
          <span>{S.war.hero.army}</span>
          <b>
            {armUsed}/{ARMY_CAP}
          </b>
        </div>
        <div>
          <span>{S.war.hud.fortress}</span>
          <b>{game.tiles[me.position].owner === me.id ? S.war.fort.level(game.tiles[me.position].houses) : "—"}</b>
        </div>
      </div>

      <section className="wu-sec">
        <div className="wu-row">
          <h4>{S.war.hero.ultimate}</h4>
          <span className={"wu-chip" + (ultReady ? " ok" : "")}>
            {ultReady ? S.war.hero.ultimateReady : `Hồi ${ultCd} vòng`}
          </span>
        </div>
        <p className="wu-note">{S.war.hero.ultimateDesc[me.race] ?? ""}</p>
        {needsRival && ultReady && <RivalSelect rivals={rivals} value={ultTarget} onChange={setUltTarget} />}
        <button
          className="primary wu-wide"
          disabled={!ultCanUse}
          title={!ultTargetOk ? S.war.hero.ultimateNeedsRival : ""}
          onClick={() =>
            dispatch({ type: "ultimate", targetPlayer: needsRival ? (ultTarget ?? undefined) : undefined })
          }
        >
          {S.war.hero.ultimateUse}
        </button>
      </section>

      <section className="wu-sec">
        <h4>{S.war.hero.army}</h4>
        <Pips used={armUsed} cap={ARMY_CAP} />
        <SquadList squads={me.army} empty={S.war.fort.emptyArmy} />
      </section>

      <section className="wu-sec">
        <div className="wu-row">
          <h4>
            <Icon name="book" size={16} /> {S.war.hero.spellbook}
          </h4>
          <span className="wu-chip">{me.castThisTurn && !free ? "Đã niệm phép lượt này" : free ? "Miễn phí 1 phép" : "1 phép/lượt"}</span>
        </div>
        <p className="wu-note">Phép tốn vàng, thường có hồi theo vòng. Mỗi lượt chỉ niệm một phép.</p>

        <div className="wu-spell-list" role="list">
          {byTier.map(({ tier, items }) => (
            <div key={tier} className="wu-tier" role="group" aria-label={TIER_LABEL[tier]}>
              <div className="wu-tier-head">{TIER_LABEL[tier]}</div>
              {items.map((m) => {
                const av = spellAvail(game, me, gate.myTurn, m);
                const cd = spellCooldownLeft(me, m.id);
                const cost = free ? 0 : spellCost(game, me.id, m.id);
                const unaffordable = !free && me.cash < cost;
                const blocked = !av.ok || cd > 0;
                const reason = cd > 0 ? `${m.name} còn hồi ${cd} vòng` : av.reason;
                return (
                  <button
                    key={m.id}
                    role="listitem"
                    className={
                      "wu-spell" +
                      (spell === m.id ? " sel" : "") +
                      (blocked || unaffordable ? " off" : "")
                    }
                    disabled={!av.ok || cd > 0}
                    title={reason ?? m.desc}
                    aria-pressed={spell === m.id}
                    onClick={() => pick(m.id)}
                  >
                    <span className="wu-spell-head">
                      <span className="wu-spell-name">
                        <Icon name={spellIcon(m.iconKey)} size={18} />
                        <b>{m.name}</b>
                      </span>
                      <span className={"wu-cost" + (unaffordable ? " short" : "")}>
                        {free ? "miễn phí" : `${cost} vàng`}
                      </span>
                    </span>
                    <small>{m.desc}</small>
                    <span className="wu-spell-meta">
                      <span>{m.cooldown > 0 ? `Hồi ${m.cooldown} vòng` : "Không hồi"}</span>
                      {cd > 0 && <span className="wu-spell-cd">còn {cd} vòng</span>}
                      {cd === 0 && reason && <span className="wu-spell-why">{reason}</span>}
                    </span>
                  </button>
                );
              })}
            </div>
          ))}
        </div>

        {meta && spell && (
          <div className="wu-cast">
            <p className="wu-note">
              <b>{meta.name}</b>: {meta.costNote} Giá hiện tại: {free ? "miễn phí" : money(castCost)}.
            </p>
            {needsPlayer(meta) && (
              <RivalSelect rivals={validRivals(game, me, spell)} value={tPlayer} onChange={setTPlayer} />
            )}
            {needsTile(meta) && (
              <label className="wu-select">
                <span>{S.war.hero.tile}</span>
                <select
                  value={tTile ?? ""}
                  onChange={(e) => setTTile(e.target.value === "" ? null : Number(e.target.value))}
                >
                  <option value="">{S.war.hero.pickTile}</option>
                  {validTiles(game, me, spell).map((i) => {
                    const o = game.tiles[i].owner;
                    return (
                      <option key={i} value={i}>
                        {tileAt(i).name}
                        {o !== null ? ` · ${game.players[o].name}` : ""}
                      </option>
                    );
                  })}
                </select>
              </label>
            )}
            <button
              className="primary wu-wide"
              disabled={castReason !== null || !gate.myTurn}
              onClick={() =>
                dispatch({
                  type: "cast",
                  spell,
                  targetPlayer: needsPlayer(meta) ? (tPlayer ?? undefined) : undefined,
                  targetTile: needsTile(meta) ? (tTile ?? undefined) : undefined,
                })
              }
            >
              {S.war.hero.cast}: {meta.name}
            </button>
            {castReason && <p className="wu-note wu-warn">{castReason}</p>}
          </div>
        )}
      </section>
    </div>
  );
}

function RivalSelect({
  rivals,
  value,
  onChange,
}: {
  rivals: Player[];
  value: number | null;
  onChange: (v: number | null) => void;
}) {
  return (
    <label className="wu-select">
      <span>{S.war.hero.rival}</span>
      <select value={value ?? ""} onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))}>
        <option value="">{S.war.hero.pickRival}</option>
        {rivals.map((r) => (
          <option key={r.id} value={r.id}>
            {r.name}
          </option>
        ))}
      </select>
    </label>
  );
}
