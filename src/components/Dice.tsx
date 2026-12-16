// Carved stone rune dice, TOSSED INTO THE AIR above the board centre-front. They rise to an apex, bounce twice in
// the air (no ground contact), settle hovering and slowly turn around the vertical axis (the top face stays right),
// then shrink and fade. Drawn on top of every model (depthTest off, high renderOrder) so nothing hides them.
// Roll API unchanged: `dice` prop; a new value pair starts a new toss. Speed follows fx speed (0 = off: no toss).
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { sfx } from "../fx/sound";
import { shakeCamera } from "../fx/camera";
import { speedMultiplier, DICE_SETTLE_BASE_S, DICE_READ_HOLD_S } from "../fx/speed";
import { glowTexture } from "../world/assets";
import { useStore } from "../store";
import type { GameEvent } from "../game/types";

/** True when a fresh event batch carries a dice roll (a move with dice). */
function hasRollEvent(events: GameEvent[] | undefined): boolean {
  return !!events?.some((e) => e.type === "move" && e.dice !== null);
}

/** Die edge length (world units): large enough to read from the fixed camera. */
const DIE = 1.8;
/** Hover height above the board (the tallest model is about 7 units). */
const HOVER_Y = 8.4;
const APEX_Y = 9.6;
/** Front of the board centre, toward the camera (the camera sits on +z). */
const CENTRE_Z = 3.2;
/** Half spacing of the two dice (x). */
const SEP = 1.25;
/** Base timeline in seconds at 1x. */
const TUMBLE_T = 1.2;
const HOLD = 3.4; // hover time before the fade (the hero walks meanwhile)
const FADE_T = 0.7;
/** Floating result badge canvas + its on-screen size (world units). */
const BADGE_CANVAS_W = 512;
const BADGE_CANVAS_H = 160;
const BADGE_WORLD_W = 9.6;
const BADGE_WORLD_H = (BADGE_WORLD_W * BADGE_CANVAS_H) / BADGE_CANVAS_W;
const BADGE_POP_S = 0.18;
/** Seconds of the bounce keyframes (age, base seconds). */
const BOUNCE_1 = 0.95;
const BOUNCE_2 = 1.5;

const PIP_LAYOUTS: Record<number, [number, number][]> = {
  1: [[0, 0]],
  2: [
    [-1, -1],
    [1, 1],
  ],
  3: [
    [-1, -1],
    [0, 0],
    [1, 1],
  ],
  4: [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ],
  5: [
    [-1, -1],
    [1, -1],
    [0, 0],
    [-1, 1],
    [1, 1],
  ],
  6: [
    [-1, -1],
    [1, -1],
    [-1, 0],
    [1, 0],
    [-1, 1],
    [1, 1],
  ],
};

// BoxGeometry face order: +x, -x, +y, -y, +z, -z. Opposite faces sum to 7.
const FACE_VALUES = [3, 4, 1, 6, 2, 5];
const FACE_NORMALS = [
  new THREE.Vector3(1, 0, 0),
  new THREE.Vector3(-1, 0, 0),
  new THREE.Vector3(0, 1, 0),
  new THREE.Vector3(0, -1, 0),
  new THREE.Vector3(0, 0, 1),
  new THREE.Vector3(0, 0, -1),
];
/** Euler rotation that puts the face showing `value` on top. */
const REST: Record<number, THREE.Euler> = {};
for (let i = 0; i < 6; i++) {
  const q = new THREE.Quaternion().setFromUnitVectors(FACE_NORMALS[i], new THREE.Vector3(0, 1, 0));
  REST[FACE_VALUES[i]] = new THREE.Euler().setFromQuaternion(q);
}

/** Procedural canvas face: ivory bone with a fine carved border and large dark pips. */
function drawFace(value: number): HTMLCanvasElement {
  const S = 256;
  const c = document.createElement("canvas");
  c.width = S;
  c.height = S;
  const x = c.getContext("2d");
  if (!x) return c;
  const bg = x.createLinearGradient(0, 0, S, S);
  bg.addColorStop(0, "#f7f0dc");
  bg.addColorStop(1, "#dccfae");
  x.fillStyle = bg;
  x.fillRect(0, 0, S, S);
  for (let i = 0; i < 700; i++) {
    const a = Math.random() * 0.08;
    x.fillStyle = Math.random() < 0.5 ? `rgba(255,255,255,${a})` : `rgba(120,90,50,${a * 1.5})`;
    x.fillRect(Math.random() * S, Math.random() * S, 1 + Math.random() * 2, 1 + Math.random() * 2);
  }
  // carved border: a thin dark-brown groove
  x.strokeStyle = "rgba(90,66,36,0.8)";
  x.lineWidth = 4;
  x.strokeRect(16, 16, S - 32, S - 32);
  // pips: large dark sockets with a soft highlight
  for (const [px, pz] of PIP_LAYOUTS[value] ?? []) {
    const cx = S / 2 + px * 62;
    const cy = S / 2 + pz * 62;
    const g = x.createRadialGradient(cx - 8, cy - 8, 3, cx, cy, 38);
    g.addColorStop(0, "#4a3b2c");
    g.addColorStop(1, "#1a130c");
    x.fillStyle = g;
    x.beginPath();
    x.arc(cx, cy, 36, 0, Math.PI * 2);
    x.fill();
  }
  return c;
}

/** Rounded pill outline on a 2D canvas. */
function pillPath(x: CanvasRenderingContext2D, cx: number, cy: number, w: number, h: number, r: number): void {
  const l = cx - w / 2;
  const t = cy - h / 2;
  const rr = cx + w / 2;
  const bb = cy + h / 2;
  x.beginPath();
  x.moveTo(l + r, t);
  x.arcTo(rr, t, rr, bb, r);
  x.arcTo(rr, bb, l, bb, r);
  x.arcTo(l, bb, l, t, r);
  x.arcTo(l, t, rr, t, r);
  x.closePath();
}

/** Floating result badge: dark parchment pill with a gold border and crisp bold result text. */
function drawResultBadge(values: [number, number]): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = BADGE_CANVAS_W;
  c.height = BADGE_CANVAS_H;
  const x = c.getContext("2d");
  if (!x) return c;
  const [a, b] = values;
  const sum = a + b;
  const doubles = a === b;
  const main = `${a} + ${b} = ${sum}`;
  const suffix = doubles ? " · SONG HỢP!" : "";
  const pad = 12;
  const w = BADGE_CANVAS_W - pad * 2;
  const h = BADGE_CANVAS_H - pad * 2;
  const cx = BADGE_CANVAS_W / 2;
  const cy = BADGE_CANVAS_H / 2;

  // dark parchment pill with a soft drop shadow
  x.save();
  x.shadowColor = "rgba(0,0,0,0.7)";
  x.shadowBlur = 18;
  x.shadowOffsetY = 6;
  pillPath(x, cx, cy, w, h, 36);
  const fill = x.createLinearGradient(0, pad, 0, BADGE_CANVAS_H - pad);
  fill.addColorStop(0, "rgba(62,46,26,0.96)");
  fill.addColorStop(1, "rgba(24,17,10,0.96)");
  x.fillStyle = fill;
  x.fill();
  x.restore();
  // gold border + thin inner ivory line
  pillPath(x, cx, cy, w, h, 36);
  x.lineWidth = 8;
  x.strokeStyle = "#f2c96b";
  x.stroke();
  pillPath(x, cx, cy, w - 22, h - 22, 26);
  x.lineWidth = 2;
  x.strokeStyle = "rgba(255,243,200,0.5)";
  x.stroke();

  // shrink the text until it fits inside the pill
  const maxW = w - 52;
  let mainFont = 76;
  let suffixFont = 38;
  const setMain = () => {
    x.font = `900 ${mainFont}px Georgia, "Times New Roman", serif`;
  };
  const setSuffix = () => {
    x.font = `800 ${suffixFont}px Georgia, "Times New Roman", serif`;
  };
  const measure = () => {
    setMain();
    let tw = x.measureText(main).width;
    if (suffix) {
      setSuffix();
      tw += x.measureText(suffix).width;
    }
    return tw;
  };
  while (measure() > maxW && mainFont > 28) {
    mainFont -= 2;
    suffixFont = Math.max(18, Math.round(mainFont * 0.48));
  }

  x.textAlign = "left";
  x.textBaseline = "middle";
  x.lineJoin = "round";
  x.lineWidth = 8;
  x.strokeStyle = "rgba(18,11,4,0.92)";
  const y = cy + 3;
  let tx = cx - measure() / 2;
  setMain();
  x.strokeText(main, tx, y);
  const grad = x.createLinearGradient(0, 34, 0, BADGE_CANVAS_H - 34);
  grad.addColorStop(0, "#fff6d6");
  grad.addColorStop(1, "#f4cf6e");
  x.fillStyle = grad;
  x.fillText(main, tx, y);
  tx += x.measureText(main).width;
  if (suffix) {
    setSuffix();
    x.strokeText(suffix, tx, y + 4);
    x.fillStyle = doubles ? "#ffd45c" : "#f4cf6e";
    x.fillText(suffix, tx, y + 4);
  }
  return c;
}

let faceMats: THREE.MeshStandardMaterial[] | null = null;
function getFaceMats(): THREE.MeshStandardMaterial[] {
  if (!faceMats) {
    faceMats = FACE_VALUES.map((v) => {
      const tex = new THREE.CanvasTexture(drawFace(v));
      tex.colorSpace = THREE.SRGBColorSpace;
      return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55, metalness: 0.2 });
    });
  }
  return faceMats;
}

/** Per-die copies of the face materials: always-on-top, fadeable. Textures are shared. */
function overlayFaceMats(): THREE.MeshStandardMaterial[] {
  return getFaceMats().map((m) => {
    const c = m.clone();
    c.transparent = true;
    c.depthTest = false;
    c.depthWrite = false;
    c.emissive = new THREE.Color("#3a3328");
    return c;
  });
}

const easeOut = (t: number) => 1 - (1 - t) * (1 - t);
const easeIn = (t: number) => t * t;
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));

/** Height keyframes of one toss (base seconds): [from, to, yFrom, yTo, ease]. Ends at HOVER_Y. */
const TOSS_KEYS: [number, number, number, number, (t: number) => number][] = [
  [0, 0.65, 1.2, APEX_Y, easeOut], // rise to the apex
  [0.65, 0.95, APEX_Y, HOVER_Y, easeIn], // fall
  [0.95, 1.15, HOVER_Y, HOVER_Y + 0.8, easeOut], // bounce 1
  [1.15, 1.35, HOVER_Y + 0.8, HOVER_Y, easeIn],
  [1.35, 1.5, HOVER_Y, HOVER_Y + 0.3, easeOut], // bounce 2 (smaller)
  [1.5, 1.65, HOVER_Y + 0.3, HOVER_Y, easeIn],
];

function heightAt(age: number): number {
  for (const [t0, t1, y0, y1, e] of TOSS_KEYS) {
    if (age <= t1) return y0 + (y1 - y0) * e(clamp01((age - t0) / (t1 - t0)));
  }
  return HOVER_Y;
}

/** Spin target: the rest pose plus whole turns, so the top face is the rolled value. */
function turnsOf(rest: THREE.Euler): THREE.Euler {
  const k = () => Math.PI * 2 * (2 + Math.floor(Math.random() * 2));
  return new THREE.Euler(rest.x + k(), rest.y + k(), rest.z + k());
}

/** One roll: both dice tossed, bounced in the air, hovered, then faded. Remounted for every new roll. */
function DiceRun({ values }: { values: [number, number] }) {
  const mult = speedMultiplier();
  const off = mult === 0;
  // age runs in base seconds: faster at higher fx speed, 'off' skips the toss and runs fast
  const rate = off ? 3 : mult;
  // after the dice settle, hold them still for DICE_READ_HOLD_S real seconds (0.55 s real when off)
  const readHoldBase = off ? 1.5 : DICE_READ_HOLD_S * rate;
  const holdAt = off ? 1.65 : Math.max(HOLD, DICE_SETTLE_BASE_S + readHoldBase + 0.45 * rate);

  const xs = [-SEP, SEP];
  const mats = useMemo(() => [overlayFaceMats(), overlayFaceMats()], []);
  const glowMats = useMemo(
    () =>
      [0, 1].map(
        () =>
          new THREE.SpriteMaterial({
            map: glowTexture(),
            color: "#ffcf6a",
            transparent: true,
            opacity: 0.55,
            depthTest: false,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
          }),
      ),
    [],
  );
  const start = useMemo(
    () => [0, 1].map(() => new THREE.Euler(Math.random() * 6.28, Math.random() * 6.28, Math.random() * 6.28)),
    [],
  );
  const target = useMemo(() => values.map((v) => turnsOf(REST[v] ?? new THREE.Euler())), [values]);
  const pos = useRef<(THREE.Group | null)[]>([null, null]);
  const spin = useRef<(THREE.Group | null)[]>([null, null]);
  const tumble = useRef<(THREE.Group | null)[]>([null, null]);
  const root = useRef<THREE.Group>(null);
  const badgeRef = useRef<THREE.Sprite>(null);
  const age = useRef(0);
  const bounced = useRef([false, false]);

  // floating "4 + 5 = 9" badge, shown above the dice once they settle
  const badgeTex = useMemo(() => {
    const tex = new THREE.CanvasTexture(drawResultBadge(values));
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }, [values]);
  const badgeMat = useMemo(
    () =>
      new THREE.SpriteMaterial({
        map: badgeTex,
        transparent: true,
        opacity: 0,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
      }),
    [badgeTex],
  );

  useEffect(() => {
    const m = mats;
    const g = glowMats;
    return () => {
      m.flat().forEach((x) => x.dispose());
      g.forEach((x) => x.dispose());
      badgeMat.dispose();
      badgeTex.dispose();
    };
  }, [mats, glowMats, badgeMat, badgeTex]);

  useFrame((_, dt) => {
    const r = root.current;
    if (!r) return;
    age.current += dt * rate;
    const a = age.current;
    const f = clamp01((a - holdAt) / FADE_T);
    if (f >= 1) {
      r.visible = false;
      return;
    }
    // once the toss is over the dice must be readable: no spinning, only a tiny breathing pulse
    const settled = off || a >= DICE_SETTLE_BASE_S;
    // landing-free bounces: one clack per bounce, a faint camera nudge on the first
    if (!off) {
      if (!bounced.current[0] && a >= BOUNCE_1) {
        bounced.current[0] = true;
        sfx.dice();
        shakeCamera(0.05, 0.2);
      }
      if (!bounced.current[1] && a >= BOUNCE_2) {
        bounced.current[1] = true;
        sfx.dice();
      }
    }
    for (let i = 0; i < 2; i++) {
      const p = pos.current[i];
      const s = spin.current[i];
      const t = tumble.current[i];
      if (!p || !s || !t) continue;
      const y = off ? HOVER_Y : heightAt(a);
      const drift = off ? 0 : (1 - clamp01(a / 0.65)) * (i === 0 ? -0.6 : 0.6);
      p.position.set(xs[i] + drift, y + f * 1.2, CENTRE_Z);
      const pulse = settled ? 1 + Math.sin(a * 2.2 + i * 1.3) * 0.012 : 1;
      p.scale.setScalar((1 - 0.7 * f) * pulse);
      // tumble from a random pose to the rest pose (plus turns); then hold the rolled face rock-steady
      if (settled) {
        t.rotation.copy(target[i]);
        // a barely-there sway around the vertical (keeps the top face and pips readable)
        s.rotation.y = off ? 0 : Math.sin(a * 1.1 + i * 1.7) * 0.04;
      } else {
        const e = easeOut(clamp01(a / TUMBLE_T));
        t.rotation.set(
          start[i].x + (target[i].x - start[i].x) * e,
          start[i].y + (target[i].y - start[i].y) * e,
          start[i].z + (target[i].z - start[i].z) * e,
        );
        s.rotation.y = 0;
      }
      const mm = mats[i];
      for (const x of mm) x.opacity = 1 - f;
      glowMats[i].opacity = 0.55 * (1 - f);
    }

    // result badge: pop in as soon as dice land on their rolled faces (TUMBLE_T), stay crisp through the 1s hold, fade with dice
    const badge = badgeRef.current;
    if (badge) {
      const showBadge = off || a >= TUMBLE_T;
      badge.visible = showBadge;
      if (showBadge) {
        const pop = off ? 1 : easeOut(clamp01((a - TUMBLE_T) / BADGE_POP_S));
        const k = (0.65 + 0.35 * pop) * (1 - 0.3 * f);
        badge.scale.set(BADGE_WORLD_W * k, BADGE_WORLD_H * k, 1);
        badgeMat.opacity = 1 - f;
      } else {
        badgeMat.opacity = 0;
      }
    }
  });

  return (
    <group ref={root}>
      {xs.map((x, i) => (
        <group key={i} ref={(el) => (pos.current[i] = el)} position={[x, HOVER_Y, CENTRE_Z]}>
          <sprite scale={[4.6, 4.6, 1]} renderOrder={999} material={glowMats[i]} />
          <group ref={(el) => (spin.current[i] = el)}>
            <group ref={(el) => (tumble.current[i] = el)}>
              <mesh renderOrder={1000} material={mats[i]}>
                <boxGeometry args={[DIE, DIE, DIE]} />
              </mesh>
            </group>
          </group>
        </group>
      ))}
      {/* crisp floating result, placed north (-Z) of the dice so it sits cleanly above them from the top-down camera */}
      <sprite
        ref={badgeRef}
        position={[0, HOVER_Y + 0.6, CENTRE_Z - 2.35]}
        scale={[BADGE_WORLD_W, BADGE_WORLD_H, 1]}
        material={badgeMat}
        renderOrder={1001}
        visible={false}
      />
    </group>
  );
}

export function Dice({ dice }: { dice: [number, number] | null }) {
  // a new toss starts on: a new pair of values, the first roll after the dice left the state, or a new event batch
  // that carries a roll (so two identical rolls in a row still toss). Identity alone is not enough: snapshots copy arrays.
  const seq = useStore((s) => s.game?.eventSeq ?? 0);
  const cur = useRef<{ sig: string | null; vals: [number, number] | null; id: number; seq: number }>({
    sig: null,
    vals: null,
    id: 0,
    seq: -1,
  });
  if (dice) {
    const sig = `${dice[0]},${dice[1]}`;
    const newRoll = seq !== cur.current.seq && hasRollEvent(useStore.getState().game?.events);
    if (sig !== cur.current.sig || newRoll) {
      cur.current = { sig, vals: [dice[0], dice[1]], id: cur.current.id + 1, seq };
    } else {
      cur.current.seq = seq;
    }
  } else if (cur.current.sig !== null) {
    cur.current = { ...cur.current, sig: null, seq };
  }
  if (!cur.current.vals) return null;
  return <DiceRun key={cur.current.id} values={cur.current.vals} />;
}
