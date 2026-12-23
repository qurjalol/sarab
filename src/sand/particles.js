/** Loose sand: bursts kicked up by feet and taps, and grains riding the wind. */
import * as THREE from 'three';
import { CLIP_GLSL } from '../world/clipmap.js';
import { AIR_GLSL, shared } from '../render/worldMaterial.js';

const MAX = 6000;
const LIT = /* glsl */ `
vec3 grainLight(vec3 albedo, float vis) { return albedo * (uKeyColor * vis * 0.55 + uAmbient) / 3.14159; }`;

const BURST_VERT = /* glsl */ `
precision highp sampler2DArray;
attribute vec4 aVel; attribute vec4 aLife; // birth, life, kind (0 grain, 1 dust), seed
uniform float uNow, uPixels; varying vec4 vCol, vAt; varying float vKind;
${CLIP_GLSL} ${AIR_GLSL} ${LIT}
void main() {
  float t = uNow - aLife.x, k = t / aLife.y; vKind = aLife.z;
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 1.0; vCol = vec4(0.0);
  if (t < 0.0 || k >= 1.0) return;
  bool dust = aLife.z > 0.5; float drag = dust ? 3.2 : 0.7, g = dust ? -0.12 : 9.0;
  float e = (1.0 - exp(-drag * t)) / drag;
  vec3 p = position + aVel.xyz * e; p.y -= 0.5 * g * t * t;
  p.xz += uWind.xy * uWind.z * (dust ? 0.55 : 0.05) * (t - e * 0.8);
  float ground = clipHeight(p.xz); p.y = max(p.y, ground + (dust ? 0.02 : 0.002));
  float vis = clipLight(p.xz, max(0.0, p.y - ground));
  vec4 mv = viewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv;
  float size = aVel.w * (dust ? 1.0 + 3.5 * k : 1.0), px = size * uPixels / max(0.2, -mv.z);
  float a = dust ? 0.16 * (1.0 - k) * (1.0 - k) * smoothstep(0.0, 0.06, k) * smoothstep(0.15, 0.7, -mv.z) : (1.0 - smoothstep(0.7, 1.0, k)) * min(1.0, px / 1.2);
  gl_PointSize = clamp(px, 1.2, 180.0); vAt = vec4(p, 0.5 * gl_PointSize * max(0.2, -mv.z) / uPixels);
  vec3 albedo = mix(vec3(0.62, 0.45, 0.31), vec3(0.30, 0.21, 0.17), step(0.78, aLife.w) * (1.0 - vKind));
  vCol = vec4(grainLight(albedo, vis) * (dust ? 1.0 : 0.75 + 0.6 * fract(aLife.w * 17.0)), a);
}`;
const BURST_FRAG = /* glsl */ `
precision highp sampler2DArray; varying vec4 vCol, vAt; varying float vKind;
${CLIP_GLSL}
void main() { vec2 q = gl_PointCoord * 2.0 - 1.0; float d = dot(q, q); if (d > 1.0) discard;
  float a = 1.0;
  if (vKind > 0.5) { // a puff thins out towards the ground instead of being cut by it
    vec3 w = vAt.xyz + vAt.w * (q.x * vec3(viewMatrix[0].x, viewMatrix[1].x, viewMatrix[2].x) - q.y * vec3(viewMatrix[0].y, viewMatrix[1].y, viewMatrix[2].y));
    a = (exp(-d * 2.6) - 0.074) * smoothstep(0.0, 0.14, w.y - clipHeight(w.xz));
  }
  gl_FragColor = vec4(vCol.rgb, vCol.a * a); }`;

const DRIFT_VERT = /* glsl */ `
precision highp sampler2DArray;
attribute vec4 aSeed; varying vec4 vCol; varying vec2 vQ; uniform float uBox, uPixels;
${CLIP_GLSL} ${AIR_GLSL} ${LIT}
void main() {
  float pace = 0.55 + 0.75 * aSeed.z;
  vec2 p = aSeed.xy * uBox + uWindShift * pace;
  p = mod(p - cameraPosition.xz + 0.5 * uBox, uBox) - 0.5 * uBox + cameraPosition.xz;
  float gust = smoothstep(0.15, 0.95, uWind.w + 0.35 * sin(dot(p, uWind.xy) * 0.35 - uTime * 0.8 + sin(p.x * 0.21) * 2.0) - 0.15);
  float ground = clipHeight(p);
  float hop = abs(sin(uTime * (1.5 + 3.0 * aSeed.w) + aSeed.z * 40.0));
  float h = 0.015 + pow(aSeed.w, 5.0) * 1.7 * (0.4 + uWind.w) + hop * 0.10 * uWind.w;
  vec3 c = vec3(p.x, ground + h, p.y);
  float d = distance(c, cameraPosition), vis = clipLight(p, h);
  vec3 along = vec3(uWind.x, 0.0, uWind.y), side = normalize(cross(along, cameraPosition - c));
  float wide = max(0.0016, 0.75 * d / uPixels), len = 0.006 + 0.0065 * uWind.z * pace;
  vec3 w = c + along * position.x * len + side * position.y * wide;
  vQ = position.xy;
  float fade = smoothstep(0.9, 2.4, d) * (1.0 - smoothstep(uBox * 0.3, uBox * 0.5, d)) * min(1.0, 0.0022 / wide + 0.12);
  vCol = vec4(grainLight(vec3(0.66, 0.49, 0.35), vis), gust * fade * 0.75 * mix(0.25, 1.0, vis));
  gl_Position = vCol.a < 0.004 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(w, 1.0);
}`;
const DRIFT_FRAG = /* glsl */ `varying vec4 vCol; varying vec2 vQ;
void main() { gl_FragColor = vec4(vCol.rgb, vCol.a * (1.0 - vQ.x * vQ.x) * (1.0 - vQ.y * vQ.y)); }`;

export class SandParticles {
  constructor(clip, driftCount) {
    this.now = { value: 0 }; this.pixels = { value: 1000 };
    const u = () => ({ ...shared, ...clip.uniforms, uNow: this.now, uPixels: this.pixels });
    const opts = { transparent: true, depthWrite: false, blending: THREE.NormalBlending };
    const g = (this.burst = new THREE.BufferGeometry());
    this.pos = new THREE.BufferAttribute(new Float32Array(MAX * 3), 3);
    this.vel = new THREE.BufferAttribute(new Float32Array(MAX * 4), 4);
    this.life = new THREE.BufferAttribute(new Float32Array(MAX * 4).fill(-99), 4);
    g.setAttribute('position', this.pos); g.setAttribute('aVel', this.vel); g.setAttribute('aLife', this.life);
    this.points = new THREE.Points(g, new THREE.ShaderMaterial({ vertexShader: BURST_VERT, fragmentShader: BURST_FRAG, uniforms: u(), ...opts }));

    const d = (this.driftGeometry = new THREE.InstancedBufferGeometry());
    d.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    d.setIndex([0, 1, 2, 0, 2, 3]);
    const seed = new Float32Array(driftCount * 4); for (let i = 0; i < seed.length; i++) seed[i] = Math.random();
    d.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 4)); d.instanceCount = driftCount;
    this.drift = new THREE.Mesh(d, new THREE.ShaderMaterial({ vertexShader: DRIFT_VERT, fragmentShader: DRIFT_FRAG, side: THREE.DoubleSide, uniforms: { ...u(), uBox: { value: 30 } }, ...opts }));
    this.group = new THREE.Group(); this.group.add(this.points, this.drift);
    for (const o of this.group.children) { o.frustumCulled = false; o.renderOrder = 5; }
    this.head = 0;
  }
  #emit(x, y, z, vx, vy, vz, size, life, kind) {
    const i = this.head; this.head = (i + 1) % MAX;
    this.pos.setXYZ(i, x, y, z); this.vel.setXYZW(i, vx, vy, vz, size); this.life.setXYZW(i, this.now.value, life, kind, Math.random());
    this.lo = Math.min(this.lo ?? i, i); this.hi = Math.max(this.hi ?? i, i); this.changed = true;
  }
  /** Sand thrown by a foot. (dx, dz) is the direction it is pushed. */
  kick(x, y, z, dx, dz, power, dust = 1) {
    const n = Math.round(16 + 70 * power);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.283, r = Math.random(), s = 0.25 + power * 1.3 * r;
      this.#emit(x + Math.cos(a) * 0.05, y + 0.01, z + Math.sin(a) * 0.09, dx * s + Math.cos(a) * s * 0.45, (0.35 + Math.random() * 1.5) * (0.35 + power), dz * s + Math.sin(a) * s * 0.45, 0.0025 + Math.random() * 0.0035, 0.5 + Math.random() * 0.8, 0);
    }
    for (let i = 0; i < Math.round((2 + 5 * power) * dust); i++)
      this.#emit(x, y + 0.03, z, dx * 0.5 * Math.random() + (Math.random() - 0.5) * 0.5, 0.12 + Math.random() * 0.35 * power, dz * 0.5 * Math.random() + (Math.random() - 0.5) * 0.5, 0.10 + Math.random() * 0.16, 1.1 + Math.random() * 1.5, 1);
  }
  /** Grains jumping in a ring from a tap. */
  jump(x, y, z, power, loose) {
    const n = Math.round((50 + 230 * power) * loose);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.283, r = 0.04 + Math.sqrt(Math.random()) * 0.5 * power, up = (0.5 + Math.random() * 1.7) * (0.4 + power) * (1 - r * 0.8);
      this.#emit(x + Math.cos(a) * r, y + 0.005, z + Math.sin(a) * r, Math.cos(a) * (0.15 + Math.random() * 0.5), Math.max(0.2, up), Math.sin(a) * (0.15 + Math.random() * 0.5), 0.0025 + Math.random() * 0.003, 0.4 + Math.random() * 0.6, 0);
    }
    for (let i = 0; i < 6 * power * loose; i++) this.#emit(x, y + 0.02, z, (Math.random() - 0.5) * 0.9, 0.15 + Math.random() * 0.3, (Math.random() - 0.5) * 0.9, 0.12 + Math.random() * 0.12, 1 + Math.random(), 1);
  }
  update(dt, pixels) {
    this.now.value += dt; this.pixels.value = pixels;
    if (!this.changed) return;
    for (const a of [this.pos, this.vel, this.life]) { a.addUpdateRange(this.lo * a.itemSize, (this.hi - this.lo + 1) * a.itemSize); a.needsUpdate = true; } // send only what is new
    this.lo = this.hi = undefined; this.changed = false;
  }
}
