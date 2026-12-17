// Persistent world-event atmosphere: while GameState.worldEvent is active, its particles keep drifting over the
// board (snow, golden motes, embers, dark smoke, moon motes) and a full-screen mood tint is shown.
// Mounted once inside the Canvas (FxLayer). Spawns are frame-driven and capped by the particle pool.
import { useEffect, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import type { WorldEventId } from "../game/types";
import { useStore } from "../store";
import { fx } from "./particles";
import { setMood } from "./wfDom";

const SPREAD = 12; // half-size of the area the motes are spawned over (board half-size is 11)

interface Atmo {
  /** Spawns per second. */
  rate: number;
  spawn: (x: number, z: number) => void;
}

const ATMO: Record<WorldEventId, Atmo> = {
  // snow: white flakes falling from above the board
  winter: { rate: 22, spawn: (x, z) => fx.drift(x, 9, z, 1, "#eaf6ff", -0.9, 4.5) },
  // harvest: golden motes rising slowly from the fields
  harvest: { rate: 9, spawn: (x, z) => fx.drift(x, 0.7, z, 1, "#ffd54a", 0.45, 3.6) },
  // war: embers and smoke over the battlefield
  war: { rate: 6, spawn: (x, z) => fx.embers(x, 0.8, z, 1) },
  // darkness: low dark smoke
  darkness: { rate: 3, spawn: (x, z) => fx.smoke(x, 0.5, z, 1, "#1a0c12") },
  // moonlight: pale blue-white motes hanging in the air
  moonlight: { rate: 7, spawn: (x, z) => fx.drift(x, 6, z, 1, "#bfd8ff", -0.12, 6) },
  // festival: warm golden-orange lights rising above Hobbiton
  festival: { rate: 12, spawn: (x, z) => fx.drift(x, 0.8, z, 1, "#ffb347", 0.55, 4.2) },
  // shield: pale-blue motes remain suspended in the treaty's calm
  shield: { rate: 8, spawn: (x, z) => fx.drift(x, 3.5, z, 1, "#b9e5ff", 0, 5.5) },
  // eruption: ash and sparks rise from Orodruin
  eruption: { rate: 11, spawn: (x, z) => (Math.random() < 0.55 ? fx.smoke(x, 0.8, z, 1, "#4a3b38") : fx.embers(x, 0.8, z, 1)) },
};

export function WorldAmbience() {
  const id = useStore((s) => s.game?.worldEvent?.id ?? null);
  const acc = useRef(0);

  useEffect(() => {
    setMood(id);
    return () => setMood(null);
  }, [id]);

  useFrame((_s, dt) => {
    if (!id) return;
    const a = ATMO[id];
    if (!a) return;
    acc.current += Math.min(dt, 1 / 20) * a.rate;
    while (acc.current >= 1) {
      acc.current -= 1;
      a.spawn((Math.random() * 2 - 1) * SPREAD, (Math.random() * 2 - 1) * SPREAD);
    }
  });

  return null;
}
