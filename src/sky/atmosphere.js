/**
 * Scattering model for the air of Sarab: a thin Rayleigh sky that leans
 * teal, a low layer of iron-poor dust that whitens and warms the horizon, and
 * a high absorbing layer that turns twilight violet. The GLSL version fills
 * the sky texture; the JS version feeds light colours and ambient light.
 */
import * as THREE from 'three';
import { Pass, target } from '../render/pass.js';

export const AIR = {
  radius: 5400, top: 62,
  rayleigh: [6.4e-3, 15.6e-3, 27.0e-3], rayleighH: 8.6,
  dust: [15.0e-3, 13.6e-3, 11.2e-3], dustExt: [16.2e-3, 15.6e-3, 15.0e-3], dustH: 1.5,
  absorb: [0.75e-3, 1.75e-3, 0.18e-3], absorbY: 24, absorbW: 13,
};
export const SUN_POWER = 20;

const v3 = (a) => `vec3(${a.map((v) => v.toFixed(7)).join(',')})`;

export const SKY_UV_GLSL = /* glsl */ `
vec2 skyUv(vec3 d) {
  float e = asin(clamp(d.y, -1.0, 1.0));
  return vec2(atan(d.z, d.x) / 6.2831853 + 0.5, 0.5 + 0.5 * sign(e) * sqrt(abs(e) / 1.5707963));
}`;

const LUT = /* glsl */ `
uniform vec3 uDirs[3]; uniform vec3 uPower[3]; uniform float uDust; uniform vec3 uGlow;
const float R = ${AIR.radius.toFixed(1)}, TOP = ${AIR.top.toFixed(1)};
vec3 dens(float h) { h = max(h, -3.0); return vec3(exp(-h / ${AIR.rayleighH.toFixed(3)}), exp(-h / ${AIR.dustH.toFixed(3)}) * uDust, max(0.0, 1.0 - abs(h - ${AIR.absorbY.toFixed(1)}) / ${AIR.absorbW.toFixed(1)})); }
vec3 ext(vec3 d) { return ${v3(AIR.rayleigh)} * d.x + ${v3(AIR.dustExt)} * d.y + ${v3(AIR.absorb)} * d.z; }
float toTop(vec3 p, vec3 d) { float b = dot(p, d), c = dot(p, p) - (R + TOP) * (R + TOP); return -b + sqrt(max(0.0, b * b - c)); }
vec3 depthTo(vec3 p, vec3 d) {
  float len = toTop(p, d); vec3 s = vec3(0.0); float prev = 0.0;
  for (int i = 1; i <= 7; i++) { float t = float(i) / 7.0; t = t * t * len; float m = 0.5 * (t + prev); s += dens(length(p + d * m) - R) * (t - prev); prev = t; }
  return ext(s);
}
float hg(float c, float g) { float g2 = g * g; return (1.0 - g2) / (12.566371 * pow(max(1e-4, 1.0 + g2 - 2.0 * g * c), 1.5)); }
void main() {
  float az = (vUv.x - 0.5) * 6.2831853, v = vUv.y * 2.0 - 1.0, el = sign(v) * v * v * 1.5707963;
  vec3 d = vec3(cos(az) * cos(el), sin(el), sin(az) * cos(el));
  if (d.y < 0.0) { d.y = 0.0; d = normalize(d); }
  vec3 p0 = vec3(0.0, R + 0.03, 0.0); float len = toTop(p0, d);
  vec3 L = vec3(0.0), od = vec3(0.0); float prev = 0.0;
  for (int i = 1; i <= 20; i++) {
    float t = float(i) / 20.0; t = t * t * len; float dt = t - prev, m = 0.5 * (t + prev); prev = t;
    vec3 p = p0 + d * m; vec3 dn = dens(length(p) - R);
    vec3 e = ext(dn) * dt; vec3 T = exp(-(od + e * 0.5)); od += e;
    vec3 sR = ${v3(AIR.rayleigh)} * dn.x, sM = ${v3(AIR.dust)} * dn.y;
    for (int j = 0; j < 3; j++) {
      vec3 dl = depthTo(p, uDirs[j]); float c = dot(d, uDirs[j]);
      float pr = 0.0596831 * (1.0 + c * c);
      float pm = 0.72 * hg(c, 0.78) + 0.2 * hg(c, 0.3) + 0.08 * hg(c, 0.965);
      vec3 S = (sR * pr + sM * pm) * exp(-dl);
      // Softer second and third orders stand in for multiple scattering.
      S += (sR + sM) * 0.0795775 * (0.42 * exp(-dl * 0.5) + 0.15 * exp(-dl * 0.2) * smoothstep(-0.32, 0.12, uDirs[j].y));
      L += T * S * uPower[j] * dt;
    }
    L += T * uGlow * dn.z * dt;
  }
  o = vec4(L, 1.0);
}`;

export class SkyTexture {
  constructor() {
    this.target = target(256, 144, { wrapS: THREE.RepeatWrapping });
    this.dirs = [new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 1, 0)];
    this.power = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    this.pass = new Pass(LUT, {
      uDirs: { value: this.dirs }, uPower: { value: this.power }, uDust: { value: 1 },
      uGlow: { value: new THREE.Vector3(0.9e-5, 2.0e-5, 2.6e-5) },
    });
  }
  render(renderer, dust) { this.pass.uniforms.uDust.value = dust; this.pass.render(renderer, this.target); }
}

// ---- JS twin -------------------------------------------------------------

const R = AIR.radius;
const d3 = [0, 0, 0];
function dens(h, dust) {
  h = Math.max(h, -3);
  d3[0] = Math.exp(-h / AIR.rayleighH); d3[1] = Math.exp(-h / AIR.dustH) * dust;
  d3[2] = Math.max(0, 1 - Math.abs(h - AIR.absorbY) / AIR.absorbW);
  return d3;
}
const toTop = (px, py, pz, d) => {
  const b = px * d.x + py * d.y + pz * d.z, c = px * px + py * py + pz * pz - (R + AIR.top) ** 2;
  return -b + Math.sqrt(Math.max(0, b * b - c));
};
function columnTo(px, py, pz, d, dust, n = 7) {
  const len = toTop(px, py, pz, d); let a = 0, b = 0, c = 0, prev = 0;
  for (let i = 1; i <= n; i++) {
    const t = (i / n) ** 2 * len, m = 0.5 * (t + prev), dt = t - prev; prev = t;
    const q = dens(Math.hypot(px + d.x * m, py + d.y * m, pz + d.z * m) - R, dust);
    a += q[0] * dt; b += q[1] * dt; c += q[2] * dt;
  }
  return [a, b, c];
}
const extinct = (c, i) => AIR.rayleigh[i] * c[0] + AIR.dustExt[i] * c[1] + AIR.absorb[i] * c[2];

/** Colour of a distant light after crossing the air, as [r,g,b] in 0..1. */
export function transmittance(dir, dust, out = [0, 0, 0]) {
  const c = columnTo(0, R + 0.03, 0, dir, dust, 14);
  for (let i = 0; i < 3; i++) out[i] = Math.exp(-extinct(c, i));
  return out;
}

/** Sky radiance in one direction (coarser than the texture, for ambient light). */
export function skyRadiance(dir, lights, dust, out) {
  out[0] = out[1] = out[2] = 0;
  const len = toTop(0, R + 0.03, 0, dir), od = [0, 0, 0]; let prev = 0;
  for (let k = 1; k <= 9; k++) {
    const t = (k / 9) ** 2 * len, dt = t - prev, m = 0.5 * (t + prev); prev = t;
    const px = dir.x * m, py = R + 0.03 + dir.y * m, pz = dir.z * m;
    const [r, d, a] = dens(Math.hypot(px, py, pz) - R, dust);
    for (const l of lights) {
      if (l.power[0] + l.power[1] < 1e-7) continue;
      const c = columnTo(px, py, pz, l.dir, dust, 5), mu = dir.dot(l.dir);
      const pr = 0.0596831 * (1 + mu * mu), g = 0.6, pm = (1 - g * g) / (12.566371 * Math.pow(1 + g * g - 2 * g * mu, 1.5));
      const late = Math.min(1, Math.max(0, (l.dir.y + 0.32) / 0.44));
      for (let i = 0; i < 3; i++) {
        const e = extinct(c, i), sr = AIR.rayleigh[i] * r, sm = AIR.dust[i] * d;
        const step = (AIR.rayleigh[i] * r + AIR.dustExt[i] * d + AIR.absorb[i] * a) * dt;
        const S = (sr * pr + sm * pm) * Math.exp(-e) + (sr + sm) * 0.0795775 * (0.42 * Math.exp(-e * 0.5) + 0.15 * Math.exp(-e * 0.2) * late * late * (3 - 2 * late));
        out[i] += Math.exp(-(od[i] + step * 0.5)) * S * l.power[i] * dt;
      }
    }
    for (let i = 0; i < 3; i++) od[i] += (AIR.rayleigh[i] * r + AIR.dustExt[i] * d + AIR.absorb[i] * a) * dt;
  }
  return out;
}
