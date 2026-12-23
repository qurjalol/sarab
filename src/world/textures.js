/** Surface textures, computed on the GPU once at start-up. Both tile every 8 m. */
import * as THREE from 'three';
import { Pass, target } from '../render/pass.js';
import { rng } from '../core/noise.js';
import { NOISE_GLSL } from './field.glsl.js';
import { WIND_ANGLE } from './field.js';

const RIPPLE_WAVES = 44, TILE = 8;

const RIPPLE = /* glsl */ `
${NOISE_GLSL}
uniform vec4 uW[${RIPPLE_WAVES}]; uniform float uSize;
void main() {
  vec2 p = vUv * ${TILE}.0, A = vec2(0.0), dR = vec2(0.0), dI = vec2(0.0);
  for (int i = 0; i < ${RIPPLE_WAVES}; i++) { vec4 w = uW[i]; float t = dot(w.xy, p) + w.z; vec2 cs = vec2(cos(t), sin(t)) * w.w;
    A += cs; dR -= w.xy * cs.y; dI += w.xy * cs.x; }
  float a2 = dot(A, A) + 1e-3; vec2 g = (A.x * dI - A.y * dR) / a2; float gl = max(length(g), 1e-3);
  float u = atan(A.y, A.x) / 6.2831853 + 0.5;
  // Same cross-section idea as the dunes at a thousandth of the scale.
  float k = 0.7, h, s;
  if (u < k) { float w = u / k; h = w * w * (3.0 - 2.0 * w); s = 6.0 * w * (1.0 - w) / k; }
  else { float w = (u - k) / (1.0 - k); h = 1.0 - w * w * (3.0 - 2.0 * w); s = -6.0 * w * (1.0 - w) / (1.0 - k); }
  float amp = 0.085 * smoothstep(0.02, 0.5, a2 / ${(RIPPLE_WAVES * 0.5).toFixed(1)});
  vec2 slope = s * amp * g / gl;
  o = vec4(slope / 1.2 * 0.5 + 0.5, h * smoothstep(0.02, 0.4, a2 / ${(RIPPLE_WAVES * 0.5).toFixed(1)}), hash2(ivec2(gl_FragCoord.xy), 7));
}`;

const STONE = /* glsl */ `
${NOISE_GLSL}
float pn(vec2 p, int per, int seed) { vec2 i = floor(p), f = p - i; vec2 u = f * f * (3.0 - 2.0 * f); ivec2 k = ivec2(i), k1 = (k + 1) % per; k %= per;
  return mix(mix(hash2(k, seed), hash2(ivec2(k1.x, k.y), seed), u.x), mix(hash2(ivec2(k.x, k1.y), seed), hash2(k1, seed), u.x), u.y); }
float H(vec2 uv) { uv = fract(uv); float h = 0.0, a = 0.5; int per = 6;
  for (int i = 0; i < 8; i++) { float n = pn(uv * float(per), per, 31 + i); h += a * (i < 4 ? 1.0 - abs(2.0 * n - 1.0) : n); a *= 0.52; per *= 2; }
  // Hairline fractures along cell borders.
  float d1 = 9.0, d2 = 9.0; vec2 q = uv * 14.0; ivec2 c = ivec2(floor(q));
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { ivec2 n = c + ivec2(x, y), w = (n + 14) % 14; vec2 o = vec2(n) + vec2(hash2(w, 51), hash2(w, 52)) - q; float d = length(o); if (d < d1) { d2 = d1; d1 = d; } else d2 = min(d2, d); }
  // Only some borders open, and they wander, so faces do not read as paving.
  float open = smoothstep(0.48, 0.72, pn(uv * 5.0, 5, 61)) * (0.4 + 0.6 * pn(uv * 40.0, 40, 62));
  return h - 0.15 * open * (1.0 - smoothstep(0.0, 0.045, d2 - d1 + (pn(uv * 60.0, 60, 63) - 0.5) * 0.05)); }
void main() { float e = 1.0 / 1024.0, h = H(vUv);
  vec2 s = vec2(H(vUv + vec2(e, 0.0)) - H(vUv - vec2(e, 0.0)), H(vUv + vec2(0.0, e)) - H(vUv - vec2(0.0, e))) / (2.0 * e * ${TILE}.0) * 0.5;
  o = vec4(clamp(s / 3.0, -1.0, 1.0) * 0.5 + 0.5, h, 1.0); }`;

function bake(renderer, size, fragment, uniforms) {
  const t = target(size, size, {
    type: THREE.UnsignedByteType, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping,
    minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true, anisotropy: renderer.capabilities.getMaxAnisotropy(),
  });
  const pass = new Pass(fragment, uniforms);
  pass.render(renderer, t);
  pass.dispose();
  return t.texture;
}

export function bakeTextures(renderer) {
  const r = rng(5), waves = [], base = (Math.PI * 2) / TILE, target72 = 66;
  for (let i = 0; i < RIPPLE_WAVES; i++) {
    const a = WIND_ANGLE + (r() + r() - 1) * 0.36, k = target72 * (1 + (r() + r() - 1) * 0.22);
    waves.push(new THREE.Vector4(Math.round(Math.cos(a) * k) * base, Math.round(Math.sin(a) * k) * base, r() * 6.2831853, 1));
  }
  return {
    ripple: bake(renderer, 2048, RIPPLE, { uW: { value: waves }, uSize: { value: 2048 } }),
    stone: bake(renderer, 2048, STONE, {}),
  };
}
