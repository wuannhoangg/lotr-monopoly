// Palantír spells (eagles, earthquake, eye, balrog, ward, dragonfire) and hero ultimates (one per race).
import * as THREE from "three";
import type { GameEvent, GameState } from "../game/types";
import { tileCenter } from "../components/positions";
import { setModelMul, wfAdd, wfModel, wfNow } from "./wfStage";
import {
  GOLD,
  arrowMesh,
  clamp,
  crackMesh,
  darkShock,
  easeIn,
  easeInOut,
  easeOut,
  eyeSprite,
  glowSprite,
  heroRole,
  heroXZ,
  lerp,
  playerOf,
  popLabel,
} from "./wfProps";
import { fx, later, coinsFly } from "./particles";
import { glowAt, ringWave, beamColumn } from "./glow";
import { sfx } from "./sound";
import { shakeCamera, cinematicFocus } from "./camera";
import { fxBus } from "./bus";
import { shieldDome } from "./wfMagic";
import { castLabel, playArcane } from "./wfArcane";
import type { Playing } from "./wfDom";

type Ev<T extends GameEvent["type"]> = Extract<GameEvent, { type: T }>;

/** Palantír spell: dispatches to one of six choreographies. Returns seconds, or a Playing for skippable ones. */
/** Ultimate figures are drawn at 1.5x so they read at the default camera distance. */
const ULT_MUL = 1.5;

/** `gStart` is the board before the spell (the eagles lift the hero from where it stood); `g` is the state after it. */
export function playSpell(ev: Ev<"spell">, g: GameState | null, gStart?: GameState | null): number | Playing {
  // spells without a label of their own get the "name · cost" label at the caster (ward, eye, balrog, dragonfire have one)
  if (ev.spell === "eagles" || ev.spell === "earthquake") castLabel(ev, heroXZ(gStart ?? g, ev.player), 4.4);
  switch (ev.spell) {
    case "eagles":
      return eagles(ev.player, ev.targetTile, gStart ?? g);
    case "earthquake":
      return earthquake(ev.targetTile);
    case "eye":
      return eye(ev.targetPlayer, g);
    case "balrog":
      return balrog(ev.targetPlayer, g);
    case "ward":
      return ev.targetTile === null ? 0.2 : shieldDome(ev.targetTile, "#8fd4ff", "#f2d27a", "Hộ thể: bảo hộ 2 vòng", null);
    case "dragonfire":
      return dragonfire(ev.targetTile);
    default:
      return playArcane(ev, g, gStart ?? null);
  }
}

/** Eagle size multiplier: the raw model reads too small from the cinematic camera. */
const EAGLE_SCALE = 1.4;

/** Eagles: a great eagle swoops from the caster to the target tile, carrying the hero in a golden swirl. */
function eagles(caster: number, targetTile: number | null, g: GameState | null): number {
  if (targetTile === null) return 0.2;
  const a = heroXZ(g, caster);
  const b = tileCenter(targetTile);
  const DUR = 3.0;
  const t0 = wfNow();
  const mid = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
  // quadratic arc in the horizontal plane with a height bulge through the middle
  const pathAt = (u: number) => {
    const k = clamp(u);
    const q = 1 - k;
    const x = q * q * a.x + 2 * q * k * mid.x + k * k * b.x;
    const z = q * q * a.z + 2 * q * k * mid.z + k * k * b.z;
    const y = q * q * 1.6 + 2 * q * k * 8.5 + k * k * 1.2;
    return { x, y, z };
  };
  wfModel("monster_eagle", {
    dur: DUR + 1.6,
    update: (m, now) => {
      if (!m.obj) return;
      const el = now - t0;
      const u = easeInOut(el / DUR);
      let p = pathAt(u);
      if (el >= DUR) p = { x: b.x, y: 1.2 + (el - DUR) * 4, z: b.z };
      const q = pathAt(u + 0.02);
      m.obj.position.set(p.x, p.y + 0.12 * Math.sin(el * 9), p.z);
      m.obj.rotation.set(0, Math.atan2(q.x - p.x, q.z - p.z), 0);
      m.obj.scale.setScalar(EAGLE_SCALE);
    },
  });
  // the real hero piece is hidden while the eagles carry it (Piece.tsx handles the "carry" command)
  fxBus.emit({ type: "carry", player: caster, seconds: DUR + 0.3 });
  wfModel(heroRole(playerOf(g, caster)?.race ?? 0), {
    dur: DUR + 0.2,
    update: (m, now) => {
      if (!m.obj) return;
      const u = easeInOut((now - t0) / DUR);
      const p = pathAt(u);
      m.obj.position.set(p.x, p.y - 1.2, p.z);
      m.obj.scale.setScalar(0.42);
      m.obj.rotation.set(0, 0, 0);
    },
  });
  for (let k = 0; k < 40; k++) {
    later(0.1 + k * 0.06, () => {
      const p = pathAt(easeInOut((k + 1) / 50));
      fx.sparkles(p.x, p.y - 1.1, p.z, 4, GOLD, 0.3);
    });
  }
  sfx.eagleScreech();
  later(0.4, () => sfx.spellWhoosh());
  later(DUR, () => {
    fx.dust(b.x, 0.3, b.z, 14);
    fx.magicBurst(b.x, 0.8, b.z, GOLD, 30);
    glowAt(b.x, 1.2, b.z, "#ffe9a8", 3.2, 0.5, 2.6);
    ringWave(b.x, b.z, GOLD, 4, 0.8);
    shakeCamera(0.25, 0.4);
    sfx.thud();
  });
  cinematicFocus(mid.x, mid.z, 20, DUR + 1.2, 0);
  return DUR + 1.2;
}

/** Earthquake: the camera shakes, cracks split the target tile and rocks are thrown up. */
function earthquake(targetTile: number | null): number {
  if (targetTile === null) return 0.2;
  const c = tileCenter(targetTile);
  const DUR = 2.6;
  shakeCamera(0.9, 2.0);
  sfx.quake();
  for (let k = 0; k < 9; k++) {
    const ang = (k / 9) * Math.PI * 2 + Math.random() * 0.4;
    const len = 3.1 + Math.random() * 1.8;
    const holder = new THREE.Group();
    holder.position.set(c.x, 0.05, c.z);
    holder.rotation.y = ang;
    const crack = crackMesh("#120602", 0.95);
    crack.scale.set(2.0, 0.001, 1); // wide enough to read from the default camera
    holder.add(crack);
    // molten glow along the fissure, slightly above the dark crack
    const glow = crackMesh("#ff7a2a", 0.8);
    glow.position.y = 0.012;
    glow.scale.set(3.2, 0.001, 1);
    holder.add(glow);
    const mat = crack.material as THREE.MeshBasicMaterial;
    const gmat = glow.material as THREE.MeshBasicMaterial;
    wfAdd(holder, DUR + 0.6, (kk, t) => {
      crack.scale.y = Math.max(0.001, len * easeOut(t / 0.45));
      glow.scale.y = crack.scale.y;
      mat.opacity = 0.95 * (kk > 0.7 ? clamp((1 - kk) / 0.3) : 1);
      gmat.opacity = 0.8 * Math.sin(Math.min(1, kk * 3) * Math.PI / 2) * (kk > 0.7 ? clamp((1 - kk) / 0.3) : 1);
    });
  }
  darkShock(c.x, c.z, 4.2, 0.9, "#2a1206");
  later(0.15, () => ringWave(c.x, c.z, "#ff9a3a", 3.4, 0.7));
  later(0.3, () => darkShock(c.x, c.z, 3.0, 0.8, "#1a0c06"));
  fx.dust(c.x, 0.3, c.z, 40, "#8a6a4a");
  fx.dust(c.x, 0.3, c.z, 24, "#c8a878");
  fx.embers(c.x, 0.5, c.z, 36);
  later(0.4, () => fx.dustRing(c.x, c.z, 3.2, 30, "#b89a6a"));
  glowAt(c.x, 0.6, c.z, "#ff7a2a", 4.0, 0.7, 2.4);
  // rocks thrown up and out, then falling back to the ground
  for (let j = 0; j < 5; j++) {
    later(0.1 + j * 0.08, () => {
      const a = Math.random() * Math.PI * 2;
      const r0 = 0.5 + Math.random() * 0.8;
      const sx = c.x + Math.cos(a) * r0;
      const sz = c.z + Math.sin(a) * r0;
      const peak = 2.2 + Math.random() * 1.2;
      const spanX = Math.cos(a) * (1.2 + Math.random() * 0.8);
      const spanZ = Math.sin(a) * (1.2 + Math.random() * 0.8);
      const t0 = wfNow();
      wfModel("prop_rock", {
        dur: 1.8,
        update: (m, now) => {
          if (!m.obj) return;
          const u = clamp((now - t0) / 1.2);
          const y = 4 * peak * u * (1 - u);
          m.obj.position.set(sx + spanX * u, Math.max(0, y), sz + spanZ * u);
          m.obj.rotation.set(u * 5, u * 4, 0);
          m.obj.scale.setScalar(0.7);
        },
      });
    });
  }
  for (let s = 0; s < 4; s++) later(0.2 + s * 0.5, () => fx.smoke(c.x, 0.4, c.z, 6, "#5a4a3a"));
  cinematicFocus(c.x, c.z, 14, DUR, 0.25);
  return DUR;
}

/** Eye of Sauron: a huge flaming eye above the target hero, a beam down to them, "Mất lượt!". */
function eye(target: number | null, g: GameState | null): number {
  if (target === null) return 0.2;
  const p = heroXZ(g, target);
  const DUR = 3.0;
  const root = new THREE.Group();
  root.position.set(p.x, 0, p.z);
  const eyeS = eyeSprite();
  eyeS.position.set(0, 8.4, 0);
  const halo = glowSprite("#ff3a1a", 4.6, 0.6);
  halo.position.set(0, 8.4, 0);
  root.add(eyeS, halo);
  const eyeMat = eyeS.material as THREE.SpriteMaterial;
  const haloMat = halo.material as THREE.SpriteMaterial;
  wfAdd(root, DUR, (k, t) => {
    const fade = Math.min(1, t / 0.35) * (k > 0.8 ? clamp((1 - k) / 0.2) : 1);
    const s = 1 + 0.06 * Math.sin(t * 9) + (t < 0.4 ? (1 - t / 0.4) * 0.6 : 0);
    eyeS.scale.set(6 * s, 3 * s, 1);
    eyeS.position.y = 8.4 + 0.15 * Math.sin(t * 2);
    halo.scale.set(9 * s, 9 * s, 1);
    halo.position.y = eyeS.position.y;
    eyeMat.opacity = fade;
    haloMat.opacity = 0.6 * fade;
  });
  beamColumn(p.x, p.z, 8.4, "#ff3b1a", 2.8);
  for (let k = 0; k < 14; k++) later(0.3 + k * 0.18, () => fx.fire(p.x, 0.5, p.z, 3, "#ff2a00"));
  popLabel("Mất lượt!", "#ff6a4a", p.x, 5.2, p.z, { dur: 2.2, rise: 0.6, big: true, delay: 0.5 });
  sfx.drone();
  later(0.4, () => sfx.clank());
  cinematicFocus(p.x, p.z, 17, DUR, 0.2);
  return DUR;
}

/** Balrog: a huge red-tinted fire demon rises behind the target hero, strides in and slams the ground. */
function balrog(target: number | null, g: GameState | null): number {
  if (target === null) return 0.2;
  const p = heroXZ(g, target);
  const rr = Math.hypot(p.x, p.z) || 1;
  const ux = p.x / rr; // outward from the board centre
  const uz = p.z / rr;
  const bx = p.x + ux * 4.2;
  const bz = p.z + uz * 4.2;
  const sx = bx - ux * 2.4; // slam position: a step towards the hero
  const sz = bz - uz * 2.4;
  const DUR = 3.6;
  const t0 = wfNow();
  const yaw = Math.atan2(-ux, -uz);
  wfModel("monster_balrog", {
    dur: DUR + 0.2,
    tint: "#ff4a1a",
    update: (m, now) => {
      if (!m.obj) return;
      const el = now - t0;
      const y = el < 1.3 ? -9 * (1 - easeOut(el / 1.3)) : 0;
      const k = clamp((el - 2.0) / 0.35);
      const x = lerp(bx, sx, k);
      const z = lerp(bz, sz, k);
      const lean = Math.sin(k * Math.PI) * 0.35;
      m.obj.position.set(x, y, z);
      m.obj.scale.setScalar(3.2); // monster_balrog is cfg-normalised to 4.2 span (about 3 units tall)
      m.obj.rotation.set(lean, yaw, 0, "YXZ");
    },
  });
  for (let k = 0; k < 12; k++) {
    later(0.6 + k * 0.25, () => {
      glowAt(bx, 5.0, bz, "#ff3a10", 3.5, 0.3, 2.4);
      fx.fire(bx, 0.4, bz, 4, "#ff5a1a");
    });
  }
  later(2.35, () => {
    shakeCamera(0.9, 1.0);
    ringWave(p.x, p.z, "#ff5a1a", 6, 0.9);
    fx.impactSparks(p.x, 1.0, p.z, 80, "#ff7a2a");
    fx.smoke(p.x, 0.5, p.z, 16, "#2a0f08");
    fx.embers(p.x, 0.6, p.z, 40);
    glowAt(p.x, 1.4, p.z, "#ff7a2a", 5, 0.6, 3);
    sfx.roar();
    later(0.15, () => sfx.impact());
    fxBus.emit({ type: "hit", player: target, fromX: sx, fromZ: sz });
  });
  popLabel("Balrog!", "#ff6a2a", p.x, 5.5, p.z, { dur: 2.0, rise: 0.6, big: true, delay: 2.4 });
  cinematicFocus((p.x + bx) / 2, (p.z + bz) / 2, 18, DUR, 0.25);
  return DUR;
}

/** Dragonfire: the red dragon swoops in an arc over the tile, hovers and breathes fire onto the garrison. */
function dragonfire(targetTile: number | null): number {
  if (targetTile === null) return 0.2;
  const c = tileCenter(targetTile);
  const DUR = 4.0;
  const t0 = wfNow();
  const ang0 = -0.6;
  const hoverR = 3.6;
  const angH = ang0 + 2.2;
  const hx = c.x + Math.cos(angH) * hoverR;
  const hz = c.z + Math.sin(angH) * hoverR;
  const hy = 4.6;
  const fwdX = (c.x - hx) / (Math.hypot(c.x - hx, c.z - hz) || 1);
  const fwdZ = (c.z - hz) / (Math.hypot(c.x - hx, c.z - hz) || 1);
  wfModel("monster_dragon", {
    dur: DUR + 0.3,
    update: (m, now) => {
      if (!m.obj) return;
      const el = now - t0;
      let x: number;
      let y: number;
      let z: number;
      if (el < 1.6) {
        const k = easeInOut(el / 1.6);
        const a = ang0 + k * 2.2;
        const R = lerp(14, hoverR, k);
        x = c.x + Math.cos(a) * R;
        z = c.z + Math.sin(a) * R;
        y = lerp(9, hy, k);
      } else {
        x = hx;
        z = hz;
        y = hy + 0.25 * Math.sin(el * 3);
      }
      m.obj.position.set(x, y, z);
      m.obj.rotation.set(0, Math.atan2(c.x - x, c.z - z), 0);
      m.obj.scale.setScalar(1);
    },
  });
  // mouth position and breath direction while hovering
  const mouthX = hx + fwdX * 1.8;
  const mouthY = hy + 3.0;
  const mouthZ = hz + fwdZ * 1.8;
  const dirX0 = c.x - mouthX;
  const dirY0 = 0.6 - mouthY;
  const dirZ0 = c.z - mouthZ;
  const dl = Math.hypot(dirX0, dirY0, dirZ0) || 1;
  const dX = dirX0 / dl;
  const dY = dirY0 / dl;
  const dZ = dirZ0 / dl;
  for (let k = 0; k < 50; k++) {
    later(1.9 + k * 0.03, () => {
      fx.jet(mouthX, mouthY, mouthZ, dX, dY, dZ, 8, 0.18, "#ff8a2a");
      if (k % 5 === 0) glowAt(mouthX, mouthY, mouthZ, "#ffb347", 1.6, 0.15, 2.8);
    });
  }
  for (let k = 0; k < 40; k++) later(1.95 + k * 0.06, () => fx.fire(c.x, 0.6, c.z, 6, "#ff3a00"));
  later(1.9, () => {
    sfx.dragonRoar();
    shakeCamera(0.2, 0.5);
  });
  later(3.4, () => sfx.dragonRoar(0.8));
  popLabel("Hỏa Long: đồn −40%", "#ff7a3a", c.x, 4.4, c.z, { dur: 2.0, rise: 0.6, big: true, delay: 2.0 });
  cinematicFocus(c.x, c.z, 18, DUR, 0.2);
  return DUR;
}

/** Hero ultimate, one choreography per race. */
export function playUltimate(ev: Ev<"ultimate">, g: GameState | null): number {
  setModelMul(ULT_MUL);
  try {
    return playUltimateInner(ev, g);
  } finally {
    setModelMul(1);
  }
}

function playUltimateInner(ev: Ev<"ultimate">, g: GameState | null): number {
  const me = heroXZ(g, ev.player);
  const race = (playerOf(g, ev.player)?.race ?? 0) % 5;
  const tgtId = ev.targetPlayer ?? null;
  const tgt = tgtId !== null ? heroXZ(g, tgtId) : null;
  switch (race) {
    case 0: {
      // Hobbit: gold coins stream from the victim to the thief
      if (!tgt) return 2.0;
      cinematicFocus((me.x + tgt.x) / 2, (me.z + tgt.z) / 2, 16, 3.0, 0.3);
      for (let k = 0; k < 6; k++) {
        later(0.25 + k * 0.3, () =>
          coinsFly({ x: tgt.x, y: 1.4, z: tgt.z }, { x: me.x, y: 1.6, z: me.z }, 3, {
            arc: 2.6,
            spread: 0.5,
            stagger: 0.05,
            dur: 0.9,
            onArrive: () => sfx.coin(),
          }),
        );
      }
      if (tgtId !== null) fxBus.emit({ type: "hit", player: tgtId, fromX: me.x, fromZ: me.z });
      popLabel("Trộm vàng!", GOLD, me.x, 4.2, me.z, { dur: 2.2, rise: 0.6, big: true, delay: 0.3 });
      return 3.0;
    }
    case 1: {
      // Elf: a rain of arrows on the target (or on the caster)
      const at = tgt ?? me;
      sfx.arrowRain();
      for (let k = 0; k < 22; k++) {
        later(0.1 + k * 0.09 + Math.random() * 0.1, () => {
          const ax = at.x + (Math.random() - 0.5) * 4.2;
          const az = at.z + (Math.random() - 0.5) * 4.2;
          const arrow = arrowMesh();
          arrow.rotation.set(0.08, 0, Math.PI);
          wfAdd(arrow, 0.6, (kk) => {
            const u = easeIn(kk);
            arrow.position.set(ax, lerp(11, 0.3, u), az);
          }, () => fx.sparkles(ax, 0.4, az, 3, "#ffe08a", 0.1));
        });
      }
      popLabel("Mưa tên!", "#cfe3f5", at.x, 4.6, at.z, { dur: 2.0, rise: 0.5, big: true, delay: 0.2 });
      cinematicFocus(at.x, at.z, 16, 3.0, 0.25);
      return 3.0;
    }
    case 2: {
      // Dwarf: an anvil slams down on the caster and six axemen march out of the dust
      const t0 = wfNow();
      wfModel("prop_forge", {
        dur: 1.6,
        update: (m, now) => {
          if (!m.obj) return;
          const k = clamp((now - t0) / 0.7);
          m.obj.position.set(me.x, lerp(10, 0, k * k), me.z);
          m.obj.scale.setScalar(1.1);
        },
      });
      later(0.7, () => {
        shakeCamera(0.6, 0.7);
        fx.dustRing(me.x, me.z, 2.2, 22);
        ringWave(me.x, me.z, "#ffb060", 4.2, 0.8);
        fx.impactSparks(me.x, 1.2, me.z, 60, "#ffb060");
        sfx.anvil();
      });
      for (let k = 0; k < 6; k++) {
        later(0.9 + k * 0.07, () => {
          const a = (k / 6) * Math.PI * 2;
          const s0 = wfNow();
          wfModel("unit_knight_plate", {
            dur: 2.0,
            update: (m, now) => {
              if (!m.obj) return;
              const u = clamp((now - s0) / 0.5);
              const rr = 2.2 * easeOut(u);
              m.obj.position.set(me.x + Math.cos(a) * rr, 0, me.z + Math.sin(a) * rr);
              m.obj.rotation.set(0, Math.atan2(-Math.cos(a), -Math.sin(a)), 0);
              m.obj.scale.setScalar(0.8 * Math.max(0.001, u));
            },
          });
          fx.smoke(me.x + Math.cos(a) * 2.2, 0.4, me.z + Math.sin(a) * 2.2, 5, "#8a7f70");
        });
      }
      popLabel("Búa thần: +6 Rìu thủ", "#ffb060", me.x, 4.4, me.z, { dur: 2.4, rise: 0.6, big: true, delay: 0.7 });
      cinematicFocus(me.x, me.z, 13, 3.0, 0.2);
      return 3.0;
    }
    case 3: {
      // Wizard: a light pillar and rings over the caster
      beamColumn(me.x, me.z, 18, "#fff3c0", 2.8);
      glowAt(me.x, 1.4, me.z, "#fff3c0", 4.6, 0.7, 3.0);
      ringWave(me.x, me.z, "#fff3c0", 5.5, 1.0);
      later(0.25, () => ringWave(me.x, me.z, "#8fd4ff", 7, 1.2));
      fx.magicBurst(me.x, 1.2, me.z, "#fff3c0", 40);
      sfx.levelUp();
      popLabel("Ánh sáng! +5 PP", "#fff3c0", me.x, 4.2, me.z, { dur: 2.4, rise: 0.6, big: true, delay: 0.3 });
      cinematicFocus(me.x, me.z, 14, 3.0, 0.3);
      return 3.0;
    }
    default: {
      // Orc: the war horn sounds and eight orcs march in around the caster
      sfx.warHorn();
      for (let k = 0; k < 8; k++) {
        later(0.5 + k * 0.08, () => {
          const a = (k / 8) * Math.PI * 2 + 0.2;
          const s0 = wfNow();
          wfModel("unit_goblin", {
            dur: 2.4,
            update: (m, now) => {
              if (!m.obj) return;
              const u = clamp((now - s0) / 1.2);
              const rr = lerp(3.4, 2.0, easeOut(u));
              m.obj.position.set(me.x + Math.cos(a) * rr, 0, me.z + Math.sin(a) * rr);
              m.obj.rotation.set(0, Math.atan2(-Math.cos(a), -Math.sin(a)), 0);
              m.obj.scale.setScalar(0.9 * Math.max(0.001, easeOut(u * 2)));
            },
          });
        });
      }
      popLabel("Tiếng kèn chiến! +8 Orc", "#c6e06a", me.x, 4.4, me.z, { dur: 2.6, rise: 0.6, big: true, delay: 0.6 });
      cinematicFocus(me.x, me.z, 14, 3.2, 0.25);
      return 3.2;
    }
  }
}
