// Battle cinematic (BattleResult.rounds). Both armies appear as real low-poly figures on the contested tile,
// facing each other across a gap. The tactic and stance are announced, then each round plays out: both lines
// surge, clash (flash, sparks, dust, a volley of sword sounds), dice roll above each side, the units that the
// round cost fall one by one, and damage numbers float up. The winner's banner rises; a loser's sinks.
// Skippable: skip() jumps to the final pose and the victory effects.
import * as THREE from "three";
import type { BattleResult, GameState, Squad } from "../game/types";
import { getUnit, squadsTotal, STANCE_LABEL, TACTIC_LABEL } from "../game/units";
import { inwardDir, tileCenter } from "../components/positions";
import type { ModelRole } from "../assets/models";
import { wfAdd, wfModel, wfRemoveModel, type WfModel } from "./wfStage";
import { bannerGroup, clamp, colorOf, sumDieSprite, easeOut, lerp, popLabel, type WfBanner, type WfDie, easeIn } from "./wfProps";
import { fx, later } from "./particles";
import { glowAt, ringWave } from "./glow";
import { sfx } from "./sound";
import { shakeCamera, cinematicFocus } from "./camera";
import { setSkipVisible, type Playing } from "./wfDom";

const INTRO = 1.0;
const ROUND = 1.55;
const H_START = 3.0; // half-distance of the front ranks from the tile centre
const H_CLASH = 0.8;
const H_BACK = 1.9;
const MAX_FIGS = 10;
/** Figure size multiplier: the battle is staged at a closer camera, so the soldiers are scaled up to read. */
const FIG_SCALE = 1.3;
const RANK_GAP = 0.55;
const FILE_GAP = 0.7;

interface Fig {
  ent: WfModel;
  rank: number;
  lat: number;
  phase: number;
  scale: number;
  fallRound: number;
  order: number;
}

interface Side {
  /** -1 attacker (faces +tangent), +1 defender (faces -tangent) */
  s: -1 | 1;
  figs: Fig[];
  winner: boolean;
  banner: WfBanner;
  die: WfDie;
  color: string;
}

/** Model role and scale for a unit id (class + faction, see DESIGN-MECHANICS section 1). */
function roleFor(unit: string): { role: ModelRole; scale: number } {
  if (/warg/.test(unit)) return { role: "unit_warg", scale: 1.05 };
  if (/mumak/.test(unit)) return { role: "monster_mumak", scale: 0.5 };
  if (/troll_siege/.test(unit)) return { role: "unit_catapult", scale: 0.8 };
  if (/troll/.test(unit)) return { role: "unit_ogre", scale: 0.8 };
  if (/orc/.test(unit)) return { role: "unit_goblin", scale: 1.0 };
  let cls: string = "inf";
  try {
    cls = getUnit(unit).cls;
  } catch {
    // unknown unit id: plain infantry
  }
  switch (cls) {
    case "cav":
      return { role: "unit_horse_white", scale: 0.95 };
    case "siege":
      return { role: "unit_siege", scale: 0.85 };
    case "archer":
      return { role: "unit_archer", scale: 0.9 };
    case "spear":
      return { role: "unit_knight", scale: 1.0 };
    default:
      return { role: "unit_knight_plate", scale: 1.0 };
  }
}

/** Figures per side: about one per 1.5 units, at most MAX_FIGS. */
function figCount(units: number): number {
  return units <= 0 ? 0 : Math.min(MAX_FIGS, Math.max(1, Math.round(units / 1.5)));
}

/** Units at the start of the battle = survivors + every loss over the rounds shown. */
function startSquads(surv: Squad[], lossLists: Squad[][]): Squad[] {
  const m = new Map<string, number>();
  for (const q of [...surv, ...lossLists.flat()]) {
    if (q.count > 0) m.set(q.unit, (m.get(q.unit) ?? 0) + q.count);
  }
  return [...m].map(([unit, count]) => ({ unit, count }));
}

/** Time (battle clock) at which a figure falls, or Infinity if it survives. */
function fallTime(f: Fig): number {
  return f.fallRound >= 0 ? INTRO + f.fallRound * ROUND + 0.45 + f.order * 0.06 : Infinity;
}

/** Decides which figures fall in which round: front ranks first, in proportion to the units lost. */
function assignFalls(figs: Fig[], units: number, losses: number[]): void {
  const order = [...figs].sort((a, b) => a.rank - b.rank || a.lat - b.lat);
  let left = units;
  losses.forEach((loss, round) => {
    if (loss <= 0 || order.length === 0) return;
    const before = Math.max(1, left);
    left = Math.max(0, left - loss);
    const want = left <= 0 ? order.length : Math.round((loss / before) * order.length);
    const k = Math.min(order.length, Math.max(1, want));
    for (let j = 0; j < k; j++) {
      const f = order.shift();
      if (f) {
        f.fallRound = round;
        f.order = j;
      }
    }
  });
}

function buildFigs(squads: Squad[], dur: number, losses: number[]): Fig[] {
  const units = squadsTotal(squads);
  const n = figCount(units);
  const flat: string[] = [];
  for (const q of squads) for (let k = 0; k < q.count; k++) flat.push(q.unit);
  const cols = Math.min(5, Math.max(1, Math.ceil(n / 2)));
  const figs: Fig[] = [];
  for (let i = 0; i < n; i++) {
    const unit = flat[Math.min(flat.length - 1, Math.floor(((i + 0.5) * flat.length) / n))];
    const rk = roleFor(unit);
    const rank = Math.floor(i / cols);
    const idx = i % cols;
    const inRank = Math.min(cols, n - rank * cols);
    figs.push({
      ent: wfModel(rk.role, { dur }),
      rank,
      lat: (idx - (inRank - 1) / 2) * FILE_GAP,
      phase: i * 1.7,
      scale: rk.scale * FIG_SCALE,
      fallRound: -1,
      order: 0,
    });
  }
  assignFalls(figs, units, losses);
  return figs;
}

/** Full battle cinematic. Returns its duration and a skip that jumps to the outcome. */
export function playBattle(r: BattleResult, g: GameState | null): Playing {
  const tok = { alive: true };
  const c = tileCenter(r.tile);
  const inv = inwardDir(r.tile);
  const dx = inv.dx;
  const dz = inv.dz;
  const tx = -dz; // tangent: the line the two armies face across
  const tz = dx;
  const nR = Math.min(3, r.rounds.length);
  const END = INTRO + nR * ROUND;
  const total = END + 1.6;
  const attWins = r.winner === "attacker";
  const attLoss = r.rounds.slice(0, nR).map((x) => squadsTotal(x.attLosses));
  const defLoss = r.rounds.slice(0, nR).map((x) => squadsTotal(x.defLosses));
  const attCol = colorOf(g, r.attacker);
  const defCol = colorOf(g, r.defender);

  const attFigs = buildFigs(
    startSquads(r.attSurvivors, r.rounds.slice(0, nR).map((x) => x.attLosses)),
    total + 0.5,
    attLoss,
  );
  const defFigs = buildFigs(
    startSquads(r.defSurvivors, r.rounds.slice(0, nR).map((x) => x.defLosses)),
    total + 0.5,
    defLoss,
  );

  // Props that live in the anchor group (banners and dice); disposed with it.
  const anchor = new THREE.Group();
  const attBan = bannerGroup(attCol);
  const defBan = bannerGroup(defCol);
  const attDie = sumDieSprite(attCol);
  const defDie = sumDieSprite(defCol);
  anchor.add(attBan.group, defBan.group, attDie.sprite, defDie.sprite);
  attDie.sprite.position.set(c.x - tx * 1.3, 3.1, c.z - tz * 1.3);
  defDie.sprite.position.set(c.x + tx * 1.3, 3.1, c.z + tz * 1.3);
  attDie.sprite.visible = false;
  defDie.sprite.visible = false;

  const sides: Side[] = [
    { s: -1, figs: attFigs, winner: attWins, banner: attBan, die: attDie, color: attCol },
    { s: 1, figs: defFigs, winner: !attWins, banner: defBan, die: defDie, color: defCol },
  ];

  // ---------- timeline helpers ----------
  const sched = (t: number, fn: () => void) =>
    later(t, () => {
      if (tok.alive) fn();
    });

  /** Half-distance of the front ranks at battle time `lt`. */
  const hAt = (lt: number): number => {
    if (lt < INTRO) return lerp(4.6, H_START, easeOut(lt / INTRO));
    const x = lt - INTRO;
    const i = Math.floor(x / ROUND);
    if (i >= nR) return H_BACK;
    const u = x - i * ROUND;
    const hs = i === 0 ? H_START : H_BACK;
    if (u < 0.35) return lerp(hs, H_CLASH, easeIn(u / 0.35));
    if (u < 0.9) return H_CLASH;
    return lerp(H_CLASH, H_BACK, easeOut((u - 0.9) / 0.55));
  };

  const figPos = (sd: Side, f: Fig, H: number) => ({
    x: c.x + tx * sd.s * (H + f.rank * RANK_GAP) + dx * f.lat,
    z: c.z + tz * sd.s * (H + f.rank * RANK_GAP) + dz * f.lat,
  });

  const place = (sd: Side, H: number, lt: number, ri: number, u: number) => {
    const yaw = Math.atan2(-sd.s * tx, -sd.s * tz); // face the enemy line
    for (const f of sd.figs) {
      const m = f.ent.obj;
      if (!m) continue;
      const ft = fallTime(f);
      const dead = lt >= ft;
      let off = H + f.rank * RANK_GAP;
      let y = 0.03 * Math.abs(Math.sin(lt * 7 + f.phase));
      let rx = 0;
      let sc = f.scale;
      if (dead) {
        const fk = clamp((lt - ft) / 0.6);
        rx = -fk * (Math.PI / 2); // fall backwards, away from the enemy
        y = -0.12 * fk;
        sc = f.scale * (1 - 0.2 * fk) * (1 - clamp((lt - ft - 1.1) / 0.5));
      } else if (lt >= END) {
        if (sd.winner) {
          y = 0.12 * Math.abs(Math.sin((lt - END) * 6 + f.phase));
        } else if (sd.s === -1) {
          // attacker repulsed: the survivors pull back and fade
          off += (lt - END) * 1.6;
          sc = f.scale * (1 - clamp((lt - END) / 1.1));
        } else {
          // defender overrun: the survivors turn to ash
          sc = f.scale * (1 - clamp((lt - END) / 0.8));
          y = -0.04 * clamp((lt - END) / 0.8);
        }
      } else if (f.rank === 0 && ri >= 0 && ri < nR && u > 0.3 && u < 0.85) {
        rx = Math.sin(clamp((u - 0.3) / 0.55) * Math.PI) * 0.35; // lean into the strike
      }
      const px = c.x + tx * sd.s * off + dx * f.lat;
      const pz = c.z + tz * sd.s * off + dz * f.lat;
      m.position.set(px, y, pz);
      m.rotation.set(rx, yaw, 0, "YXZ");
      m.scale.setScalar(Math.max(0.0001, sc));
    }
  };

  const poseBanner = (b: WfBanner, s: number, H: number, lt: number, won: boolean) => {
    const off = H + 1.7;
    b.group.position.set(c.x + tx * s * off, 0, c.z + tz * s * off);
    let h = 0.3 + 2.1 * easeOut(lt / 0.7);
    if (lt >= END) h = won ? 2.5 + 0.12 * Math.sin((lt - END) * 4) : Math.max(0.6, 2.4 * (1 - clamp((lt - END) / 0.9)));
    b.pole.scale.set(1.4, h, 1.4);
    b.pole.position.y = h / 2;
    b.cloth.position.set(0.38, h - 0.25, 0.02);
  };

  // tumbling values while the dice are in the air: two-dice totals (2-12)
  const spin = (lt: number, side: number, ri: number) => 2 + ((Math.floor(lt * 14) + side * 3 + ri * 2) % 11);

  // ---------- anchor driver (poses, banners, dice) ----------
  let lastT = 0;
  let skipped = false;
  let skipT = 0;
  let lastA = 0;
  let lastB = 0;
  const driver = (_k: number, t: number): boolean => {
    lastT = t;
    if (skipped && t - skipT > 0.45) return true;
    const lt = skipped ? total : t;
    const H = hAt(lt);
    const x = lt - INTRO;
    const ri = x >= 0 ? Math.floor(x / ROUND) : -1;
    const u = x >= 0 ? x - ri * ROUND : 0;
    const inRounds = ri >= 0 && ri < nR;

    for (const sd of sides) place(sd, H, lt, ri, u);
    poseBanner(attBan, -1, H, lt, attWins);
    poseBanner(defBan, 1, H, lt, !attWins);

    const showDice = inRounds || (nR > 0 && lt > END);
    attDie.sprite.visible = showDice;
    defDie.sprite.visible = showDice;
    if (showDice) {
      const idx = inRounds ? ri : nR - 1;
      const roll = r.rounds[idx].roll;
      const rolling = inRounds && u < 0.42;
      const vA = rolling ? spin(lt, 0, ri) : roll[0];
      const vB = rolling ? spin(lt, 1, ri) : roll[1];
      if (vA !== lastA) {
        attDie.set(vA);
        lastA = vA;
      }
      if (vB !== lastB) {
        defDie.set(vB);
        lastB = vB;
      }
    }
    return false;
  };

  // ---------- announce ----------
  wfAdd(
    anchor,
    total,
    driver,
    () => {
      tok.alive = false;
      setSkipVisible(false);
    },
  );
  setSkipVisible(true);
  cinematicFocus(c.x, c.z, 10.5, total, 0.05);
  sched(0.02, () => sfx.warHorn());
  sched(0.3, () => {
    popLabel(TACTIC_LABEL[r.tactic], attCol, c.x - tx * 2.4, 4.4, c.z - tz * 2.4, { dur: END - 0.4, rise: 0.2, scale: 0.6 });
    popLabel(`${STANCE_LABEL[r.stance]}`, defCol, c.x + tx * 2.4, 4.4, c.z + tz * 2.4, { dur: END - 0.4, rise: 0.2, scale: 0.6 });
  });

  // ---------- rounds ----------
  for (let i = 0; i < nR; i++) {
    const ct = INTRO + i * ROUND + 0.4; // the moment the lines meet
    sched(ct, () => {
      glowAt(c.x, 1.2, c.z, "#fff3c8", 3.8, 0.45, 3.0);
      ringWave(c.x, c.z, "#e8d4a0", 3.6, 0.7);
      fx.impactSparks(c.x, 1.2, c.z, 64, "#ffd27a");
      fx.dust(c.x - tx * H_CLASH, 0.3, c.z - tz * H_CLASH, 12, "#c9b48a");
      fx.dust(c.x + tx * H_CLASH, 0.3, c.z + tz * H_CLASH, 12, "#c9b48a");
      sfx.clashVolley(3);
      shakeCamera(0.22 + 0.04 * i, 0.45);
    });
    sched(ct + 0.25, () => {
      if (attLoss[i] > 0) {
        popLabel(`−${attLoss[i]} quân`, "#ff9a7a", c.x - tx * 2.4, 2.4, c.z - tz * 2.4, { dur: 1.5, rise: 1.0, scale: 0.5 });
      }
      if (defLoss[i] > 0) {
        popLabel(`−${defLoss[i]} quân`, "#ff9a7a", c.x + tx * 2.4, 2.4, c.z + tz * 2.4, { dur: 1.5, rise: 1.0, scale: 0.5 });
      }
    });
  }

  // falling figures: dust when they drop, ash a little later
  for (const sd of sides) {
    for (const f of sd.figs) {
      const ft = fallTime(f);
      if (!Number.isFinite(ft)) continue;
      const p = figPos(sd, f, H_CLASH);
      sched(ft + 0.02, () => fx.dust(p.x, 0.3, p.z, 6, "#c9b48a"));
      sched(ft + 1.1, () => fx.smoke(p.x, 0.5, p.z, 6, "#4a4036"));
    }
  }

  // ---------- outcome ----------
  let finaleDone = false;
  const finale = () => {
    if (finaleDone) return;
    finaleDone = true;
    const w = attWins ? attCol : defCol;
    sfx.horn();
    fx.fireworks(c.x, c.z, 3, 2.2, 2.2);
    if (attWins && r.captured) {
      glowAt(c.x, 1.5, c.z, attCol, 4.5, 0.6, 3.0);
      ringWave(c.x, c.z, attCol, 5, 0.9);
    }
    popLabel(
      attWins ? (r.captured ? "Chiếm thành!" : "Chiến thắng!") : "Thủ thành vững!",
      w,
      c.x,
      4.8,
      c.z,
      { dur: 2.4, rise: 0.6, big: true },
    );
    cinematicFocus(c.x, c.z, 15, 2.4, 0);
  };
  sched(END, finale);

  const skip = () => {
    if (!tok.alive) return;
    tok.alive = false;
    skipped = true;
    skipT = lastT;
    setSkipVisible(false);
    finale();
    for (const sd of sides) for (const f of sd.figs) wfRemoveModel(f.ent);
  };

  return { dur: total, skip };
}
