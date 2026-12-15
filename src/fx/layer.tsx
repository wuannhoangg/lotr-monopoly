// Single mount point for all presentation FX: event director + particles + glow + coins + war stage.
// Render <FxLayer/> inside the R3F <Canvas>.
import { FxDirector } from "./director";
import { CoinSwarm, ParticleField } from "./particles";
import { GlowLayer } from "./glow";
import { WfStage } from "./wfStage";
import { WorldAmbience } from "./ambient";
import { SpellMarkers } from "./spellMarkers";

export function FxLayer() {
  return (
    <>
      <ParticleField />
      <GlowLayer />
      <CoinSwarm />
      <WfStage />
      <WorldAmbience />
      <SpellMarkers />
      <FxDirector />
    </>
  );
}
