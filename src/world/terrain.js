import * as THREE from 'three';
import { groundHeight } from './field.js';
import { NOISE_GLSL } from './field.glsl.js';
import { CLIP_GLSL } from './clipmap.js';
import { worldify, shared, STONE_GLSL } from '../render/worldMaterial.js';
import { DEFORM_GLSL } from '../sand/deform.js';
import { SWELL_GLSL, swell } from '../creature/tinnin.js';

const LEVELS = 12; // node sizes 2 m .. 4096 m
const BASE = 2, RATIO = 4; // level range = size * RATIO
const MAX_NODES = 700;
const nearer = (a, b) => a.d - b.d;

const VERT_PARS = /* glsl */ `
precision highp sampler2DArray;
attribute vec4 iNode; // corner relative to the anchor, size, range
uniform vec2 uAnchor; uniform float uGrid;
varying vec2 vRel;
${CLIP_GLSL}
${DEFORM_GLSL}
${SWELL_GLSL}`;

const VERT = /* glsl */ `
vec2 g = position.xz; float cell = iNode.z / uGrid;
if (iNode.w < 0.0) { g = floor(g * 0.5); cell *= 2.0; } // lone quadrant at its parent's density
vec2 rel = iNode.xy + g * cell;
float range = abs(iNode.w);
float morph = clamp((length(rel + uAnchor - uFocus) / range - 0.68) / 0.24, 0.0, 1.0);
rel -= fract(g * 0.5) * 2.0 * cell * morph; // odd vertices slide onto the coarser grid
vRel = rel;
vec2 wp = rel + uAnchor;
vec3 transformed = vec3(wp.x, clipHeight(wp), wp.y);
float nearFoot = 1.0 - smoothstep(5.0, 12.0, length(wp - uFocus));
if (nearFoot > 0.0) transformed.y += deformHeight(wp) * nearFoot;
transformed.y += swellHeight(wp);
vWorld = transformed;
float away = length(wp - uFocus);
transformed.y -= away * away * 4.2e-7; // the planet curves away`;

const FRAG_PARS = /* glsl */ `
varying vec2 vRel; vec3 gNormal; float gRough;
uniform sampler2D uRipple;
${NOISE_GLSL}
${DEFORM_GLSL}
${STONE_GLSL}
${SWELL_GLSL}
uniform vec2 uRippleShift;
`;

const SURFACE = /* glsl */ `
vec2 P = vWorld.xz; vec3 toEye = cameraPosition - vWorld; float eye = length(toEye); toEye /= eye;
vec4 surf = clipSurface(P);
vec3 N = vec3(surf.x, 0.0, surf.y); N.y = sqrt(max(0.05, 1.0 - dot(N, N))); N = normalize(N);
vec3 broad = N;
// Where stone shows is judged by true height over the sand, so the contact line stays clean on cliffs.
float rock = surf.w > 0.08 ? smoothstep(0.17, 0.36, vWorld.y - swellHeight(P) - clipHeight(P) + surf.w) : 0.0; gOpen = surf.z * surf.z * 0.5 + surf.z * 0.5;
float keyLit = clipLight(P, 0.0) * swellLight(vWorld, uKeyDir);

// --- Sand -----------------------------------------------------------------
float slip = smoothstep(0.095, 0.145, 1.0 - N.y);
vec4 tint = clipTint(P); float patchA = tint.g, patchB = tint.b;
vec2 creep = vRel - uRippleShift; // ripples walk downwind
vec4 rip = texture2D(uRipple, creep / 8.0);
vec4 wide = texture2D(uRipple, creep / 32.0 + 0.31);
float ripAmt = (0.35 + 0.85 * smoothstep(0.2, 0.75, patchA)) * (0.7 + 0.5 * patchB) * (1.0 - slip * 0.93);
float wideAmt = smoothstep(0.5, 0.85, 1.0 - patchA) * (1.0 - slip) * 0.8;
vec4 mark = deformSample(P); // height, rim, ripple loss, compaction
ripAmt *= (1.0 - mark.z) * (1.0 - 0.88 * smoothstep(14.0, 52.0, eye));
vec2 tilt = N.xz / N.y;
tilt -= (rip.xy - 0.5) * 2.4 * ripAmt + (wide.xy - 0.5) * 2.4 * wideAmt * (1.0 - mark.z);
tilt -= deformSlope(P, eye);
tilt -= swellSlope(P);
float grain = texture2D(uRipple, vRel * 0.61).a;
float grainFade = 1.0 - smoothstep(1.5, 9.0, eye);
vec2 speck = vec2(grain - 0.5, texture2D(uRipple, vRel * 0.61 + 0.37).a - 0.5);
tilt += speck * 0.42 * grainFade;
// Past the ripples, low undulations keep the middle distance from going flat.
float mid = smoothstep(25.0, 90.0, eye) * (1.0 - smoothstep(500.0, 1500.0, eye)) * (1.0 - slip * 0.8);
if (mid > 0.0) { vec2 w = vec2(dot(P, vec2(0.91, 0.41)), dot(P, vec2(-0.41, 0.91))) / vec2(3.4, 15.0); w.x += tnoise(P / 31.0, 211) * 3.0; float n0 = tnoise(w, 212); tilt += vec2(0.91, 0.41) * (tnoise(w + vec2(0.22, 0.0), 212) - n0) * 0.26 * mid; }
N = normalize(vec3(tilt.x, 1.0, tilt.y));

// Mineral provinces: the same wind, different parent rock. Crests are winnowed pale and gold,
// hollows keep coarse iron-stained grains.
vec3 gold = vec3(0.640, 0.405, 0.208), beige = vec3(0.640, 0.470, 0.322), amber = vec3(0.605, 0.325, 0.142);
vec3 copper = vec3(0.505, 0.238, 0.122), burnt = vec3(0.385, 0.180, 0.098), dark = vec3(0.170, 0.108, 0.092);
float hollow = 1.0 - surf.z;
float hue = clamp(tint.r + (patchA - 0.5) * 0.14, 0.0, 1.0);
vec3 sand = mix(beige, gold, smoothstep(0.05, 0.36, hue));
sand = mix(sand, amber, smoothstep(0.34, 0.62, hue) * 0.88);
sand = mix(sand, copper, smoothstep(0.60, 0.92, hue) * 0.85);
sand = mix(sand, burnt, clamp(hollow * 3.4 * (0.4 + hue), 0.0, 0.55) * (1.0 - slip));
sand = mix(sand, mix(gold, amber, 0.30) * 0.92, slip * 0.62 + smoothstep(0.93, 1.0, surf.z) * 0.10);
// Heavy dark grains settle in ripple troughs and trail downwind in long streaks.
vec2 lee = vec2(dot(P, vec2(0.913, 0.408)), dot(P, vec2(-0.408, 0.913)));
float streak = smoothstep(0.60, 0.92, tint.a * 0.7 + patchB * 0.3) * (1.0 - slip);
float heavy = (1.0 - rip.z) * ripAmt * 0.40 + streak * 0.24;
sand = mix(sand, mix(dark, burnt, 0.45), clamp(heavy, 0.0, 0.6));
sand *= mix(1.0, 0.70 + 0.60 * grain, grainFade * 0.75);
sand *= mix(vec3(1.0), vec3(1.10, 0.98, 0.86) * (0.86 + 0.28 * texture2D(uRipple, vRel * 0.61 + 0.71).a), grainFade * 0.5); // single grains differ in colour
if (slip > 0.0) { float run = tnoise(vec2(lee.y / 1.1, lee.x / 17.0), 213) * 0.55 + tnoise(vec2(lee.y / 5.0, lee.x / 44.0), 214) * 0.45; sand *= mix(1.0, 0.78 + 0.36 * run, slip * smoothstep(900.0, 200.0, eye)); } // old slides
sand *= 1.0 - mark.w * 0.2;
gOpen *= 1.0 - clamp(-mark.x * 9.0, 0.0, 0.55);

// Loose sand streaming low over the surface.
vec2 along = uWind.xy, across = vec2(-along.y, along.x);
vec2 sp = vec2(dot(P, along), dot(P, across)); float shift = dot(uWindShift, along);
float stream = 0.0, reach = min(1.25, uWind.w + 0.7 * uStorm.w) * (1.0 - smoothstep(30.0, 140.0, eye)) * (1.0 - slip);
if (reach > 0.02) {
  sp.y += (tnoise(vec2(sp.x - shift * 0.6, sp.y) / 11.0, 206) - 0.5) * 9.0 + (tnoise(vec2(sp.x - shift * 0.75, sp.y * 1.7) / 3.1, 209) - 0.5) * 1.6;
  stream = tnoise(vec2((sp.x - shift * 1.0) / 7.0, sp.y / 0.55), 207) * tnoise(vec2((sp.x - shift * 0.8) / 26.0, sp.y / 3.2), 208);
  stream = smoothstep(0.32, 0.72, stream) * reach;
}
sand = mix(sand, mix(gold, beige, 0.5) * 1.12, stream * 0.5);
N = normalize(mix(N, broad, stream * 0.6));
gRough = 0.94;

// --- Stone ----------------------------------------------------------------
if (rock > 0.004) {
  vec3 sn = broad; vec4 st = stoneSurface(vWorld, sn, 1.0 - smoothstep(150.0, 900.0, eye));
  float edge = smoothstep(0.35, 0.65, rock + (grain - 0.5) * 0.3);
  float cover = edge * (1.0 - st.w * 0.82);
  sand = mix(sand, st.rgb, cover); N = normalize(mix(N, sn, cover)); gRough = mix(gRough, 0.82, cover);
  rock = cover;
}
diffuseColor.rgb = sand; gNormal = N;

#ifndef LIGHT
// Quartz glints: random facets that flash when they bisect eye and light.
float gl = max(0.0, 1.0 - eye / 26.0) * (1.0 - rock);
if (gl > 0.0 && keyLit > 0.01) {
  float lod = exp2(floor(log2(max(eye, 1.2) * 0.55)));
  ivec2 cell = ivec2(floor(P * 210.0 / lod));
  vec3 facet = normalize(vec3(hash2(cell, 301) - 0.5, 0.42, hash2(cell, 302) - 0.5));
  float f = dot(facet, normalize(toEye + uKeyDir));
  float on = smoothstep(0.9945, 0.9998, f) * step(0.8, hash2(cell, 303));
  gAdd += uKeyColor * keyLit * on * gl * gl * 0.3 * smoothstep(0.02, 0.3, dot(N, uKeyDir)) * step(0.0, uKeyDir.y);
}
#endif
// Back-scatter from loose grains at grazing angles.
float graze = pow(1.0 - clamp(dot(N, toEye), 0.0, 1.0), 4.0);
gAdd += sand * uKeyColor * keyLit * graze * 0.045 * (1.0 - rock) * smoothstep(-0.02, 0.2, uKeyDir.y);
`;

export class Terrain {
  constructor(clip, deform, grid) {
    this.uniforms = { uGrid: { value: grid }, uAnchor: shared.uAnchor };
    this.nodes = new THREE.InstancedBufferAttribute(new Float32Array(MAX_NODES * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.geometry = this.#patch(grid);
    this.material = worldify(new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 }), clip, {
      uniforms: { ...this.uniforms, ...deform.uniforms, ...swell },
      vertexPars: VERT_PARS, vertex: VERT, vertexNormal: 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);', vertexWorld: '',
      fragmentPars: FRAG_PARS, surface: SURFACE, keyLight: 'keyLit',
    }, 'terrain');
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.frustum = new THREE.Frustum();
    this.box = new THREE.Box3();
    this.heights = new Map();
    this.pv = new THREE.Matrix4();
    this.count = 0; this.list = Array.from({ length: MAX_NODES }, () => ({ x: 0, z: 0, size: 0, range: 0, d: 0 }));
  }

  #patch(grid) {
    const g = new THREE.InstancedBufferGeometry(), pos = new Float32Array((grid + 1) ** 2 * 3), idx = [];
    for (let j = 0, o = 0; j <= grid; j++) for (let i = 0; i <= grid; i++) { pos[o++] = i; pos[o++] = 0; pos[o++] = j; }
    for (let j = 0; j < grid; j++) for (let i = 0; i < grid; i++) {
      const a = j * (grid + 1) + i, b = a + 1, c = a + grid + 1, d = c + 1;
      if ((i + j) & 1) idx.push(a, c, b, b, c, d); else idx.push(a, c, d, a, d, b);
    }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(idx); g.setAttribute('iNode', this.nodes);
    return g;
  }
  setGrid(grid) {
    if (this.uniforms.uGrid.value === grid) return;
    this.uniforms.uGrid.value = grid; this.geometry.dispose(); this.mesh.geometry = this.geometry = this.#patch(grid);
  }

  /** The light version leaves out glints and softens shadows with fewer taps. */
  setLight(on) {
    if (!!this.material.defines.LIGHT === on) return;
    if (on) this.material.defines.LIGHT = 1; else delete this.material.defines.LIGHT;
    this.material.needsUpdate = true;
  }

  #nodeHeight(x, z, size) {
    if (size > 64) return 45;
    const key = ((x / 2 + 1e6) * 4e6 + z / 2 + 1e6) * 8 + Math.log2(size);
    let h = this.heights.get(key);
    if (h === undefined) {
      if (this.heights.size > 20000) this.heights.clear();
      h = groundHeight(x + size / 2, z + size / 2);
      this.heights.set(key, h);
    }
    return h;
  }
  #visible(x, z, size) {
    const h = this.#nodeHeight(x, z, size), slack = size > 64 ? 230 : size * 1.4 + 3;
    this.box.min.set(x, h - slack, z); this.box.max.set(x + size, h + slack, z + size);
    return this.frustum.intersectsBox(this.box);
  }
  #touches(x, z, size, range) {
    const dx = Math.max(x - this.cx, 0, this.cx - x - size), dz = Math.max(z - this.cz, 0, this.cz - z - size);
    return dx * dx + dz * dz < range * range;
  }
  #add(x, z, size, range) {
    if (this.count >= MAX_NODES) return;
    const n = this.list[this.count++], h = size / 2; n.x = x - this.ax; n.z = z - this.az; n.size = size; n.range = range; n.d = (x + h - this.cx) ** 2 + (z + h - this.cz) ** 2 - h * h;
  }
  #select(x, z, level) {
    const size = BASE * 2 ** level, range = size * RATIO;
    if (!this.#touches(x, z, size, range)) return false;
    if (!this.#visible(x, z, size)) return true;
    if (level === 0 || !this.#touches(x, z, size, range / 2)) { this.#add(x, z, size, range); return true; }
    const h = size / 2;
    // A quadrant outside the finer range is drawn with this level's vertices.
    for (let i = 0; i < 4; i++) {
      const qx = x + (i & 1) * h, qz = z + (i >> 1) * h;
      if (!this.#select(qx, qz, level - 1)) this.#addQuadrant(qx, qz, h, range);
    }
    return true;
  }
  #addQuadrant(x, z, size, range) {
    if (this.#visible(x, z, size)) this.#add(x, z, size, -range);
  }

  update(camera) {
    this.cx = camera.position.x; this.cz = camera.position.z;
    this.ax = Math.round(this.cx / 64) * 64; this.az = Math.round(this.cz / 64) * 64;
    shared.uAnchor.value.set(this.ax, this.az);
    this.pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.pv);
    this.count = 0;
    const top = BASE * 2 ** (LEVELS - 1), r = top * RATIO;
    for (let z = Math.floor((this.cz - r) / top) * top; z < this.cz + r; z += top)
      for (let x = Math.floor((this.cx - r) / top) * top; x < this.cx + r; x += top) this.#select(x, z, LEVELS - 1);
    // Nearest first, so hills hide what is behind them before it is shaded.
    const l = this.list, a = this.nodes.array; for (let i = this.count; i < MAX_NODES; i++) l[i].d = Infinity; l.sort(nearer);
    for (let i = 0, o = 0; i < this.count; i++) { const n = l[i]; a[o++] = n.x; a[o++] = n.z; a[o++] = n.size; a[o++] = n.range; }
    this.geometry.instanceCount = this.count; this.nodes.addUpdateRange(0, this.count * 4); this.nodes.needsUpdate = true;
  }
  dispose() { this.geometry.dispose(); this.material.dispose(); }
}
