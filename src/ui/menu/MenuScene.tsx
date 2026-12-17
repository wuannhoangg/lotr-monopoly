// Nền 3D của menu chính: bầu trời hoàng hôn, dãy núi (tái dùng world/environment), một Chiếc Nhẫn vàng
// có viền fresnel và chữ khắc phát sáng, tàn lửa bay lên. Khoảng 10 lượt vẽ.
// Tiết kiệm: 30 FPS trên điện thoại và đồ họa Thấp, dừng khi tab ẩn, đứng yên khi prefers-reduced-motion.
import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { FOG_COLOR, Mountains, Stars, SkyDome, SunGlow, VALLEY_Y } from "../../world/environment";
import { ParticleField } from "../../world/particles";
import { glowTexture, geo } from "../../world/assets";
import { useQuality } from "../../world/quality";
import { useMenu } from "./menuState";

function useMedia(query: string): boolean {
  const [m, setM] = useState(() => (typeof window !== "undefined" ? window.matchMedia(query).matches : false));
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setM(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [query]);
  return m;
}

function useTabVisible(): boolean {
  const [v, setV] = useState(() => !document.hidden);
  useEffect(() => {
    const on = () => setV(!document.hidden);
    document.addEventListener("visibilitychange", on);
    return () => document.removeEventListener("visibilitychange", on);
  }, []);
  return v;
}

/** Vẽ lại tối đa `fps` lần mỗi giây khi frameloop = "demand". */
function FrameLimiter({ fps }: { fps: number }) {
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    const id = window.setInterval(() => invalidate(), 1000 / fps);
    return () => window.clearInterval(id);
  }, [fps, invalidate]);
  return null;
}

/** Chữ khắc trên nhẫn (Black Speech, dòng văn bản nổi tiếng trong sách). Hai dòng chữ lấp kín vòng tube. Vẽ lại sau khi font Alegreya SC nạp xong. */
function inscriptionTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 2048;
  c.height = 256;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const rows = ["ASH NAZG DURBATULÛK  ·  ASH NAZG GIMBATUL  ·  ", "ASH NAZG THRAKATULÛK  ·  AGH BURZUM-ISHI KRIMPATUL  ·  "];
  const draw = () => {
    const g = c.getContext("2d");
    if (!g) return;
    g.fillStyle = "#000";
    g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = "#fff";
    g.textAlign = "center";
    g.textBaseline = "middle";
    rows.forEach((text, i) => {
      g.font = "700 100px Alegreya SC, serif";
      const w = g.measureText(text).width;
      g.font = `700 ${Math.floor((100 * c.width * 0.97) / w)}px Alegreya SC, serif`;
      g.fillText(text, c.width / 2, 66 + i * 124);
    });
    tex.needsUpdate = true;
  };
  draw();
  void document.fonts?.load("700 100px Alegreya SC").then(draw).catch(() => undefined);
  return tex;
}

/** Nhẫn có fresnel: mép nhẫn phát sáng cam, mặt chính vàng kim loại. */
function makeRingMaterial(envMap: THREE.Texture, inscription: THREE.Texture) {
  const m = new THREE.MeshStandardMaterial({
    color: "#e2b64e",
    metalness: 1,
    roughness: 0.22,
    emissive: "#ff6a22",
    emissiveMap: inscription,
    emissiveIntensity: 1.1,
    envMap,
    envMapIntensity: 1.15,
  });
  const uniforms = {
    uRim: { value: new THREE.Color("#ffb347") },
    uRimStrength: { value: 0.7 },
  };
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uRim = uniforms.uRim;
    shader.uniforms.uRimStrength = uniforms.uRimStrength;
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform vec3 uRim;\nuniform float uRimStrength;")
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
         float fres = 1.0 - clamp(abs(dot(normalize(normal), normalize(vViewPosition))), 0.0, 1.0);
         totalEmissiveRadiance += uRim * pow(fres, 2.6) * uRimStrength;`,
      );
  };
  return { material: m, uniforms };
}

function Ring({ wide }: { wide: boolean }) {
  const gl = useThree((s) => s.gl);
  const reduced = useMedia("(prefers-reduced-motion: reduce)");
  const groupRef = useRef<THREE.Group>(null);
  const spinRef = useRef<THREE.Mesh>(null);
  const hotLevel = useRef(0);

  const envMap = useMemo(() => {
    const pm = new THREE.PMREMGenerator(gl);
    const t = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    pm.dispose();
    return t;
  }, [gl]);
  const inscription = useMemo(() => inscriptionTexture(), []);
  const ring = useMemo(() => makeRingMaterial(envMap, inscription), [envMap, inscription]);
  const glow = useMemo(() => glowTexture(), []);
  useEffect(
    () => () => {
      envMap.dispose();
      inscription.dispose();
      ring.material.dispose();
    },
    [envMap, inscription, ring],
  );

  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    const g = groupRef.current;
    if (!g) return;
    const hot = useMenu.getState().hot;
    hotLevel.current += ((hot ? 1 : 0) - hotLevel.current) * 0.06;
    const k = hotLevel.current;
    // Vị trí: bên phải màn hình khi rộng, phía trên khi là điện thoại
    const tx = wide ? 5.4 : 0;
    const ty = wide ? 0.6 : 4.1;
    g.position.x += (tx - g.position.x) * 0.1;
    g.position.y += (ty + (reduced ? 0 : Math.sin(t * 0.7) * 0.18) - g.position.y) * 0.1;
    if (spinRef.current && !reduced) spinRef.current.rotation.y = t * 0.22;
    ring.material.emissiveIntensity = 1.1 + (reduced ? 0 : Math.sin(t * 1.4) * 0.1) + k * 1.1;
    ring.uniforms.uRimStrength.value = 0.7 + k * 0.6;
  });

  return (
    <group ref={groupRef} position={[wide ? 5.4 : 0, wide ? 0.6 : 4.1, 0]}>
      <mesh ref={spinRef} rotation={[0.16, 0, 0]} material={ring.material}>
        <torusGeometry args={[2.6, 0.3, 32, 200]} />
      </mesh>
      <mesh position={[0, 0, -1.6]} renderOrder={-1}>
        <planeGeometry args={[15, 15]} />
        <meshBasicMaterial
          map={glow}
          color="#ff8a3a"
          transparent
          opacity={0.8}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          fog={false}
        />
      </mesh>
    </group>
  );
}

/** Lớp đá tối phía trước, cho cảm giác chiều sâu khi máy quay trôi (parallax). */
function NearRidge() {
  const mesh = useMemo(() => {
    const n = 26;
    const m = new THREE.MeshStandardMaterial({ color: "#241420", flatShading: true, roughness: 1, metalness: 0 });
    const im = new THREE.InstancedMesh(geo("cone5", () => new THREE.ConeGeometry(1, 1, 5)), m, n);
    const d = new THREE.Object3D();
    let s = 77;
    const rnd = () => {
      s = (s * 16807) % 2147483647;
      return s / 2147483647;
    };
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + 0.1;
      const r = 27 + rnd() * 7;
      const h = 2.6 + rnd() * 2.2;
      d.position.set(Math.cos(a) * r, VALLEY_Y + h * 0.3 - 0.4, Math.sin(a) * r);
      d.rotation.set(0, rnd() * Math.PI, 0);
      d.scale.set(h * (2.2 + rnd() * 1.2), h * 0.75, h * (1.6 + rnd() * 0.8));
      d.updateMatrix();
      im.setMatrixAt(i, d.matrix);
    }
    im.instanceMatrix.needsUpdate = true;
    return im;
  }, []);
  return <primitive object={mesh} />;
}

function World({ wide, reduced }: { wide: boolean; reduced: boolean }) {
  const camera = useThree((s) => s.camera);
  const gl = useThree((s) => s.gl);
  const wideRef = useRef(wide);
  wideRef.current = wide;
  useFrame(({ clock }) => {
    if (import.meta.env.DEV) {
      // Đo trong DEV: window.__mmPerf.frames (khung đã vẽ) và .calls (lượt vẽ khung trước)
      const p = ((globalThis as unknown as { __mmPerf?: { frames: number; calls: number } }).__mmPerf ??= { frames: 0, calls: 0 });
      p.frames++;
      p.calls = gl.info.render.calls;
    }
    const t = reduced ? 0 : clock.elapsedTime;
    const w = wideRef.current;
    // Máy quay trôi chậm quanh tâm: núi xa trôi ít, đá gần trôi nhiều
    camera.position.set(Math.sin(t * 0.05) * 4.2, 2.4 + Math.sin(t * 0.08) * 0.3, 24 + Math.cos(t * 0.05) * 1.2);
    camera.lookAt(w ? 2.6 : 0, w ? 1.2 : 1.9, 0);
  });
  return (
    <>
      <SkyDome />
      <SunGlow />
      <Stars />
      <Mountains />
      <NearRidge />
      <Ring wide={wide} />
      <ambientLight intensity={0.35} />
      <directionalLight position={[-20, 12, -10]} intensity={1.1} color="#ffc27a" />
      <ParticleField
        count={150}
        radius={22}
        yMin={-5}
        yMax={12}
        color="#ffb24a"
        size={0.13}
        rise={0.9}
        riseHeight={16}
        sway={0.7}
        blink={false}
        opacity={0.85}
        seed={5}
        center={[0, 0, 0]}
      />
    </>
  );
}

/** Nền 3D toàn màn hình của menu. Đặt trong .menu-canvas (position: fixed). */
export function MenuScene() {
  const { level } = useQuality();
  // Phones in portrait (narrow) and in landscape (short screen + touch pointer: 852x393, 874x402, 932x430...).
  // Desktop (e.g. 1440x900 with a mouse) matches neither and keeps its original menu settings.
  const phone = useMedia("(max-width: 720px), (pointer: coarse) and (max-height: 500px)");
  const reduced = useMedia("(prefers-reduced-motion: reduce)");
  const visible = useTabVisible();
  const wide = !phone;
  const capFps = phone || level === "low" ? 30 : 0;
  const frameloop = !visible ? "never" : reduced || capFps ? "demand" : "always";
  return (
    <Canvas
      className="menu-canvas"
      frameloop={frameloop}
      dpr={phone ? [1, 1] : [1, 1.25]}
      gl={{ antialias: !phone, toneMapping: THREE.NeutralToneMapping, toneMappingExposure: 1.08 }}
      camera={{ position: [0, 2.4, 24], fov: 40, near: 0.5, far: 400 }}
      style={{ position: "absolute", inset: 0 }}
    >
      <color attach="background" args={[FOG_COLOR]} />
      <fog attach="fog" args={[FOG_COLOR, 38, 150]} />
      <World wide={wide} reduced={reduced} />
      {frameloop === "demand" && !reduced && capFps > 0 && <FrameLimiter fps={capFps} />}
    </Canvas>
  );
}
