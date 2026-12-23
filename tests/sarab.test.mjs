import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { groundHeight, sampleField } from '../src/world/field.js';
import { surfaceAt } from '../src/player/player.js';
import { chooseStart, standable } from '../src/world/spawn.js';
import { Drum } from '../src/player/drum.js';
import { Wind } from '../src/weather/wind.js';
import { Tinnin } from '../src/creature/tinnin.js';
import { MARK, SandMarks } from '../src/sand/deform.js';
import { shared } from '../src/render/worldMaterial.js';
import { LINES, Verses } from '../src/ui/lines.js';
import { MODES } from '../src/audio/score.js';

const seeded = (a) => () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

test('every random start is open, level sand, and starts differ', () => {
  const seen = new Set(); let last;
  for (let i = 0; i < 60; i++) {
    const s = chooseStart(Math.random, last), f = sampleField(s.x, s.z), kind = surfaceAt(s.x, s.z);
    assert.ok(standable(s.x, s.z)); assert.ok(f.rock < f.sand, 'not inside stone'); assert.ok(kind.grade < 0.5, `too steep: ${kind.grade}`);
    assert.ok([s.yaw, s.pitch].every(Number.isFinite)); assert.ok(Math.abs(s.pitch) < 0.4);
    // Nothing right in front of the eyes.
    for (const d of [2, 5, 10]) assert.ok(groundHeight(s.x - Math.sin(s.yaw) * d, s.z - Math.cos(s.yaw) * d) < f.height + 1.6 + d * 0.5);
    seen.add(`${Math.round(s.x / 50)},${Math.round(s.z / 50)}`); last = s;
  }
  assert.ok(seen.size > 50, `only ${seen.size} different places`);
});

const walker = (x, z) => ({ position: new THREE.Vector3(x, groundHeight(x, z), z), facing: 0.7, grounded: true, speed: 0, surface: surfaceAt(x, z), velocity: new THREE.Vector3() });
const open = chooseStart(() => 0.37);

test('blows land only at the hands, on the ground, never in the air', () => {
  const p = walker(open.x, open.z), d = new Drum(p), hits = []; d.onStrike = (at, force) => hits.push([at.clone(), force]);
  for (let i = 0; i < 600; i++) d.update(1 / 60, 0.5, false);
  assert.ok(hits.length >= 10, `${hits.length} blows in ten seconds`);
  for (const [at, force] of hits) { assert.ok(Math.hypot(at.x - p.position.x, at.z - p.position.z) < 0.45); assert.ok(Math.abs(at.y - groundHeight(at.x, at.z)) < 1e-6); assert.ok(force > 0 && force <= 1); }
  p.grounded = false; const n = hits.length; assert.equal(d.once(1), false); for (let i = 0; i < 300; i++) d.update(1 / 60, 1, false); assert.equal(hits.length, n, 'struck while airborne');
});

test('a storm builds, rages, weakens and always ends, for as long as it is told to', () => {
  for (const minutes of [1, 3, 8]) {
    const w = new Wind(); w.untilStorm = 1e9; w.summonStorm(minutes); let most = 0, peakAt = 0, quiet = 0, end = 0, jump = 0, last = 0, led = 0; const angles = [];
    for (let i = 0; i < 60 * 60 * (minutes + 1); i++) { w.update(1 / 60, 0.5); if (w.inside > most) { most = w.inside; peakAt = i / 60; } jump = Math.max(jump, Math.abs(w.inside - last)); last = w.inside; if (w.force > 0.5 && !led) led = w.force - w.inside; if (w.storm) end = i / 60; angles.push(w.angle); assert.ok(Number.isFinite(w.speed) && w.speed < 40); if (!w.storm) quiet = w.inside; }
    assert.ok(most > 0.97, `peak ${most}`); assert.ok(Math.abs(end - minutes * 60) < 2, `ended after ${end}`); assert.ok(peakAt > minutes * 15 && peakAt < minutes * 50); assert.ok(jump < 0.02, 'never a sudden step'); assert.ok(led > 0.1, 'wind comes before the dust'); assert.equal(quiet, 0, 'clear again'); assert.equal(shared.uStormTop.value.x, 0);
    assert.ok(Math.max(...angles) - Math.min(...angles) > 0.2, 'the wind changes direction');
  }
  const w = new Wind(); w.untilStorm = 1e9; w.summonStorm(8); for (let i = 0; i < 60 * 200; i++) w.update(1 / 60, 0.5); const at = w.inside; w.calm(); w.update(1 / 60, 0.5); assert.ok(Math.abs(w.inside - at) < 0.05); for (let i = 0; i < 60 * 160; i++) w.update(1 / 60, 0.5); assert.equal(w.inside, 0, 'can be sent away');
});

test('prints always wear away, sooner in wind, and are then forgotten', () => {
  const life = (speed) => { const m = new SandMarks({ getClearColor: (c) => c, getClearAlpha: () => 0, setClearColor() {}, setRenderTarget() {}, clear() {}, render() {} }, 64), wind = { speed, x: 1, z: 0 }; for (let i = 0; i < 50; i++) m.add(MARK.BOOT, i, 0, 0, 1, 1, 1); let t = 0; for (; m.count && t < 2000; t += 0.1) m.update(0.1, { x: 0, z: 0 }, wind); return t; };
  const [still, breeze, stiff, storm] = [1.2, 5, 10, 21].map(life); console.log('      print lifetimes in seconds (1.2, 5, 10, 21 m/s):', [still, breeze, stiff, storm].map((v) => v.toFixed(0)).join(', '));
  assert.ok(still < 330 && breeze < still * 0.6 && stiff < breeze * 0.55 && storm < stiff * 0.4 && storm > 5);
});

test('the Tinnin comes when drummed for, circles without touching the walker, and goes', () => {
  const none = { add() {}, jump() {} }, scene = { billows: none, marks: none, particles: none, wind: { x: 1, z: 0 } }, rare = [];
  for (let run = 0; run < 6; run++) {
    const s = chooseStart(), p = walker(s.x, s.z), t = new Tinnin(null), from = p.position.clone(), states = new Set(); t.rest = 0;
    t.hear(1, { kind: 'stone', depth: 0 }); assert.equal(t.attention, 0, 'stone keeps the sound');
    let blows = 0; while (!t.active && blows < 60) { t.hear(0.8, { kind: 'loose', depth: 12 }); blows++; for (let i = 0; i < 40; i++) t.update(1 / 60, p, scene); }
    assert.ok(blows >= 10 && blows < 40, `took ${blows} blows`);
    let nearest = 1e9, high = -1e9, swept = 0, secs = 0; for (; t.active && secs < 200; secs += 1 / 60) { t.update(1 / 60, p, scene); states.add(t.leg); nearest = Math.min(nearest, t.nearest); high = Math.max(high, ...t.offs); swept = t.swept; assert.ok(t.joints.every((j) => Number.isFinite(j.x + j.y + j.z))); }
    assert.ok(!t.active, 'it must leave'); assert.deepEqual([...states], ['come', 'circle', 'go']); assert.ok(nearest > 38, `came within ${nearest.toFixed(1)} m`); assert.ok(swept > Math.PI * 2, 'full circle'); assert.ok(p.position.distanceTo(from) < 0.01, 'walker was pushed'); rare.push([+secs.toFixed(0), +nearest.toFixed(0), +high.toFixed(1)]);
  }
  console.log('      visits [seconds, nearest m, highest m]:', JSON.stringify(rare));
});

test('the modes are ordered steps inside one octave', () => { for (const m of Object.values(MODES)) { assert.equal(m.length, 7); m.forEach((c, i) => assert.ok(c >= 0 && c < 1200 && (!i || c > m[i - 1]))); } });

test('lines are seldom, varied, only while walking, and never over anything else', () => {
  const said = []; let now = 0; const v = new Verses((l) => said.push([now, l]), seeded(5)), s = { moving: false, busy: false, night: 0, low: 0, storm: 0, attention: 0 };
  for (; now < 300; now += 0.1) v.update(0.1, s); assert.equal(said.length, 0, 'silent while standing');
  s.moving = true; s.busy = true; for (; now < 500; now += 0.1) v.update(0.1, s); assert.equal(said.length, 0, 'silent while something else is shown');
  s.busy = false; for (; now < 2300; now += 0.1) v.update(0.1, s); const gaps = said.slice(1).map(([t], i) => t - said[i][0]); assert.ok(said.length > 12 && Math.min(...gaps) > 54, 'close together'); said.slice(1).forEach(([, l], i) => assert.notEqual(l, said[i][1]));
  assert.ok(new Set(said.map(([, l]) => l)).size > said.length * 0.7); s.storm = 1; const n = said.length; for (; said.length === n; now += 0.1) v.update(0.1, s); assert.ok(LINES.storm.includes(said.at(-1)[1]));
  for (const l of Object.values(LINES).flat()) assert.ok(l.length < 80);
});

test('no font-stretch percentage beside a font shorthand: the build would merge them into a rule browsers reject', async () => {
  const { readFile } = await import('node:fs/promises'), css = await readFile(new URL('../src/ui/style.css', import.meta.url), 'utf8');
  for (const [, body] of css.matchAll(/\{([^{}]*)\}/g)) assert.ok(!(/(^|;)\s*font:(?!\s*inherit)/.test(body) && /font-stretch:/.test(body)), body.slice(0, 80));
});
