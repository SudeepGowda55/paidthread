import * as THREE from "three";

/**
 * Shared, mutable state for the hero simulation. React never re-renders from it; the 3D scene and the
 * HUD read it every frame. The story's scrubbed timeline writes `progress` (0 hero, 1 end of story).
 */
export const sim = {
  progress: 0,
  chapter: 0,
  forceDrop: false,
  threaded: 0,
  paidWebhook: 0,
  paidReconciler: 0,
  slack: 0,
  visible: 1,
};

/** The thread's resting shape: a long, lazy S from off-screen left to off-screen right. */
const POINTS = [
  [-11, -0.6, -1.5], [-8.5, -1.5, -0.6], [-6, -0.9, 0.2], [-3.6, -1.9, 0.5], [-1.2, -1.1, 0.4],
  [1.0, -1.7, 0.3], [3.2, -0.9, 0.1], [5.6, -1.6, -0.3], [8.2, -0.7, -0.8], [11, -1.3, -1.6],
].map(([x, y, z]) => new THREE.Vector3(x, y, z));

export const curve = new THREE.CatmullRomCurve3(POINTS, false, "catmullrom", 0.5);
export const GATE_U = 0.6;
export const CURVE_SAMPLES = 96;

/** Same displacement as the GLSL in the tube and particle shaders: a slow wobble plus a sag where a stitch dropped. */
export function slackOffset(u: number, slack: number): number {
  const d = (u - GATE_U - 0.03) / 0.022;
  return -slack * 1.25 * Math.exp(-d * d);
}

export function threadPoint(u: number, time: number, slack: number, out = new THREE.Vector3()): THREE.Vector3 {
  curve.getPointAt(Math.min(1, Math.max(0, u)), out);
  out.y += Math.sin(u * 22 + time * 1.4) * 0.035 + slackOffset(u, slack);
  return out;
}

export const sampledCurve = Array.from({ length: CURVE_SAMPLES }, (_, i) => curve.getPointAt(i / (CURVE_SAMPLES - 1)));

export const THREAD_GLSL = /* glsl */ `
  uniform vec3 uPts[${CURVE_SAMPLES}];
  uniform float uTime;
  uniform float uSlack;
  vec3 curveAt(float u) {
    float f = clamp(u, 0.0, 1.0) * ${CURVE_SAMPLES - 1}.0;
    int i = int(floor(f));
    int j = min(i + 1, ${CURVE_SAMPLES - 1});
    return mix(uPts[i], uPts[j], fract(f));
  }
  float slackOffset(float u) {
    float d = (u - ${GATE_U.toFixed(3)} - 0.03) / 0.022;
    return -uSlack * 1.25 * exp(-d * d);
  }
  vec3 threadAt(float u) {
    vec3 p = curveAt(u);
    p.y += sin(u * 22.0 + uTime * 1.4) * 0.035 + slackOffset(u);
    return p;
  }
`;
