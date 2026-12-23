/** The visible sky: scattered light, the sun's disc, two moons, the galaxy and stars. */
import * as THREE from 'three';
import { Pass, target } from '../render/pass.js';
import { NOISE_GLSL } from '../world/field.glsl.js';
import { SKY_UV_GLSL } from './atmosphere.js';
import { STORM_GLSL, shared } from '../render/worldMaterial.js';
import { rng } from '../core/noise.js';

const GALAXY = /* glsl */ `
${NOISE_GLSL}
float n3(vec3 p, int s) { float f = floor(p.z), t = p.z - f; t = t * t * (3.0 - 2.0 * t); int k = int(f); return mix(vnoise(p.xy, s + k * 57), vnoise(p.xy, s + (k + 1) * 57), t); }
float fbm(vec3 p, int s) { float a = 0.5, h = 0.0; for (int i = 0; i < 7; i++) { h += a * n3(p, s + i * 991); p = p.yzx * 2.03 + 11.7; a *= 0.53; } return h; }
void main() {
  float az = (vUv.x - 0.5) * 6.2831853, el = (vUv.y - 0.5) * 3.14159265; vec3 d = vec3(cos(az) * cos(el), sin(el), sin(az) * cos(el));
  vec3 pole = normalize(vec3(0.55, 0.62, -0.42)), core = normalize(cross(pole, vec3(0.3, 0.2, 1.0)));
  float lat = dot(d, pole) + (fbm(d * 2.4 + 5.0, 11) - 0.5) * 0.18, mid = 0.5 + 0.5 * dot(d, core);
  float w = mix(0.10, 0.27, mid * mid), band = exp(-lat * lat / (w * w));
  float cloud = fbm(d * 5.0 + 20.0, 21), fine = fbm(d * 17.0 + 40.0, 31);
  float glow = band * (0.35 + 1.5 * mid * mid * mid) * (0.25 + 1.1 * cloud) * (0.12 + 2.6 * pow(fine, 1.8));
  float lane = smoothstep(0.44, 0.66, fbm(d * vec3(4.2) + 70.0, 41) + 0.10 * exp(-lat * lat / 0.004)) * exp(-lat * lat / (w * w * 0.55));
  glow *= 1.0 - 0.88 * lane;
  vec3 c = glow * mix(vec3(0.55, 0.72, 1.0), vec3(1.0, 0.80, 0.62), smoothstep(0.35, 0.95, mid));
  // Two faint clouds of gas well off the band.
  float neb = pow(max(0.0, dot(d, normalize(vec3(-0.5, 0.55, 0.62)))), 26.0) * fbm(d * 8.0 + 3.0, 51);
  c += neb * vec3(0.95, 0.35, 0.42) * 0.8;
  neb = pow(max(0.0, dot(d, normalize(vec3(0.75, 0.4, 0.35)))), 60.0) * fbm(d * 13.0 + 9.0, 61);
  c += neb * vec3(0.25, 0.75, 0.72) * 0.9;
  float dust = hash2(ivec2(gl_FragCoord.xy), 77); c += step(0.965, dust) * (0.03 + glow) * 1.5 * fract(dust * 977.0);
  o = vec4(c, 1.0);
}`;

const VERT = /* glsl */ `varying vec3 vDir;
void main() { vDir = transpose(mat3(viewMatrix)) * vec3(position.x / projectionMatrix[0][0], position.y / projectionMatrix[1][1], -1.0); gl_Position = vec4(position.xy, 1.0, 1.0); }`;

const FRAG = /* glsl */ `
varying vec3 vDir; uniform sampler2D uSky, uGalaxy; uniform vec3 uSun, uSunColor, uPole; uniform mat3 uStars;
uniform vec3 uMoonDir[2]; uniform vec3 uMoonAir[2]; uniform float uMoonSize[2];
${NOISE_GLSL} ${SKY_UV_GLSL} ${STORM_GLSL}
uniform float uNight; float gPx;
float crater(vec2 p, float scale, int seed) {
  float keep = 1.0 - smoothstep(0.12, 0.45, gPx * scale); if (keep <= 0.0) return 0.0;
  vec2 q = p * scale; ivec2 c = ivec2(floor(q)); float h = 0.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) { ivec2 k = c + ivec2(i, j); float r = 0.12 + 0.36 * hash2(k, seed + 2);
    float d = length(vec2(k) + vec2(hash2(k, seed), hash2(k, seed + 1)) - q) / r; h += (exp(-pow((d - 1.0) * 4.0, 2.0)) * 0.6 - (1.0 - smoothstep(0.6, 1.0, d)) * 0.45) * r; }
  return h * keep; }
float relief(vec2 p, int which) {
  float h = crater(p, 3.0, 400) + 0.45 * crater(p, 7.0, 410) + 0.22 * crater(p, 17.0, 420) + 0.3 * vnoise(p * 6.0, 430);
  if (which == 0) { float d = length(p - vec2(0.28, 0.12)); h += 0.55 * exp(-pow((d - 0.42) * 16.0, 2.0)) - 0.25 * exp(-pow((d - 0.36) * 14.0, 2.0)); } // the great ring
  return h; }
/** rgb = light, a = coverage */
vec4 moon(vec3 d, int i) {
  vec3 c = uMoonDir[i]; float s = uMoonSize[i]; float along = dot(d, c); if (along < 0.98) return vec4(0.0);
  vec3 r = normalize(cross(uPole, c)), u = cross(c, r); vec2 q = vec2(dot(d, r), dot(d, u)) / s; float r2 = dot(q, q);
  if (r2 > 1.02) return vec4(0.0);
  float z = sqrt(max(0.0, 1.0 - r2)); vec2 m = q / (0.62 + 0.38 * z);
  gPx = fwidth(q.x) + fwidth(q.y); float e = max(0.006, gPx * 0.5), h = relief(m, i); vec2 g = vec2(relief(m + vec2(e, 0.0), i) - h, relief(m + vec2(0.0, e), i) - h) / e;
  vec3 n = r * q.x + u * q.y - c * z; n = normalize(n - (r * g.x + u * g.y) * 0.16);
  float lit = max(0.0, dot(n, uSun)); lit = pow(lit, 0.65) * smoothstep(-0.02, 0.08, dot(r * q.x + u * q.y - c * z, uSun) + 0.04);
  float tone = vnoise(m * 2.3 + 7.0, 440) * 0.6 + vnoise(m * 6.0, 441) * 0.4; vec3 col;
  if (i == 0) { float dd = length(m - vec2(0.28, 0.12)); col = mix(vec3(0.42, 0.45, 0.50), vec3(0.88, 0.89, 0.86), smoothstep(0.25, 0.7, tone)); col *= mix(0.62, 1.0, smoothstep(0.30, 0.42, dd)); }
  else col = mix(vec3(0.48, 0.24, 0.15), vec3(0.86, 0.58, 0.40), smoothstep(0.3, 0.7, tone));
  float cover = 1.0 - smoothstep(0.97, 1.01, sqrt(r2));
  return vec4((col * lit * mix(0.26, 0.055, uNight) + col * 0.0009) * uMoonAir[i], cover);
}
void main() {
  vec3 d = normalize(vDir); vec3 sky = textureLod(uSky, skyUv(d), 0.0).rgb; float up = max(d.y, 0.0);
  float clear = exp(-0.16 / (up + 0.035));
  vec3 s = uStars * d; vec2 guv = vec2(atan(s.z, s.x) / 6.2831853 + 0.5, asin(clamp(s.y, -1.0, 1.0)) / 3.14159265 + 0.5);
  vec3 back = pow(textureLod(uGalaxy, guv, 0.0).rgb, vec3(1.35)) * 0.0095 * clear;
  float ca = dot(d, uSun); float a = acos(clamp(ca, -1.0, 1.0)) / 0.0068;
  if (a < 1.15) back += uSunColor * 26.0 * (1.0 - smoothstep(0.93, 1.08, a)) * (0.45 + 0.55 * sqrt(max(0.0, 1.0 - a * a))) * smoothstep(-0.012, 0.0, d.y);
  for (int i = 1; i >= 0; i--) { vec4 m = moon(d, i); back = mix(back, m.rgb, m.a); }
  if (d.y < -0.002) back *= 0.0;
  vec3 c = sky + back; if (uStormTop.x > 0.0) c = stormOver(c, cameraPosition, normalize(vec3(d.x, max(d.y, 0.0), d.z)), 60000.0);
  gl_FragColor = vec4(c, 1.0);
}`;

const STAR_VERT = /* glsl */ `
attribute vec4 aStar; uniform mat3 uStars; uniform vec3 uMoonDir[2]; uniform float uMoonSize[2], uTime, uScale; uniform vec4 uStormTop; varying vec3 vC;
void main() {
  vec3 d = position * uStars; // transpose = inverse rotation
  float up = d.y; float clear = exp(-0.16 / (max(up, 0.0) + 0.035));
  float tw = 1.0 + (0.12 + 0.55 * (1.0 - smoothstep(0.0, 0.5, up))) * sin(uTime * (5.0 + 6.0 * fract(aStar.w * 91.0)) + aStar.w * 400.0) * 0.6;
  bool hide = up < 0.0; for (int i = 0; i < 2; i++) if (dot(d, uMoonDir[i]) > cos(uMoonSize[i])) hide = true;
  float size = (1.35 + 1.15 * aStar.w * aStar.w) * uScale; gl_PointSize = size * 1.6;
  vC = aStar.rgb * clear * tw * (1.0 - smoothstep(0.0, 0.5, uStormTop.w));
  vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * d, 1.0); gl_Position = hide ? vec4(2.0, 2.0, 2.0, 1.0) : vec4(p.xy, p.w * 0.999999, p.w);
}`;
const STAR_FRAG = 'varying vec3 vC; void main() { vec2 q = gl_PointCoord * 2.0 - 1.0; gl_FragColor = vec4(vC * (exp(-dot(q, q) * 7.0) - 0.0009), 1.0); }';

function starField(count) {
  const r = rng(77), pos = new Float32Array(count * 3), star = new Float32Array(count * 4);
  const pole = new THREE.Vector3(0.55, 0.62, -0.42).normalize(), v = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    do { v.set(r() * 2 - 1, r() * 2 - 1, r() * 2 - 1); } while (v.lengthSq() > 1 || v.lengthSq() < 0.01);
    v.normalize();
    if (r() < 0.45) v.addScaledVector(pole, -v.dot(pole) * (0.6 + 0.35 * r())).normalize(); // crowd the galactic plane
    v.toArray(pos, i * 3);
    const m = Math.pow(r(), 9), b = 0.007 + 0.13 * m, t = r();
    const c = t < 0.2 ? [0.72, 0.84, 1.15] : t < 0.7 ? [0.95, 0.97, 1.03] : t < 0.9 ? [1.1, 0.92, 0.7] : [1.2, 0.72, 0.48];
    star.set([c[0] * b, c[1] * b, c[2] * b, Math.sqrt(m) * 0.9 + r() * 0.1], i * 4);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aStar', new THREE.BufferAttribute(star, 4));
  return g;
}

export class Dome {
  constructor(renderer, skyTexture, clock) {
    this.galaxy = target(2048, 1024, { wrapS: THREE.RepeatWrapping }); this.bake(renderer);
    this.uniforms = {
      uSky: { value: skyTexture }, uGalaxy: { value: this.galaxy.texture }, uSun: { value: clock.sun }, uSunColor: { value: new THREE.Vector3() },
      uPole: { value: clock.pole }, uStars: { value: clock.stars }, uMoonDir: { value: [clock.ivo, clock.sarn] },
      uMoonAir: { value: [new THREE.Vector3(), new THREE.Vector3()] }, uMoonSize: { value: [clock.radius.ivo, clock.radius.sarn] },
      uStorm: shared.uStorm, uStormTop: shared.uStormTop, uStormColor: shared.uStormColor, uWindShift: shared.uWindShift, uRandom: shared.uRandom,
      uTime: { value: 0 }, uNight: { value: 0 }, uScale: { value: 1 },
    };
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    const dome = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: this.uniforms, depthWrite: false }));
    dome.renderOrder = 100;
    const stars = new THREE.Points(starField(7000), new THREE.ShaderMaterial({ vertexShader: STAR_VERT, fragmentShader: STAR_FRAG, uniforms: this.uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    stars.renderOrder = 1;
    this.stars = stars;
    this.group = new THREE.Group(); this.group.add(dome, stars);
    for (const o of this.group.children) o.frustumCulled = false;
  }
  bake(renderer) { const p = new Pass(GALAXY); p.render(renderer, this.galaxy); p.dispose(); }
  update(time, night, pixelRatio) {
    this.uniforms.uTime.value = time; this.uniforms.uNight.value = night; this.uniforms.uScale.value = pixelRatio; this.stars.visible = night > 0.01;
  }
}
