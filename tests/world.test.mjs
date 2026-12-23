import test from 'node:test';
import assert from 'node:assert/strict';
import { sampleField, groundHeight, groundNormal, outcropsNear } from '../src/world/field.js';
import { hash2, vnoise } from '../src/core/noise.js';
import { Clock } from '../src/sky/clock.js';
import { transmittance } from '../src/sky/atmosphere.js';
import { Governor } from '../src/core/quality.js';

const spots = Array.from({ length: 4000 }, (_, i) => [hash2(i, 1, 9) * 16000 - 8000, hash2(i, 2, 9) * 16000 - 8000]);

test('noise stays in range and is repeatable', () => {
  for (const [x, z] of spots) { const v = vnoise(x, z, 5); assert.ok(v >= 0 && v <= 1); assert.equal(v, vnoise(x, z, 5)); }
});
test('ground is finite and continuous on sand', () => {
  for (const [x, z] of spots) {
    const s = sampleField(x, z), h = s.height, sandy = s.rock < s.sand - 2;
    assert.ok(Number.isFinite(h) && h > -80 && h < 260, `height ${h} at ${x},${z}`);
    if (sandy) assert.ok(Math.abs(groundHeight(x + 0.05, z) - h) < 0.12, `step at ${x},${z}`);
  }
});
test('dunes rest at or below a plausible angle of repose', () => {
  const slopes = []; const n = {};
  for (const [x, z] of spots) { const s = sampleField(x, z); if (s.rock > s.sand - 2) continue; groundNormal(x, z, n); slopes.push((Math.acos(n.y) * 180) / Math.PI); }
  slopes.sort((a, b) => a - b);
  assert.ok(slopes[Math.floor(slopes.length * 0.5)] < 14); assert.ok(slopes[Math.floor(slopes.length * 0.97)] < 38);
});
test('the starting place is open sand within sight of stone', () => {
  const s = sampleField(-4327, -2187); assert.ok(s.rock < s.sand - 2); assert.ok(outcropsNear(-4327, -2187, 600).length > 0);
});
test('sun is high at noon, below ground at midnight, and dawn is redder than noon', () => {
  const c = new Clock(); c.days = 0.5; c.update(0); assert.ok(c.sun.y > 0.8); const noon = transmittance(c.sun, 1).slice();
  c.days = 0.25; c.update(0); const dawn = transmittance(c.sun, 1); assert.ok(dawn[0] / dawn[2] > 3 * (noon[0] / noon[2]));
  c.days = 0; c.update(0); assert.ok(c.sun.y < -0.7);
});
test('both moons rise, set and change phase', () => {
  const c = new Clock(); const seen = { ivo: [9, -9, 9, -9], sarn: [9, -9, 9, -9] };
  for (let d = 0; d < 12; d += 0.02) { c.days = d; c.update(0); for (const k of ['ivo', 'sarn']) { const s = seen[k], y = c[k].y, p = c.phase(k); s[0] = Math.min(s[0], y); s[1] = Math.max(s[1], y); s[2] = Math.min(s[2], p); s[3] = Math.max(s[3], p); assert.ok(Math.abs(c[k].length() - 1) < 1e-9); } }
  for (const s of Object.values(seen)) { assert.ok(s[0] < -0.3 && s[1] > 0.3); assert.ok(s[2] < 0.15 && s[3] > 0.85); }
});

test('render scale drops only when that makes frames shorter', () => {
  const play = (cost) => { const g = new Governor(() => {}); for (let i = 0; i < 1500; i++) g.frame(cost(g.scale)); return g.scale; };
  assert.equal(play(() => 1 / 30), 1, 'a display capped at 30 Hz keeps full resolution');
  assert.ok(play((s) => 0.034 * s * s) < 0.85, 'a slow card gets fewer pixels');
  assert.equal(play(() => 1 / 60), 1);
});
