/**
 * The ground of Sarab as a pure function of position.
 *
 * Dunes are built from "phase fields": a handful of plane waves that all
 * travel roughly downwind are summed as complex numbers. The argument of the
 * sum is a phase that runs from trough to crest to trough, and it naturally
 * contains the forks, dead ends and merges seen in real dune seas. The local
 * wavelength comes from the phase gradient, and dune height is derived from
 * it so slip faces sit at the angle of repose wherever they occur.
 *
 * field.glsl.js holds the same function for the GPU. Keep the two in step;
 * the in-page self test (?selftest) compares them.
 */
import { hash2, vnoise, rng, clamp, saturate, smoothstep, lerp } from '../core/noise.js';

const TAU = Math.PI * 2;

/** Prevailing wind, the direction the air moves towards. */
export const WIND_ANGLE = 0.42;

function waveSet(seed, count, wavelength, angle, angleSpread, bandSpread) {
  const r = rng(seed);
  const out = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const t = count > 1 ? (i / (count - 1)) * 2 - 1 : 0; // stratified so no seed is degenerate
    const a = angle + (t * 0.8 + (r() - 0.5) * 0.5) * angleSpread;
    const k = (TAU / wavelength) * (1 + (r() * 2 - 1) * bandSpread);
    out[i * 4] = Math.cos(a) * k;
    out[i * 4 + 1] = Math.sin(a) * k;
    out[i * 4 + 2] = r() * TAU;
    out[i * 4 + 3] = 0.65 + r() * 0.7;
  }
  return out;
}

export const WAVES = {
  mega: waveSet(11, 6, 1450, WIND_ANGLE + 0.22, 0.6, 0.3),
  dune: waveSet(29, 9, 210, WIND_ANGLE, 0.46, 0.26),
  small: waveSet(47, 7, 37, WIND_ANGLE - 0.2, 0.38, 0.2),
};
const K = { mega: TAU / 1450, dune: TAU / 210, small: TAU / 37 };
function rms(set) {
  let s = 0;
  for (let i = 3; i < set.length; i += 4) s += set[i] * set[i];
  return Math.sqrt(s);
}
export const RMS = { mega: rms(WAVES.mega), dune: rms(WAVES.dune), small: rms(WAVES.small) };

export const OUTCROP_CELL = 1500;

const ph = { u: 0, grad: 0, amp: 0, re: 0 };
function phase(set, x, z) {
  let re = 0, im = 0, rx = 0, rz = 0, ix = 0, iz = 0;
  for (let i = 0; i < set.length; i += 4) {
    const kx = set[i], kz = set[i + 1], w = set[i + 3];
    const t = kx * x + kz * z + set[i + 2];
    const c = Math.cos(t) * w, s = Math.sin(t) * w;
    re += c; im += s;
    rx -= kx * s; rz -= kz * s;
    ix += kx * c; iz += kz * c;
  }
  const a2 = re * re + im * im + 1e-6;
  const gx = (re * ix - im * rx) / a2, gz = (re * iz - im * rz) / a2;
  ph.u = Math.atan2(im, re) / TAU + 0.5;
  ph.grad = Math.sqrt(gx * gx + gz * gz);
  ph.amp = Math.sqrt(a2);
  ph.re = re;
  return ph;
}

/** Cross-section of a dune: long windward climb, sharp brink, slip face, apron. */
function profile(u, s) {
  const a = 1 - s;
  if (u < a) {
    const w = u / a;
    return lerp(w * w * (3 - 2 * w), Math.pow(w, 1.35), 0.45);
  }
  const v = (u - a) / s;
  const r = 1 - v;
  return v < 0.72 ? 1 - v * 1.163 : 2.0755 * r * r; // straight slope easing into its apron
}

const out = { height: 0, sand: 0, rock: 0, slip: 0, open: 0 };

function rockAt(x, z, base) {
  const C = OUTCROP_CELL;
  const cx = Math.floor(x / C), cz = Math.floor(z / C);
  let rise = 0, near = 1;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const X = cx + i, Z = cz + j;
    if (hash2(X, Z, 101) > 0.5) continue;
    const px = (X + 0.2 + 0.6 * hash2(X, Z, 102)) * C;
    const pz = (Z + 0.2 + 0.6 * hash2(X, Z, 103)) * C;
    const R = 70 + 190 * hash2(X, Z, 104);
    const dx = x - px, dz = z - pz;
    if (dx * dx + dz * dz > R * R * 9) continue;
    const H = 22 + 78 * hash2(X, Z, 105) * hash2(X, Z, 106) + R * 0.12;
    const ang = hash2(X, Z, 107) * Math.PI;
    const el = 1 + 1.3 * hash2(X, Z, 108);
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const qx = (ca * dx + sa * dz) / el, qz = (-sa * dx + ca * dz) * Math.sqrt(el);
    const d = Math.sqrt(qx * qx + qz * qz) / R;
    near = Math.min(near, smoothstep(0.9, 2.3, d));
    if (d > 1.7) continue;
    const n1 = vnoise(x / 58, z / 58, 111), n2 = vnoise(x / 21, z / 21, 112);
    const ridge = 1 - Math.abs(2 * vnoise(qx / 26, qz / 95, 113) - 1);
    const e = 1 - d + (n1 - 0.5) * 0.75 + (n2 - 0.5) * 0.28 + (ridge - 0.6) * 0.34;
    let h = e * 1.25;
    h = h > 0 ? h / (1 + 0.55 * h) : h;
    let y = h * H;
    // Bedding: ledges and risers, tilted slightly so strata are not level.
    const step = 6 + 7 * hash2(X, Z, 109);
    const tilt = (x * 0.035 + z * 0.02) + (n2 - 0.5) * 3.5;
    const q = (y + tilt) / step, qf = q - Math.floor(q);
    const terr = (Math.floor(q) + smoothstep(0.5, 0.95, qf)) * step - tilt;
    y = lerp(y, terr, 0.82 * smoothstep(0, 4, y));
    rise = Math.max(rise, y);
  }
  out.open = near;
  let rock = base + rise;
  if (rise > 0) {
    const a = 1 - Math.abs(2 * vnoise(x / 7.3, z / 7.3, 121) - 1);
    const b = 1 - Math.abs(2 * vnoise(x / 2.3, z / 2.3, 122) - 1);
    const c = vnoise(x / 0.7, z / 0.7, 123);
    rock -= (a * a * a * 1.7 + b * b * b * 0.55 + c * 0.12) * smoothstep(0, 3, rise);
  }
  return rock;
}

/** Full ground sample. The returned object is reused; copy what you keep. */
export function sampleField(x, z) {
  const m = phase(WAVES.mega, x, z);
  const region = smoothstep(0.24, 0.6, vnoise(x / 2300, z / 2300, 131));
  // Megadunes: rare, kilometre-scale ridges whose own slip faces can pass 100 m.
  const giant = smoothstep(0.15, 1.1, m.amp / RMS.mega) * smoothstep(0.3, 0.75, vnoise(x / 1700, z / 1700, 138)) * region;
  const s0 = 0.03 + 0.1 * giant;
  const wl0 = TAU / Math.max(m.grad, K.mega * 0.6);
  const mu = m.u;
  const ridge = profile(mu, s0) * 0.56 * s0 * wl0 * smoothstep(0, 0.5, m.amp / RMS.mega);
  const calm = 1 - giant * smoothstep(1 - s0 - 0.05, 1 - s0, mu) * (1 - smoothstep(0.97, 1, mu));
  const base = ridge + (m.re / RMS.mega) * 7 + (vnoise(x / 420, z / 420, 132) - 0.5) * 12;

  const bed = base - 5 - 13 * vnoise(x / 260, z / 260, 133) - 9 * region;
  const rock = rockAt(x, z, bed);
  const open = out.open;

  // Bending the coordinates makes crests swing instead of marching in rows.
  const wx = (vnoise(x / 520, z / 520, 139) - 0.5) * 190, wz = (vnoise(x / 520, z / 520, 140) - 0.5) * 190;
  const d = phase(WAVES.dune, x + wx, z + wz);
  const n = vnoise(x / 330, z / 330, 134);
  let size = lerp(0.3, 1, smoothstep(0.25, 1.35, d.amp / RMS.dune)) * lerp(0.45, 1.05, n);
  size *= lerp(0.26, 1, region) * lerp(0.4, 1, open) * lerp(0.25, 1, calm);
  const s = 0.05 + 0.23 * clamp(size, 0, 1.05);
  let wl = TAU / Math.max(d.grad, K.dune * 0.55);
  const big = profile(d.u, s) * 0.6 * s * wl * smoothstep(0.04, 0.5, d.amp / RMS.dune);
  const slip = Math.max(d.u > 1 - s ? smoothstep(0.1, 0.35, size) : 0, mu > 1 - s0 ? smoothstep(0.1, 0.5, giant) : 0);

  const windward = smoothstep(0.02, 0.2, d.u) * (1 - smoothstep(1 - s - 0.16, 1 - s - 0.02, d.u));
  const p = phase(WAVES.small, x, z);
  const sm = saturate(p.amp / RMS.small * 0.75) * smoothstep(0.42, 0.85, vnoise(x / 140, z / 140, 135));
  const s2 = 0.04 + 0.17 * sm;
  wl = TAU / Math.max(p.grad, K.small * 0.6);
  const little = profile(p.u, s2) * 0.5 * s2 * wl * windward * lerp(0.5, 1, open) * calm * smoothstep(0.05, 0.5, p.amp / RMS.small);

  const soft = (vnoise(x / 17, z / 17, 136) - 0.5) * 0.35 + (vnoise(x / 5.1, z / 5.1, 137) - 0.5) * 0.07;
  const sand = base + big + little + soft * (1 - slip * 0.8);

  // Smooth maximum: sand laps against stone rather than intersecting it.
  const kk = 0.9, h = saturate(0.5 + (0.5 * (rock - sand)) / kk);
  out.height = lerp(sand, rock, h) + kk * h * (1 - h);
  out.sand = sand; out.rock = rock; out.slip = slip;
  return out;
}

export const groundHeight = (x, z) => sampleField(x, z).height;

/** Ground normal by central difference, written into `n` ({x,y,z}). */
export function groundNormal(x, z, n, e = 0.35) {
  const hx = groundHeight(x + e, z) - groundHeight(x - e, z);
  const hz = groundHeight(x, z + e) - groundHeight(x, z - e);
  const l = 1 / Math.hypot(hx, 2 * e, hz);
  n.x = -hx * l; n.y = 2 * e * l; n.z = -hz * l;
  return n;
}

/** Outcrops whose centre lies within `range` metres. */
export function outcropsNear(x, z, range) {
  const C = OUTCROP_CELL, list = [];
  for (let Z = Math.floor((z - range) / C); Z <= Math.floor((z + range) / C); Z++)
    for (let X = Math.floor((x - range) / C); X <= Math.floor((x + range) / C); X++) {
      if (hash2(X, Z, 101) > 0.5) continue;
      const px = (X + 0.2 + 0.6 * hash2(X, Z, 102)) * C, pz = (Z + 0.2 + 0.6 * hash2(X, Z, 103)) * C;
      const distance = Math.hypot(px - x, pz - z);
      if (distance <= range) list.push({ x: px, z: pz, radius: 70 + 190 * hash2(X, Z, 104), distance });
    }
  return list.sort((a, b) => a.distance - b.distance);
}
