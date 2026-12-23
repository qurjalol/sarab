/**
 * What a sandstorm is made of: grains. Three sizes of company around the
 * viewer, all moved by the same wind the rest of the world feels.
 *
 *   near    grains that streak past the eyes
 *   mid     grains, clumps and ribbons of sand out to forty metres
 *   veils   soft bodies of dust, from a few metres across to as big as a dune
 *
 * Nothing is simulated on the processor. A grain's place is worked out on the
 * card from the distance the air has travelled, so a change of wind bends every
 * path at once, and when there is no storm none of this is drawn at all.
 */
import * as THREE from 'three';
import { CLIP_GLSL } from '../world/clipmap.js';
import { AIR_GLSL, shared } from '../render/worldMaterial.js';

const BLOW = /* glsl */ `
uniform float uBox, uPixels, uShare; attribute vec4 aSeed, aMore;
/** Place of a grain around the eye, wrapped so the box is always full; and which way it is going. */
vec3 blown(float pace, float wild, out vec3 going) {
  vec2 w = uWind.xy; float v = max(uWind.z, 0.1); vec3 half_ = vec3(uBox, uBox * 0.5, uBox);
  vec3 p = aSeed.xyz * half_; p.xz += uWindShift * pace; p.y += uTime * (aMore.x - 0.62) * 1.4; // some climb, most settle
  // Eddies: every grain swings about its own line, faster in stronger air.
  float a = uTime * (1.3 + 2.6 * aMore.y) + aSeed.x * 60.0, b = uTime * (0.9 + 2.1 * aMore.z) + aSeed.z * 47.0;
  vec3 eddy = vec3(sin(a) + 0.5 * sin(b * 1.7), 0.8 * sin(b) + 0.4 * sin(a * 2.1), cos(a * 0.8) + 0.5 * cos(b)) * wild;
  p += eddy; vec3 c = cameraPosition; p = mod(p - c + 0.5 * half_, half_) - 0.5 * half_ + c;
  going = vec3(w.x, 0.0, w.y) * v * pace + vec3(cos(a) * (1.3 + 2.6 * aMore.y), 0.8 * cos(b) * (0.9 + 2.1 * aMore.z), -sin(a * 0.8) * (1.0 + 2.0 * aMore.y)) * wild * 1.6;
  return p; }
vec3 dusted(vec3 tone, float vis, vec3 ray) { float through = pow(max(0.0, dot(ray, uKeyDir)), 5.0); return tone * (uKeyColor * vis * (0.40 + 0.75 * through) + uAmbient * 0.85) / 3.14159; }`;

const GRAIN_VERT = /* glsl */ `
precision highp sampler2DArray; varying vec4 vCol; varying vec2 vQ;
${CLIP_GLSL} ${AIR_GLSL} ${BLOW}
uniform float uNear;
void main() {
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vCol = vec4(0.0); vQ = position.xy; float I = uStormTop.w;
  if (aMore.w > I * 1.08) return; // the company fills up as the storm does
  vec3 going, p = blown(0.62 + 0.62 * aMore.z, uNear > 0.5 ? 0.16 : 0.55, going); vec3 to = p - cameraPosition; float d = length(to);
  float edge = smoothstep(uBox * 0.5, uBox * 0.34, d); if (edge <= 0.0) return;
  float ground = clipHeight(p.xz), above = p.y - ground; if (above < 0.0) { p.y = ground + 0.03 + aMore.x * 0.25; above = p.y - ground; }
  float big = aSeed.w * aSeed.w * aSeed.w, size = uNear > 0.5 ? mix(0.0007, 0.0030, big) : mix(0.0020, 0.0095, big); // mostly fine, a few coarse
  float speed = length(going); vec3 along = going / max(speed, 0.01), side = normalize(cross(along, to / d) + 1e-5);
  float wide = max(size, 0.62 * d / uPixels), len = size * 1.5 + speed * (0.0016 + 0.0042 * aMore.y * aMore.y); // smeared over a fraction of a blink
  vec3 w = p + along * position.x * len + side * position.y * wide;
  float vis = 1.0 - 0.72 * I, thin = min(1.0, size / wide), low = mix(1.0, 0.45, smoothstep(0.0, 14.0, above));
  float tone = aMore.x > 0.88 ? 0.50 : 1.25 + 0.75 * aSeed.y; // pale grains catch what light there is, a few dark ones do not
  vCol = vec4(mix(dusted(vec3(0.62, 0.43, 0.27), vis, to / d), uStormColor, 0.75) * tone, edge * low * smoothstep(0.22, 0.8, d) * (0.22 + 0.78 * thin) * (uNear > 0.5 ? 0.60 : 0.85) * smoothstep(I * 1.08, I * 0.8, aMore.w));
  vCol.rgb = mix(uStormColor, vCol.rgb, exp(-d * uStormTop.x * 1.4)); gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`;
const GRAIN_FRAG = /* glsl */ `varying vec4 vCol; varying vec2 vQ;
void main() { vec2 e = max(vec2(0.0), 1.0 - vQ * vQ); float a = e.x * e.y; /* multisampling reads a little outside the edge */ gl_FragColor = vec4(vCol.rgb, vCol.a * a); }`;

const VEIL_VERT = /* glsl */ `
precision highp sampler2DArray; varying vec4 vCol, vAt; varying vec2 vQ; varying float vSeed;
${CLIP_GLSL} ${AIR_GLSL} ${BLOW}
void main() {
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vCol = vAt = vec4(0.0); vQ = position.xy; vSeed = aMore.x; float I = uStormTop.w, F = uStorm.w;
  // Far bodies come first, while the wind is only rising; close ones arrive with the dust itself.
  float far = step(uBox * 0.17, uBox * 0.5 * length(fract(aSeed.xz) - 0.5)); 
  vec3 going, p = blown(0.42 + 0.34 * aMore.z, 1.2, going); p.y = 0.0; vec2 to2 = p.xz - cameraPosition.xz; float d2 = length(to2);
  float here = max(I, F * 0.75 * smoothstep(uBox * 0.14, uBox * 0.30, d2)); if (aMore.w > here * 1.1) return;
  float size = mix(2.2, uBox * 0.115, aSeed.w * aSeed.w) * (0.45 + 0.55 * smoothstep(4.0, uBox * 0.3, d2)) * (0.6 + 0.5 * here);
  float ground = clipHeight(p.xz); p.y = ground + size * (0.10 + 0.55 * aMore.y); vec3 to = p - cameraPosition; float d = length(to);
  float a = smoothstep(uBox * 0.5, uBox * 0.36, d2) * smoothstep(size * 0.25, size * 1.15 + 0.8, d) * smoothstep(here * 1.1, here * 0.7, aMore.w) * (0.26 + 0.30 * aMore.z) * exp(-d * uStormTop.x);
  if (a < 0.004) return;
  float turn = vSeed * 6.283 + (vSeed - 0.5) * uTime * 0.25, c = cos(turn), s = sin(turn); vec2 q = mat2(c, s, -s, c) * position.xy;
  vec3 right = vec3(viewMatrix[0].x, viewMatrix[1].x, viewMatrix[2].x), up = vec3(viewMatrix[0].y, viewMatrix[1].y, viewMatrix[2].y);
  vec3 off = (right * q.x + up * q.y) * size, run = vec3(uWind.x, 0.0, uWind.y); off += run * dot(off, run) * (0.35 + 0.5 * I); // drawn out along the wind
  vec3 w = p + off; vAt = vec4(w, size); float vis = mix(clipLight(p.xz, max(0.0, p.y - ground)), 0.35, I), side = dot(normalize(off + 1e-4), uKeyDir) * 0.5 + 0.5;
  vCol = vec4(throughAir(dusted(vec3(0.62, 0.405, 0.235), vis * (0.6 + 0.7 * side), to / d), p), a); gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`;
const VEIL_FRAG = /* glsl */ `
precision highp sampler2DArray; varying vec4 vCol, vAt; varying vec2 vQ; varying float vSeed; uniform sampler2D uRandom; uniform float uTime;
${CLIP_GLSL}
float n(vec2 p) { vec2 i = floor(p), f = p - i; f = f * f * (3.0 - 2.0 * f); return textureLod(uRandom, (i + f + 0.5) / 256.0, 0.0).r; }
void main() { float d = length(vQ); if (d > 1.0 || vCol.a < 0.004) discard; vec2 p = vQ * 1.5 + vSeed * 190.0 + uTime * 0.05;
  float f = n(p) * 0.55 + n(p * 2.7 + 7.0) * 0.30 + n(p * 6.3 + 3.0) * 0.15, a = smoothstep(0.0, 0.75, (1.0 - d) * 1.1 + (f - 0.5) * 1.1 - 0.06);
  a *= smoothstep(0.0, 0.22 * vAt.w + 0.05, vAt.y - clipHeight(vAt.xz)) * vCol.a; if (a < 0.003) discard;
  gl_FragColor = vec4(vCol.rgb * (0.84 + 0.32 * f), a); }`;

export const STORM_PARTS = { near: 15000, mid: 42000, veils: 560 };

export class StormSand {
  constructor(clip) {
    this.group = new THREE.Group(); this.pixels = { value: 1000 }; this.parts = {};
    const quad = () => { const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]); return g; };
    const add = (name, box, vertexShader, fragmentShader, near, order) => {
      const n = STORM_PARTS[name], g = quad(); for (const k of ['aSeed', 'aMore']) { const a = new Float32Array(n * 4); for (let i = 0; i < a.length; i++) a[i] = Math.random(); g.setAttribute(k, new THREE.InstancedBufferAttribute(a, 4)); }
      const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms: { ...shared, ...clip.uniforms, uBox: { value: box }, uNear: { value: near }, uPixels: this.pixels }, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
      m.frustumCulled = false; m.renderOrder = order; g.instanceCount = 0; this.group.add(m); this.parts[name] = g;
    };
    add('veils', 460, VEIL_VERT, VEIL_FRAG, 0, 6); add('mid', 40, GRAIN_VERT, GRAIN_FRAG, 0, 7); add('near', 7, GRAIN_VERT, GRAIN_FRAG, 1, 8); this.share = 1; this.group.visible = false;
  }
  /** Seeds are random and sorted by nothing, so any leading part of them is a fair sample. */
  update(wind, pixels) {
    const I = wind.inside, F = wind.force; this.pixels.value = pixels; this.group.visible = I > 0.002 || F > 0.02; if (!this.group.visible) return;
    this.parts.near.instanceCount = Math.ceil(STORM_PARTS.near * this.share * (I > 0.01 ? 1 : 0)); this.parts.mid.instanceCount = Math.ceil(STORM_PARTS.mid * this.share * (I > 0.01 ? 1 : 0)); this.parts.veils.instanceCount = Math.ceil(STORM_PARTS.veils * Math.sqrt(this.share));
  }
}
