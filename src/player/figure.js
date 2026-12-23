/**
 * Shapes for the traveller. Everything is lofted from cross-sections given in
 * metres and carries its colour, roughness and weave in vertex attributes, so
 * each moving part of the body is a single draw.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { lerp, saturate, smoothstep, vnoise } from '../core/noise.js';

const V = THREE.Vector3;
/** colour, roughness, weave (0 smooth skin or leather .. 1 coarse cloth) */
export const STUFF = {
  coat: [[0.142, 0.114, 0.092], 0.96, 1], under: [[0.092, 0.080, 0.073], 0.95, 0.8], shawl: [[0.215, 0.168, 0.126], 0.97, 1], wrap: [[0.190, 0.152, 0.118], 0.97, 1], veil: [[0.120, 0.099, 0.084], 0.96, 0.9],
  binding: [[0.225, 0.180, 0.136], 0.97, 1], leather: [[0.135, 0.078, 0.047], 0.72, 0.15], strap: [[0.092, 0.057, 0.039], 0.68, 0.1], skin: [[0.300, 0.190, 0.130], 0.64, 0], nail: [[0.40, 0.27, 0.19], 0.5, 0], horn: [[0.40, 0.32, 0.22], 0.5, 0.05], thread: [[0.32, 0.25, 0.17], 0.9, 0.4],
  eye: [[0.40, 0.35, 0.30], 0.18, 0], iris: [[0.115, 0.056, 0.017], 0.10, 0], pupil: [[0.006, 0.006, 0.007], 0.06, 0], brow: [[0.03, 0.022, 0.018], 0.9, 0.2],
};
export function paint(g, stuff, shade = 1) {
  const [c, rough, weave] = STUFF[stuff], n = g.attributes.position.count, col = new Float32Array(n * 3), m = new Float32Array(n * 2), had = g.attributes.shade;
  for (let i = 0; i < n; i++) { const k = shade * (had ? had.getX(i) : 1); col.set([c[0] * k, c[1] * k, c[2] * k], i * 3); m.set([rough, weave], i * 2); }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('aStuff', new THREE.BufferAttribute(m, 2)); if (had) g.deleteAttribute('shade');
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2)); if (!g.index) g.setIndex([...Array(n).keys()]); return g;
}
export const join = (list) => mergeGeometries(list);
const mirror = (a) => a;
/** How finely shapes are cut: 1 for dedicated cards, less where every triangle counts. Set before building. */
let fine = 1; export const setFineness = (k) => { fine = k; };
const cut = (n, least) => Math.max(least, Math.round(n * fine));

/**
 * Loft rings of [y, x, z, halfWidth, halfDepth, squareness]. `fold` adds cloth:
 * creases that wander across the surface, deepest where cloth bunches.
 */
export function loft(rings, { seg = 40, sub = 4, fold = 0, pull = 0, seed = 1, open = false, twist = 0, crease = [7, 5] } = {}) {
  seg = cut(seg, 12); sub = sub > 3 ? cut(sub, 3) : sub;
  const pos = [], uv = [], shade = [], idx = [], rows = (rings.length - 1) * sub, at = (k, i) => rings[Math.max(0, Math.min(rings.length - 1, i))][k] ?? 2; let run = 0, was = null;
  const cr = (k, i, t) => { const a = at(k, i - 1), b = at(k, i), c = at(k, i + 1), d = at(k, i + 2); return 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t); };
  for (let j = 0; j <= rows; j++) {
    const i = Math.min(rings.length - 2, Math.floor(j / sub)), t = j / sub - i, [y, x, z, w, d, q] = [0, 1, 2, 3, 4, 5].map((k) => cr(k, i, t)), e = 2 / Math.max(2, q); if (was !== null) run += Math.abs(y - was); was = y;
    for (let s = 0; s <= seg; s++) {
      const a = (s / seg) * Math.PI * 2, sn = Math.sin(a), cs = Math.cos(a); let r = 1, dark = 1;
      if (fold) { // creases run mostly along `twist`, broken up by slower noise
        const u = (s % seg) / seg, wrapN = (f, o) => lerp(vnoise(u * f, y * crease[1] * o + seed * 9, seed), vnoise((u - 1) * f + 40, y * crease[1] * o + seed * 9, seed), smoothstep(0.8, 1, u));
        const drift = wrapN(4, 0.6) * 2.4, c1 = Math.sin(a * crease[0] + y * twist + drift * 3), c2 = Math.sin(a * Math.round(crease[0] * 1.7) - y * twist * 0.6 + drift * 5 + 2), sharp = (v) => 1 - 2 * Math.pow(Math.abs(v), 0.65);
        const amt = 0.35 + 0.9 * wrapN(3, 1.3), f = (sharp(c1) * 0.6 + sharp(c2) * 0.4) * amt; r += (fold * f) / Math.max(0.05, w); dark = 1 + 0.30 * f;
      }
      pos.push(x + Math.sign(sn) * Math.pow(Math.abs(sn), e) * w * r, y - pull * Math.max(0, cs) , z + Math.sign(cs) * Math.pow(Math.abs(cs), e) * d * r); uv.push((s / seg) * (w + d) * Math.PI, run); shade.push(dark);
    }
  }
  for (let j = 0; j < rows; j++) for (let s = 0; s < seg; s++) { const a = j * (seg + 1) + s, b = a + 1, c = a + seg + 1, d = c + 1; idx.push(a, b, c, b, d, c); }
  if (!open) for (const j of [0, rows]) { const c = pos.length / 3, y = pos[j * (seg + 1) * 3 + 1]; let mx = 0, mz = 0; for (let s = 0; s < seg; s++) { mx += pos[(j * (seg + 1) + s) * 3]; mz += pos[(j * (seg + 1) + s) * 3 + 2]; } pos.push(mx / seg, y, mz / seg); uv.push(0, 0); shade.push(1); for (let s = 0; s < seg; s++) { const a = j * (seg + 1) + s; if (j) idx.push(a, a + 1, c); else idx.push(a + 1, a, c); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('shade', new THREE.Float32BufferAttribute(shade, 1)); g.setIndex(idx);
  const p = g.attributes.position; // rings may be listed downward or upward: keep faces outward
  if (rings[0][0] > rings[rings.length - 1][0]) { const a = g.index.array; for (let i = 0; i < a.length; i += 3) { const t = a[i]; a[i] = a[i + 1]; a[i + 1] = t; } }
  g.computeVertexNormals(); const nr = g.attributes.normal; for (let j = 0; j <= rows; j++) { const a = j * (seg + 1), b = a + seg, v = new V().fromBufferAttribute(nr, a).add(new V().fromBufferAttribute(nr, b)).normalize(); nr.setXYZ(a, v.x, v.y, v.z); nr.setXYZ(b, v.x, v.y, v.z); } g.userData.seg = seg; return mirror(g, p);
}
/** Move the points of a shape: fn(point) edits it in place and may return a shade. Normals follow, and the seam stays closed. */
export function sculpt(g, seg, fn) {
  seg = g.userData.seg ?? seg;
  const p = g.attributes.position, sh = g.attributes.shade, v = new V(); for (let i = 0; i < p.count; i++) { const k = fn(v.fromBufferAttribute(p, i)); p.setXYZ(i, v.x, v.y, v.z); if (k !== undefined && sh) sh.setX(i, sh.getX(i) * k); }
  g.computeVertexNormals(); const n = g.attributes.normal, w = seg + 1; for (let a = 0; a + seg < p.count; a += w) { const b = a + seg; if (v.fromBufferAttribute(p, a).distanceTo(new V().fromBufferAttribute(p, b)) > 1e-5) continue; const m = new V().fromBufferAttribute(n, a).add(new V().fromBufferAttribute(n, b)).normalize(); n.setXYZ(a, m.x, m.y, m.z); n.setXYZ(b, m.x, m.y, m.z); } return g;
}
/** Long cloth wound round and round: flat turns that cross and overlap, each gathered into pleats. */
export function wound(rings, turns, { seg = 128, sub = 11, pleat = 0.0022, cz = 0, seed = 1 } = {}) {
  return sculpt(loft(rings, { seg, sub, open: true }), seg, (v) => {
    const a = Math.atan2(v.x, v.z - cz), R = Math.hypot(v.x, v.z - cz); let out = 0, dark = 0.72;
    turns.forEach(([y, tilt, lean, half, thick], i) => {
      const yc = y + tilt * Math.cos(a - lean) + 0.005 * Math.sin(a * 2 + i * 1.9 + seed), wide = half * (1 + 0.22 * Math.sin(a * 2 + i * 2.7)), q = (v.y - yc) / wide; if (Math.abs(q) > 1.12) return;
      const edge = Math.pow(saturate((1.06 - Math.abs(q)) / 0.30), 0.55), drift = 1.3 * Math.sin(a * 2 + i) + 1.8 * vnoise(Math.sin(a) * 3 + 9, Math.cos(a) * 3 + i * 7, 41 + seed), line = Math.sin(q * 4.6 + drift) * 0.7 + Math.sin(q * 8.3 - drift * 1.4 + 1) * 0.3, pl = 1 - 2 * Math.pow(Math.abs(line), 0.85);
      const h = thick * edge + (0.6 + 0.8 * vnoise(a * 2 + 9, i * 5, 42)) * pleat * pl * edge; if (h > out) { out = h; dark = (0.62 + 0.38 * edge) * (1 + 0.24 * pl); }
    });
    if (R > 1e-4) { v.x += (v.x / R) * out; v.z += ((v.z - cz) / R) * out; } return dark;
  });
}
/** A band or cord along points, optionally flattened against the body. */
export function band(points, wide, thick = wide, seg = 40, round = 8, closed = false) {
  seg = cut(seg, 4); round = round > 8 ? cut(round, 8) : round;
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new V(...p)), closed), g = new THREE.TubeGeometry(curve, seg, 1, round, closed), p = g.attributes.position, c = new V(), n = new V();
  // Flatten each ring: wide along the body's vertical-ish side, thin along the outward one.
  for (let i = 0; i <= seg; i++) { curve.getPointAt(i / seg, c); const t = curve.getTangentAt(i / seg), out = new V(c.x, 0, c.z).addScaledVector(t, -t.dot(new V(c.x, 0, c.z))).normalize(), side = new V().crossVectors(t, out);
    for (let k = 0; k <= round; k++) { const j = i * (round + 1) + k, a = (k / round) * Math.PI * 2; n.copy(side).multiplyScalar(Math.cos(a) * wide).addScaledVector(out, Math.sin(a) * thick); p.setXYZ(j, c.x + n.x, c.y + n.y, c.z + n.z); } }
  const uv = g.attributes.uv, L = curve.getLength(); for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i) * wide * 4, uv.getX(i) * L); g.computeVertexNormals(); const nr = g.attributes.normal, ps = p; // orient outwards
  const probe = new V().fromBufferAttribute(ps, 0).sub(curve.getPointAt(0)); if (probe.dot(new V().fromBufferAttribute(nr, 0)) < 0) { const a = g.index.array; for (let i = 0; i < a.length; i += 3) { const t = a[i]; a[i] = a[i + 1]; a[i + 1] = t; } g.computeVertexNormals(); }g.userData.seg = round; return g;
}
export const blob = (x, y, z, rx, ry, rz, seg = 18) => new THREE.SphereGeometry(1, seg, Math.ceil(seg * 0.7)).scale(rx, ry, rz).translate(x, y, z);

/** A hand hanging from the wrist, palm facing the body (-x for the right hand). */
export function hand(side) {
  const parts = []; const P = (g, s, k) => parts.push(paint(g, s, k));
  P(loft([[0.012, 0, 0, 0.022, 0.028], [-0.02, 0, 0, 0.0185, 0.034, 2.4], [-0.055, 0, 0.002, 0.0165, 0.043, 2.6], [-0.088, 0, 0.002, 0.0145, 0.041, 2.6], [-0.1, 0, 0.002, 0.010, 0.036, 2.4]], { seg: 20 }), 'skin');
  P(loft([[0.045, 0, 0, 0.032, 0.037], [0.02, 0, 0, 0.0285, 0.036], [-0.005, 0, 0, 0.0245, 0.037], [-0.03, 0, 0.001, 0.0235, 0.041], [-0.058, 0, 0.002, 0.021, 0.0465], [-0.066, 0, 0.002, 0.0195, 0.046]], { seg: 24, sub: 5, fold: 0.0022, crease: [3, 30], twist: 190, open: true }), 'binding');
  [[-0.031, 0.062, 0.0076], [-0.0105, 0.075, 0.0082], [0.011, 0.080, 0.0085], [0.032, 0.071, 0.0082]].forEach(([z, l, r], i) => { // fingers, slightly curled
    const c = side * -1, pts = [[0, -0.09, z], [c * 0.004, -0.09 - l * 0.45, z * 0.97], [c * 0.014, -0.09 - l * 0.77, z * 0.91], [c * 0.028, -0.09 - l * 0.95, z * 0.86]], g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((q) => new V(...q))), 12, r, 9); const p = g.attributes.position;
    for (let k = 0; k <= 12; k++) { const u = k / 12, s = (1 - 0.22 * u) * (u > 0.92 ? 0.75 : 1) * (1 + 0.10 * Math.exp(-(((u - 0.45) / 0.07) ** 2))); let cx = 0, cy = 0, cz = 0; for (let m = 0; m < 9; m++) { const j = k * 10 + m; cx += p.getX(j) / 9; cy += p.getY(j) / 9; cz += p.getZ(j) / 9; } for (let m = 0; m <= 9; m++) { const j = k * 10 + m; p.setXYZ(j, cx + (p.getX(j) - cx) * s, cy + (p.getY(j) - cy) * s, cz + (p.getZ(j) - cz) * s); } } g.computeVertexNormals(); P(g, 'skin', 0.96 + i * 0.02);
    P(blob(pts[3][0], pts[3][1], pts[3][2], r * 0.76, r * 0.8, r * 0.76, 8), 'skin'); });
  const T = [[side * -0.008, -0.022, 0.036], [side * -0.017, -0.052, 0.056], [side * -0.023, -0.082, 0.062]]; P(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(T.map((q) => new V(...q))), 10, 0.0105, 9), 'skin'); P(blob(...T[2], 0.0098, 0.0125, 0.0098, 8), 'skin'); return join(parts);
}

/** Soft desert boot, bound at the ankle. Origin under the ankle, toes to +z. */
export function boot() {
  const parts = [], shape = (grow, lift) => { const g = new THREE.SphereGeometry(1, 30, 20), p = g.attributes.position; for (let i = 0; i < p.count; i++) { let x = p.getX(i), y = p.getY(i), z = p.getZ(i); const u = z * 0.5 + 0.5, wide = (0.034 + 0.018 * smoothstep(0.25, 0.78, u)) * (1 + grow), high = lerp(0.092, 0.040, smoothstep(0.25, 0.85, u)) * (1 + grow * 0.5); const wr = Math.sin(z * 26 + x * 4) * 0.0014 * smoothstep(-0.1, 0.4, y) * smoothstep(0.3, 0.5, u);
      p.setXYZ(i, Math.sign(x) * Math.pow(Math.abs(x), 0.85) * wide + 0.006 * smoothstep(0.5, 1, u) * 0, (y < 0 ? Math.max(y, -0.42) * 0.055 : Math.pow(y, 0.8) * high) + 0.026 + lift + wr, z * (0.138 + grow * 0.05) + 0.042); } g.computeVertexNormals(); return g; };
  parts.push(paint(shape(0, 0), 'leather')); const sole = shape(0.11, -0.012), p = sole.attributes.position; for (let i = 0; i < p.count; i++) if (p.getY(i) > 0.016) p.setY(i, 0.016); sole.computeVertexNormals(); parts.push(paint(sole, 'strap', 0.8));
  parts.push(paint(loft([[0.062, 0, 0.002, 0.050, 0.060], [0.085, 0, -0.008, 0.050, 0.055], [0.11, 0, -0.012, 0.049, 0.053], [0.15, 0, -0.012, 0.052, 0.056]], { seg: 28, fold: 0.004, crease: [3, 16], twist: 60, open: true }), 'binding', 0.85));
  parts.push(paint(band([[-0.048, 0.062, 0.03], [-0.03, 0.082, 0.066], [0.0, 0.088, 0.074], [0.03, 0.082, 0.066], [0.048, 0.062, 0.03]], 0.011, 0.0035, 24, 8), 'strap')); return join(parts);
}

/** Lower leg from knee (0) to ankle (-0.46): bound in overlapping strips. */
export function shin() {
  const rings = []; for (let i = 0; i <= 34; i++) { const u = i / 34, y = 0.02 - u * 0.47, calf = 0.050 + 0.016 * Math.exp(-(((u - 0.27) / 0.2) ** 2)) - 0.009 * smoothstep(0.55, 0.95, u), lap = 0.0042 * (((i * 0.5) % 1) + 0.15); rings.push([y, 0, -0.012 * Math.exp(-(((u - 0.3) / 0.22) ** 2)), calf + lap, calf * 1.06 + lap]); }
  return join([paint(loft(rings, { seg: 30, sub: 2, fold: 0.0016, crease: [2, 20], twist: 24 }), 'binding', 0.9), paint(blob(0, 0.0, 0.006, 0.058, 0.060, 0.058, 20), 'under')]);
}
export const thigh = () => paint(loft([[0.05, 0, 0, 0.088, 0.096], [-0.04, 0, 0, 0.094, 0.1], [-0.16, 0, 0, 0.084, 0.09], [-0.3, 0, 0.004, 0.072, 0.077], [-0.4, 0, 0.004, 0.068, 0.072], [-0.45, 0, 0.002, 0.060, 0.064]], { seg: 32, sub: 7, fold: 0.008, crease: [3, 9], twist: 16, seed: 3 }), 'under');
export const upperArm = () => join([paint(loft([[0.045, 0, 0, 0.026, 0.034], [0.025, 0, 0, 0.050, 0.058], [-0.02, 0, 0, 0.061, 0.069], [-0.09, 0, 0, 0.060, 0.065], [-0.2, 0, 0, 0.054, 0.057], [-0.3, 0, 0, 0.052, 0.055], [-0.33, 0, 0, 0.040, 0.042]], { seg: 28, sub: 6, fold: 0.007, crease: [3, 12], twist: 26, seed: 5 }), 'coat'), paint(band(ring(0, -0.13, 0, 0.061, 0.066), 0.012, 0.003, 40, 6, true), 'strap')]);
export const forearm = () => join([paint(loft([[0.05, 0, 0, 0.030, 0.032], [0.035, 0, 0, 0.050, 0.052], [0, 0, 0, 0.058, 0.060], [-0.07, 0, 0, 0.051, 0.053], [-0.13, 0, 0, 0.045, 0.047]], { seg: 26, sub: 6, fold: 0.006, crease: [3, 14], twist: 30, seed: 8, open: true }), 'coat'),
  paint(loft(Array.from({ length: 23 }, (_, i) => { const u = i / 22, lap = 0.003 * (((i * 0.5) % 1) + 0.2); return [-0.10 - u * 0.165, 0, 0, lerp(0.044, 0.030, u) + lap, lerp(0.046, 0.035, u) + lap]; }), { seg: 26, sub: 2, fold: 0.0014, crease: [2, 25], twist: 40 }), 'binding')]);
export function ring(x, y, z, rx, rz, tilt = 0, n = 14, wob = 0, seed = 0) { return Array.from({ length: n }, (_, i) => { const a = (i / n) * Math.PI * 2, k = 1 + wob * Math.sin(a * 3 + seed); return [x + Math.sin(a) * rx * k, y + Math.cos(a) * tilt + wob * 0.06 * Math.sin(a * 2 + seed * 2), z + Math.cos(a) * rz * k]; }); }

/** Chest, belt, straps, shawl and what is carried. Origin at the pelvis. */
export function torso() {
  const out = [], P = (g, s, k) => out.push(paint(g, s, k));
  P(loft([[-0.12, 0, -0.005, 0.150, 0.112, 2.3], [-0.03, 0, -0.005, 0.158, 0.115, 2.3], [0.07, 0, 0, 0.138, 0.100, 2.3], [0.17, 0, 0.004, 0.142, 0.106, 2.3], [0.28, 0, 0.004, 0.164, 0.122, 2.4], [0.37, 0, -0.002, 0.182, 0.122, 2.5], [0.43, 0, -0.01, 0.176, 0.104, 2.4], [0.475, 0, -0.014, 0.115, 0.082, 2.1], [0.51, 0, -0.012, 0.066, 0.066]], { seg: 56, sub: 7, fold: 0.007, crease: [5, 6], twist: 9, seed: 2 }), 'coat');
  // A heavier panel crosses the chest and is tucked under the belt.
  P(band([[0.135, 0.45, 0.045], [0.085, 0.37, 0.122], [0.0, 0.23, 0.128], [-0.075, 0.10, 0.107], [-0.10, 0.0, 0.10]], 0.066, 0.008, 40, 14), 'under', 1.5);
  P(band([[-0.13, 0.45, 0.045], [-0.085, 0.37, 0.120], [0.0, 0.25, 0.121], [0.07, 0.13, 0.103], [0.10, 0.02, 0.098]], 0.052, 0.007, 40, 14), 'coat', 1.25);
  for (const y of [0.012, 0.046, 0.079]) P(band(ring(0, y, 0, 0.158 - y * 0.12, 0.119 - y * 0.10, 0.004, 16, 0.008, y * 90), 0.022, 0.008, 72, 8, true), 'wrap', 0.72 + y * 3); // wound sash
  P(band(ring(0, 0.045, 0, 0.164, 0.124, 0.002, 16), 0.0125, 0.005, 72, 8, true), 'strap'); P(new THREE.TorusGeometry(0.018, 0.0045, 8, 20).translate(0.028, 0.045, 0.133), 'horn');
  // One long strap over the shoulder, and its stitching.
  const strap = [[-0.135, 0.46, 0.0], [-0.12, 0.40, 0.107], [-0.02, 0.24, 0.142], [0.09, 0.10, 0.122], [0.162, 0.02, 0.045], [0.10, 0.09, -0.115], [-0.02, 0.27, -0.135], [-0.12, 0.42, -0.108]]; P(band(strap, 0.017, 0.0045, 90, 8, true), 'strap'); P(band(strap.map(([x, y, z]) => [x * 1.03, y + 0.012, z * 1.045]), 0.0012, 0.0012, 90, 4, true), 'thread');
  // Water skins at the hip, a pouch, a coil of rope, a bedroll.
  for (const [x, y, z, k] of [[0.172, -0.075, 0.035, 1], [0.168, -0.085, -0.055, 0.86]]) { P(loft([[0.075, 0, 0, 0.013, 0.013], [0.06, 0, 0, 0.015, 0.016], [0.035, 0, 0, 0.026, 0.034], [-0.02, 0.004, 0, 0.034, 0.048], [-0.07, 0.004, 0, 0.032, 0.046], [-0.095, 0.002, 0, 0.014, 0.022]], { seg: 22, sub: 5, fold: 0.003, crease: [3, 15], twist: 20, seed: 4 }).scale(k, k, k).translate(x, y, z), 'leather', 1.15); P(blob(x, y + 0.078 * k, z, 0.0115, 0.012, 0.0115, 10), 'horn'); }
  P(loft([[0.045, 0, 0, 0.022, 0.052, 4], [0.03, 0, 0, 0.032, 0.056, 4], [-0.05, 0, 0, 0.034, 0.056, 4], [-0.062, 0, 0, 0.028, 0.05, 4]], { seg: 26, sub: 3 }).translate(-0.18, -0.04, 0.03), 'leather'); P(band([[-0.198, 0.0, -0.03], [-0.217, -0.012, 0.03], [-0.198, 0.0, 0.088]], 0.022, 0.004, 14, 8), 'strap', 1.2);
  for (let i = 0; i < 4; i++) P(band(ring(0, 0, 0, 0.058 + (i % 2) * 0.008, 0.074 + (i % 2) * 0.008, 0, 16, 0.03, i * 2), 0.0065, 0.0065, 46, 6, true).rotateZ(Math.PI / 2).translate(-0.152 - i * 0.006, -0.10, -0.075), 'thread', 0.62 + i * 0.06);
  const roll = loft([[-0.135, 0, 0, 0.034, 0.034], [-0.13, 0, 0, 0.050, 0.050], [-0.06, 0, 0, 0.053, 0.053], [0.06, 0, 0, 0.051, 0.051], [0.13, 0, 0, 0.050, 0.050], [0.135, 0, 0, 0.034, 0.034]], { seg: 28, sub: 6, fold: 0.005, crease: [3, 14], twist: 8, seed: 12 }).rotateZ(Math.PI / 2).translate(0, 0.13, -0.160); P(roll, 'wrap', 1.1); for (const x of [-0.07, 0.07]) P(band(ring(0, 0, 0, 0.055, 0.055, 0, 12), 0.009, 0.003, 30, 6, true).rotateZ(Math.PI / 2).translate(x, 0.13, -0.160), 'strap');
  // The shawl: uneven loose turns round the neck and shoulders.
  P(sculpt(loft([[0.27, 0, -0.012, 0.236, 0.158, 2.5], [0.30, 0, -0.012, 0.240, 0.164, 2.5], [0.36, 0, -0.012, 0.236, 0.162, 2.4], [0.41, 0, -0.012, 0.206, 0.146, 2.2], [0.455, 0, -0.010, 0.150, 0.120, 2.1], [0.50, 0, -0.004, 0.100, 0.096], [0.55, 0, 0.004, 0.080, 0.084]], { seg: 120, sub: 10, fold: 0.011, crease: [5, 5], twist: 11, seed: 6, open: true }), 120, (v) => {
    const low = 1 - smoothstep(0.27, 0.42, v.y), a = Math.atan2(v.x, v.z), front = Math.cos(a) ** 2; v.y += low * (0.075 * (1 - front) - 0.045 * front * Math.sign(v.z + 0.02) * (v.z > 0 ? 1 : -1) + 0.02 * Math.sin(a * 5 + 1) + 0.010 * Math.sin(a * 11)); // hangs lower before and behind
    const drape = Math.sin((v.y + Math.abs(v.x) * 0.55) * 46 + 2.2 * Math.sin(a * 2)), k = low * 0.5 + 0.5; v.multiplyScalar(1); v.x *= 1 + 0.016 * drape * k; v.z *= 1 + 0.024 * drape * k; return 1 + 0.08 * drape;
  }), 'shawl');
  P(wound([[0.40, 0, -0.004, 0.120, 0.112], [0.45, 0, -0.002, 0.116, 0.110], [0.50, 0, 0.002, 0.098, 0.098], [0.55, 0, 0.004, 0.088, 0.092], [0.59, 0, 0.004, 0.080, 0.084]], [[0.445, 0.020, 0.4, 0.036, 0.026], [0.485, -0.022, 0.9, 0.032, 0.025], [0.520, 0.020, -0.6, 0.028, 0.022], [0.553, -0.010, 0.2, 0.025, 0.017]], { pleat: 0.0036, seed: 5 }), 'shawl', 1.05);
  return join(out);
}

/** Head: wound cloth above, veil below, and between them the eyes. Origin at the base of the skull. */
export function head() {
  const out = [], P = (g, s, k) => out.push(paint(g, s, k));
  const EX = 0.0315, EY = 0.1165, G = (x, w) => Math.exp(-((x / w) ** 2)), SEG = 132;
  P(sculpt(loft([[-0.06, 0, -0.008, 0.052, 0.056], [0.0, 0, -0.004, 0.056, 0.064], [0.045, 0, 0.010, 0.064, 0.080], [0.09, 0, 0.012, 0.070, 0.085], [0.135, 0, 0.006, 0.073, 0.090], [0.185, 0, -0.004, 0.071, 0.088], [0.225, 0, -0.008, 0.048, 0.062], [0.24, 0, -0.008, 0.012, 0.016]], { seg: SEG, sub: 14 }), SEG, (v) => {
    if (v.z < 0.03) return 1; const x = Math.abs(v.x), y = v.y, ex = x - EX, ey = y - EY;
    const socket = Math.exp(-((ex / 0.0195) ** 2 + (ey / 0.0118) ** 2)), brow = G(ey - 0.0195, 0.0085) * (G(x - 0.026, 0.026) + 0.1), nose = G(x, 0.0088 + 0.10 * saturate(0.11 - y)) * lerp(0.0045, 0.0185, saturate((0.131 - y) / 0.05)) * (1 - smoothstep(0.124, 0.146, y)) * smoothstep(0.052, 0.070, y), cheek = G(x - 0.044, 0.017) * G(y - 0.083, 0.014);
    v.z += -0.0205 * socket + 0.0078 * brow + nose + 0.0065 * cheek - 0.003 * G(ey + 0.0155, 0.004) * G(ex, 0.014);
    const lines = Math.sin((ey - ex * 0.35) * 900) * G(ex - 0.026, 0.008) * G(ey, 0.011) * 0.0005 + Math.sin(y * 1100) * G(x, 0.02) * G(y - 0.147, 0.007) * 0.0004; v.z += lines; // squint lines
    return 1 - 0.42 * socket - 0.18 * G(ey + 0.0155, 0.006) * G(ex, 0.016) + 0.12 * cheek + 4 * nose;
  }), 'skin');
  for (const s of [-1, 1]) {
    const x = s * EX, y = EY, z = 0.0745, er = 0.0131; P(blob(x, y, z, er, er, er, 28), 'eye');
    const disc = (r, k, stuff) => P(new THREE.SphereGeometry(er + k, 28, 10, 0, 6.2832, 0, r).rotateX(Math.PI / 2 - 0.04).rotateY(-s * 0.03).translate(x, y, z), stuff); disc(0.47, 0.00012, 'iris'); disc(0.21, 0.00024, 'pupil');
    // Lids, narrowed against the glare and falling a little at the outer corner.
    const lid = (up, r, stuff, k) => { const g = new THREE.SphereGeometry(r, 36, 12, Math.PI, Math.PI, 0, Math.PI / 2), p = g.attributes.position, v = new V(); g.rotateX(0); // a quarter shell, front half
      for (let i = 0; i < p.count; i++) { const u = (i % 37) / 36, t = Math.floor(i / 37) / 12, lon = (u - 0.5) * Math.PI * 0.98, slant = -s * Math.sin(lon) * 0.10, rim = up ? 0.215 * Math.cos(lon) ** 0.7 + slant : -0.215 * Math.cos(lon) ** 0.7 + slant, lat = lerp(rim || 0, up ? 1.45 : -1.45, t); v.set(Math.sin(lon) * Math.cos(lat), Math.sin(lat), Math.cos(lon) * Math.cos(lat)).multiplyScalar(r + 0.0007 * (t < 0.09 ? 1 : 0)); p.setXYZ(i, x + v.x, y + v.y, z + v.z); }
      if (!up) { const a = g.index.array; for (let i = 0; i < a.length; i += 3) { const q = a[i]; a[i] = a[i + 1]; a[i + 1] = q; } } g.computeVertexNormals(); P(g, stuff, k); };
    lid(true, er + 0.0011, 'skin', 0.72); lid(false, er + 0.0009, 'skin', 0.80);
    const lash = Array.from({ length: 9 }, (_, i) => { const lon = (i / 8 - 0.5) * 2.7, lat = 0.215 * Math.cos(lon) ** 0.7 - s * Math.sin(lon) * 0.10, q = er + 0.0021; return [x + Math.sin(lon) * Math.cos(lat) * q, y + Math.sin(lat) * q, z + Math.cos(lon) * Math.cos(lat) * q]; }); P(band(lash, 0.0008, 0.0012, 24, 5), 'brow');
    for (let i = 0; i < 16; i++) { const u = i / 15, bx = x + s * lerp(-0.019, 0.022, u), by = y + 0.0205 + 0.0045 * Math.sin(u * 2.4) - 0.003 * u, bz = 0.0985 - 0.55 * Math.max(0, Math.abs(bx) - 0.018) - 0.5 * Math.max(0, Math.abs(bx) - 0.038); P(band([[bx, by, bz], [bx + s * 0.004, by + 0.0022, bz - 0.0002], [bx + s * 0.0085, by + 0.0024, bz - 0.0028]], 0.0009, 0.0009, 4, 4), 'brow'); }
  }
  // Veil: drawn over the nose, slack at the jaw, gathered toward the ears.
  const nosey = (v) => { const x = Math.abs(v.x), a = Math.atan2(v.x, v.z); if (v.z > 0.02) v.z += 0.019 * G(x, 0.017) * smoothstep(0.015, 0.070, v.y) - 0.004 * G(x - 0.03, 0.013) * G(v.y - 0.07, 0.02); v.y += v.z > 0 ? 0.007 * G(x, 0.016) * smoothstep(0.05, 0.085, v.y) - 0.010 * G(x - 0.045, 0.022) * smoothstep(0.05, 0.085, v.y) : 0;
    const w = Math.sin((v.y - 0.45 * x * Math.sign(1)) * 300 + 3 * Math.sin(a * 1.5)) * smoothstep(0.015, 0.06, x) * 0.0011; v.x *= 1 + w * 9; v.z += w; return 1 + w * 110; };
  P(sculpt(loft([[-0.085, 0, 0.018, 0.084, 0.092], [-0.045, 0, 0.016, 0.081, 0.096], [-0.005, 0, 0.012, 0.0765, 0.094], [0.035, 0, 0.010, 0.0765, 0.094], [0.066, 0, 0.010, 0.0775, 0.0935], [0.092, 0, 0.010, 0.0775, 0.0925], [0.0945, 0, 0.008, 0.0755, 0.0895]], { seg: 132, sub: 12, fold: 0.0022, crease: [3, 13], twist: 20, seed: 14, open: true }), 132, nosey), 'veil');
  // Head cloth: a close cap, then broad flat turns that cross over the brow.
  P(wound([[0.105, 0, -0.030, 0.077, 0.078], [0.135, 0, -0.012, 0.0785, 0.099], [0.165, 0, -0.012, 0.081, 0.101], [0.20, 0, -0.014, 0.081, 0.099], [0.232, 0, -0.018, 0.071, 0.087], [0.256, 0, -0.022, 0.050, 0.062], [0.268, 0, -0.022, 0.024, 0.030], [0.271, 0, -0.022, 0.001, 0.001]], [[0.232, 0.006, 0.5, 0.034, 0.010], [0.150, 0.004, 0, 0.022, 0.010], [0.172, 0.022, 0.75, 0.030, 0.014], [0.176, 0.020, -0.8, 0.029, 0.0175], [0.205, -0.020, 0.6, 0.030, 0.020], [0.198, 0.030, -0.35, 0.021, 0.0245], [0.222, -0.014, -1.1, 0.024, 0.0215]], { pleat: 0.0021, cz: -0.014, seed: 2 }), 'wrap');
  // Its long end comes down one side, under the chin and up again: this is what holds the veil.
  for (const s of [-1, 1]) for (const [dz, w, k] of [[0, 0.030, 0.95], [-0.030, 0.026, 0.82]]) P(sculpt(band([[s * 0.083, 0.185, -0.022 + dz], [s * 0.0875, 0.12, -0.014 + dz], [s * 0.085, 0.05, -0.008 + dz], [s * 0.080, -0.02, -0.006 + dz], [s * 0.084, -0.085, -0.010 + dz]], w, 0.0075, 46, 22), 22, (v) => { const q = Math.sin((v.z + v.y * 0.12) * 420 + v.y * 14); v.x += s * 0.0014 * q; return 1 + 0.16 * q; }), 'wrap', k);
  P(sculpt(loft([[0.15, 0, -0.045, 0.081, 0.066], [0.06, 0, -0.045, 0.080, 0.062], [-0.01, 0, -0.040, 0.078, 0.062], [-0.09, 0, -0.034, 0.094, 0.080]], { seg: 90, sub: 12, fold: 0.004, crease: [5, 7], twist: 9, seed: 18, open: true }), 90, (v) => { if (v.z > -0.01) v.z = -0.01 + (v.z + 0.01) * 0.2; return 1; }), 'wrap', 0.9); return join(out);
}
