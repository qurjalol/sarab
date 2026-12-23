/**
 * Marks pressed into the sand. Every footprint, slide and tap is kept as a
 * small record and drawn into three nested height maps around the viewer
 * (1 cm detail nearby, a readable trail out to 200 m). Because the maps are
 * redrawn from the records, marks soften with age, fill in faster when the
 * wind is up, and are gone for good once it has taken them.
 */
import * as THREE from 'three';
import { arrayTarget } from '../render/pass.js';

const CASCADES = [12.5, 50, 200]; // half extents in metres
const MAX_MARKS = 4096, GONE = 0.02;
/**
 * How fast sand fills a print, per second, at a wind speed in m/s. In still
 * air grains only slump and creep: a print is soft in a minute, gone in four.
 * A breeze halves that, a stiff wind needs half a minute, a storm seconds.
 */
export const erosionRate = (wind) => 1 / 70 + Math.pow(Math.max(0, wind) / 9, 2) / 22;
export const MARK = { BOOT: 0, SLIDE: 1, TAP: 2, SCUFF: 3, WAKE: 4 };

export const DEFORM_GLSL = /* glsl */ `
uniform sampler2DArray uMarks; uniform vec4 uMarkView[3]; // centre.xz, half extent, texel
int markLevel(vec2 p) {
  for (int k = 0; k < 3; k++) { vec2 d = abs(p - uMarkView[k].xy); if (max(d.x, d.y) < uMarkView[k].z * 0.94) return k; }
  return -1;
}
vec4 markRaw(vec2 p, int k) { return textureLod(uMarks, vec3((p - uMarkView[k].xy) / (2.0 * uMarkView[k].z) + 0.5, float(k)), 0.0); }
float deformHeight(vec2 p) { int k = markLevel(p); if (k < 0) return 0.0; vec4 m = markRaw(p, k); return m.r + m.a; }
/** depression, rim, ripple loss, compaction */
vec4 deformSample(vec2 p) { int k = markLevel(p); if (k < 0) return vec4(0.0); vec4 m = markRaw(p, k); return vec4(m.r, m.a, -m.g, -m.b); }
vec2 deformSlope(vec2 p, float eye) {
  int k = markLevel(p); if (k < 0) return vec2(0.0);
  float e = uMarkView[k].w; vec4 a = markRaw(p + vec2(e, 0.0), k), b = markRaw(p - vec2(e, 0.0), k), c = markRaw(p + vec2(0.0, e), k), d = markRaw(p - vec2(0.0, e), k);
  return vec2(a.r + a.a - b.r - b.a, c.r + c.a - d.r - d.a) / (2.0 * e);
}`;

const VERT = /* glsl */ `
in vec3 position; in vec4 iPlace; in vec4 iShape; in float iRate;
uniform vec4 uView; uniform float uNow, uErosion; uniform vec2 uBlow;
flat out vec2 vLee;
out vec2 vP; flat out vec4 vInfo; flat out float vSeed;
void main() {
  float keep = exp(-(uErosion - iShape.w) * iRate);
  float type = iPlace.w, size = iShape.x;
  vec2 ext = type < 0.5 ? vec2(0.42) : type < 1.5 ? vec2(0.75, 2.4) * size : type > 3.5 ? vec2(17.0, 9.0) * size : vec2(1.7) * size;
  vP = position.xy * ext; if (type > 0.5 && type < 1.5) vP.y += ext.y * 0.85;
  float c = cos(iPlace.z), s = sin(iPlace.z);
  vec2 fwd = vec2(s, c), right = vec2(-c, s);
  vec2 w = iPlace.xy + right * vP.x + fwd * vP.y;
  vInfo = vec4(type, size, iShape.y, keep); vSeed = uNow - iShape.z;
  vLee = vec2(dot(uBlow, right), dot(uBlow, fwd)) / (type < 0.5 ? 0.13 : 0.5 * max(ext.x, 0.1));
  gl_Position = vec4((w - uView.xy) / uView.z, 0.0, keep < ${GONE} ? 2.0 : 1.0);
}`;

const FRAG = /* glsl */ `
precision highp float; in vec2 vP; flat in vec4 vInfo; flat in float vSeed; flat in vec2 vLee; uniform vec4 uView; out vec4 o;
float ell(vec2 p, vec2 c, vec2 r) { vec2 q = (p - c) / r; return (length(q) - 1.0) * min(r.x, r.y); }
float n1(vec2 p) { return fract(sin(dot(floor(p), vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  float type = vInfo.x, size = vInfo.y, power = vInfo.z, keep = vInfo.w, texel = uView.w;
  keep = clamp(keep + keep * (1.0 - keep) * 1.1 * clamp(dot(vP, vLee), -1.0, 1.0), 0.0, 1.0); // the upwind edge fills first, the lee side last
  keep *= smoothstep(0.02, 0.16, vInfo.w); // the last trace leaves without a step
  float worn = 1.0 - keep, h = 0.0, rim = 0.0, flat_ = 0.0, pack = 0.0;
  if (type < 0.5) {
    float side = size; vec2 p = vP; p.x *= side;             // mirrored for the left foot
    float heel = ell(p, vec2(0.004, -0.095), vec2(0.040, 0.050)), ball = ell(p, vec2(-0.006, 0.055), vec2(0.053, 0.098));
    float d = min(heel, ball); d = min(d, ell(p, vec2(0.006, -0.03), vec2(0.034, 0.08)));
    float soft = max(0.010 + worn * 0.045, texel * 0.8), fit = min(1.0, 0.075 / max(texel, 0.075));
    float in_ = 1.0 - smoothstep(-soft, soft * 0.8, d);
    float roll = 1.0 + 0.35 * smoothstep(-0.02, -0.12, p.y) + 0.25 * smoothstep(0.06, 0.13, p.y);
    float bars = 0.004 * smoothstep(0.2, 0.8, 0.5 + 0.5 * sin(p.y * 190.0 + abs(p.x) * 60.0)) * keep * step(texel, 0.03);
    h = -(0.045 * power * roll - bars) * in_ * keep * fit;
    float away = max(d, 0.0);
    rim = 0.019 * power * exp(-pow((away - 0.022) / (0.022 + texel * 0.6 + worn * 0.03), 2.0)) * (1.0 - in_) * keep * fit * (0.8 + 0.5 * smoothstep(0.0, -0.15, p.y));
    flat_ = (1.0 - smoothstep(0.01, 0.075 + texel, d)) * keep; pack = in_ * keep * fit;
  } else if (type < 1.5) {
    // Sand sheds downhill from the foot in a widening tongue.
    float grow = 1.0 - exp(-vSeed * 1.8), len = 3.6 * size * grow + 0.05, t = vP.y / len;
    float width = (0.10 + 0.24 * smoothstep(0.0, 0.7, t)) * size * (0.85 + 0.3 * sin(vP.y * 7.0 + size * 40.0) * 0.4);
    float edge = abs(vP.x) - width, body = (1.0 - smoothstep(-0.05 - texel, 0.02 + texel, edge)) * smoothstep(-0.03, 0.05, t) * (1.0 - smoothstep(0.86, 1.0, t));
    float worry = (1.0 - smoothstep(-0.2 * size - 0.04, -0.02, edge)) * smoothstep(0.0, 0.15, t) * (1.0 - smoothstep(0.55, 1.0, t)); // ripples blur out before they vanish
    h = -0.022 * power * body * (1.0 - smoothstep(0.35, 0.8, t)) * keep;
    rim = 0.028 * power * body * smoothstep(0.55, 0.92, t) * keep;
    rim = max(rim, 0.010 * power * keep * exp(-pow(edge / (0.04 + texel), 2.0)) * smoothstep(0.02, 0.2, t) * (1.0 - smoothstep(0.7, 1.0, t)));
    flat_ = worry * keep;
  } else if (type > 3.5) { // the furrow a very large back leaves
    float across = abs(vP.x) / 13.0, ends = 1.0 - smoothstep(0.55, 1.0, abs(vP.y) / 9.0), body = (1.0 - smoothstep(0.75, 1.15, across + 0.08 * sin(vP.y * 1.3 + power * 9.0))) * ends;
    h = -0.13 * body * (0.6 + 0.4 * cos(vP.x * 2.6)) * keep; rim = 0.15 * exp(-pow((across - 0.95) / 0.16, 2.0)) * ends * keep; flat_ = body * keep; pack = 0.7 * body * keep;
  } else {
    float r = length(vP) / size, wob = 1.0 + 0.10 * sin(atan(vP.y, vP.x) * 5.0 + power * 30.0);
    float pit = 1.0 - smoothstep(0.0, 0.22 * wob, r); bool tap = type < 2.5;
    h = -0.05 * power * pit * keep * size;
    rim = 0.018 * power * size * exp(-pow((r - 0.27 * wob) / 0.08, 2.0)) * keep;
    flat_ = (1.0 - smoothstep(0.25, 0.62, r)) * keep;
    if (tap && vSeed < 1.4) { // the surface shivers outward, then lies still
      float front = vSeed * 1.45, w = sin((r - front) * 42.0) * exp(-pow((r - front) / 0.16, 2.0)) * exp(-vSeed * 3.2) * 0.011 * power;
      h += min(w, 0.0); rim += max(w, 0.0);
    }
    // Faint rings remain where grains settled.
    float rings = (0.5 + 0.5 * cos(r * 34.0)) * smoothstep(0.3, 0.42, r) * (1.0 - smoothstep(0.55, 1.0, r)) * smoothstep(0.1, 0.9, vSeed);
    if (tap) { rim += 0.0045 * power * rings * keep; flat_ = max(flat_, (1.0 - smoothstep(0.6, 1.0, r)) * keep * 0.8); }
  }
  o = vec4(h, -flat_, -pack, rim);
}`;

export class SandMarks {
  constructor(renderer, size) {
    this.renderer = renderer;
    this.view = CASCADES.map((h) => new THREE.Vector4(1e9, 1e9, h, (h * 2) / size));
    this.target = arrayTarget(size, CASCADES.length);
    this.uniforms = { uMarks: { value: this.target.texture }, uMarkView: { value: this.view } };
    this.place = new THREE.InstancedBufferAttribute(new Float32Array(MAX_MARKS * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.shape = new THREE.InstancedBufferAttribute(new Float32Array(MAX_MARKS * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.rate = new THREE.InstancedBufferAttribute(new Float32Array(MAX_MARKS), 1).setUsage(THREE.DynamicDrawUsage);
    const g = (this.geometry = new THREE.InstancedBufferGeometry());
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('iPlace', this.place); g.setAttribute('iShape', this.shape); g.setAttribute('iRate', this.rate);
    g.instanceCount = 0;
    this.passUniforms = { uView: { value: new THREE.Vector4() }, uNow: { value: 0 }, uErosion: { value: 0 }, uBlow: { value: new THREE.Vector2() } };
    this.material = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: 'precision highp float;' + VERT, fragmentShader: FRAG, uniforms: this.passUniforms,
      depthTest: false, depthWrite: false, transparent: true, side: THREE.DoubleSide,
      // Deepest press wins, highest rim wins: overlapping marks do not dig a hole.
      blending: THREE.CustomBlending, blendEquation: THREE.MinEquation, blendEquationAlpha: THREE.MaxEquation,
      blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    });
    this.mesh = new THREE.Mesh(g, this.material); this.mesh.frustumCulled = false;
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.clear = new THREE.Color(0, 0, 0);
    this.total = this.count = this.drawn = this.shown = 0; this.was = new THREE.Color(); this.now = 0; this.erosion = 0; this.liveUntil = 0; this.lastDraw = -9; this.dirty = true;
  }

  /** size: +1/-1 picks the foot for BOOT, otherwise a scale. rate: how exposed the spot is. */
  add(type, x, z, yaw, size, power, rate = 1) {
    if (this.count >= MAX_MARKS) this.#drop(0); // the oldest-placed slot gives way
    const i = this.count++; this.total++;
    this.place.setXYZW(i, x, z, yaw, type);
    this.shape.setXYZW(i, size, power, this.now, this.erosion);
    this.rate.setX(i, rate);
    for (const a of [this.place, this.shape, this.rate]) { a.addUpdateRange(i * a.itemSize, a.itemSize); a.needsUpdate = true; }
    this.geometry.instanceCount = this.count;
    this.dirty = true;
    if (type === MARK.SLIDE) this.liveUntil = Math.max(this.liveUntil, this.now + 2.2);
    if (type === MARK.TAP) this.liveUntil = Math.max(this.liveUntil, this.now + 1.4);
  }

  /** Forget a mark: the last one takes its place, so nothing worn away is kept or drawn. */
  #drop(i) {
    const j = --this.count; if (i !== j) for (const a of [this.place, this.shape, this.rate]) { a.array.copyWithin(i * a.itemSize, j * a.itemSize, (j + 1) * a.itemSize); a.addUpdateRange(i * a.itemSize, a.itemSize); a.needsUpdate = true; }
  }
  #sweep() {
    const s = this.shape.array, r = this.rate.array; for (let i = this.count - 1; i >= 0; i--) if (Math.exp(-(this.erosion - s[i * 4 + 3]) * r[i]) < GONE) this.#drop(i);
    this.geometry.instanceCount = this.count;
  }

  update(dt, focus, wind) {
    this.now += dt;
    this.erosion += dt * erosionRate(wind.speed); this.passUniforms.uBlow.value.set(wind.x, wind.z);
    if ((this.sweepIn = (this.sweepIn ?? 1) - dt) < 0) { this.sweepIn = 1; this.#sweep(); }
    let moved = false;
    this.view.forEach((v, k) => {
      const step = v.z * 0.12, limit = step * 0.75;
      if (Math.abs(v.x - focus.x) > limit || Math.abs(v.y - focus.z) > limit) {
        v.x = Math.round(focus.x / v.w) * v.w; v.y = Math.round(focus.z / v.w) * v.w; moved = true;
      }
    });
    const live = this.now < this.liveUntil;
    if (!(moved || this.dirty || live || (this.count || this.drawn) && this.erosion - this.shown > 0.012)) return; // redrawn as often as the wearing shows
    const r = this.renderer, auto = r.autoClear, old = r.getClearColor(this.was), oldA = r.getClearAlpha(); this.shown = this.erosion; this.drawn = this.count;
    r.autoClear = true; r.setClearColor(this.clear, 0);
    this.passUniforms.uNow.value = this.now; this.passUniforms.uErosion.value = this.erosion;
    const layers = moved || this.dirty || !live ? CASCADES.length : 1;
    for (let k = 0; k < layers; k++) {
      this.passUniforms.uView.value.copy(this.view[k]);
      r.setRenderTarget(this.target, k); r.clear();
      r.render(this.mesh, this.camera);
    }
    r.autoClear = auto; r.setClearColor(old, oldA);
    this.dirty = false; this.lastDraw = this.now;
  }
  resize(size) {
    if (size === this.target.width) return;
    this.target.dispose(); this.target = arrayTarget(size, CASCADES.length); this.uniforms.uMarks.value = this.target.texture;
    this.view.forEach((v, k) => { v.w = (CASCADES[k] * 2) / size; }); this.dirty = true;
  }
  dispose() { this.target.dispose(); this.geometry.dispose(); this.material.dispose(); }
}
