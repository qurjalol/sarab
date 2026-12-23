import { WAVES, RMS, OUTCROP_CELL } from './field.js';

const f = (v) => (Number.isInteger(v) ? v + '.0' : String(v));
const n = { mega: WAVES.mega.length / 4, dune: WAVES.dune.length / 4, small: WAVES.small.length / 4 };

/** Uniform values for the wave tables. */
export const fieldUniforms = () => ({
  uMega: { value: WAVES.mega }, uDune: { value: WAVES.dune }, uSmall: { value: WAVES.small },
});

export const NOISE_GLSL = /* glsl */ `
float hash2(ivec2 p, int seed) {
  uint h = uint(p.x) * 0x9e3779b1u + uint(p.y) * 0x85ebca77u + uint(seed);
  h ^= h >> 15; h *= 0x2c1b3c6du; h ^= h >> 12; h *= 0x297a2d39u; h ^= h >> 15;
  return float(h >> 8) / 16777216.0;
}
float vnoise(vec2 p, int seed) {
  vec2 i = floor(p), f = p - i;
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  ivec2 k = ivec2(i);
  float a = hash2(k, seed), b = hash2(k + ivec2(1, 0), seed);
  float c = hash2(k + ivec2(0, 1), seed), d = hash2(k + ivec2(1, 1), seed);
  return a + (b - a) * u.x + (c - a) * u.y + (a - b - c + d) * u.x * u.y;
}
`;

/** GPU twin of field.js. fieldSample returns (height, height above the sand sheet). */
export const FIELD_GLSL = /* glsl */ `
${NOISE_GLSL}
uniform vec4 uMega[${n.mega}];
uniform vec4 uDune[${n.dune}];
uniform vec4 uSmall[${n.small}];
const float TAU = 6.283185307179586;

struct Phase { float u, grad, amp, re; };
Phase finishPhase(vec2 A, vec2 dRe, vec2 dIm) {
  float a2 = dot(A, A) + 1e-6;
  vec2 g = (A.x * dIm - A.y * dRe) / a2;
  return Phase(atan(A.y, A.x) / TAU + 0.5, length(g), sqrt(a2), A.x);
}
#define PHASE_FN(NAME, SET, COUNT) \\
Phase NAME(vec2 p) { \\
  vec2 A = vec2(0.0), dRe = vec2(0.0), dIm = vec2(0.0); \\
  for (int i = 0; i < COUNT; i++) { \\
    vec4 w = SET[i]; float t = dot(w.xy, p) + w.z; \\
    vec2 cs = vec2(cos(t), sin(t)) * w.w; \\
    A += cs; dRe -= w.xy * cs.y; dIm += w.xy * cs.x; \\
  } \\
  return finishPhase(A, dRe, dIm); }
PHASE_FN(phaseMega, uMega, ${n.mega})
PHASE_FN(phaseDune, uDune, ${n.dune})
PHASE_FN(phaseSmall, uSmall, ${n.small})

float duneProfile(float u, float s) {
  float a = 1.0 - s;
  if (u < a) { float w = u / a; return mix(w * w * (3.0 - 2.0 * w), pow(w, 1.35), 0.45); }
  float v = (u - a) / s, r = 1.0 - v;
  return v < 0.72 ? 1.0 - v * 1.163 : 2.0755 * r * r;
}

float rockAt(vec2 p, float base, out float open) {
  const float C = ${f(OUTCROP_CELL)};
  ivec2 c = ivec2(floor(p / C));
  float rise = 0.0; open = 1.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    ivec2 K = c + ivec2(i, j);
    if (hash2(K, 101) > 0.5) continue;
    vec2 o = (vec2(K) + 0.2 + 0.6 * vec2(hash2(K, 102), hash2(K, 103))) * C;
    float R = 70.0 + 190.0 * hash2(K, 104);
    vec2 q = p - o;
    if (dot(q, q) > R * R * 9.0) continue;
    float H = 22.0 + 78.0 * hash2(K, 105) * hash2(K, 106) + R * 0.12;
    float ang = hash2(K, 107) * 3.141592653589793;
    float el = 1.0 + 1.3 * hash2(K, 108);
    float ca = cos(ang), sa = sin(ang);
    q = vec2((ca * q.x + sa * q.y) / el, (-sa * q.x + ca * q.y) * sqrt(el));
    float d = length(q) / R;
    open = min(open, smoothstep(0.9, 2.3, d));
    if (d > 1.7) continue;
    float n1 = vnoise(p / 58.0, 111), n2 = vnoise(p / 21.0, 112);
    float ridge = 1.0 - abs(2.0 * vnoise(q / vec2(26.0, 95.0), 113) - 1.0);
    float e = 1.0 - d + (n1 - 0.5) * 0.75 + (n2 - 0.5) * 0.28 + (ridge - 0.6) * 0.34;
    float h = e * 1.25;
    h = h > 0.0 ? h / (1.0 + 0.55 * h) : h;
    float y = h * H;
    float st = 6.0 + 7.0 * hash2(K, 109);
    float tilt = (p.x * 0.035 + p.y * 0.02) + (n2 - 0.5) * 3.5;
    float t = (y + tilt) / st;
    float terr = (floor(t) + smoothstep(0.5, 0.95, fract(t))) * st - tilt;
    y = mix(y, terr, 0.82 * smoothstep(0.0, 4.0, y));
    rise = max(rise, y);
  }
  float rock = base + rise;
  if (rise > 0.0) {
    float a = 1.0 - abs(2.0 * vnoise(p / 7.3, 121) - 1.0);
    float b = 1.0 - abs(2.0 * vnoise(p / 2.3, 122) - 1.0);
    rock -= (a * a * a * 1.7 + b * b * b * 0.55 + vnoise(p / 0.7, 123) * 0.12) * smoothstep(0.0, 3.0, rise);
  }
  return rock;
}

vec2 fieldSample(vec2 p, float texel) {
  Phase m = phaseMega(p);
  float region = smoothstep(0.24, 0.6, vnoise(p / 2300.0, 131));
  float giant = smoothstep(0.15, 1.1, m.amp / ${f(RMS.mega)}) * smoothstep(0.3, 0.75, vnoise(p / 1700.0, 138)) * region;
  float s0 = 0.03 + 0.1 * giant;
  float wl0 = TAU / max(m.grad, TAU / 1450.0 * 0.6);
  float ridge = duneProfile(m.u, s0) * 0.56 * s0 * wl0 * smoothstep(0.0, 0.5, m.amp / ${f(RMS.mega)});
  float calm = 1.0 - giant * smoothstep(1.0 - s0 - 0.05, 1.0 - s0, m.u) * (1.0 - smoothstep(0.97, 1.0, m.u));
  float base = ridge + m.re / ${f(RMS.mega)} * 7.0 + (vnoise(p / 420.0, 132) - 0.5) * 12.0;

  float bed = base - 5.0 - 13.0 * vnoise(p / 260.0, 133) - 9.0 * region;
  float open;
  float rock = rockAt(p, bed, open);

  vec2 bend = (vec2(vnoise(p / 520.0, 139), vnoise(p / 520.0, 140)) - 0.5) * 190.0;
  Phase d = phaseDune(p + bend);
  float nn = vnoise(p / 330.0, 134);
  float size = mix(0.3, 1.0, smoothstep(0.25, 1.35, d.amp / ${f(RMS.dune)})) * mix(0.45, 1.05, nn);
  size *= mix(0.26, 1.0, region) * mix(0.4, 1.0, open) * mix(0.25, 1.0, calm);
  float s = 0.05 + 0.23 * clamp(size, 0.0, 1.05);
  float wl = TAU / max(d.grad, TAU / 210.0 * 0.55);
  float big = duneProfile(d.u, s) * 0.6 * s * wl * smoothstep(0.04, 0.5, d.amp / ${f(RMS.dune)});
  float slip = max(d.u > 1.0 - s ? smoothstep(0.1, 0.35, size) : 0.0, m.u > 1.0 - s0 ? smoothstep(0.1, 0.5, giant) : 0.0);

  float little = 0.0;
  if (texel < 12.0) {
    float windward = smoothstep(0.02, 0.2, d.u) * (1.0 - smoothstep(1.0 - s - 0.16, 1.0 - s - 0.02, d.u));
    Phase q = phaseSmall(p);
    float sm = clamp(q.amp / ${f(RMS.small)} * 0.75, 0.0, 1.0) * smoothstep(0.42, 0.85, vnoise(p / 140.0, 135));
    float s2 = 0.04 + 0.17 * sm;
    wl = TAU / max(q.grad, TAU / 37.0 * 0.6);
    little = duneProfile(q.u, s2) * 0.5 * s2 * wl * windward * mix(0.5, 1.0, open) * calm * smoothstep(0.05, 0.5, q.amp / ${f(RMS.small)});
    little *= 1.0 - smoothstep(4.0, 12.0, texel);
  }
  float soft = (vnoise(p / 17.0, 136) - 0.5) * 0.35 + (vnoise(p / 5.1, 137) - 0.5) * 0.07;
  float sand = base + big + little + soft * (1.0 - slip * 0.8);

  const float kk = 0.9;
  float h = clamp(0.5 + 0.5 * (rock - sand) / kk, 0.0, 1.0);
  float top = mix(sand, rock, h) + kk * h * (1.0 - h);
  return vec2(top, top - sand);
}
`;
