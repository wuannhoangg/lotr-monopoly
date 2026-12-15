// DEV-only renderer probe for _tools/perf.mjs. It wraps gl.render (instance property, so the
// postprocessing passes go through it too) and exposes window.__mmPerf with the draw calls and
// triangles of the last full frame (main scene pass + post passes), plus resource counts.
// Renders nothing. Active in DEV, or in a production build opened with ?perf (used to measure the real build).
import { useEffect } from "react";
import { useThree } from "@react-three/fiber";
import * as THREE from "three";
import { getQuality } from "./quality";
import { useStore } from "../store";

export function PerfProbe() {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  useEffect(() => {
    if (!import.meta.env.DEV && !location.search.includes("perf")) return;
    // production ?perf runs have no __mm hook (store.ts only sets it in DEV): provide the same two helpers
    const g = globalThis as unknown as { __mm?: unknown };
    if (!g.__mm) {
      g.__mm = {
        store: useStore,
        fx: (events: unknown[], patch?: Record<string, unknown>) => {
          const game = useStore.getState().game;
          if (!game) return;
          useStore.setState({ game: { ...game, ...(patch ?? {}), events, eventSeq: game.eventSeq + 1 } } as never);
        },
      };
    }
    const orig = gl.render.bind(gl);
    const cur = { calls: 0, tris: 0 };
    const probe = {
      frames: 0,
      sceneCalls: 0,
      sceneTris: 0,
      frameCalls: 0,
      frameTris: 0,
      geometries: 0,
      textures: 0,
      programs: 0,
      pixelRatio: 0,
      quality: "",
    };
    gl.render = (s: unknown, c: unknown) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      orig(s as any, c as any);
      const r = gl.info.render;
      if (s === scene) {
        // a new frame starts with the main scene pass: publish the previous frame's totals
        probe.frameCalls = cur.calls;
        probe.frameTris = cur.tris;
        probe.sceneCalls = r.calls;
        probe.sceneTris = r.triangles;
        probe.frames++;
        cur.calls = r.calls;
        cur.tris = r.triangles;
      } else {
        cur.calls += r.calls;
        cur.tris += r.triangles;
      }
      probe.geometries = gl.info.memory.geometries;
      probe.textures = gl.info.memory.textures;
      probe.programs = gl.info.programs?.length ?? 0;
      probe.pixelRatio = gl.getPixelRatio();
      probe.quality = getQuality();
    };
    // breakdown of visible draw objects: per-branch draw counts, and the heaviest objects by triangles
    const breakdown = () => {
      const out: Record<string, number> = {};
      const heavy: { tris: number; draws: number; geo: string; mat: string; path: string }[] = [];
      let total = 0;
      let totalTris = 0;
      scene.traverseVisible((o) => {
        const d = o as unknown as { isMesh?: boolean; isSprite?: boolean; isInstancedMesh?: boolean; isPoints?: boolean; isLine?: boolean; isLineSegments?: boolean; geometry?: THREE.BufferGeometry; material?: THREE.Material | THREE.Material[]; count?: number };
        if (!(d.isMesh || d.isSprite || d.isPoints || d.isLine || d.isLineSegments)) return;
        total++;
        const chain: string[] = [];
        let p: THREE.Object3D | null = o;
        while (p && p !== scene) { chain.unshift(p.name || p.type); p = p.parent; }
        const key = chain.slice(0, 3).join(" > ") || "(root)";
        out[key] = (out[key] ?? 0) + 1;
        const g = d.geometry;
        const idx = g?.index?.count ?? g?.attributes?.position?.count ?? 0;
        const inst = d.isInstancedMesh ? (d.count ?? 1) : 1;
        const tris = Math.floor(idx / 3) * inst;
        totalTris += tris;
        const m = Array.isArray(d.material) ? d.material[0] : d.material;
        const wp = new THREE.Vector3();
        o.getWorldPosition(wp);
        heavy.push({ tris, draws: 1, geo: `${g?.type ?? "?"}:${idx}`, mat: m?.type ?? "?", path: `${chain.slice(-3).join(" > ")} @${wp.x.toFixed(0)},${wp.y.toFixed(0)},${wp.z.toFixed(0)}` });
      });
      heavy.sort((a, b) => b.tris - a.tris);
      return { total, totalTris, out, heavy: heavy.slice(0, 25) };
    };
    (globalThis as unknown as { __mmPerf: unknown }).__mmPerf = probe;
    (globalThis as unknown as { __mmBreakdown: unknown }).__mmBreakdown = breakdown;
    return () => {
      gl.render = orig;
    };
  }, [gl, scene]);
  return null;
}
