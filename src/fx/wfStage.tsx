// Stage for the war cinematics. Two kinds of content share one frame clock:
//  - procedural THREE objects (sprites, domes, rings, banners) live in wfRoot and are removed with their timer;
//  - real low-poly models (src/assets Model) are mounted by React from a list, and their groups are posed
//    imperatively by the cinematic code through WfModel.obj.
// Cinematic code only calls the functions below and never touches React.
import { Suspense, useEffect, useSyncExternalStore } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { Model, preloadModels } from "../assets/Model";
import type { ClipKey, ModelRole } from "../assets/models";

export interface WfModel {
  id: number;
  role: ModelRole;
  anim?: ClipKey;
  tint?: string;
  /** Mounted group (null until React has mounted it). Poses are written here. */
  obj: THREE.Group | null;
  /** Stage time after which the model is removed. */
  until: number;
  /** Optional per-frame pose function, called with the stage time. */
  update?: (m: WfModel, now: number) => void;
  /** Size multiplier applied after each pose (the pose itself starts from scale 1 every frame). */
  mul: number;
}

/** Per-frame callback for a procedural object: k = progress 0..1, t = seconds since added. Return true to end early. */
export type WfFrameFn = (k: number, t: number) => boolean | void;

interface WfObj {
  obj: THREE.Object3D;
  t: number;
  dur: number;
  fn?: WfFrameFn;
  onEnd?: () => void;
}

/** Root group of every procedural effect object; mounted once by WfStage. */
export const wfRoot = new THREE.Group();

let clock = 0;
let nextId = 1;
/** Default size multiplier for models mounted while it is set (ultimates are scaled up with it). */
let defaultMul = 1;
export function setModelMul(m: number): void {
  defaultMul = m;
}
const models = new Map<number, WfModel>();
const objs = new Set<WfObj>();
let snap: WfModel[] = [];
const subs = new Set<() => void>();

/** Roles that wfWar / wfSpell / wfRing / wfArcane mount on this stage (no unused roles). */
const PRELOAD: ModelRole[] = [
  "unit_knight", "unit_knight_plate", "unit_goblin", "unit_ogre", "unit_horse_white",
  "unit_archer", "unit_siege", "unit_catapult", "monster_balrog", "monster_gollum", "monster_mumak",
  "unit_warg", "monster_eagle", "monster_dragon", "monster_fellbeast", "monster_nazgul", "prop_rock",
  "prop_ring", "prop_forge", "prop_banner", "hero_hobbit", "hero_elf", "hero_dwarf", "hero_wizard", "hero_orc",
];

/** Stage clock in seconds (advances only while the scene renders). */
export function wfNow(): number {
  return clock;
}

/** Mount a real model for `dur` seconds. Poses are written into `obj` by `update` (or by the caller). */
export function wfModel(
  role: ModelRole,
  opts: { dur: number; anim?: ClipKey; tint?: string; mul?: number; update?: (m: WfModel, now: number) => void },
): WfModel {
  const m: WfModel = {
    id: nextId++,
    role,
    anim: opts.anim ?? "idle",
    tint: opts.tint,
    obj: null,
    until: clock + Math.max(0.05, opts.dur),
    update: opts.update,
    mul: opts.mul ?? defaultMul,
  };
  models.set(m.id, m);
  publish();
  return m;
}

/** Remove a model on the next frame. */
export function wfRemoveModel(m: WfModel): void {
  m.until = 0;
}

/** Add a procedural object for `dur` seconds. Its materials and textures are disposed when it is removed. */
export function wfAdd(obj: THREE.Object3D, dur: number, fn?: WfFrameFn, onEnd?: () => void): void {
  const rec: WfObj = { obj, t: 0, dur: Math.max(0.01, dur), fn, onEnd };
  objs.add(rec);
  wfRoot.add(obj);
}

/** Remove everything (director unmount / new game). */
export function wfClear(): void {
  for (const rec of [...objs]) {
    objs.delete(rec);
    disposeTree(rec.obj);
  }
  models.clear();
  publish();
}

function disposeTree(o: THREE.Object3D): void {
  wfRoot.remove(o);
  o.traverse((c) => {
    const mat = (c as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
    if (!mat) return;
    for (const mm of Array.isArray(mat) ? mat : [mat]) {
      const map = (mm as THREE.SpriteMaterial).map;
      if (map) map.dispose();
      mm.dispose();
    }
  });
}

/** Debug snapshot for the DEV hook: role, mounted?, position of every live model and object count. */
export function wfDebug(): { models: Array<{ role: string; mounted: boolean; pos: number[] }>; objects: number } {
  return {
    models: [...models.values()].map((m) => ({ role: m.role, mounted: !!m.obj, pos: m.obj ? [m.obj.position.x, m.obj.position.y, m.obj.position.z].map((v) => Math.round(v * 100) / 100) : [] })),
    objects: objs.size,
  };
}

function publish(): void {
  snap = [...models.values()];
  for (const s of subs) s();
}

function subscribe(cb: () => void): () => void {
  subs.add(cb);
  return () => {
    subs.delete(cb);
  };
}

function getSnap(): WfModel[] {
  return snap;
}

function tick(dt: number): void {
  clock += dt;
  let changed = false;
  for (const [id, m] of models) {
    if (clock >= m.until) {
      models.delete(id);
      changed = true;
      continue;
    }
    try {
      if (m.obj) m.obj.scale.set(1, 1, 1);
      m.update?.(m, clock);
      if (m.obj && m.mul !== 1) m.obj.scale.multiplyScalar(m.mul);
    } catch (err) {
      console.warn("[fx] model pose failed", err);
    }
  }
  if (changed) publish();
  for (const rec of [...objs]) {
    rec.t += dt;
    const k = Math.min(1, rec.t / rec.dur);
    let stop = false;
    try {
      stop = rec.fn?.(k, rec.t) === true;
    } catch (err) {
      console.warn("[fx] stage object failed", err);
      stop = true;
    }
    if (k >= 1 || stop) {
      objs.delete(rec);
      disposeTree(rec.obj);
      try {
        rec.onEnd?.();
      } catch (err) {
        console.warn("[fx] stage onEnd failed", err);
      }
    }
  }
}

/** Mounted once inside the Canvas (FxLayer). Renders the procedural root and the React-mounted models. */
export function WfStage() {
  const list = useSyncExternalStore(subscribe, getSnap, getSnap);
  useEffect(() => {
    // War models only appear once a battle or spell starts: let the board's own models load first, then fetch these
    // in idle time. The timeout bounds the wait so they are ready long before the first cinematic on a slow link.
    let cancelled = false;
    const start = () => {
      if (!cancelled) preloadModels(PRELOAD);
    };
    const w = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof w.requestIdleCallback === "function") {
      const id = w.requestIdleCallback(start, { timeout: 1500 });
      return () => {
        cancelled = true;
        w.cancelIdleCallback?.(id);
      };
    }
    const id = window.setTimeout(start, 900);
    return () => {
      cancelled = true;
      window.clearTimeout(id);
    };
  }, []);
  useFrame((_s, dt) => tick(Math.min(dt, 0.1)));
  return (
    <>
      <primitive object={wfRoot} />
      {list.map((m) => (
        <Suspense key={m.id} fallback={null}>
          <Model
            ref={(g: THREE.Group | null) => {
              m.obj = g;
            }}
            role={m.role}
            anim={m.anim}
            tint={m.tint}
          />
        </Suspense>
      ))}
    </>
  );
}
