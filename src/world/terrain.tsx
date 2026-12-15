// Terrain under the board: a rocky grassy plateau the plinth sits into, two stepped terraces, a dark valley floor
// that dissolves into the dusk haze, a lake, distant village lights, a white-lit Gondor citadel cluster and a
// red-glowing Mordor corner with embers. All procedural and cheap (a few meshes, one Points cloud per glow).
import { useMemo } from "react";
import * as THREE from "three";
import { geo, glowTexture, mat, mistTexture } from "./assets";
import { ParticleField } from "./particles";
import { VALLEY_Y } from "./environment";

/** Top of the plateau. The plinth bottom (y=-1.4) sits 0.4 below it, so the board is set into the rock. */
const PLATEAU_Y = -1.0;
const TERRACE_Y = -3.2;

let fadeTex: THREE.CanvasTexture | null = null;
/** Radial alpha for the valley disc: opaque near the centre, gone at the rim (circle radius 160). */
function valleyFade(): THREE.CanvasTexture {
  if (fadeTex) return fadeTex;
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d")!;
  const grd = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  grd.addColorStop(0, "#fff");
  grd.addColorStop(0.2, "#fff");
  grd.addColorStop(0.42, "#000");
  grd.addColorStop(1, "#000");
  g.fillStyle = grd;
  g.fillRect(0, 0, 256, 256);
  fadeTex = new THREE.CanvasTexture(c);
  return fadeTex;
}

let shadowTex: THREE.CanvasTexture | null = null;
/** Soft dark radial blob used as a contact shadow under the plinth. */
function contactShadowTexture(): THREE.CanvasTexture {
  if (shadowTex) return shadowTex;
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, "rgba(0,0,0,0.85)");
  grd.addColorStop(0.55, "rgba(0,0,0,0.5)");
  grd.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  shadowTex = new THREE.CanvasTexture(c);
  return shadowTex;
}

export function Terrain() {
  const rock = mat("terr:rock", () => new THREE.MeshStandardMaterial({ color: "#3a3029", roughness: 1, flatShading: true }));
  const moss = mat("terr:moss", () => new THREE.MeshStandardMaterial({ color: "#3b4428", roughness: 1, flatShading: true }));
  const dryGrass = mat("terr:dry", () => new THREE.MeshStandardMaterial({ color: "#4f4a2e", roughness: 1, flatShading: true }));
  const valley = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: "#262620",
        roughness: 1,
        alphaMap: valleyFade(),
        transparent: true,
        depthWrite: false,
      }),
    [],
  );
  const shadowMat = useMemo(
    () => new THREE.MeshBasicMaterial({ map: contactShadowTexture(), transparent: true, depthWrite: false, opacity: 0.8 }),
    [],
  );
  const lakeMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: "#3f6282",
        emissive: "#ff9a52",
        emissiveIntensity: 0.18,
        metalness: 0.6,
        roughness: 0.15,
      }),
    [],
  );
  const lights = useMemo(() => {
    const pos = new Float32Array(70 * 3);
    let s = 91;
    const rnd = () => {
      s = (s * 16807) % 2147483647;
      return s / 2147483647;
    };
    for (let i = 0; i < 70; i++) {
      const a = rnd() * Math.PI * 2;
      const r = 40 + rnd() * 26;
      pos[i * 3] = Math.cos(a) * r;
      pos[i * 3 + 1] = VALLEY_Y + 0.8 + rnd() * 1.2;
      pos[i * 3 + 2] = Math.sin(a) * r;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    return g;
  }, []);
  const lightMat = useMemo(
    () =>
      new THREE.PointsMaterial({
        color: "#ffc070",
        size: 0.9,
        sizeAttenuation: true,
        transparent: true,
        opacity: 0.95,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        fog: false,
      }),
    [],
  );

  return (
    <group>
      {/* plateau: rock core + grassy top; the plinth sits into the top */}
      <mesh position={[0, PLATEAU_Y - 1.1, 0]} receiveShadow material={rock}>
        <cylinderGeometry args={[21, 23.5, 2.2, 14]} />
      </mesh>
      <mesh position={[0, PLATEAU_Y + 0.03, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow material={moss}>
        <circleGeometry args={[21.1, 14]} />
      </mesh>
      {/* soft contact shadow where the plinth meets the rock */}
      <mesh position={[0, PLATEAU_Y + 0.05, 0]} rotation={[-Math.PI / 2, 0, 0]} material={shadowMat}>
        <planeGeometry args={[21, 21]} />
      </mesh>

      {/* first terrace (dry grass) and rock face */}
      <mesh position={[0, TERRACE_Y - 1.7, 0]} receiveShadow material={rock}>
        <cylinderGeometry args={[33.5, 35.5, 3.4, 16]} />
      </mesh>
      <mesh position={[0, TERRACE_Y + 0.02, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow material={dryGrass}>
        <circleGeometry args={[33.6, 16]} />
      </mesh>

      {/* valley floor, dissolving into the haze at its rim */}
      <mesh position={[0, VALLEY_Y, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow material={valley}>
        <circleGeometry args={[160, 40]} />
      </mesh>

      {/* lake reflecting the dusk, in the valley behind the board */}
      <mesh position={[-22, VALLEY_Y + 0.05, -28]} rotation={[-Math.PI / 2, 0, 0.4]} material={lakeMat}>
        <circleGeometry args={[9, 20]} />
      </mesh>

      {/* village windows scattered across the valley */}
      <points geometry={lights} material={lightMat} frustumCulled={false} />

      <Gondor />
      <Mordor />
    </group>
  );
}

/** Far white-lit citadel cluster (Gondor) on the valley floor, upper left of the frame. */
function Gondor() {
  const stone = mat("gondor:stone", () => new THREE.MeshStandardMaterial({ color: "#eae6da", emissive: "#fff6e0", emissiveIntensity: 0.55, roughness: 0.6, flatShading: true }));
  const banner = mat("gondor:banner", () => new THREE.MeshStandardMaterial({ color: "#3a64b8", emissive: "#2a4a9a", emissiveIntensity: 0.4, roughness: 0.6 }));
  const towers: [number, number, number, number][] = [
    [-36, -44, 1.0, 9],
    [-31, -47, 0.7, 6.5],
    [-41, -39, 0.6, 5],
    [-33, -38, 0.45, 4],
  ];
  const cyl = geo("gondorTower", () => new THREE.CylinderGeometry(0.7, 0.9, 1, 8));
  const cone = geo("gondorRoof", () => new THREE.ConeGeometry(0.85, 1, 8));
  return (
    <group>
      {towers.map(([x, z, s, h], i) => (
        <group key={i} position={[x, VALLEY_Y, z]} scale={[s, s, s]}>
          <mesh position={[0, h / 2, 0]} material={stone} scale={[1, h, 1]} geometry={cyl} />
          <mesh position={[0, h + 0.7, 0]} material={banner} scale={[1, 1.4, 1]} geometry={cone} />
        </group>
      ))}
    </group>
  );
}

/** Mordor corner (valley, far right): red ground glow, drifting embers and a dark ash haze over it. */
function Mordor() {
  const glowMap = glowTexture();
  const cloudMap = mistTexture();
  const glowMat = useMemo(
    () =>
      new THREE.SpriteMaterial({
        map: glowMap,
        color: "#ff3a1a",
        transparent: true,
        opacity: 0.5,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        fog: false,
      }),
    [glowMap],
  );
  const ashMat = useMemo(
    () =>
      new THREE.SpriteMaterial({
        map: cloudMap,
        color: "#4a3436",
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
        fog: false,
      }),
    [cloudMap],
  );
  return (
    <group>
      <sprite position={[24, VALLEY_Y + 2, -40]} scale={[22, 12, 1]} material={glowMat} />
      <sprite position={[20, VALLEY_Y + 5, -44]} scale={[30, 14, 1]} material={ashMat} />
      <sprite position={[30, VALLEY_Y + 8, -48]} scale={[26, 12, 1]} material={ashMat} />
      <ParticleField
        count={90}
        radius={7}
        yMin={0}
        yMax={3}
        color="#ff7a3a"
        size={0.35}
        rise={0.05}
        riseHeight={9}
        sway={1.2}
        blink={false}
        opacity={0.8}
        seed={77}
        center={[24, VALLEY_Y, -40]}
      />
    </group>
  );
}
