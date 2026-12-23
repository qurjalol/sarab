// Hillshaded survey of the height field: node scripts/survey.mjs <out.png> [cx] [cz] [metres]
import { writeFileSync } from 'node:fs';
import { sampleField } from '../src/world/field.js';
import { png } from './png.mjs';
const [out, cx = 0, cz = 0, span = 6000] = process.argv.slice(2);
const N = 700, px = span / N, H = new Float32Array(N * N), R = new Float32Array(N * N);
let lo = 1e9, hi = -1e9; const t0 = performance.now();
for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
  const s = sampleField(+cx + (i - N / 2) * px, +cz + (j - N / 2) * px);
  H[j * N + i] = s.height; R[j * N + i] = s.rock - s.sand; lo = Math.min(lo, s.height); hi = Math.max(hi, s.height);
}
console.log('height', lo.toFixed(1), hi.toFixed(1), 'us/sample', ((performance.now() - t0) * 1000 / N / N).toFixed(2));
const img = new Uint8Array(N * N * 3), slopes = [];
for (let j = 1; j < N - 1; j++) for (let i = 1; i < N - 1; i++) {
  const o = j * N + i, gx = (H[o + 1] - H[o - 1]) / 2 / px, gz = (H[o + N] - H[o - N]) / 2 / px;
  if (R[o] < 0) slopes.push(Math.atan(Math.hypot(gx, gz)) * 57.3);
  const l = 1 / Math.hypot(gx, gz, 1), s = Math.max(0, (-gx * -0.75 + -gz * -0.3 + 0.55) * l) + 0.12;
  const e = (H[o] - lo) / (hi - lo), c = R[o] > 0 ? [120, 105, 115] : [235, 190 + 20 * e, 150 + 40 * e];
  for (let k = 0; k < 3; k++) img[o * 3 + k] = Math.min(255, c[k] * s);
}
slopes.sort((a, b) => a - b);
console.log('sand slope p50/p90/p99', [0.5, 0.9, 0.99].map((q) => slopes[Math.floor(q * slopes.length)].toFixed(1)).join(' '));
writeFileSync(out, png(N, N, img));
