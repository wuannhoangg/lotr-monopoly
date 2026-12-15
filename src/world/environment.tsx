// Environment: cinematic dusk sky dome (indigo -> plum -> rose -> amber glow band with drifting clouds), a low sun
// with glow and light shafts, faint stars, layered low ridge silhouettes and drifting valley mist.
// The default camera only sees the sky below its horizon line, so the glow band is lifted (uShift) into the
// visible top of the frame. All procedural (no HDR or texture downloads).
import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { geo, glowTexture, mat, mistTexture } from "./assets";

export const SUN_POS: [number, number, number] = [-30, 16, -18];
/** Visual sun placement (for the glow and sky disc only): low, top-left of the frame, behind the far ridges. */
export const SUN_VIS_DIR = new THREE.Vector3(-0.3, -0.3, -0.9).normalize();
export const FOG_COLOR = "#b5667a"; // warm dusk haze (rose-amber), matches the sky's glow band, never grey

const SKY_VERT = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    vec4 p = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * p;
  }
`;

const SKY_FRAG = /* glsl */ `
  uniform vec3 uTop;
  uniform vec3 uMid;
  uniform vec3 uRose;
  uniform vec3 uHorizon;
  uniform vec3 uGround;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform float uTime;
  uniform float uShift;
  varying vec3 vDir;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p *= 2.03;
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 d = normalize(vDir);
    // lifted horizon: the glow band sits in the visible upper part of the default camera frame
    float h = d.y + uShift;
    vec3 col;
    if (h >= 0.0) {
      col = mix(uHorizon, uRose, smoothstep(0.0, 0.14, h));
      col = mix(col, uMid, smoothstep(0.14, 0.4, h));
      col = mix(col, uTop, smoothstep(0.4, 0.95, h));
    } else {
      col = mix(uHorizon, uRose, smoothstep(0.0, -0.12, h));
      col = mix(col, uMid, smoothstep(-0.12, -0.4, h));
      col = mix(col, uGround, smoothstep(-0.4, -0.9, h));
    }
    // low drifting cloud banks hugging the glow band
    float band = exp(-pow((h - 0.1) / 0.17, 2.0));
    vec2 cp = d.xz / max(0.15, d.y + 0.62) * 1.6 + vec2(uTime * 0.012, 0.0);
    float c = fbm(cp * 1.4);
    float cloud = smoothstep(0.42, 0.82, c) * band;
    col = mix(col, mix(uRose * 0.75, uHorizon * 1.15, 0.45), cloud * 0.6);
    // sun disc and halo
    float s = max(dot(d, normalize(uSunDir)), 0.0);
    col += uSunColor * (pow(s, 5.0) * 0.3 + pow(s, 40.0) * 0.9 + pow(s, 400.0) * 1.4);
    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }
`;

/** Gradient dusk sky. Linear-space colours are set through THREE.Color, the shader converts back to sRGB. */
export function SkyDome() {
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: SKY_VERT,
        fragmentShader: SKY_FRAG,
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: {
          uTop: { value: new THREE.Color("#1d1b4e") },
          uMid: { value: new THREE.Color("#5a2a6e") },
          uRose: { value: new THREE.Color("#d8607a") },
          uHorizon: { value: new THREE.Color("#ffb070") },
          uGround: { value: new THREE.Color("#2a1c26") },
          uSunDir: { value: SUN_VIS_DIR.clone() },
          uSunColor: { value: new THREE.Color("#ffb860") },
          uTime: { value: 0 },
          uShift: { value: 0.3 },
        },
      }),
    [],
  );
  useFrame(({ clock }) => {
    material.uniforms.uTime.value = clock.elapsedTime;
  });
  return (
    <mesh renderOrder={-1} material={material} frustumCulled={false}>
      <sphereGeometry args={[320, 32, 16]} />
    </mesh>
  );
}

/** A soft sun disc + halo placed on the sky dome at the visual sun direction. */
export function SunGlow() {
  const glowMap = glowTexture();
  const pos = useMemo(() => SUN_VIS_DIR.clone().multiplyScalar(240), []);
  return (
    <group>
      <sprite position={pos} scale={[150, 150, 1]} renderOrder={-0.5}>
        <spriteMaterial
          map={glowMap}
          color="#ffb070"
          transparent
          opacity={0.7}
          depthWrite={false}
          fog={false}
          blending={THREE.AdditiveBlending}
        />
      </sprite>
      <sprite position={pos} scale={[34, 34, 1]} renderOrder={-0.5}>
        <spriteMaterial
          map={glowMap}
          color="#fff0c8"
          transparent
          opacity={0.95}
          depthWrite={false}
          fog={false}
          blending={THREE.AdditiveBlending}
        />
      </sprite>
    </group>
  );
}

let shaftTexture: THREE.CanvasTexture | null = null;
function getShaftTexture(): THREE.CanvasTexture {
  if (shaftTexture) return shaftTexture;
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 128;
  const g = c.getContext("2d")!;
  const img = g.createImageData(64, 128);
  for (let y = 0; y < 128; y++) {
    const fy = 1 - y / 127; // 1 at the sun end (top of the texture), 0 at the board end
    for (let x = 0; x < 64; x++) {
      const fx = 1 - Math.abs(x / 63 - 0.5) * 2;
      const a = Math.pow(fx, 2.2) * Math.pow(fy, 1.4) * 255;
      const i = (y * 64 + x) * 4;
      img.data[i] = 255;
      img.data[i + 1] = 220;
      img.data[i + 2] = 170;
      img.data[i + 3] = a;
    }
  }
  g.putImageData(img, 0, 0);
  shaftTexture = new THREE.CanvasTexture(c);
  return shaftTexture;
}

/** Faint volumetric-looking light shafts fanning out from the sun towards the board. Purely additive planes. */
export function GodRays() {
  const shafts = useMemo(() => {
    const sun = new THREE.Vector3(...SUN_POS);
    const len = sun.length() * 0.95;
    const mid = sun.clone().multiplyScalar(0.5);
    // local +y points at the sun, so the texture's bright top end sits at the sun and fades towards the board
    const base = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), sun.clone().normalize());
    return [
      { w: 9, spin: 0, off: 0.0 },
      { w: 5, spin: 0.22, off: 0.35 },
      { w: 13, spin: -0.18, off: -0.2 },
      { w: 4, spin: 0.5, off: 0.6 },
    ].map((s) => {
      const q = base.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), s.spin));
      const p = mid.clone().add(new THREE.Vector3(s.off * 4, 0, -s.off * 3));
      return { w: s.w, len, pos: p, quat: q };
    });
  }, []);
  const map = getShaftTexture();
  const m = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        map,
        color: "#ffc27a",
        transparent: true,
        opacity: 0.07,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        fog: false,
      }),
    [map],
  );
  return (
    <group>
      {shafts.map((s, i) => (
        <mesh key={i} position={s.pos} quaternion={s.quat} material={m} renderOrder={3}>
          <planeGeometry args={[s.w, s.len]} />
        </mesh>
      ))}
    </group>
  );
}

/** Sparse star field high in the dusk sky, gently twinkling. */
export function Stars() {
  const { geometry, material } = useMemo(() => {
    const n = 260;
    const pos = new Float32Array(n * 3);
    let s = 1234;
    const rnd = () => {
      s = (s * 16807) % 2147483647;
      return s / 2147483647;
    };
    for (let i = 0; i < n; i++) {
      // uniform on the upper hemisphere, kept well above the horizon
      const y = 0.18 + rnd() * 0.82;
      const a = rnd() * Math.PI * 2;
      const r = Math.sqrt(1 - y * y) * 290;
      pos[i * 3] = Math.cos(a) * r;
      pos[i * 3 + 1] = y * 290;
      pos[i * 3 + 2] = Math.sin(a) * r;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const material = new THREE.PointsMaterial({
      color: "#fff1dc",
      size: 1.6,
      sizeAttenuation: false,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      fog: false,
      blending: THREE.AdditiveBlending,
    });
    return { geometry, material };
  }, []);
  return <points geometry={geometry} material={material} renderOrder={-1} frustumCulled={false} />;
}

/** Ring of low-poly ridges around the terraced valley floor (base at VALLEY_Y). Far layers are tinted towards the haze. */
export const VALLEY_Y = -6.6;

export function Mountains() {
  const layers = useMemo(() => {
    const out: { key: string; color: string; count: number; rMin: number; rMax: number; hMin: number; hMax: number; seed: number }[] = [
      { key: "far", color: "#a86a7c", count: 44, rMin: 52, rMax: 64, hMin: 7, hMax: 15, seed: 3 },
      { key: "mid", color: "#744a6a", count: 36, rMin: 42, rMax: 52, hMin: 5, hMax: 10, seed: 21 },
    ];
    return out;
  }, []);
  return (
    <group>
      {layers.map(({ key, ...L }) => (
        <MountainRing key={key} {...L} />
      ))}
    </group>
  );
}

function MountainRing({
  color,
  count,
  rMin,
  rMax,
  hMin,
  hMax,
  seed,
}: {
  color: string;
  count: number;
  rMin: number;
  rMax: number;
  hMin: number;
  hMax: number;
  seed: number;
}) {
  const material = useMemo(
    () =>
      mat(`mountain:${color}`, () => new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 1, metalness: 0, emissive: color, emissiveIntensity: 0.14 })),
    [color],
  );
  const instanced = useMemo(() => {
    const im = new THREE.InstancedMesh(geo("cone6", () => new THREE.ConeGeometry(1, 1, 6)), material, count);
    const d = new THREE.Object3D();
    let s = seed;
    const rnd = () => {
      s = (s * 16807) % 2147483647;
      return s / 2147483647;
    };
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + rnd() * 0.12;
      const r = rMin + rnd() * (rMax - rMin);
      const h = hMin + rnd() * (hMax - hMin);
      const w = h * (0.7 + rnd() * 0.5);
      d.position.set(Math.cos(a) * r, VALLEY_Y + h * 0.5 - 0.6, Math.sin(a) * r);
      d.rotation.set(0, rnd() * Math.PI, 0);
      d.scale.set(w, h, w);
      d.updateMatrix();
      im.setMatrixAt(i, d.matrix);
    }
    im.instanceMatrix.needsUpdate = true;
    return im;
  }, [material, count, rMin, rMax, hMin, hMax, seed]);
  return <primitive object={instanced} />;
}

/** Low drifting mist banks in the valley around the terraces, warm-tinted. Positions drift in useFrame. */
export function GroundMist() {
  const map = mistTexture();
  const material = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        map,
        color: "#e8a890",
        transparent: true,
        opacity: 0.3,
        depthWrite: false,
        fog: false,
      }),
    [map],
  );
  const refs = useRef<(THREE.Mesh | null)[]>([]);
  const banks = useMemo(
    () =>
      Array.from({ length: 9 }, (_, i) => {
        const a = (i / 9) * Math.PI * 2 + 0.4;
        return { x: Math.cos(a) * 38, z: Math.sin(a) * 38, s: 26 + (i % 3) * 6, y: VALLEY_Y + 2.6 + (i % 2) * 0.8, p: i * 1.7 };
      }),
    [],
  );
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    banks.forEach((b, i) => {
      const m = refs.current[i];
      if (!m) return;
      m.position.set(b.x + Math.sin(t * 0.05 + b.p) * 3, b.y, b.z + Math.cos(t * 0.04 + b.p) * 3);
      m.rotation.z = t * 0.01 + b.p;
    });
  });
  return (
    <group>
      {banks.map((b, i) => (
        <mesh
          key={i}
          ref={(el) => {
            refs.current[i] = el;
          }}
          rotation={[-Math.PI / 2, 0, 0]}
          position={[b.x, b.y, b.z]}
          material={material}
          renderOrder={2}
        >
          <planeGeometry args={[b.s, b.s]} />
        </mesh>
      ))}
    </group>
  );
}
