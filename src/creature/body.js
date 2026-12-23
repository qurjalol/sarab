/**
 * The body of the Tinnin, sculpted once in a straight pose. Each vertex keeps
 * its distance behind the snout; the vertex shader bends the lot along a spine.
 *
 * It has no eyes and no throat to speak of. The head is a ploughshare, the
 * back carries a keel of overlapping plates, and rows of broad oars along the
 * flanks row it through sand. Long feelers under the chin read the ground.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp, lerp, rng, saturate, smoothstep, vnoise } from '../core/noise.js';

export const LENGTH = 264;
export const PLATE = 6.6;

/** Half width, height of the back and depth of the belly, s metres behind the snout. */
export function girth(s) {
  const tail = 1 - smoothstep(LENGTH * 0.50, LENGTH, s), nose = 1 - Math.exp(-(s + 0.6) / 6.5), brow = 1 - Math.exp(-(s + 0.4) / 15);
  const neck = 1 - 0.13 * Math.exp(-(((s - 44) / 11) ** 2)), swellBack = 1 + 0.10 * Math.exp(-(((s - 24) / 11) ** 2));
  const w = 12.0 * Math.pow(nose, 0.8) * neck * swellBack * lerp(0.04, 1, Math.pow(tail, 0.85)), up = (0.5 + 7.6 * Math.pow(brow, 1.05)) * neck * swellBack * lerp(0.05, 1, Math.pow(tail, 0.75));
  return { w, up, down: up * 0.62 };
}

const tag = (g, s, kind, tip) => { // per-vertex: distance back, part, 0..1 along that part, random
  const n = g.attributes.position.count, a = new Float32Array(n * 4); for (let i = 0; i < n; i++) a.set([s(i), kind, tip(i), 0], i * 4);
  g.setAttribute('aPart', new THREE.BufferAttribute(a, 4)); g.deleteAttribute('uv'); return g;
};

function trunk() {
  const rings = 560, seg = 72, pos = [], idx = [], S = [];
  for (let j = 0; j <= rings; j++) {
    const s = Math.pow(j / rings, 1.12) * LENGTH, { w, up, down } = girth(s);
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * Math.PI * 2 - Math.PI, sx = Math.sin(a), cy = Math.cos(a), back = saturate(cy); // a = 0 is the keel
      // Superellipse: broad shoulders, flat belly.
      const e = cy > 0 ? 0.86 : 0.7; let x = Math.sign(sx) * Math.pow(Math.abs(sx), e) * w, y = Math.sign(cy) * Math.pow(Math.abs(cy), e) * (cy > 0 ? up : down);
      const nx = sx, ny = cy;
      // Plates sweep back from the keel in chevrons and overlap like roof slates.
      const sweep = Math.abs(a) * 2.6, u = (s - sweep) / PLATE + 40, row = Math.floor(u), f = u - row;
      const lap = (0.16 + 0.84 * f) * (f > 0.93 ? (1 - f) / 0.07 : 1), body = smoothstep(12, 30, s) * smoothstep(0, 0.12, w / 12);
      let out = lap * 1.15 * smoothstep(-0.55, 0.15, cy) * body;
      // The keel: a tall blade on each plate, worn and uneven.
      const wear = vnoise(row * 0.9, 3.1, 881); out += Math.exp(-((a / 0.11) ** 2)) * (1.3 + 3.4 * wear) * Math.pow(f, 1.4) * (f > 0.86 ? (1 - f) / 0.14 : 1) * body;
      // Two lesser ridges on the shoulders.
      out += (Math.exp(-(((Math.abs(a) - 0.78) / 0.10) ** 2)) * 1.3) * Math.sqrt(f) * (f > 0.9 ? (1 - f) / 0.1 : 1) * body;
      out += (vnoise(s * 0.5, a * 3 + 9, 882) - 0.5) * 0.5 * body + (vnoise(s * 1.7, a * 9 + 9, 883) - 0.5) * 0.16;
      // Belly folds.
      out += Math.sin(s * 3.1) * 0.10 * smoothstep(-0.2, -0.8, cy) * body;
      // The share: a hard lip along the front edge, and three pairs of pits above it.
      if (s < 32) { out += Math.exp(-((cy / 0.16) ** 2)) * 0.55 * (1 - smoothstep(14, 32, s)); for (const [ps, pa] of [[10, 0.55], [15, 0.80], [21, 0.98]]) out -= 1.2 * Math.exp(-(((s - ps) / 1.3) ** 2) - (((Math.abs(a) - pa) / 0.11) ** 2)); }
      x += nx * out; y += ny * out; if (back) y += 0; pos.push(x, y, 0); S.push(s);
    }
  }
  for (let j = 0; j < rings; j++) for (let i = 0; i < seg; i++) { const a = j * (seg + 1) + i, b = a + 1, c = a + seg + 1, d = c + 1; idx.push(a, b, c, b, d, c); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  // Normals need the straight pose, where "back" is -z.
  const p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setZ(i, -S[i]); g.computeVertexNormals();
  const nrm = g.attributes.normal; for (let j = 0; j <= rings; j++) { const a = j * (seg + 1), b = a + seg; const v = new THREE.Vector3().fromBufferAttribute(nrm, a).add(new THREE.Vector3().fromBufferAttribute(nrm, b)).normalize(); nrm.setXYZ(a, ...v); nrm.setXYZ(b, ...v); }
  for (let i = 0; i < p.count; i++) p.setZ(i, 0);
  return tag(g, (i) => S[i], 0, () => 0);
}

/** A flat blade that leaves the flank at s, swept back. */
function oar(s, side, r, row) {
  const { w, down } = girth(s), size = clamp(w / 12, 0.10, 1) * (0.85 + 0.3 * r()), len = (row ? 4.2 : 6.4) * size, wide = (row ? 2.6 : 3.7) * size, g = new THREE.BoxGeometry(1, 1, 1, 14, 1, 10), p = g.attributes.position, tips = [], cut = r() * 9;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) + 0.5, v = p.getZ(i) * 2, t = p.getY(i) * 2; tips.push(u);
    const chord = wide * 0.5 * Math.pow(Math.sin(Math.PI * Math.min(0.94, 0.20 + 0.76 * u)), 0.7), ray = Math.cos(v * 15) * 0.10 * size * u, notch = u > 0.86 ? 0.22 * size * Math.sin(v * 9 + cut) : 0;
    p.setXYZ(i, side * (w * (row ? 0.70 : 0.90) + (u * (1 - 0.16 * u * u)) * len + notch), -down * (row ? 0.62 : 0.12) - (0.18 * u + 0.62 * u * u) * len * 0.62 + t * (0.42 * size * (1 - u) + 0.05) * (1 - 0.7 * v * v) + ray, v * chord - Math.pow(u, 1.6) * len * 0.62);
  }
  g.computeVertexNormals(); return tag(g, () => s, 1, (i) => tips[i]);
}
/** A long tapering feeler hanging from the chin. */
function feeler(s, side, len, spread) {
  const { w, down } = girth(s), pts = Array.from({ length: 9 }, (_, i) => { const u = i / 8; return new THREE.Vector3(side * w * (0.35 + spread * u * 0.9), -down * 0.75 - len * 0.34 * Math.sin(u * 2.0), 2 - len * 0.8 * u + 2 * Math.sin(u * 3)); });
  const seg = 34, round = 8, g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), seg, 1, round), p = g.attributes.position, tips = [], c = new THREE.Vector3(), curve = new THREE.CatmullRomCurve3(pts);
  for (let k = 0; k <= seg; k++) { const u = k / seg, q = (0.42 * (1 - u) + 0.05) * (1 + 0.16 * Math.sin(u * 60)); curve.getPointAt(u, c); for (let m = 0; m <= round; m++) { const i = k * (round + 1) + m; p.setXYZ(i, c.x + (p.getX(i) - c.x) * q, c.y + (p.getY(i) - c.y) * q, c.z + (p.getZ(i) - c.z) * q); tips.push(u); } }
  g.computeVertexNormals(); return tag(g, () => s, 2, (i) => tips[i]);
}
/** The lower jaw: a shallow scoop with grinding ridges, hinged far back. */
function jaw() {
  const g = new THREE.BoxGeometry(1, 1, 1, 24, 2, 40), p = g.attributes.position, tips = [];
  for (let i = 0; i < p.count; i++) {
    const v = p.getZ(i) + 0.5, x = p.getX(i) * 2, y = p.getY(i), s = lerp(27, 2.6, v), { w, down } = girth(s); tips.push(v);
    const half = w * 0.80, cup = -(1 - x * x) * down * 0.62; let Y = -down * 0.34 + cup + (y > 0 ? 0.42 + 0.26 * Math.abs(Math.sin(s * 2.4)) * (1 - Math.abs(x) * 0.4) : -0.34);
    p.setXYZ(i, x * half, Y, -s + 14);
  }
  g.computeVertexNormals(); return tag(g, () => 14, 3, (i) => tips[i]);
}

export function bodyGeometry() {
  const r = rng(77), parts = [trunk(), jaw()];
  for (let i = 0; i < 46; i++) for (const side of [-1, 1]) { const s = 38 + i * 4.3; parts.push(oar(s, side, r, 0)); if (i < 38) parts.push(oar(s + 2.1, side, r, 1)); }
  for (let i = 0; i < 6; i++) for (const side of [-1, 1]) parts.push(feeler(6 + i * 2.6, side, 13 + r() * 11, 0.35 + i * 0.13));
  return mergeGeometries(parts);
}
