// R3F scene: golden-hour sky dome, soft fog, one shadow-casting sun + hemisphere + warm rim light,
// distant mountains, ground mist, fireflies, the board, pieces, dice and camera, with light postprocessing.
import { Canvas } from "@react-three/fiber";
import { Bloom, EffectComposer, Vignette } from "@react-three/postprocessing";
import { useMemo } from "react";
import * as THREE from "three";
import type { GameState } from "../game/types";
import { Board } from "./Board";
import { Piece, PIECE_SCALE } from "./Piece";
import { pieceSlotOffset } from "./positions";
import { Dice } from "./Dice";
import { NazgulToken } from "./NazgulToken";
import { CameraRig } from "./CameraRig";
import { FOG_COLOR, GodRays, GroundMist, Mountains, SUN_POS, SkyDome, Stars, SunGlow } from "../world/environment";
import { Terrain } from "../world/terrain";
import { Fireflies } from "../world/particles";
import { FxLayer } from "../fx";
import { PerfProbe } from "../world/perfProbe";
import { QualityGovernor, useQuality } from "../world/quality";
import { ShadowCadence } from "../world/shadowCadence";
import { preloadModels } from "../assets/Model";
import { WORLD_ROLES } from "../world/models/prop";
import { preloadBoardLandmarks } from "../world/frame";
import { preloadYardDecor } from "../world/yardDecor";

// The game scene is the only place that needs the model files: start the used sets here (first render of a game),
// never at module load, so the main menu downloads no GLB at all.
let modelsPreloaded = false;
function preloadGameModels(): void {
  if (modelsPreloaded) return;
  modelsPreloaded = true;
  preloadModels(WORLD_ROLES);
  preloadBoardLandmarks();
  preloadYardDecor();
}

/** Per-tile scale multiplier (< 1) when pieces share a cell, so their base discs do not overlap. */
function pieceCrowdScales(game: GameState): Map<number, number> {
  const slotsByTile = new Map<number, number[]>();
  for (const p of game.players) {
    const list = slotsByTile.get(p.position) ?? [];
    list.push(p.id);
    slotsByTile.set(p.position, list);
  }
  const scales = new Map<number, number>();
  for (const [tile, slots] of slotsByTile) {
    if (slots.length < 2) {
      scales.set(tile, 1);
      continue;
    }
    let minDist = Infinity;
    for (let i = 0; i < slots.length; i++) {
      const a = pieceSlotOffset(tile, slots[i]);
      for (let j = i + 1; j < slots.length; j++) {
        const b = pieceSlotOffset(tile, slots[j]);
        minDist = Math.min(minDist, Math.hypot(a.dx - b.dx, a.dz - b.dz));
      }
    }
    // The base disc has radius 0.5 in piece space, so at root scale S its diameter is S.
    scales.set(tile, Math.min(1, (minDist * 0.96) / PIECE_SCALE));
  }
  return scales;
}

export function Scene({ game, pieces }: { game: GameState; pieces: number[] }) {
  preloadGameModels();
  // quality presets (see src/world/quality.tsx): pixel ratio, shadows, bloom and MSAA follow the level
  const { preset: q } = useQuality();
  const crowdScales = useMemo(() => pieceCrowdScales(game), [game]);
  return (
    <Canvas
      shadows={q.shadows ? "soft" : false}
      dpr={q.dpr}
      camera={{ position: [0, 40, 50], fov: 28, near: 0.5, far: 400 }}
      gl={{ antialias: false, toneMapping: THREE.NeutralToneMapping, toneMappingExposure: 1.12 }}
      style={{ position: "absolute", inset: 0 }}
    >
      <color attach="background" args={[FOG_COLOR]} />
      <fog attach="fog" args={[FOG_COLOR, 150, 420]} />
      <SkyDome />
      <Stars />
      <SunGlow />
      <GodRays />

      {/* dusk lighting: warm rose-tinted hemisphere fill, one low soft-shadowed amber sun, rim light from behind */}
      <hemisphereLight args={["#ffc6a0", "#2a2030", 0.85]} />
      <directionalLight
        key={`sun-${q.shadowMap}`}
        position={SUN_POS}
        intensity={2.5}
        color="#ffb36a"
        castShadow={q.shadows}
        shadow-mapSize={[q.shadowMap, q.shadowMap]}
        shadow-radius={4}
        shadow-camera-left={-26}
        shadow-camera-right={26}
        shadow-camera-top={26}
        shadow-camera-bottom={-26}
        shadow-camera-near={1}
        shadow-camera-far={90}
        shadow-bias={-0.0006}
      />
      <directionalLight position={[24, 12, 22]} intensity={0.55} color="#ff7a5a" />
      {/* golden rim light from behind the board: lights the far edges and the plinth top */}
      <directionalLight position={[-18, 10, -26]} intensity={1.1} color="#ffc878" />

      <Terrain />
      <Mountains />
      <GroundMist />
      <Fireflies />

      <Board game={game} />
      {game.players.map((p) => (
        <Piece
          key={p.id}
          player={p}
          slot={p.id}
          pieceId={pieces[p.id] ?? p.id}
          crowdScale={crowdScales.get(p.position) ?? 1}
        />
      ))}
      <NazgulToken />
      <Dice dice={game.dice} />
      <CameraRig />
      <FxLayer />
      <QualityGovernor />
      <ShadowCadence />
      <PerfProbe />

      <EffectComposer multisampling={q.msaa}>
        {q.bloom && <Bloom intensity={0.8} luminanceThreshold={0.6} luminanceSmoothing={0.25} mipmapBlur resolutionScale={q.bloomScale} />}
        <Vignette offset={0.38} darkness={0.4} />
      </EffectComposer>
    </Canvas>
  );
}
