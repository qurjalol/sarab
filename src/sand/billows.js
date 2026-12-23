/** Big soft dust: clouds thrown up by the Tinnin, sand smoking off crests, scud inside a storm. */
import * as THREE from 'three';
import { CLIP_GLSL } from '../world/clipmap.js';
import { AIR_GLSL, shared } from '../render/worldMaterial.js';

const MAX = 640;
const VERT = /* glsl */ `
precision highp sampler2DArray;
attribute vec4 aFrom, aVel, aLife; // place + start size, velocity + growth, birth life alpha seed
uniform float uNow; varying vec2 vQ; varying vec4 vTint; varying vec4 vAt; varying float vSeed;
${CLIP_GLSL} ${AIR_GLSL}
void main() {
  float t = uNow - aLife.x, k = t / aLife.y; gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vQ = position.xy; vTint = vec4(0.0); vSeed = aLife.w; vAt = vec4(0.0);
  if (t < 0.0 || k >= 1.0) return;
  float drag = 1.1, e = (1.0 - exp(-drag * t)) / drag, size = aFrom.w + aVel.w * sqrt(k);
  vec3 p = aFrom.xyz + aVel.xyz * e; p.xz += uWind.xy * uWind.z * 0.8 * (t - e); p.y -= 0.35 * t * t * step(3.0, aFrom.w);
  float ground = clipHeight(p.xz); p.y = max(p.y, ground + size * 0.22);
  float a = aLife.z * smoothstep(0.0, 0.10, k) * (1.0 - k) * (1.0 - 0.4 * k);
  vec4 mv = viewMatrix * vec4(p, 1.0); a *= smoothstep(size * 0.35, size * 1.3 + 0.6, -mv.z);
  if (a < 0.004) return;
  float turn = vSeed * 6.283 + (vSeed - 0.5) * t * 0.35, c = cos(turn), s = sin(turn); vec2 q = mat2(c, s, -s, c) * position.xy;
  mv.xy += q * size; gl_Position = projectionMatrix * mv;
  vec3 right = vec3(viewMatrix[0].x, viewMatrix[1].x, viewMatrix[2].x), up = vec3(viewMatrix[0].y, viewMatrix[1].y, viewMatrix[2].y);
  vec3 w = p + (right * q.x + up * q.y) * size; vAt = vec4(w, size);
  float vis = clipLight(p.xz, max(0.0, p.y - ground)), side = dot(normalize(right * q.x + up * q.y + 1e-4), uKeyDir) * 0.5 + 0.5;
  float through = pow(max(0.0, dot(normalize(p - cameraPosition), uKeyDir)), 6.0);
  vec3 lit = vec3(0.60, 0.40, 0.235) * (uKeyColor * vis * (0.46 + 0.46 * side + 0.8 * through) + uAmbient) / 3.14159;
  vTint = vec4(throughAir(lit, p), a);
}`;
const FRAG = /* glsl */ `
precision highp sampler2DArray; varying vec2 vQ; varying vec4 vTint; varying vec4 vAt; varying float vSeed; uniform sampler2D uRandom;
${CLIP_GLSL}
float n(vec2 p) { vec2 i = floor(p), f = p - i; f = f * f * (3.0 - 2.0 * f); return textureLod(uRandom, (i + f + 0.5) / 256.0, 0.0).r; }
void main() {
  float d = length(vQ); if (d > 1.0 || vTint.a < 0.004) discard; vec2 p = vQ * 1.7 + vSeed * 190.0;
  float f = n(p) * 0.5 + n(p * 2.3 + 7.0) * 0.3 + n(p * 5.1 + 3.0) * 0.2;
  float a = smoothstep(0.0, 0.62, (1.0 - d) * 1.15 + (f - 0.5) * 1.25 - 0.10);
  a *= smoothstep(0.0, 0.16 * vAt.w + 0.05, vAt.y - clipHeight(vAt.xz)) * vTint.a;
  if (a < 0.003) discard; gl_FragColor = vec4(vTint.rgb * (0.78 + 0.44 * f), a);
}`;

export class Billows {
  constructor(clip) {
    const g = (this.geometry = new THREE.InstancedBufferGeometry()); this.now = { value: 0 }; this.head = 0; this.lo = MAX; this.hi = -1; this.until = 0;
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    this.sets = ['aFrom', 'aVel', 'aLife'].map((n) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4).fill(n === 'aLife' ? -99 : 0), 4).setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, a); return a; });
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: { ...shared, ...clip.uniforms, uNow: this.now }, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 6;
  }
  add(x, y, z, vx, vy, vz, size, grow, life, alpha) {
    const i = this.head; this.head = (i + 1) % MAX; const [f, v, l] = this.sets;
    f.setXYZW(i, x, y, z, size); v.setXYZW(i, vx, vy, vz, grow); l.setXYZW(i, this.now.value, life, alpha, Math.random());
    this.lo = Math.min(this.lo, i); this.hi = Math.max(this.hi, i); this.until = Math.max(this.until, this.now.value + life);
  }
  update(dt) {
    this.now.value += dt; this.mesh.visible = this.now.value < this.until;
    if (this.hi < 0) return;
    for (const a of this.sets) { a.addUpdateRange(this.lo * 4, (this.hi - this.lo + 1) * 4); a.needsUpdate = true; }
    this.lo = MAX; this.hi = -1;
  }
}
