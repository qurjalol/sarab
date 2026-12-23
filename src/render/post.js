/** HDR scene target, bloom, and the final grade. */
import * as THREE from 'three';
import { Pass, target } from './pass.js';

const LEVELS = 5; // from a quarter of the picture down
const BROKEN = /* glsl */ `// Tested on the bits: some drivers compile isnan() away.
bool broken(vec3 c) { return any(equal(floatBitsToUint(c) & 0x7f800000u, uvec3(0x7f800000u))); }
`;
const DOWN = /* glsl */ `${BROKEN}uniform sampler2D uSrc; uniform vec2 uPx; uniform float uFirst;
vec3 S(vec2 d) { vec3 c = textureLod(uSrc, vUv + d * uPx, 0.0).rgb; if (broken(c)) c = vec3(0.0); c = clamp(c, 0.0, 900.0); // one bad pixel must not spread
  return uFirst > 0.5 ? c / (1.0 + max(c.r, max(c.g, c.b)) * 0.02) : c; }
void main() { if (uFirst > 0.5) { o = vec4((S(vec2(-1, -1)) + S(vec2(1, -1)) + S(vec2(-1, 1)) + S(vec2(1, 1))) * 0.25, 1.0); return; } // four soft fetches cover all sixteen pixels
  vec3 c = S(vec2(0.0)) * 0.125 + (S(vec2(-2, -2)) + S(vec2(2, -2)) + S(vec2(-2, 2)) + S(vec2(2, 2))) * 0.03125
  + (S(vec2(0, -2)) + S(vec2(0, 2)) + S(vec2(-2, 0)) + S(vec2(2, 0))) * 0.0625 + (S(vec2(-1, -1)) + S(vec2(1, -1)) + S(vec2(-1, 1)) + S(vec2(1, 1))) * 0.125; o = vec4(c, 1.0); }`;
const UP = /* glsl */ `uniform sampler2D uSrc, uSame; uniform vec2 uPx; uniform float uMix;
vec3 S(float x, float y) { return textureLod(uSrc, vUv + vec2(x, y) * uPx, 0.0).rgb; }
void main() { vec3 c = S(0.0, 0.0) * 4.0 + (S(-1.0, 0.0) + S(1.0, 0.0) + S(0.0, -1.0) + S(0.0, 1.0)) * 2.0 + S(-1.0, -1.0) + S(1.0, -1.0) + S(-1.0, 1.0) + S(1.0, 1.0);
  o = vec4(mix(textureLod(uSame, vUv, 0.0).rgb, c / 16.0, uMix), 1.0); }`;
const GRADE = /* glsl */ `${BROKEN}uniform sampler2D uScene, uBloom; uniform float uSmooth; uniform float uExposure, uTime, uNight, uHeat, uHorizon, uAspect, uVeil;
float h12(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec3 film(vec3 c) { // AgX curve (after Troy Sobotka; polynomial fit by Benjamin Wrensch)
  c = mat3(0.842479062253094, 0.0423282422610123, 0.0423756549057051, 0.0784335999999992, 0.878468636469772, 0.0784336, 0.0792237451477643, 0.0791661274605434, 0.879142973793104) * c;
  c = clamp((log2(max(c, 1e-10)) + 12.47393) / 16.5, 0.0, 1.0); vec3 x2 = c * c, x4 = x2 * x2;
  c = 15.5 * x4 * x2 - 40.14 * x4 * c + 31.96 * x4 - 6.868 * x2 * c + 0.4298 * x2 + 0.1191 * c - 0.00232;
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722)); c = pow(max(c, 0.0), vec3(1.3)); c = l + (c - l) * 1.0; l = dot(c, vec3(0.2126, 0.7152, 0.0722)); c = l + (c - l) * 1.24;
  c = mat3(1.19687900512017, -0.0528968517574562, -0.0529716355144438, -0.0980208811401368, 1.15190312990417, -0.0980434501171241, -0.0990297440797205, -0.0989611768448433, 1.15107367264116) * c;
  return clamp(c, 0.0, 1.0); }
void main() {
  vec2 uv = vUv; float band = exp(-abs(uv.y - uHorizon) * 26.0) * uHeat;
  uv += vec2(sin(uv.y * 420.0 + uTime * 5.0) + sin(uv.y * 197.0 - uTime * 3.1 + uv.x * 40.0), sin(uv.x * 150.0 + uTime * 6.0) * 0.6) * 0.00042 * band;
  vec3 c = textureLod(uScene, uv, 0.0).rgb; if (broken(c)) c = textureLod(uBloom, uv, 0.0).rgb;
  { // sharpen where there is detail, never past the neighbours
    vec2 e = 1.0 / vec2(textureSize(uScene, 0)); vec3 n = textureLod(uScene, uv + vec2(0.0, e.y), 0.0).rgb, s = textureLod(uScene, uv - vec2(0.0, e.y), 0.0).rgb, w = textureLod(uScene, uv - vec2(e.x, 0.0), 0.0).rgb, t = textureLod(uScene, uv + vec2(e.x, 0.0), 0.0).rgb;
    if (uSmooth > 0.0) { // edges: blend along them, judged on tone-compressed brightness
      vec3 W = vec3(0.3, 0.6, 0.1) * uExposure; float lc = dot(c, W), ln = dot(n, W), ls = dot(s, W), lw = dot(w, W), lt = dot(t, W); lc /= 1.0 + lc; ln /= 1.0 + ln; ls /= 1.0 + ls; lw /= 1.0 + lw; lt /= 1.0 + lt;
      float mn = min(lc, min(min(ln, ls), min(lw, lt))), mx = max(lc, max(max(ln, ls), max(lw, lt))), span = mx - mn;
      if (span > max(0.035, mx * 0.11)) {
        vec2 g = vec2(lt - lw, ln - ls); vec2 dir = normalize(vec2(-g.y, g.x) + 1e-5);
        vec3 a = textureLod(uScene, uv + dir * e * 0.55, 0.0).rgb + textureLod(uScene, uv - dir * e * 0.55, 0.0).rgb, b = textureLod(uScene, uv + dir * e * 1.7, 0.0).rgb + textureLod(uScene, uv - dir * e * 1.7, 0.0).rgb;
        vec3 m = a * 0.3 + b * 0.2; if (!broken(m)) c = mix(c, m, 0.85); } }
    vec3 lo = min(c, min(min(n, s), min(w, t))), hi = max(c, max(max(n, s), max(w, t)));
    vec3 k = c + (c * 4.0 - n - s - w - t) * 0.22 * (1.0 - uNight * 0.6); if (!broken(k)) c = clamp(k, lo, hi); }
  c = mix(c, textureLod(uBloom, uv, 0.0).rgb, 0.055 + 0.03 * uNight);
  c *= uExposure;
  float l = dot(c, vec3(0.2, 0.7, 0.1)); c = mix(c, l * vec3(0.72, 0.92, 1.28), uNight * 0.68 * (1.0 - smoothstep(0.02, 0.6, l)));
  vec2 q = (vUv - 0.5) * vec2(min(uAspect, 1.9) / 1.6, 1.0); c *= 1.0 - 0.3 * smoothstep(0.25, 1.05, length(q) * 1.25);
  // Split tone: cool shade against warm sun.
  float tone = dot(c, vec3(0.25, 0.65, 0.10)); vec3 cool = vec3(1.01, 0.935, 1.05), warm = vec3(1.055, 1.0, 0.915);
  c *= mix(mix(cool, vec3(1.0), smoothstep(0.02, 0.22, tone)), warm, smoothstep(0.18, 0.9, tone)) * mix(1.0, 0.86 + 0.28 * smoothstep(0.03, 0.6, tone), 1.0 - uNight);
  c = film(c); c = max(vec3(0.0), mix(vec3(dot(c, vec3(0.3, 0.59, 0.11))), c, 1.13)) * uVeil; // AgX output is already display-encoded
  float g = h12(gl_FragCoord.xy + fract(uTime * 7.13) * 431.0) - 0.5;
  c += g * (0.018 + 0.016 * uNight) * (1.0 - 0.6 * dot(c, vec3(0.333))) * step(0.001, uVeil) + (h12(gl_FragCoord.yx + 17.0) - 0.5) / 255.0;
  o = vec4(c, 1.0); }`;

export class Post {
  constructor(renderer, samples) {
    this.renderer = renderer; this.samples = samples;
    this.downPass = new Pass(DOWN, { uSrc: { value: null }, uPx: { value: new THREE.Vector2() }, uFirst: { value: 0 } });
    this.upPass = new Pass(UP, { uSrc: { value: null }, uSame: { value: null }, uPx: { value: new THREE.Vector2() }, uMix: { value: 0.6 } });
    this.grade = new Pass(GRADE, { uSmooth: { value: 0 }, uScene: { value: null }, uBloom: { value: null }, uExposure: { value: 1 }, uTime: { value: 0 }, uNight: { value: 0 }, uHeat: { value: 0 }, uHorizon: { value: 0.5 }, uAspect: { value: 1 }, uVeil: { value: 1 } });
    this.down = []; this.up = [];
  }
  resize(w, h) {
    this.grade.uniforms.uSmooth.value = this.samples ? 0 : 1;
    this.release();
    this.scene = target(w, h, { depthBuffer: true, samples: this.samples });
    this.scene.depthTexture = null;
    for (let i = 0; i < LEVELS; i++) {
      const W = Math.max(2, w >> (i + 2)), H = Math.max(2, h >> (i + 2));
      this.down.push(target(W, H)); if (i < LEVELS - 1) this.up.push(target(W, H));
    }
    this.grade.uniforms.uAspect.value = w / h;
  }
  finish(time, exposure, night, heat, horizon, veil) {
    const r = this.renderer; let src = this.scene;
    this.down.forEach((t, i) => { const u = this.downPass.uniforms; u.uSrc.value = src.texture; u.uPx.value.set(1 / src.width, 1 / src.height); u.uFirst.value = i === 0 ? 1 : 0; this.downPass.render(r, t); src = t; });
    for (let i = LEVELS - 2; i >= 0; i--) { const u = this.upPass.uniforms; u.uSrc.value = src.texture; u.uSame.value = this.down[i].texture; u.uPx.value.set(1 / src.width, 1 / src.height); this.upPass.render(r, this.up[i]); src = this.up[i]; }
    const g = this.grade.uniforms; g.uScene.value = this.scene.texture; g.uBloom.value = src.texture; g.uExposure.value = exposure; g.uTime.value = time % 1000; g.uNight.value = night; g.uHeat.value = heat; g.uHorizon.value = horizon; g.uVeil.value = veil;
    this.grade.render(r, null);
  }
  release() { this.scene?.dispose(); for (const t of [...this.down, ...this.up]) t.dispose(); this.down = []; this.up = []; }
}
