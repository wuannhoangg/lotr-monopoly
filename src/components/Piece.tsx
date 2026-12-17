// Middle-earth playing pieces: the five real hero models (hobbit, elf, dwarf, wizard, orc) from public/models.
// Scene graph: root (tile hop, GSAP; also carries the field army and the level badge) > lunge (attack/hit
// offsets, owner marker) > yaw (heading) > lean (forward lean + gait sway) > bob (idle breathing) >
// squash (landing squash, tumble, victory spin) > [Model + weapon prop].
// Heroes without clips are animated procedurally; the wizard plays its real clips (Idle/Walk/Staff_Attack/Death/Spell1).
// Event-driven animations arrive through fxBus.
import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { gsap } from "gsap";
import { Model } from "../assets/Model";
import { MODEL_CFG, type ClipKey, type ModelRole } from "../assets/models";
import type { Player } from "../game/types";
import { tileAnchor } from "./positions";
import { useStore } from "../store";
import { fxBus } from "../fx/bus";
import { hopSeconds, dicePreMoveDelay } from "../fx/speed";
import { HOP_SECONDS } from "../fx/bus";
import { fx } from "../fx/particles";
import { sfx } from "../fx/sound";

// Feet height: the tile plate top is at y = 0.32 (Tile.tsx).
const BASE_Y = 0.33;
/** Final on-board height of every hero (world units). Models are scaled from their own registry height. */
export const HERO_HEIGHT = 2.0;
/** Owner marker gem height above the feet (floats above the head). */
const MARK_Y = HERO_HEIGHT + 0.42;
const HOP_PEAK = 1.2;

export const PIECE_DEFS = [
  { id: 0, name: "Hobbit", emoji: "🍃" },
  { id: 1, name: "Tiên tộc (Elf)", emoji: "🧝" },
  { id: 2, name: "Người Lùn (Dwarf)", emoji: "⛏️" },
  { id: 3, name: "Pháp sư (Wizard)", emoji: "🧙" },
  { id: 4, name: "Orc", emoji: "👹" },
] as const;

/** Hero model per race id (race == piece id, see Setup / store.newGame). */
const HERO_ROLES: ModelRole[] = ["hero_hobbit", "hero_elf", "hero_dwarf", "hero_wizard", "hero_orc"];

/**
 * Hand weapon per hero, in figure space (feet at y=0, figure is HERO_HEIGHT tall, +x = the figure's right hand).
 * Positions are where the T-posed arms end (measured on the models). The wizard carries its own staff.
 */
const HAND: ({ hand: [number, number, number]; size: number } | null)[] = [
  { hand: [0.9, 0.86, 0.05], size: 0.7 }, // hobbit: short blade
  { hand: [0.95, 1.5, 0.05], size: 1.1 }, // elf: long sword
  { hand: [0.78, 0.85, 0.05], size: 0.8 }, // dwarf
  null, // wizard
  { hand: [0.95, 1.2, 0.05], size: 1.0 }, // orc
];

/**
 * Extra yaw (radians) per hero so the T-posed models are seen three-quarter on instead of flat on.
 * Applied on top of the heading; tuned by looking at the models.
 */
const FACE_OFFSET = [0.5, 0.5, 0, 0, 0.5];

/** Uniform scale that brings a hero model to HERO_HEIGHT (Model normalises to cfg.height first). */
function heroScale(role: ModelRole): number {
  return HERO_HEIGHT / (MODEL_CFG[role]?.height ?? HERO_HEIGHT);
}

/** Whole-piece scale: large and distinct on phone screens while keeping tile cards readable. */
export const PIECE_SCALE = 0.9;

export const PIECE_SIZE = 1; // kept for API compatibility: models are already sized to HERO_HEIGHT

const WHITE = new THREE.Color("#ffffff");
/** Briefly washes the figure out to white (a hit flash), then eases back to its own emissive colour. */
function flashWhite(root: THREE.Object3D, peak = 0.9, decay = 0.3): void {
  const mats: THREE.MeshStandardMaterial[] = [];
  forEachMaterial(root, (m) => {
    if (m instanceof THREE.MeshStandardMaterial) {
      if (!m.userData.baseEmissive) m.userData.baseEmissive = m.emissive.clone();
      if (m.userData.baseEmissiveIntensity === undefined) {
        m.userData.baseEmissiveIntensity = m.emissiveIntensity;
      }
      mats.push(m);
    }
  });
  const p = { v: 0 };
  const apply = () => {
    for (const m of mats) {
      const base = m.userData.baseEmissive as THREE.Color;
      const baseInt = (m.userData.baseEmissiveIntensity as number | undefined) ?? 1;
      m.emissive.copy(base).lerp(WHITE, p.v * peak);
      // restore the player-colour glow exactly when the flash ends (brighter only during the flash)
      m.emissiveIntensity = baseInt * (1 + p.v * 0.8);
    }
  };
  gsap
    .timeline()
    .to(p, { v: 1, duration: 0.04, ease: "power1.out", onUpdate: apply })
    .to(p, { v: 0, duration: decay, ease: "power2.in", onUpdate: apply });
}

function forEachMaterial(root: THREE.Object3D, fn: (m: THREE.Material) => void): void {
  root.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      const m = o.material;
      if (Array.isArray(m)) m.forEach(fn);
      else fn(m);
    }
  });
}

/** Grave marker left by a bankrupt player: a cracked stone with a broken sword stuck in it. */
function Tomb() {
  const stone = "#6d6a66";
  const moss = "#4f5a3a";
  return (
    <group>
      <mesh position={[0, 0.18, 0]} castShadow>
        <boxGeometry args={[0.7, 0.36, 0.14]} />
        <meshStandardMaterial color={stone} roughness={0.95} />
      </mesh>
      <mesh position={[0, 0.36, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.35, 0.35, 0.14, 16, 1, false, 0, Math.PI]} />
        <meshStandardMaterial color={stone} roughness={0.95} />
      </mesh>
      {/* broken blade (upper shard tilted off) and hilt */}
      <mesh position={[0, 0.72, 0.02]} rotation={[0, 0, 0.25]}>
        <boxGeometry args={[0.07, 0.5, 0.03]} />
        <meshStandardMaterial color="#b9c2cc" metalness={0.8} roughness={0.3} />
      </mesh>
      <mesh position={[0.2, 0.45, 0.02]} rotation={[0, 0, -0.5]}>
        <boxGeometry args={[0.06, 0.2, 0.03]} />
        <meshStandardMaterial color="#9aa3ad" metalness={0.8} roughness={0.3} />
      </mesh>
      <mesh position={[0, 0.05, 0.02]}>
        <boxGeometry args={[0.28, 0.05, 0.05]} />
        <meshStandardMaterial color={moss} />
      </mesh>
    </group>
  );
}

let glowTex: THREE.CanvasTexture | null = null;
function getGlowTex(): THREE.CanvasTexture {
  if (glowTex) return glowTex;
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const x = c.getContext("2d");
  if (x) {
    const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(0.35, "rgba(255,255,255,0.45)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    x.fillStyle = g;
    x.fillRect(0, 0, 128, 128);
  }
  glowTex = new THREE.CanvasTexture(c);
  return glowTex;
}

/** Shortest signed difference between two angles. */
function angleDiff(a: number, b: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export function Piece({
  player,
  slot,
  pieceId,
  crowdScale = 1,
}: {
  player: Player;
  slot: number;
  pieceId: number;
  crowdScale?: number;
}) {
  const role = HERO_ROLES[(player.race ?? pieceId) % HERO_ROLES.length];
  const weaponCfg = HAND[(player.race ?? pieceId) % HAND.length];

  const rootRef = useRef<THREE.Group>(null);
  const tombRef = useRef<THREE.Group>(null);
  const lungeRef = useRef<THREE.Group>(null);
  const yawRef = useRef<THREE.Group>(null);
  const leanRef = useRef<THREE.Group>(null);
  const bobRef = useRef<THREE.Group>(null);
  const squashRef = useRef<THREE.Group>(null);
  const weaponRef = useRef<THREE.Group>(null);
  const markerRef = useRef<THREE.Group>(null);
  const gemRef = useRef<THREE.Mesh>(null);
  const auraRef = useRef<THREE.MeshBasicMaterial>(null);
  const bearerRef = useRef<THREE.Sprite>(null);
  const haloRef = useRef<THREE.SpriteMaterial>(null);
  const haloRingRef = useRef<THREE.MeshBasicMaterial>(null);
  const tlRef = useRef<ReturnType<typeof gsap.timeline> | null>(null);
  const slotTweenRef = useRef<ReturnType<typeof gsap.to> | null>(null);
  const prevPos = useRef(player.position);
  const prevSlotRef = useRef(slot);
  const initialAnchorRef = useRef(tileAnchor(player.position, slot));
  const trailClock = useRef(0);
  const lastXZ = useRef({ x: 0, z: 0 });
  const heading = useRef(0);

  // Clip requested from the model (wizard only; other heroes have no clips).
  const [anim, setAnim] = useState<ClipKey>("idle");
  const animRef = useRef<ClipKey>("idle");
  /** Clock time until which an event clip (attack/cast/die) holds; idle/walk resume after it. */
  const holdUntil = useRef(0);
  const setClip = (k: ClipKey) => {
    if (animRef.current === k) return;
    animRef.current = k;
    setAnim(k);
  };

  const isCurrent = useStore((s) => s.game !== null && s.game.players[s.game.current]?.id === player.id);
  const isBearer = useStore((s) => s.game?.ringBearer === player.id);
  const flags = useRef({ isCurrent, isBearer });

  useEffect(() => {
    flags.current = { isCurrent, isBearer };
  }, [isCurrent, isBearer]);

  /** Restore the piece to its idle pose (new game / rematch). */
  const resetRig = () => {
    const root = rootRef.current;
    const lunge = lungeRef.current;
    const squash = squashRef.current;
    if (!root || !lunge || !squash) return;
    gsap.killTweensOf([lunge.position, squash.rotation, squash.scale]);
    root.visible = true;
    lunge.position.set(0, 0, 0);
    squash.rotation.set(0, 0, 0);
    squash.scale.set(1, 1, 1);
    weaponRef.current?.rotation.set(0, 0, 0);
    holdUntil.current = 0;
    setClip("idle");
    if (markerRef.current) markerRef.current.visible = true;
    if (tombRef.current) {
      gsap.killTweensOf(tombRef.current.scale);
      tombRef.current.visible = false;
    }
    forEachMaterial(root, (m) => {
      m.opacity = 1;
      m.transparent = false;
    });
  };

  // Tile-by-tile hop. Steps are appended to one persistent timeline, so rapid moves chain smoothly.
  useEffect(() => {
    const from = prevPos.current;
    const to = player.position;
    prevPos.current = to;
    const root = rootRef.current;
    const squash = squashRef.current;
    if (!root || !squash) return;
    if (from === to) {
      // same tile: re-separate pieces only when this player's slot changed (and not mid-hop)
      if (prevSlotRef.current !== slot) {
        prevSlotRef.current = slot;
        const tl = tlRef.current;
        if (!tl || !tl.isActive()) {
          const a = tileAnchor(to, slot);
          slotTweenRef.current?.kill();
          slotTweenRef.current = gsap.to(root.position, {
            x: a.x,
            z: a.z,
            duration: 0.25,
            ease: "power1.inOut",
          });
        }
      }
      return;
    }
    const prevSlot = prevSlotRef.current;
    prevSlotRef.current = slot;
    // a spell moved the hero (eagles lift it away): no tile-by-tile walk. The piece is hidden during the flight
    // (the "carry" command) and reappears at its new tile, so snap there now.
    const lifted = useStore.getState().game?.events.some(
      (e) =>
        e.type === "spell" &&
        ((e.spell === "eagles" && e.player === player.id) ||
          (e.spell === "teleport" && (e as { targetPlayer?: number }).targetPlayer === player.id)),
    );
    if (lifted) {
      slotTweenRef.current?.kill();
      const a = tileAnchor(to, slot);
      root.position.set(a.x, BASE_Y, a.z);
      return;
    }

    // a dice roll holds the hero still at its current tile while the dice settle and the result is read
    const events = useStore.getState().game?.events ?? [];
    const hasDiceMove = events.some((e) => e.type === "move" && e.player === player.id && e.dice !== null);

    let tl = tlRef.current;
    let t = 0;
    if (!tl || tl.progress() >= 1) {
      tl = gsap.timeline();
      tlRef.current = tl;
      slotTweenRef.current?.kill();
      slotTweenRef.current = null;
      // hold cleanly at the exact spot we are leaving (prevSlot on `from`) while the dice roll & pause
      const a0 = tileAnchor(from, prevSlot);
      root.position.set(a0.x, BASE_Y, a0.z);
      if (hasDiceMove) t = dicePreMoveDelay();
    } else {
      t = tl.duration();
    }

    let cur = from;
    let guard = 0;
    while (cur !== to && guard++ < 45) {
      cur = (cur + 1) % 40;
      const a = tileAnchor(cur, slot);
      const H = hopSeconds(!player.isAI);
      tl.to(root.position, { x: a.x, z: a.z, duration: H, ease: "power1.inOut" }, t);
      // arc up with stretch
      tl.to(root.position, { y: BASE_Y + HOP_PEAK, duration: H / 2, ease: "power1.out" }, t);
      tl.to(squash.scale, { x: 0.94, y: 1.08, z: 0.94, duration: H / 2, ease: "power1.out" }, t);
      // fall with squash on landing
      tl.to(root.position, { y: BASE_Y, duration: H / 2, ease: "power1.in" }, t + H / 2);
      tl.to(squash.scale, { x: 1.12, y: 0.9, z: 1.12, duration: 0.05, ease: "power1.out" }, t + H);
      tl.to(squash.scale, { x: 1, y: 1, z: 1, duration: 0.18, ease: "elastic.out(1, 0.5)" }, t + H + 0.05);
      tl.call(
        (x: number, z: number) => {
          fx.dust(x, BASE_Y + 0.02, z, 6, "#c8b48a");
          sfx.footstep();
        },
        [a.x, a.z],
        t + H,
      );
      t += H;
    }
  }, [player.position, slot]);

  // Commands from the event director (attack / hit / knockdown / victory).
  useEffect(() => {
    return fxBus.on((cmd) => {
      if (cmd.player !== player.id) return;
      const root = rootRef.current;
      const lunge = lungeRef.current;
      const squash = squashRef.current;
      const weapon = weaponRef.current;
      if (!root || !lunge || !squash) return;
      const clock = performance.now() / 1000;

      switch (cmd.type) {
        case "attack": {
          // run (leap) toward the target, wind up, strike at ATTACK_IMPACT, recover
          const dx = cmd.x - root.position.x;
          const dz = cmd.z - root.position.z;
          const d = Math.hypot(dx, dz) || 1;
          const ux = dx / d;
          const uz = dz / d;
          const reach = Math.max(0, d - 1.5); // stop just in front of the target
          gsap.killTweensOf([lunge.position, squash.rotation]);
          holdUntil.current = clock + 0.9;
          setClip("attack");
          const tl = gsap.timeline();
          tl.to(lunge.position, { x: ux * reach, z: uz * reach, duration: 0.42, ease: "power2.in" }, 0);
          tl.to(lunge.position, { y: 0.9, duration: 0.21, ease: "power2.out" }, 0);
          tl.to(lunge.position, { y: 0, duration: 0.21, ease: "power2.in" }, 0.21);
          tl.to(squash.rotation, { x: 0.25, duration: 0.2, ease: "power2.out" }, 0.42);
          if (weapon) {
            tl.to(weapon.rotation, { x: -2.1, duration: 0.18, ease: "power1.out" }, 0.42); // wind up behind
            tl.to(weapon.rotation, { x: 1.3, duration: 0.1, ease: "power4.in" }, 0.6); // strike (ATTACK_IMPACT)
            tl.to(weapon.rotation, { x: 0, duration: 0.5, ease: "power2.out" }, 0.75);
          }
          tl.to(squash.rotation, { x: 0, duration: 0.4, ease: "power2.out" }, 0.75);
          tl.to(lunge.position, { x: 0, z: 0, duration: 0.55, ease: "power2.inOut" }, 0.75);
          break;
        }
        case "hit": {
          // flinch away from the attacker with a white flash, then wobble back
          const dx = root.position.x - cmd.fromX;
          const dz = root.position.z - cmd.fromZ;
          const d = Math.hypot(dx, dz) || 1;
          gsap.killTweensOf([lunge.position, squash.rotation]);
          flashWhite(root, 0.9, 0.35);
          const tl = gsap.timeline();
          tl.to(lunge.position, { x: (dx / d) * 0.9, z: (dz / d) * 0.9, y: 0.2, duration: 0.08, ease: "power3.out" }, 0);
          tl.to(lunge.position, { x: 0, z: 0, y: 0, duration: 0.55, ease: "elastic.out(1, 0.35)" }, 0.08);
          tl.to(squash.rotation, { x: (dz / d) * 0.35, z: -(dx / d) * 0.35, duration: 0.08 }, 0);
          tl.to(squash.rotation, { x: 0, z: 0, duration: 0.5, ease: "power2.out" }, 0.08);
          break;
        }
        case "knockdown": {
          // struck and flung back, tumbles onto its side, shrinks into ash; a grave marker rises
          gsap.killTweensOf([lunge.position, squash.rotation, squash.scale]);
          holdUntil.current = Infinity;
          setClip("die");
          const mats: THREE.Material[] = [];
          forEachMaterial(root, (m) => {
            m.transparent = true;
            mats.push(m);
          });
          const dx = root.position.x - cmd.fromX;
          const dz = root.position.z - cmd.fromZ;
          const d = Math.hypot(dx, dz) || 1;
          const ux = dx / d;
          const uz = dz / d;
          flashWhite(root, 1.0, 0.6);
          const tl = gsap.timeline();
          // flung back and up
          tl.to(lunge.position, { x: ux * 2.0, z: uz * 2.0, y: 1.2, duration: 0.35, ease: "power2.out" }, 0);
          // lands and rolls onto its side; the body is lifted so it rests on the tile
          tl.to(lunge.position, { y: 0.42, duration: 0.5, ease: "bounce.out" }, 0.35);
          tl.to(lunge.position, { x: ux * 2.3, z: uz * 2.3, duration: 0.9, ease: "power1.out" }, 0.35);
          tl.to(squash.rotation, { z: (Math.PI / 2) * 0.95, x: uz * 0.3, duration: 0.55, ease: "power2.out" }, 0.1);
          // ash: the figure dissolves into smoke and embers
          tl.call(
            () => {
              fx.smoke(root.position.x, 0.6, root.position.z, 22, "#6b625a");
              fx.embers(root.position.x, 0.5, root.position.z, 12);
            },
            undefined,
            0.95,
          );
          tl.to(squash.scale, { x: 0.05, y: 0.05, z: 0.05, duration: 0.7, ease: "power2.in" }, 1.0);
          tl.to(mats, { opacity: 0, duration: 0.6, ease: "power1.in" }, 1.1);
          tl.call(
            () => {
              fx.smoke(root.position.x, 0.9, root.position.z, 16, "#4a433c");
            },
            undefined,
            1.6,
          );
          tl.call(
            () => {
              root.visible = false;
              squash.scale.set(1, 1, 1);
              // the grave marker rises where the figure fell
              const tomb = tombRef.current;
              if (tomb) {
                tomb.visible = true;
                tomb.scale.setScalar(0.01);
                gsap.to(tomb.scale, { x: 1, y: 1, z: 1, duration: 0.8, ease: "elastic.out(1, 0.5)" });
              }
              fx.sparkles(root.position.x, 0.9, root.position.z, 18, "#ffb070", 0.5);
            },
            undefined,
            1.75,
          );
          break;
        }
        case "carry": {
          // the eagles lift the hero away: hide the real piece, show it again when the flight ends
          gsap.killTweensOf([lunge.position, squash.rotation, squash.scale]);
          root.visible = false;
          gsap.delayedCall(cmd.seconds, () => {
            if (rootRef.current) rootRef.current.visible = true;
            lunge.position.set(0, 0, 0);
          });
          break;
        }
        case "victory": {
          // four bouncing jumps, a full spin, weapon raised
          gsap.killTweensOf([lunge.position, squash.rotation]);
          holdUntil.current = clock + 2.4;
          setClip("cast");
          const tl = gsap.timeline();
          for (let k = 0; k < 4; k++) {
            tl.to(lunge.position, { y: 1.1, duration: 0.22, ease: "power2.out" });
            tl.to(lunge.position, { y: 0, duration: 0.25, ease: "bounce.out" });
          }
          tl.to(squash.rotation, { y: Math.PI * 2, duration: 2.0, ease: "power2.inOut" }, 0);
          if (weapon) tl.to(weapon.rotation, { x: -2.4, duration: 0.3 }, 0);
          tl.call(() => {
            squash.rotation.y = 0;
          });
          break;
        }
      }
    });
  }, [player.id]);

  // Mount: a player already bankrupt when mounted is hidden; later bankruptcies are shown
  // by the knockdown command so the tumble is visible before the piece disappears.
  useEffect(() => {
    if (player.bankrupt && rootRef.current) rootRef.current.visible = false;
    if (tombRef.current) tombRef.current.visible = player.bankrupt;
  }, []);
  useEffect(() => {
    if (!player.bankrupt) resetRig();
  }, [player.bankrupt]);
  useEffect(() => () => {
    tlRef.current?.kill();
    slotTweenRef.current?.kill();
  }, []);

  // Shrink smoothly when several pieces share a tile so their base discs stay apart.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const target = PIECE_SCALE * crowdScale;
    gsap.killTweensOf(root.scale);
    gsap.to(root.scale, { x: target, y: target, z: target, duration: 0.25, ease: "power2.out" });
    return () => {
      gsap.killTweensOf(root.scale);
    };
  }, [crowdScale]);

  useFrame((state, dt) => {
    const t = state.clock.elapsedTime;
    const ph = player.id * 1.7;
    const f = flags.current;
    const root = rootRef.current;
    // actual displacement: during the leading dice-delay gap the timeline is active but root stays still
    let dx = 0;
    let dz = 0;
    if (root) {
      dx = root.position.x - lastXZ.current.x;
      dz = root.position.z - lastXZ.current.z;
      lastXZ.current.x = root.position.x;
      lastXZ.current.z = root.position.z;
    }
    const hopping = tlRef.current !== null && tlRef.current.isActive() && (dx !== 0 || dz !== 0);

    // clip choice: an event clip holds for its time, otherwise walk while hopping, else idle
    if (performance.now() / 1000 >= holdUntil.current) {
      setClip(hopping ? "walk" : "idle");
    }

    // heading: face the direction of travel (kept while standing still)
    const yaw = yawRef.current;
    if (root && yaw) {
      if (dx * dx + dz * dz > 1e-8) {
        const target = Math.atan2(dx, dz);
        heading.current += angleDiff(heading.current, target) * Math.min(1, dt * 14);
      }
      yaw.rotation.y = heading.current + FACE_OFFSET[(player.race ?? pieceId) % FACE_OFFSET.length];
    }

    // gait: forward lean and side sway while hopping, smooth return otherwise
    const lean = leanRef.current;
    if (lean) {
      const leanTarget = hopping ? 0.2 : 0;
      lean.rotation.x += (leanTarget - lean.rotation.x) * Math.min(1, dt * 12);
      const sway = hopping ? Math.sin((t * Math.PI) / HOP_SECONDS) * 0.12 : 0;
      lean.rotation.z += (sway - lean.rotation.z) * Math.min(1, dt * 18);
    }

    // idle breathing bob with a slight sway
    const bob = bobRef.current;
    if (bob) {
      bob.position.y = Math.sin(t * 2.2 + ph) * 0.025;
      bob.scale.y = 1 + Math.sin(t * 2.4 + ph) * 0.015;
      bob.rotation.z = hopping ? 0 : Math.sin(t * 1.3 + ph) * 0.025;
    }

    // aura under the current player; golden glow for the Ring bearer
    // every piece keeps its owner-coloured halo so players are easy to tell apart; the current player pulses brighter
    const pulse = Math.sin(t * 3);
    if (auraRef.current) auraRef.current.opacity = f.isCurrent ? 0.5 + 0.25 * pulse : 0.32;
    if (haloRingRef.current) haloRingRef.current.opacity = f.isCurrent ? 0.7 + 0.2 * pulse : 0.38;
    if (haloRef.current) haloRef.current.opacity = f.isCurrent ? 0.62 + 0.18 * pulse : 0.38;
    if (bearerRef.current) {
      bearerRef.current.material.opacity = f.isBearer ? 0.45 + 0.3 * Math.sin(t * 2.1 + ph) : 0;
    }
    // owner marker: spinning gem that bobs above the head
    if (gemRef.current) {
      gemRef.current.rotation.y = t * 1.6 + ph;
      gemRef.current.position.y = Math.sin(t * 2.5 + ph) * 0.06;
    }
    // golden trail while the bearer walks; occasional glimmer while standing still
    if (f.isBearer && root) {
      trailClock.current += dt;
      if (trailClock.current > (hopping ? 0.05 : 0.5)) {
        trailClock.current = 0;
        fx.trailSpark(root.position.x, BASE_Y + 0.9, root.position.z);
      }
    }
  });

  const a = tileAnchor(player.position, slot);
  const scale = heroScale(role);
  return (
    <>
      <group ref={tombRef} position={[a.x, BASE_Y, a.z]} visible={false}>
        <Tomb />
      </group>
      <group
        ref={rootRef}
        position={[initialAnchorRef.current.x, BASE_Y, initialAnchorRef.current.z]}
        scale={PIECE_SCALE * crowdScale}
      >
        {/* owner-coloured base disc, resting on the tile plate (root y = feet on the plate) */}
        <mesh position={[0, 0.03, 0]}>
          <cylinderGeometry args={[0.46, 0.5, 0.06, 24]} />
          <meshStandardMaterial color={player.color} emissive={player.color} emissiveIntensity={1.0} />
        </mesh>
        {/* aura ring (current player) */}
        <mesh position={[0, 0.04, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.5, 0.72, 40]} />
          <meshBasicMaterial
            ref={auraRef}
            color={player.color}
            transparent
            opacity={0}
            depthWrite={false}
            blending={THREE.AdditiveBlending}
            side={THREE.DoubleSide}
          />
        </mesh>
        {/* owner-coloured halo: a wide ground ring and a soft glow behind the figure, always visible */}
        <mesh position={[0, 0.05, 0]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={5}>
          <ringGeometry args={[0.78, 1.02, 40]} />
          <meshBasicMaterial
            ref={haloRingRef}
            color={player.color}
            transparent
            opacity={0.38}
            depthWrite={false}
            blending={THREE.AdditiveBlending}
            side={THREE.DoubleSide}
          />
        </mesh>
        <sprite scale={[3.0, 3.0, 1]} position={[0, 0.85, 0]} renderOrder={4}>
          <spriteMaterial
            ref={haloRef}
            map={getGlowTex()}
            color={player.color}
            transparent
            opacity={0.38}
            depthWrite={false}
            blending={THREE.AdditiveBlending}
          />
        </sprite>
        {/* golden glow (Ring bearer) */}
        <sprite ref={bearerRef} scale={[3.4, 3.4, 1]} position={[0, 1.1, 0]}>
          <spriteMaterial
            map={getGlowTex()}
            color="#ffd54a"
            transparent
            opacity={0}
            depthWrite={false}
            blending={THREE.AdditiveBlending}
          />
        </sprite>

        {/* army figures are only shown by the war cinematics, never permanently on the board */}

        <group ref={lungeRef}>
          {/* owner marker: small gem with a point beneath it, floating above the head */}
          <group ref={markerRef} position={[0, MARK_Y, 0]}>
            <mesh ref={gemRef} scale={[0.6, 0.9, 0.6]}>
              <octahedronGeometry args={[0.16, 0]} />
              <meshStandardMaterial color={player.color} emissive={player.color} emissiveIntensity={0.9} roughness={0.25} metalness={0.3} />
            </mesh>
            <mesh position={[0, -0.19, 0]} rotation={[Math.PI, 0, 0]} scale={0.7}>
              <coneGeometry args={[0.07, 0.14, 10]} />
              <meshStandardMaterial color={player.color} emissive={player.color} emissiveIntensity={0.6} />
            </mesh>
          </group>
          <group ref={yawRef}>
            <group ref={leanRef}>
              <group ref={bobRef}>
                <group ref={squashRef}>
                  <Model role={role} anim={anim} scale={scale} colorize={player.color} />
                  {weaponCfg && (
                    <group position={weaponCfg.hand} rotation={[0, 0, -0.2]}>
                      <group ref={weaponRef}>
                        <Model role="prop_sword" scale={weaponCfg.size} colorize={player.color} castShadow={false} />
                      </group>
                    </group>
                  )}
                </group>
              </group>
            </group>
          </group>
        </group>
      </group>
    </>
  );
}
