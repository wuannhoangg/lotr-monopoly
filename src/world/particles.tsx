// GPU-animated point clouds. All motion happens in the vertex shader (one uniform update per frame),
// so the CPU cost is constant regardless of particle count.
import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";

interface ParticleOpts {
  count: number;
  /** box or disc to scatter the particles in */
  radius: number;
  yMin: number;
  yMax: number;
  color: string;
  size: number; // point diameter in world units (attenuated by distance)
  /** vertical rise speed (0 = hover in place) */
  rise: number;
  /** height of the loop when rising */
  riseHeight: number;
  /** horizontal sway amplitude in world units */
  sway: number;
  /** blink (fireflies) vs fade-in/out (smoke, embers) */
  blink: boolean;
  opacity: number;
  seed: number;
  /** centre offset */
  center?: [number, number, number];
}

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const VERT = /* glsl */ `
  attribute float aSeed;
  uniform float uTime;
  uniform float uRise;
  uniform float uRiseHeight;
  uniform float uSway;
  uniform float uSize;
  uniform float uPixelRatio;
  uniform float uBlink;
  varying float vAlpha;
  void main() {
    float life = fract(uTime * uRise * (0.6 + aSeed * 0.8) + aSeed);
    vec3 p = position;
    p.y += life * uRiseHeight;
    p.x += sin(uTime * 0.7 + aSeed * 31.0) * uSway;
    p.z += cos(uTime * 0.55 + aSeed * 17.0) * uSway;
    float fade = sin(life * 3.14159);
    float blink = 0.5 + 0.5 * sin(uTime * (1.5 + aSeed * 2.5) + aSeed * 60.0);
    vAlpha = mix(fade, blink, uBlink);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    // uSize is in world units; uPixelRatio = drawing-buffer height / 2 (same scale three.js uses)
    gl_PointSize = uSize * uPixelRatio * (0.6 + aSeed * 0.8) / max(0.1, -mv.z);
    gl_Position = projectionMatrix * mv;
  }
`;

const FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - vec2(0.5));
    float a = smoothstep(0.5, 0.0, d) * vAlpha * uOpacity;
    if (a < 0.003) discard;
    gl_FragColor = vec4(uColor, a);
    #include <colorspace_fragment>
  }
`;

/** Generic animated point cloud. */
export function ParticleField(opts: ParticleOpts) {
  const ref = useRef<THREE.Points>(null);
  const { geometry, material } = useMemo(() => {
    const r = rng(opts.seed);
    const pos = new Float32Array(opts.count * 3);
    const seeds = new Float32Array(opts.count);
    const [cx, cy, cz] = opts.center ?? [0, 0, 0];
    for (let i = 0; i < opts.count; i++) {
      const a = r() * Math.PI * 2;
      const d = Math.sqrt(r()) * opts.radius;
      pos[i * 3] = cx + Math.cos(a) * d;
      pos[i * 3 + 1] = cy + opts.yMin + r() * (opts.yMax - opts.yMin);
      pos[i * 3 + 2] = cz + Math.sin(a) * d;
      seeds[i] = r();
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geometry.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 1));
    const material = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uRise: { value: opts.rise },
        uRiseHeight: { value: opts.riseHeight },
        uSway: { value: opts.sway },
        uSize: { value: opts.size },
        uPixelRatio: { value: 1 },
        uBlink: { value: opts.blink ? 1 : 0 },
        uColor: { value: new THREE.Color(opts.color) },
        uOpacity: { value: opts.opacity },
      },
    });
    return { geometry, material };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useFrame(({ clock, gl }) => {
    material.uniforms.uTime.value = clock.elapsedTime;
    material.uniforms.uPixelRatio.value = gl.domElement.height / 2;
  });

  return <points ref={ref} geometry={geometry} material={material} frustumCulled={false} />;
}

/** Drifting fireflies around the diorama (gold-green, blinking). */
export function Fireflies() {
  return (
    <ParticleField
      count={380}
      radius={26}
      yMin={0.6}
      yMax={6}
      color="#ffe08a"
      size={0.16}
      rise={0}
      riseHeight={0}
      sway={0.9}
      blink
      opacity={0.9}
      seed={11}
      center={[0, 0, 0]}
    />
  );
}
