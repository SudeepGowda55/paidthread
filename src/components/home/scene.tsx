"use client";
/* eslint-disable react-hooks/immutability, react-hooks/purity -- R3F mutates materials and geometries inside useFrame by design */

import { useEffect, useMemo, useRef } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { EffectComposer, Bloom, ToneMapping } from "@react-three/postprocessing";
import { ToneMappingMode } from "postprocessing";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { curve, GATE_U, sampledCurve, sim, threadPoint, THREAD_GLSL } from "./sim";

const CRIMSON = new THREE.Color("#e3123f");
const GOLD = new THREE.Color("#f6c453");
const PEARL = new THREE.Color("#fff4f7");
const COBALT = new THREE.Color("#2442ff");
const JADE = new THREE.Color("#0bd08f");
const DROPPED = new THREE.Color("#aab6ff");

const shared = {
  uTime: { value: 0 },
  uSlack: { value: 0 },
  uPts: { value: sampledCurve },
  uPulse: { value: -1 },
};

/** Mother-of-pearl backdrop: thin-film interference colours over a pale field, slowly drifting. */
function Nacre() {
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: { uTime: shared.uTime },
        depthWrite: false,
        vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
        fragmentShader: /* glsl */ `
          varying vec2 vUv; uniform float uTime;
          float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
          float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
            return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
          float fbm(vec2 p){ float v=0.0, a=0.5; for(int i=0;i<5;i++){ v+=a*noise(p); p*=2.03; a*=0.5; } return v; }
          void main(){
            vec2 p = vUv * vec2(3.2, 1.8);
            float t = uTime * 0.025;
            float w = fbm(p + vec2(t, -t * 0.6));
            float film = fbm(p * 1.7 + w * 2.2 + t);
            vec3 irid = 0.5 + 0.5 * cos(6.2831 * (vec3(0.0, 0.33, 0.67) + film * 1.6 + 0.15));
            vec3 pearl = vec3(0.933, 0.941, 0.961);
            float bands = smoothstep(0.35, 0.85, film);
            vec3 col = mix(pearl, irid, 0.09 + 0.09 * bands);
            col += 0.05 * smoothstep(0.6, 1.0, w);
            float vig = smoothstep(1.25, 0.25, length(vUv - vec2(0.5, 0.55)));
            col = mix(col * 0.94, col, vig);
            gl_FragColor = vec4(col, 1.0);
          }`,
      }),
    [],
  );
  return (
    <mesh position={[0, 0, -7]} renderOrder={-1}>
      <planeGeometry args={[46, 26]} />
      <primitive object={mat} attach="material" />
    </mesh>
  );
}

/** The silk thread: twisted-fibre shading, a gold glint that runs on after each payment, a sag where a stitch dropped. */
function Thread() {
  const geo = useMemo(() => new THREE.TubeGeometry(curve, 700, 0.04, 14, false), []);
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: { ...shared, uCrimson: { value: CRIMSON }, uGold: { value: GOLD } },
        vertexShader: /* glsl */ `
          ${THREAD_GLSL}
          varying vec2 vUv; varying vec3 vN; varying vec3 vView;
          void main(){
            vUv = uv;
            vec3 p = position;
            p.y += sin(uv.x * 22.0 + uTime * 1.4) * 0.035 + slackOffset(uv.x);
            vec4 mv = modelViewMatrix * vec4(p, 1.0);
            vN = normalize(normalMatrix * normal);
            vView = normalize(-mv.xyz);
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: /* glsl */ `
          uniform vec3 uCrimson; uniform vec3 uGold; uniform float uTime; uniform float uPulse;
          varying vec2 vUv; varying vec3 vN; varying vec3 vView;
          void main(){
            vec3 L = normalize(vec3(0.4, 0.9, 0.6));
            float diff = 0.55 + 0.45 * max(dot(vN, L), 0.0);
            float twist = 0.5 + 0.5 * sin(vUv.x * 900.0 + vUv.y * 6.2831 * 3.0);
            float sheen = pow(1.0 - abs(dot(vN, vView)), 2.0);
            vec3 col = uCrimson * diff * (0.82 + 0.25 * twist) + vec3(1.0, 0.75, 0.8) * sheen * 0.35;
            float spec = pow(max(dot(reflect(-L, vN), vView), 0.0), 24.0) * (0.4 + 0.6 * twist);
            col += spec * 0.5;
            float glint = uPulse < 0.0 ? 0.0 : exp(-pow((vUv.x - uPulse) / 0.02, 2.0));
            col = mix(col, uGold * 2.4, glint);
            gl_FragColor = vec4(col, 1.0);
          }`,
      }),
    [],
  );
  return <mesh geometry={geo} material={mat} />;
}

/** Thousands of fils: crimson fibres before the gate, gold dust after it, streaming along and around the thread. */
function Fils({ count }: { count: number }) {
  const geo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    const u = new Float32Array(count), r = new Float32Array(count * 2), s = new Float32Array(count), k = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      u[i] = Math.random();
      const halo = Math.random() < 0.7;
      const rad = halo ? 0.05 + Math.pow(Math.random(), 2) * 0.35 : 0.4 + Math.random() * 2.2;
      const a = Math.random() * Math.PI * 2;
      r[i * 2] = Math.cos(a) * rad;
      r[i * 2 + 1] = Math.sin(a) * rad * 0.7;
      s[i] = 0.4 + Math.random() * 1.2;
      k[i] = Math.random();
    }
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    g.setAttribute("aU", new THREE.BufferAttribute(u, 1));
    g.setAttribute("aR", new THREE.BufferAttribute(r, 2));
    g.setAttribute("aS", new THREE.BufferAttribute(s, 1));
    g.setAttribute("aK", new THREE.BufferAttribute(k, 1));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 50);
    return g;
  }, [count]);
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: { ...shared, uPixel: { value: 1 } },
        transparent: true,
        depthWrite: false,
        vertexShader: /* glsl */ `
          ${THREAD_GLSL}
          uniform float uPixel;
          attribute float aU; attribute vec2 aR; attribute float aS; attribute float aK;
          varying float vGold; varying float vA;
          void main(){
            float u = fract(aU + uTime * 0.012 * aS);
            vec3 p = threadAt(u);
            float swirl = uTime * 0.6 * aS + aK * 6.2831;
            vec2 off = mat2(cos(swirl), -sin(swirl), sin(swirl), cos(swirl)) * aR;
            p += vec3(0.0, off.x, off.y);
            vGold = smoothstep(${GATE_U.toFixed(2)}, ${(GATE_U + 0.04).toFixed(2)}, u);
            float far = length(aR);
            vA = (far > 0.4 ? 0.28 : 0.85) * smoothstep(0.0, 0.04, u) * smoothstep(1.0, 0.96, u);
            vec4 mv = modelViewMatrix * vec4(p, 1.0);
            gl_PointSize = uPixel * (far > 0.4 ? 2.2 : 3.4) * (0.6 + aK) * (9.0 / -mv.z);
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: /* glsl */ `
          varying float vGold; varying float vA;
          void main(){
            vec2 c = gl_PointCoord - 0.5;
            float d = length(c);
            if (d > 0.5) discard;
            vec3 col = mix(vec3(0.89, 0.07, 0.25), vec3(1.0, 0.72, 0.1) * 1.4, vGold);
            gl_FragColor = vec4(col, vA * smoothstep(0.5, 0.15, d));
          }`,
      }),
    [],
  );
  const { gl } = useThree();
  useEffect(() => void (mat.uniforms.uPixel.value = gl.getPixelRatio()), [gl, mat]);
  return <points geometry={geo} material={mat} />;
}

type BeadState = "travel" | "paid" | "dropped" | "lifting";
interface Bead { u: number; state: BeadState; lost: boolean; t: number; color: THREE.Color; mesh?: THREE.Mesh }

const MAX_BEADS = 7;

/** The autonomous simulation: orders threaded on as pearls, paid at the gate, or dropped and picked back up. */
function Orders() {
  const group = useRef<THREE.Group>(null);
  const gate = useRef<THREE.Mesh>(null);
  const gateGlow = useRef<THREE.MeshBasicMaterial>(null);
  const needle = useRef<THREE.Group>(null);
  const beads = useRef<Bead[]>([]);
  const spawnAt = useRef(0.2);
  const count = useRef(0);
  const flash = useRef({ t: -10, color: JADE.clone() });
  const pulse = useRef(-1);
  const tmp = useMemo(() => new THREE.Vector3(), []);

  const beadGeo = useMemo(() => new THREE.SphereGeometry(0.21, 48, 32), []);
  const mats = useMemo(
    () =>
      Array.from({ length: MAX_BEADS }, () =>
        new THREE.MeshPhysicalMaterial({ color: PEARL.clone(), roughness: 0.12, metalness: 0.05, clearcoat: 1, clearcoatRoughness: 0.05, iridescence: 1, iridescenceIOR: 1.8, iridescenceThicknessMinimum: 250, iridescenceThicknessMaximum: 900, envMapIntensity: 1.4, sheen: 0.5, sheenColor: new THREE.Color("#ffd6e4"), emissive: new THREE.Color("#000000") }),
      ),
    [],
  );

  const gatePos = useMemo(() => curve.getPointAt(GATE_U), []);
  const gateQuat = useMemo(() => {
    const tangent = curve.getTangentAt(GATE_U);
    return new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), tangent);
  }, []);

  useFrame((state, dt) => {
    const t = state.clock.elapsedTime;
    const step = Math.min(dt, 0.05);
    shared.uTime.value = t;

    if (sim.forceDrop) {
      // The story reached "pick up the dropped stitch": drop the next order to reach the gate, unless one already hangs.
      const waiting = beads.current.filter((b) => b.state === "travel").sort((a, b) => b.u - a.u)[0];
      if (!beads.current.some((b) => b.state === "dropped" || b.state === "lifting") && waiting) waiting.lost = true;
      if (waiting || beads.current.some((b) => b.state === "dropped")) sim.forceDrop = false;
    }
    if (t > spawnAt.current && beads.current.length < MAX_BEADS) {
      count.current++;
      const lost = count.current % 3 === 0;
      beads.current.push({ u: 0.16, state: "travel", lost, t, color: PEARL.clone() });
      sim.threaded++;
      spawnAt.current = t + 2.6;
    }

    let slackTarget = 0;
    let needleTarget: THREE.Vector3 | null = null;
    for (const b of beads.current) {
      if (b.state === "travel") {
        b.u += step * 0.068;
        if (b.u >= GATE_U) {
          if (b.lost) {
            b.state = "dropped";
            b.t = t;
          } else {
            b.state = "paid";
            b.t = t;
            sim.paidWebhook++;
            flash.current = { t, color: JADE.clone() };
            pulse.current = GATE_U;
          }
        }
      } else if (b.state === "dropped") {
        slackTarget = 1;
        b.u = Math.min(GATE_U + 0.03, b.u + step * 0.03);
        if (t - b.t > 2.4) needleTarget = threadPoint(b.u, t, sim.slack, tmp.clone()).add(new THREE.Vector3(0.05, 0.9, 0.2));
        if (t - b.t > 3.4) {
          b.state = "lifting";
          b.t = t;
        }
      } else if (b.state === "lifting") {
        slackTarget = Math.max(slackTarget, 1 - (t - b.t) / 0.9);
        needleTarget = threadPoint(b.u, t, sim.slack, tmp.clone()).add(new THREE.Vector3(0.05, 0.45, 0.2));
        if (t - b.t > 0.9) {
          b.state = "paid";
          b.lost = false;
          b.t = t;
          sim.paidReconciler++;
          flash.current = { t, color: COBALT.clone() };
          pulse.current = b.u;
        }
      } else {
        b.u += step * 0.068;
      }
    }
    beads.current = beads.current.filter((b) => b.u < 1.02);

    sim.slack += (slackTarget - sim.slack) * Math.min(1, step * 3);
    shared.uSlack.value = sim.slack;
    if (pulse.current >= 0) {
      pulse.current += step * 0.35;
      if (pulse.current > 1.05) pulse.current = -1;
    }
    shared.uPulse.value = pulse.current;

    const g = group.current;
    if (g) {
      g.children.forEach((child, i) => {
        const m = child as THREE.Mesh;
        const b = beads.current[i];
        m.visible = Boolean(b);
        if (!b) return;
        threadPoint(b.u, t, sim.slack, m.position);
        if (b.state === "dropped") m.position.y += Math.sin(t * 3) * 0.02;
        const mat = mats[i];
        const target = b.state === "paid" ? GOLD : b.state === "dropped" || b.state === "lifting" ? COBALT : PEARL;
        mat.color.lerp(target === COBALT ? DROPPED : target, step * 4);
        mat.metalness += ((b.state === "paid" ? 1 : 0.05) - mat.metalness) * step * 4;
        mat.roughness += ((b.state === "paid" ? 0.2 : 0.12) - mat.roughness) * step * 4;
        mat.iridescence += ((b.state === "paid" ? 0 : 1) - mat.iridescence) * step * 4;
        const glow = b.state === "paid" ? Math.max(0, 1 - (t - b.t) / 1.2) * 1.2 : b.state === "dropped" || b.state === "lifting" ? 0.35 + 0.25 * Math.sin(t * 6) : 0;
        mat.emissive.copy(b.state === "paid" ? GOLD : COBALT).multiplyScalar(glow);
        const s = b.state === "dropped" ? 0.92 : 1;
        m.scale.setScalar(s * Math.min(1, (t - b.t) * 2.5 + (b.state === "travel" ? 0 : 1)));
      });
    }

    const f = Math.max(0, 1 - (t - flash.current.t) / 1.1);
    if (gateGlow.current) {
      gateGlow.current.color.copy(flash.current.color).multiplyScalar(0.6 + f * 3);
      gateGlow.current.opacity = 0.35 + f * 0.65;
    }
    if (gate.current) gate.current.rotation.z = t * 0.3;

    const n = needle.current;
    if (n) {
      const home = new THREE.Vector3(gatePos.x + 3.2, gatePos.y + 3.4, 0.6);
      const goal = needleTarget ?? home;
      n.position.lerp(goal, Math.min(1, step * (needleTarget ? 3.2 : 1.5)));
      n.rotation.z = THREE.MathUtils.lerp(n.rotation.z, needleTarget ? 0.15 : 0.7, step * 3);
      n.visible = n.position.distanceTo(home) > 0.05 || Boolean(needleTarget);
    }
  });

  return (
    <>
      <group ref={group}>
        {mats.map((m, i) => (
          <mesh key={i} geometry={beadGeo} material={m} visible={false} />
        ))}
      </group>
      <group position={gatePos} quaternion={gateQuat}>
        <mesh ref={gate}>
          <torusGeometry args={[0.42, 0.045, 24, 96]} />
          <meshPhysicalMaterial color="#d9dbe6" metalness={1} roughness={0.16} clearcoat={1} />
        </mesh>
        <mesh>
          <torusGeometry args={[0.34, 0.012, 12, 96]} />
          <meshBasicMaterial ref={gateGlow} color={JADE} transparent toneMapped={false} />
        </mesh>
        <mesh position={[0, 0, -0.02]}>
          <torusGeometry args={[0.5, 0.018, 12, 96]} />
          <meshPhysicalMaterial color="#c6c9d8" metalness={1} roughness={0.28} />
        </mesh>
      </group>
      <group ref={needle} position={[gatePos.x + 3.2, gatePos.y + 3.4, 0.6]}>
        <mesh position={[0, 0.55, 0]}>
          <cylinderGeometry args={[0.022, 0.022, 1.1, 16]} />
          <meshPhysicalMaterial color="#c8cdf7" metalness={1} roughness={0.12} />
        </mesh>
        <mesh position={[0, -0.12, 0]} rotation={[Math.PI, 0, 0]}>
          <coneGeometry args={[0.022, 0.26, 16]} />
          <meshPhysicalMaterial color="#c8cdf7" metalness={1} roughness={0.12} />
        </mesh>
        <mesh position={[0, 1.02, 0]}>
          <torusGeometry args={[0.035, 0.012, 8, 24]} />
          <meshStandardMaterial color={COBALT} emissive={COBALT} emissiveIntensity={0.6} />
        </mesh>
      </group>
    </>
  );
}

const KEYS = [
  { p: 0, pos: [0, 0.9, 10.5], look: [0, -0.4, 0] },
  { p: 0.25, pos: [-3.4, 0.5, 6.4], look: [-4.6, -1.2, 0] },
  { p: 0.5, pos: [0.2, 0.6, 6.0], look: [-1.0, -1.3, 0] },
  { p: 0.75, pos: [3.4, 0.0, 3.3], look: [2.2, -1.25, 0] },
  { p: 1, pos: [2.6, -1.0, 3.9], look: [2.2, -2.0, 0] },
].map((k) => ({ p: k.p, pos: new THREE.Vector3(...k.pos), look: new THREE.Vector3(...k.look) }));

function CameraRig() {
  const { camera, size } = useThree();
  const look = useRef(new THREE.Vector3(0, -0.4, 0));
  const gatePos = useMemo(() => curve.getPointAt(GATE_U), []);
  useEffect(() => {
    KEYS[3].pos.set(gatePos.x - 0.2, gatePos.y + 1.0, 5.2);
    KEYS[3].look.set(gatePos.x - 1.3, gatePos.y - 0.1, 0);
    KEYS[4].pos.set(gatePos.x + 0.1, gatePos.y - 0.2, 5.6);
    KEYS[4].look.set(gatePos.x - 1.0, gatePos.y - 0.8, 0);
  }, [gatePos]);
  useFrame((state, dt) => {
    const p = sim.progress;
    let i = 0;
    while (i < KEYS.length - 2 && p > KEYS[i + 1].p) i++;
    const a = KEYS[i], b = KEYS[i + 1];
    const k = THREE.MathUtils.smoothstep(p, a.p, b.p);
    const pos = a.pos.clone().lerp(b.pos, k);
    const tgt = a.look.clone().lerp(b.look, k);
    const portrait = size.width / size.height < 0.8;
    if (portrait) pos.z += p < 0.05 ? 5 : 2.5;
    pos.x += state.pointer.x * 0.25;
    pos.y += state.pointer.y * 0.15;
    const e = Math.min(1, dt * 2.6);
    camera.position.lerp(pos, e);
    look.current.lerp(tgt, e);
    camera.lookAt(look.current);
  });
  return null;
}

function Environment() {
  const { gl, scene } = useThree();
  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = env;
    return () => {
      env.dispose();
      pmrem.dispose();
    };
  }, [gl, scene]);
  return null;
}

/** Steps the pixel ratio down if frames stay slow. */
function AdaptiveDpr() {
  const { setDpr } = useThree();
  const acc = useRef({ t: 0, n: 0, dpr: 1.5 });
  useFrame((_, dt) => {
    const a = acc.current;
    a.t += dt;
    a.n++;
    if (a.n >= 90) {
      const avg = (a.t / a.n) * 1000;
      if (avg > 22 && a.dpr > 1) {
        a.dpr = Math.max(1, a.dpr - 0.25);
        setDpr(a.dpr);
      }
      a.t = 0;
      a.n = 0;
    }
  });
  return null;
}

export default function HeroScene({ onReady }: { onReady?: () => void }) {
  const small = typeof window !== "undefined" && window.innerWidth < 760;
  return (
    <Canvas
      dpr={[1, 1.5]}
      camera={{ position: [0, 0.9, 10.5], fov: 34, near: 0.1, far: 80 }}
      gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }}
      onCreated={() => requestAnimationFrame(() => onReady?.())}
      aria-label="Simulation: orders threaded as pearls on a silk thread, paid at a gate, or dropped and stitched back by a needle"
    >
      <Environment />
      <ambientLight intensity={0.5} />
      <directionalLight position={[3, 6, 5]} intensity={1.6} />
      <directionalLight position={[-6, 2, -3]} intensity={0.8} color="#ffd1df" />
      <Nacre />
      <Thread />
      <Fils count={small ? 3200 : 6400} />
      <Orders />
      <CameraRig />
      <AdaptiveDpr />
      <EffectComposer multisampling={0}>
        <Bloom intensity={0.7} luminanceThreshold={0.92} luminanceSmoothing={0.15} mipmapBlur />
        <ToneMapping mode={ToneMappingMode.NEUTRAL} />
      </EffectComposer>
    </Canvas>
  );
}
