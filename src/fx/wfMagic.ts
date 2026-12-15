// Protection, recruiting, stance, scouting, level-up and capture cinematics.
// Each play* function plays one event and returns its duration in seconds.
import * as THREE from "three";
import type { GameEvent, GameState } from "../game/types";
import { getUnit, STANCE_LABEL } from "../game/units";
import { tileCenter } from "../components/positions";
import { wfAdd } from "./wfStage";
import {
  GOLD,
  STANCE_ICON,
  bannerGroup,
  clamp,
  colorOf,
  dieSprite,
  domeMesh,
  easeIn,
  easeOut,
  easeOutBack,
  flatRing,
  glowSprite,
  heroXZ,
  popLabel,
  veilMesh,
  orbMesh,
  type WfBanner,
} from "./wfProps";
import { fx, later } from "./particles";
import { glowAt, ringWave, beamColumn } from "./glow";
import { sfx } from "./sound";
import { shakeCamera, cinematicFocus } from "./camera";

type Ev<T extends GameEvent["type"]> = Extract<GameEvent, { type: T }>;

/**
 * Golden (or blue-gold) shield dome over a tile: it grows with an overshoot, a rim ring spreads, sparkles circle it,
 * and a d6 rolls above it and settles on `roll` before the label appears. Returns the duration.
 */
export function shieldDome(tile: number, inner: string, outer: string, label: string, roll: number | null): number {
  const c = tileCenter(tile);
  const R = 1.9;
  const root = new THREE.Group();
  root.position.set(c.x, 0, c.z);
  const dome = domeMesh(inner, 0.28);
  const shell = domeMesh(outer, 0.16);
  const rim = flatRing(outer, 0.9);
  rim.position.y = 0.08;
  dome.scale.setScalar(0.01);
  shell.scale.setScalar(0.01);
  rim.scale.setScalar(0.01);
  root.add(dome, shell, rim);
  const die = dieSprite(outer);
  die.sprite.position.set(0, 3.8, 0);
  if (roll !== null) root.add(die.sprite);
  const DUR = 3.0;
  wfAdd(root, DUR, (k, t) => {
    const grow = easeOutBack(t / 0.7);
    dome.scale.setScalar(Math.max(0.01, R * grow));
    shell.scale.setScalar(Math.max(0.01, R * 1.06 * easeOut(t / 0.9)));
    rim.scale.setScalar(R * 1.15 * easeOut(t / 0.5));
    const fade = k > 0.8 ? clamp((1 - k) / 0.2) : 1;
    (dome.material as THREE.MeshBasicMaterial).opacity = 0.28 * fade;
    (shell.material as THREE.MeshBasicMaterial).opacity = 0.16 * fade;
    if (roll !== null) {
      // the die tumbles for about 0.8 s, then shows the roll
      const v = t < 0.8 ? 1 + (Math.floor(t * 16) % 6) : roll;
      die.set(v);
      die.sprite.position.y = 3.8 + 0.15 * Math.sin(t * 5);
    }
  });
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    later(0.3 + k * 0.09, () => fx.sparkles(c.x + Math.cos(a) * R * 0.9, 1.1, c.z + Math.sin(a) * R * 0.9, 4, GOLD, 0.2));
  }
  later(0.1, () => ringWave(c.x, c.z, GOLD, R + 1.6, 0.9));
  later(0.9, () => {
    popLabel(label, GOLD, c.x, 4.9, c.z, { dur: 2.0, rise: 0.6, big: true });
    sfx.shieldChime();
  });
  sfx.shieldChime();
  shakeCamera(0.12, 0.3);
  cinematicFocus(c.x, c.z, 13, DUR - 0.2, 0.15);
  return DUR;
}

/** Protection (bảo hộ): golden dome and a d6 roll that sets the rounds. */
export function playProtect(ev: Ev<"protect">): number {
  return shieldDome(ev.tile, "#ffe08a", "#fff3c0", `Bảo hộ ${ev.rounds} vòng`, ev.roll);
}

/**
 * Free militia levy (to "garrison"), emitted every round for each owned tile: only a tiny puff per tile,
 * no camera move, no sound, at most 12 puffs. Returns a short duration so it never holds the queue.
 */
export function playGarrisonPuffs(evs: Ev<"recruit">[]): number {
  const seen = new Set<number>();
  for (const ev of evs) {
    if (seen.size >= 12) break;
    if (seen.has(ev.tile)) continue;
    seen.add(ev.tile);
    const c = tileCenter(ev.tile);
    fx.smoke(c.x, 0.3, c.z, 3, "#d8c9a0");
    fx.sparkles(c.x, 0.8, c.z, 4, GOLD, 0.2);
  }
  return 0.1;
}

/** Recruiting: a dust puff and the unit icon rising out of it, with the count. */
export function playRecruit(ev: Ev<"recruit">, g: GameState | null): number {
  if (ev.to === "garrison") return playGarrisonPuffs([ev]);
  const c = tileCenter(ev.tile);
  const col = colorOf(g, ev.player);
  let icon = "⚔️";
  try {
    icon = getUnit(ev.unit).icon;
  } catch {
    // unknown unit id: generic icon
  }
  // bigger dust burst, then three puffs rising out of it so the recruit reads at the default camera
  fx.dustRing(c.x, c.z, 2.6, 36);
  fx.smoke(c.x, 0.4, c.z, 16, "#d8c9a0");
  ringWave(c.x, c.z, "#f2d27a", 3.8, 0.7);
  for (let k = 0; k < 3; k++) {
    later(0.15 + k * 0.2, () => {
      fx.smoke(c.x + (k - 1) * 0.5, 0.8 + k * 0.5, c.z, 8, "#e6d8b0");
      fx.sparkles(c.x, 1.0 + k * 0.5, c.z, 8, GOLD, 0.3);
    });
  }
  later(0.2, () => sfx.clank());
  popLabel(
    `${icon} +${ev.count} vào quân`,
    col,
    c.x,
    1.2,
    c.z,
    { dur: 2.2, rise: 1.4, big: true, delay: 0.15 },
  );
  cinematicFocus(c.x, c.z, 14, 2.4, 0.15);
  return 2.4;
}

/** Stance change: a gold pulse ring and the stance icon with its name. */
export function playStance(ev: Ev<"stance">): number {
  const c = tileCenter(ev.tile);
  ringWave(c.x, c.z, GOLD, 3.2, 0.8);
  later(0.35, () => ringWave(c.x, c.z, "#fff0b0", 2.4, 0.7));
  later(0.7, () => ringWave(c.x, c.z, GOLD, 2.0, 0.6));
  popLabel(`${STANCE_ICON[ev.stance]} ${STANCE_LABEL[ev.stance]}`, GOLD, c.x, 3.0, c.z, { dur: 2.4, rise: 1.0, big: true });
  sfx.shieldChime();
  cinematicFocus(c.x, c.z, 14, 2.2, 0.15);
  return 2.2;
}

/** Scouting: a palantír eye opens a veil over the tile, and the revealed stance rises out of it. */
export function playScout(ev: Ev<"scout">): number {
  const c = tileCenter(ev.tile);
  const DUR = 2.4;
  const root = new THREE.Group();
  const veil = veilMesh("#2a3a6a", 0.6);
  veil.scale.set(1.5, 0.2, 1.5);
  veil.position.set(c.x, 1.0, c.z);
  const eye = orbMesh("#bfeaff", 0.9, 0.38);
  eye.position.set(c.x, 4.6, c.z);
  const halo = glowSprite("#9be3ff", 2.4, 0.9);
  halo.position.set(c.x, 4.6, c.z);
  root.add(veil, eye, halo);
  const veilMat = veil.material as THREE.MeshBasicMaterial;
  wfAdd(root, DUR, (k, t) => {
    const lift = easeIn(clamp((t - 0.5) / 1.2));
    veil.position.y = 1 + 4 * lift;
    veilMat.opacity = 0.6 * (1 - lift);
    const pulse = 1 + 0.15 * Math.sin(t * 8);
    eye.scale.setScalar(0.38 * pulse);
    halo.scale.setScalar(2.4 * 2 * pulse);
    (halo.material as THREE.SpriteMaterial).opacity = 0.9 * (1 - k * 0.6);
  });
  beamColumn(c.x, c.z, 6, "#9be3ff", 2.0);
  sfx.spellWhoosh();
  later(0.6, () => sfx.chime());
  later(1.0, () => {
    popLabel(`${STANCE_ICON[ev.stance]} ${STANCE_LABEL[ev.stance]}`, "#9be3ff", c.x, 2.4, c.z, {
      dur: 1.4,
      rise: 0.6,
      big: true,
    });
  });
  cinematicFocus(c.x, c.z, 13, DUR, 0);
  return DUR;
}

/** Hero level up: a golden pillar of light, a whirl and "LÊN CẤP N". */
export function playLevelUp(ev: Ev<"levelUp">, g: GameState | null): number {
  const p = heroXZ(g, ev.player);
  beamColumn(p.x, p.z, 14, GOLD, 2.4);
  glowAt(p.x, 1.4, p.z, "#fff0b0", 3.4, 0.7, 3.0);
  ringWave(p.x, p.z, GOLD, 4.6, 0.9);
  fx.whirl(p.x, 0.2, p.z, GOLD, 1.8);
  later(0.4, () => sfx.levelUp());
  popLabel(`LÊN CẤP ${ev.level}`, GOLD, p.x, 3.4, p.z, { dur: 2.4, rise: 1.6, big: true });
  cinematicFocus(p.x, p.z, 13, 2.4, 0.2);
  return 2.4;
}

/**
 * Capture: the old owner's banner sinks on the tile, the new owner's rises in its colour, with a burst of light.
 * The engine emits this after the battle that took the tile.
 */
export function playCapture(ev: Ev<"capture">, g: GameState | null): number {
  const c = tileCenter(ev.tile);
  const col = colorOf(g, ev.player);
  const old = colorOf(g, ev.from);
  // old standard sinks into the ground, the new one rises in its colour (procedural banners, see wfProps)
  const oldB = bannerGroup(old);
  const newB = bannerGroup(col);
  const BANNER_H = 2.4;
  const setBanner = (b: WfBanner, y: number) => {
    b.group.position.set(c.x - 0.5, y, c.z);
    b.pole.scale.set(1.4, BANNER_H, 1.4);
    b.pole.position.y = BANNER_H / 2;
    b.cloth.position.set(0.38, BANNER_H - 0.25, 0.02);
  };
  wfAdd(oldB.group, 1.8, (k, t) => setBanner(oldB, -BANNER_H * easeIn(clamp(t / 1.0)) * (k > 0 ? 1 : 0)));
  wfAdd(newB.group, 3.0, (_k, t) => setBanner(newB, -BANNER_H * (1 - easeOut(clamp((t - 0.25) / 0.8)))));
  glowAt(c.x, 2.0, c.z, col, 4.2, 0.6, 3.0);
  ringWave(c.x, c.z, col, 5, 0.9);
  fx.magicBurst(c.x, 1.2, c.z, col, 40);
  fx.sparkles(c.x, 1.4, c.z, 24, col);
  sfx.chime();
  sfx.horn(true);
  shakeCamera(0.2, 0.4);
  popLabel("Chiếm đóng!", col, c.x, 4.0, c.z, { dur: 2.0, rise: 0.6, big: true, delay: 0.4 });
  cinematicFocus(c.x, c.z, 13, 2.4);
  return 2.4;
}
