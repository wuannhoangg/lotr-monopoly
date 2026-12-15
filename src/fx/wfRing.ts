// Nazgûl raid (fell beast flight, dark shockwave, red vignette, strike), the Ring quest countdown, the Ring duel,
// the Ring's destruction in the Orodruin, and the Ring dropping to the ground when it is lost.
import * as THREE from "three";
import type { GameEvent, GameState } from "../game/types";
import { tileCenter } from "../components/positions";
import { wfAdd, wfModel, wfNow } from "./wfStage";
import {
  GOLD,
  clamp,
  darkShock,
  easeIn,
  easeInOut,
  flatRing,
  glowSprite,
  heroXZ,
  lerp,
  playerOf,
  popLabel,
} from "./wfProps";
import { fx, later } from "./particles";
import { glowAt, ringWave, beamColumn } from "./glow";
import { sfx } from "./sound";
import { shakeCamera, cinematicFocus } from "./camera";
import { fxBus, ATTACK_IMPACT } from "./bus";
import { screenFlash, vignetteRed } from "./wfDom";

type Ev<T extends GameEvent["type"]> = Extract<GameEvent, { type: T }>;

// The Nazgûl strike lives in the pieces agent's NazgulToken.tsx (`nazgulApi.strikeAt`). A glob import is used so the
// FX still builds while that file does not exist yet (the glob then matches nothing and the call is a no-op).
const nazgulModules = import.meta.glob("../components/NazgulToken.tsx");

/** Ask the board's Nazgûl token to strike tile `tile`, if the token module exists. Never throws. */
function callNazgulStrike(tile: number): void {
  const loader = nazgulModules["../components/NazgulToken.tsx"];
  if (!loader) return;
  loader()
    .then((mod) => {
      const api = (mod as { nazgulApi?: { strikeAt?: (t: number, done?: () => void) => void } }).nazgulApi;
      api?.strikeAt?.(tile);
    })
    .catch(() => undefined);
}

/** Nazgûl raid: the token flies from the old tile to the new one (its own model, no second beast here). If it attacked, the
 *  tile is struck: dark shockwave, screaming, a red vignette, and the hero is marked. */
export function playNazgul(ev: Ev<"nazgul">, g: GameState | null): number {
  const a = tileCenter(ev.from);
  const b = tileCenter(ev.to);
  const FLY = 1.8;
  const DUR = 3.2;
  const beastAt = (u: number) => ({
    x: lerp(a.x, b.x, u),
    z: lerp(a.z, b.z, u),
    y: 2.0 + 1.6 * Math.sin(Math.PI * clamp(u)), // the token's own arc height
  });
  // the Nazgûl itself is the NazgulToken (it flies the arc on the state change); this cinematic adds no second beast
  // wraith glow trailing the rider (pale violet, larger than the fire glows so it reads at camera distance)
  for (let k = 0; k < 12; k++) {
    later(0.15 + k * 0.18, () => {
      const p = beastAt(easeInOut((k + 1) / 13));
      glowAt(p.x, p.y + 1.4, p.z, "#9a86ff", 2.4, 0.55, 1.4);
    });
  }
  for (let k = 0; k < 14; k++) {
    later(0.1 + k * 0.12, () => {
      const p = beastAt(easeInOut((k + 1) / 15));
      fx.smoke(p.x, p.y, p.z, 2, "#1c1420");
    });
  }
  sfx.wail();
  cinematicFocus((a.x + b.x) / 2, (a.z + b.z) / 2, Math.max(16, Math.hypot(b.x - a.x, b.z - a.z) * 0.9 + 12), DUR, 0);

  later(FLY, () => {
    fx.smoke(b.x, 0.6, b.z, 14, "#14101a");
    darkShock(b.x, b.z, 5.2, 1.0);
    if (ev.attacked === null) return;
    callNazgulStrike(ev.to);
    sfx.wail();
    sfx.impact();
    shakeCamera(0.6, 0.8);
    vignetteRed(1000);
    screenFlash("rgba(120,0,10,0.55)", 500);
    const hp = heroXZ(g, ev.attacked);
    popLabel("Nazgûl tấn công!", "#ff5a4a", hp.x, 4.6, hp.z, { dur: 2.2, rise: 0.6, big: true });
  });
  return DUR;
}

/** Ring quest (Orodruin): a lava-glowing countdown ring over the bearer and "Orodruin: còn N vòng", pulsing red light. */
export function playRingQuest(ev: Ev<"ringQuest">, g: GameState | null): number {
  const p = heroXZ(g, ev.bearer);
  const DUR = 2.4;
  const root = new THREE.Group();
  root.position.set(p.x, 0, p.z);
  const ring = flatRing("#ff6a1a", 0.95);
  ring.position.y = 3.0;
  const halo = glowSprite("#ff3a1a", 3.4, 0.8);
  halo.position.set(0, 1.4, 0);
  root.add(ring, halo);
  const ringMat = ring.material as THREE.MeshBasicMaterial;
  const haloMat = halo.material as THREE.SpriteMaterial;
  wfAdd(root, DUR, (k, t) => {
    const fade = k > 0.8 ? clamp((1 - k) / 0.2) : 1;
    ring.scale.setScalar(1.4 + 0.12 * Math.sin(t * 6));
    ring.position.y = 3 + 0.2 * Math.sin(t * 3);
    ringMat.opacity = 0.95 * fade;
    haloMat.opacity = (0.5 + 0.4 * Math.sin(t * 7)) * fade;
  });
  popLabel(`Orodruin: còn ${ev.roundsLeft} vòng`, "#ff7a2a", p.x, 5.0, p.z, { dur: DUR, rise: 0.4, big: true });
  for (let k = 0; k < 4; k++) later(k * 0.6, () => glowAt(p.x, 1.4, p.z, "#ff4a1a", 3.6, 0.5, 2.6));
  fx.embers(p.x, 0.5, p.z, 12);
  sfx.drone();
  cinematicFocus(p.x, p.z, 15, DUR, 0.2);
  return DUR;
}

/** Ring duel: the challenger strikes the bearer; golden sparks fly on each clash; the winner takes the Ring. */
export function playRingDuel(ev: Ev<"ringDuel">, g: GameState | null): number {
  const ch = heroXZ(g, ev.challenger);
  const br = heroXZ(g, ev.bearer);
  const mx = (ch.x + br.x) / 2;
  const mz = (ch.z + br.z) / 2;
  const loser = ev.winner === ev.bearer ? ev.challenger : ev.bearer;
  fxBus.emit({ type: "attack", player: ev.challenger, x: br.x, z: br.z });
  cinematicFocus(mx, mz, 13, 3.0, 0.3);
  for (const delay of [ATTACK_IMPACT, ATTACK_IMPACT + 0.8]) {
    later(delay, () => {
      glowAt(mx, 1.3, mz, GOLD, 3.2, 0.5, 3.0);
      ringWave(mx, mz, GOLD, 3.6, 0.7);
      fx.impactSparks(mx, 1.3, mz, 70, GOLD);
      sfx.clashVolley(2);
      shakeCamera(0.35, 0.5);
    });
  }
  later(ATTACK_IMPACT, () => fxBus.emit({ type: "hit", player: loser, fromX: ch.x, fromZ: ch.z }));
  later(0.3, () => fx.whirl(mx, 0.3, mz, GOLD, 1.8));
  later(ATTACK_IMPACT + 1.6, () => {
    const w = heroXZ(g, ev.winner);
    const name = playerOf(g, ev.winner)?.name ?? "";
    popLabel(`${name} giành Nhẫn!`, GOLD, w.x, 4.6, w.z, { dur: 2.0, rise: 0.6, big: true });
    fx.sparkles(w.x, 1.4, w.z, 26, GOLD);
    sfx.chime();
  });
  return 3.4;
}

/** Ring destroyed: the Ring flies into the Orodruin (tile 34), melts into light, and the volcano erupts in gold. */
export function playRingDestroyed(ev: Ev<"ringDestroyed">, g: GameState | null): number {
  const from = heroXZ(g, ev.player);
  const v = tileCenter(34);
  const FLY = 1.9;
  const DUR = 4.4;
  const t0 = wfNow();
  wfModel("prop_ring", {
    dur: DUR,
    update: (m, now) => {
      if (!m.obj) return;
      const el = now - t0;
      const u = easeIn(clamp(el / FLY));
      m.obj.position.set(lerp(from.x, v.x, u), lerp(2.6, 2.3, u) + 0.5 * Math.sin(el * 6) * (1 - u), lerp(from.z, v.z, u));
      m.obj.scale.setScalar(Math.max(0.05, 2.0 * (1 - 0.8 * u)));
      m.obj.rotation.set(0, el * 5, 0);
    },
  });
  for (let k = 0; k < 18; k++) {
    later(0.1 + k * 0.1, () => {
      const u = easeIn((k + 1) / 19);
      fx.sparkles(lerp(from.x, v.x, u), 2.4, lerp(from.z, v.z, u), 3, GOLD, 0.2);
    });
  }
  cinematicFocus((from.x + v.x) / 2, (from.z + v.z) / 2, 22, FLY + 0.2, 0.2);
  later(FLY, () => {
    glowAt(v.x, 2.4, v.z, "#fff3c0", 9, 1.0, 3.2);
    beamColumn(v.x, v.z, 30, "#fff1b0", 3.4);
    ringWave(v.x, v.z, "#fff1b0", 8, 1.2);
    later(0.25, () => ringWave(v.x, v.z, GOLD, 12, 1.4));
    fx.fireworks(v.x, v.z, 14, 4.0, 9);
    screenFlash("rgba(255,247,214,0.95)", 1600);
    shakeCamera(0.9, 1.4);
    sfx.horn();
    sfx.chime();
    cinematicFocus(v.x, v.z, 24, 3.6, 0.3);
  });
  return DUR;
}

/** The Ring falls to the ground at (x, z) when it is lost (Nazgûl, jail, duel): spins, drops, bounces, glints. */
export function ringDrop(x: number, z: number): void {
  const t0 = wfNow();
  const ox = (Math.random() - 0.5) * 1.6;
  const oz = (Math.random() - 0.5) * 1.6;
  wfModel("prop_ring", {
    dur: 2.4,
    update: (m, now) => {
      if (!m.obj) return;
      const el = now - t0;
      const fall = clamp(el / 0.8);
      let y = lerp(3.0, 0.25, fall * fall);
      if (el > 0.8) {
        const b = el - 0.8;
        y = 0.25 + 0.35 * Math.max(0, Math.sin(b * 9)) * Math.exp(-b * 3);
      }
      m.obj.position.set(x + ox * fall, y, z + oz * fall);
      m.obj.rotation.set(0, el * 4, 0);
      m.obj.scale.setScalar(2.0);
    },
  });
  later(0.8, () => {
    fx.sparkles(x + ox, 0.4, z + oz, 22, GOLD, 0.3);
    ringWave(x + ox, z + oz, GOLD, 2.6, 0.7);
    sfx.chime();
    // Gollum scampers in from behind and snatches for the Ring
    const gx0 = x - 3.2;
    const gz0 = z - 2.2;
    const tStart = wfNow();
    wfModel("monster_gollum", {
      dur: 3.0,
      update: (m, now) => {
        if (!m.obj) return;
        const el = now - tStart;
        const k = clamp(el / 2.2);
        const gx = lerp(gx0, x + ox, k);
        const gz = lerp(gz0, z + oz, k);
        m.obj.position.set(gx, 0.04 * Math.abs(Math.sin(el * 14)), gz);
        m.obj.rotation.set(0, Math.atan2(x + ox - gx0, z + oz - gz0), 0);
      },
    });
    fx.sparkles(gx0 + 2, 0.5, gz0 + 1.4, 10, GOLD, 0.25);
  });
}
