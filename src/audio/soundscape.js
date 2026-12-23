/**
 * All sound on Sarab, synthesised live. Sources sit at real positions and
 * are heard from the camera, so turning your head moves them.
 *   wind       three bands of moving air around the listener, plus buffeting at the ear
 *   sand       hiss from the nearest slip faces and crests, louder in gusts
 *   stone      a hollow note from the closest outcrop when wind crosses it
 *   night      small glassy callers near rock; by day, far dunes that boom
 *   storm      a roar that arrives from upwind, then grit against cloth
 *   Tinnin     weight moving through sand, felt first and heard after; a slow call
 *   contact    footsteps by surface, slides, and taps that answer with depth
 */
import { outcropsNear, sampleField, groundHeight } from '../world/field.js';
import { clamp, damp, lerp, saturate, smoothstep, vnoise } from '../core/noise.js';

import { Score } from './score.js';

const rand = (a, b) => a + Math.random() * (b - a);
const SOUND_SPEED = 340;

export class Soundscape {
  constructor() { this.ctx = null; this.log = { steps: 0, taps: 0, slides: 0, calls: 0, booms: 0 }; }

  start(context) {
    if (this.ctx) { this.ctx.resume(); return; }
    const c = (this.ctx = context ?? new AudioContext({ latencyHint: 'interactive' })); if (!context) c.resume();
    this.master = c.createGain(); this.master.gain.value = 0;
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 3.5; comp.attack.value = 0.006; comp.release.value = 0.25;
    this.meter = c.createAnalyser(); this.meter.fftSize = 2048;
    this.master.connect(comp).connect(this.meter).connect(c.destination);
    this.white = this.#noise(4, 'white'); this.brown = this.#noise(7, 'brown'); this.grit = this.#noise(3, 'grit');
    this.space = c.createConvolver(); this.space.buffer = this.#impulse(); this.send = c.createGain(); this.send.gain.value = 0.12; this.send.connect(this.space).connect(this.master);

    this.air = [0, 1.25, -1.25].map((offset, i) => { const v = this.#bed(i ? this.white : this.brown, 'bandpass', 300, 0.6, 1); v.offset = offset; v.base = [210, 430, 520][i]; return v; });
    this.ear = this.#flat(this.brown, 'lowpass', 95, 0.5); this.whisper = this.#flat(this.white, 'highpass', 5200, 0.3);
    this.sand = Array.from({ length: 3 }, () => { const v = this.#bed(this.white, 'bandpass', 4200, 0.5, 6); v.goal = 0; return v; });
    this.stone = this.#bed(this.white, 'bandpass', 380, 24, 25); this.stone2 = this.#bed(this.white, 'bandpass', 610, 30, 25);
    this.roar = this.#bed(this.brown, 'bandpass', 170, 0.5, 60); this.pelt = this.#flat(this.grit, 'highpass', 2600, 0.4);
    this.deep = this.#bed(this.brown, 'lowpass', 85, 0.8, 70); this.grind = this.#bed(this.grit, 'bandpass', 420, 0.6, 45); this.pour = this.#bed(this.white, 'bandpass', 1500, 0.4, 40);
    this.sub = c.createOscillator(); this.subGain = c.createGain(); this.subGain.gain.value = 0; this.sub.frequency.value = 34; this.sub.connect(this.subGain).connect(this.master); this.sub.start(); this.nextGroan = 0;
    this.score = new Score(c, this.master, this.white);
    this.scan = 0; this.nextCall = c.currentTime + 4; this.nextBoom = c.currentTime + rand(40, 90);
  }

  #noise(seconds, kind) {
    const c = this.ctx, n = Math.floor(c.sampleRate * seconds), b = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0); let l = 0, e = 0;
    for (let i = 0; i < n; i++) {
      const w = Math.random() * 2 - 1;
      if (kind === 'white') d[i] = w * 0.5;
      else if (kind === 'brown') { l = (l + 0.02 * w) / 1.02; d[i] = l * 3.4; }
      else { if (Math.random() < 0.035) e = rand(0.3, 1); e *= 0.90; d[i] = w * e; } // separate grains striking
    }
    const f = Math.floor(c.sampleRate * 0.05); for (let i = 0; i < f; i++) { const k = i / f; d[i] = d[i] * k + d[n - f + i] * (1 - k); } // hide the loop seam
    return b;
  }
  #impulse() { // open ground: a few scattered returns and a dark, short tail
    const c = this.ctx, n = Math.floor(c.sampleRate * 2.4), b = c.createBuffer(2, n, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = b.getChannelData(ch); let l = 0; for (let i = 0; i < n; i++) { const t = i / c.sampleRate; l += ((Math.random() * 2 - 1) - l) * lerp(0.5, 0.05, saturate(t / 1.4)); d[i] = l * Math.exp(-t * 3.1) * 0.6; } for (let k = 0; k < 9; k++) d[Math.floor(rand(0.03, 0.4) * c.sampleRate)] += rand(-0.5, 0.5); }
    return b;
  }
  #loop(buffer) { const s = this.ctx.createBufferSource(); s.buffer = buffer; s.loop = true; s.start(0, Math.random() * buffer.duration * 0.9); return s; }
  #filter(type, f, q) { const n = this.ctx.createBiquadFilter(); n.type = type; n.frequency.value = f; n.Q.value = q; return n; }
  #panner(ref, x = 0, y = 0, z = 0) { const p = this.ctx.createPanner(); p.panningModel = 'HRTF'; p.distanceModel = 'inverse'; p.refDistance = ref; p.rolloffFactor = 1; p.maxDistance = 5000; p.positionX.value = x; p.positionY.value = y; p.positionZ.value = z; return p; }
  #bed(buffer, type, f, q, ref) { const filter = this.#filter(type, f, q), gain = this.ctx.createGain(), panner = this.#panner(ref); gain.gain.value = 0; const source = this.#loop(buffer); source.playbackRate.value = rand(0.9, 1.1); source.connect(filter).connect(gain).connect(panner).connect(this.master); return { filter, gain, panner }; }
  #flat(buffer, type, f, q) { const filter = this.#filter(type, f, q), gain = this.ctx.createGain(); gain.gain.value = 0; this.#loop(buffer).connect(filter).connect(gain).connect(this.master); return { filter, gain }; }
  #move(p, x, y, z, k = 0.08) { const t = this.ctx.currentTime; p.positionX.setTargetAtTime(x, t, k); p.positionY.setTargetAtTime(y, t, k); p.positionZ.setTargetAtTime(z, t, k); }

  /** A one-shot voice: envelope into a filter chain at a point in the world. */
  #burst(out, buffer, at, { type = 'bandpass', f = 1000, f2 = f, q = 0.7, gain = 0.3, attack = 0.004, decay = 0.08, rate = 1 }) {
    const c = this.ctx, s = c.createBufferSource(); s.buffer = buffer; s.loop = true; s.playbackRate.value = rate; const fl = this.#filter(type, f, q), g = c.createGain();
    if (f2 !== f) { fl.frequency.setValueAtTime(f, at); fl.frequency.exponentialRampToValueAtTime(f2, at + decay * 2.5); }
    g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(gain, at + attack); g.gain.setTargetAtTime(0, at + attack, decay);
    s.connect(fl).connect(g).connect(out); s.start(at, Math.random() * buffer.duration * 0.9); s.stop(at + attack + decay * 7);
  }
  #tone(out, at, { f, drop = 1, dropTime = 0.05, gain = 0.3, attack = 0.002, decay = 0.2, type = 'sine' }) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.setValueAtTime(f * drop, at); o.frequency.setTargetAtTime(f, at, dropTime);
    g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(gain, at + attack); g.gain.setTargetAtTime(0, at + attack, decay); o.connect(g).connect(out); o.start(at); o.stop(at + attack + decay * 7);
  }
  #spot(p, ref = 1.4, wet = 1) { const n = this.#panner(ref, p.x, p.y, p.z); n.connect(this.master); if (wet) n.connect(this.send); const g = this.ctx.createGain(); g.connect(n); setTimeout(() => { g.disconnect(); n.disconnect(); }, 9000); return g; }

  // --- Contact sounds ---
  step(p, s, power, side) {
    if (!this.ctx) return; this.log.steps++; const t = this.ctx.currentTime + 0.002, o = this.#spot({ x: p.x, y: p.y, z: p.z }, 1.5), v = rand(0.85, 1.15), g = 1.8 * (0.35 + 0.65 * power);
    if (s.kind === 'stone') {
      this.#burst(o, this.white, t, { f: 2300 * v, q: 1.2, gain: 0.55 * g, attack: 0.001, decay: 0.011 }); this.#tone(o, t, { f: 118 * v, drop: 2, gain: 0.26 * g, decay: 0.03 }); this.#burst(o, this.grit, t + 0.012, { f: 3600 * v, q: 0.9, gain: 1.0 * g, attack: 0.01, decay: 0.03 });
    } else if (s.kind === 'packed') {
      this.#tone(o, t, { f: 84 * v, drop: 1.8, gain: 0.17 * g, decay: 0.04 }); this.#burst(o, this.grit, t, { f: 2100 * v, q: 0.6, gain: 2.6 * g, attack: 0.004, decay: 0.045 }); this.#burst(o, this.white, t, { f: 900 * v, q: 0.7, gain: 0.26 * g, decay: 0.03 });
    } else {
      const deep = saturate(s.depth / 22), slip = s.kind === 'slip' ? 1 : 0;
      this.#tone(o, t, { f: lerp(70, 50, deep) * v, drop: 1.5, gain: 0.14 * g, attack: 0.008, decay: 0.045 });
      this.#burst(o, this.grit, t, { f: lerp(1750, 1050, deep) * v, f2: lerp(900, 520, deep) * v, q: 0.55, gain: 3.0 * g, attack: 0.018, decay: 0.05 + 0.02 * deep });
      this.#burst(o, this.white, t + 0.03, { f: lerp(3000, 2200, deep) * v, q: 0.4, gain: (0.13 + 0.09 * slip) * g, attack: 0.04, decay: 0.07 + 0.16 * slip });
      this.#burst(o, this.grit, t + 0.15 / (0.6 + power), { f: 1500 * v, q: 0.6, gain: 0.95 * g, attack: 0.03, decay: 0.04 }); // toe leaving
    }
  }
  slide(p, power) {
    if (!this.ctx) return; this.log.slides++; const t = this.ctx.currentTime + 0.05, o = this.#spot(p, 1.8);
    this.#burst(o, this.white, t, { f: 3400, f2: 1300, q: 0.5, gain: 0.10 * power, attack: 0.12, decay: 0.42 }); this.#burst(o, this.grit, t, { f: 1700, f2: 900, q: 0.5, gain: 0.22 * power, attack: 0.1, decay: 0.3 });
    this.#tone(o, t, { f: rand(82, 96), gain: 0.07 * power, attack: 0.18, decay: 0.3, type: 'triangle' }); // grains shearing together hum
  }
  /**
   * A tap travels down. Deep sand answers low, soft and long; thin sand over
   * bedrock knocks and returns a second beat from below; bare stone rings.
   */
  tap(p, s, power) {
    if (!this.ctx) return null; this.log.taps++; const t = this.ctx.currentTime + 0.002, o = this.#spot(p, 2.2), place = 0.84 + 0.36 * vnoise(p.x / 34, p.z / 34, 601), g = 0.35 + 0.65 * power, v = { kind: s.kind, depth: s.depth };
    if (s.kind === 'stone') {
      v.f = 395 * place; [[1, 0.24, 0.075], [2.71, 0.13, 0.05], [5.15, 0.07, 0.03], [8.4, 0.035, 0.018]].forEach(([m, a, d]) => this.#tone(o, t, { f: v.f * m, gain: a * g, attack: 0.001, decay: d }));
      this.#burst(o, this.white, t, { f: 3100, q: 0.8, gain: 0.28 * g, attack: 0.001, decay: 0.007 }); this.#tone(o, t, { f: 132 * place, drop: 1.6, gain: 0.22 * g, decay: 0.05 });
    } else {
      const deep = Math.pow(saturate(s.depth / 26), 0.6), slack = s.kind === 'slip' ? 0.82 : 1; v.f = lerp(178, 60, deep) * place * slack;
      this.#tone(o, t, { f: v.f, drop: 1.75, dropTime: 0.022 + 0.03 * deep, gain: 0.62 * g, attack: 0.003, decay: lerp(0.085, 0.33, deep) });
      this.#tone(o, t, { f: v.f * 2.32, drop: 1.3, gain: lerp(0.26, 0.13, deep) * g, attack: 0.002, decay: lerp(0.05, 0.14, deep) });
      this.#burst(o, this.grit, t, { f: lerp(2400, 1100, deep), q: 0.6, gain: 1.5 * g, attack: 0.002, decay: 0.04 }); this.#burst(o, this.white, t + 0.05, { f: 3800, f2: 2400, q: 0.4, gain: 0.10 * g, attack: 0.05, decay: 0.16 }); // grains falling back
      v.echo = (2 * s.depth) / 105 + 0.03; if (s.depth > 1.5 && s.depth < 40) this.#tone(o, t + v.echo, { f: v.f * 1.5, drop: 1.2, gain: 0.26 * g * Math.exp(-s.depth / 16), attack: 0.012, decay: 0.09 });
    }
    // Rock faces nearby throw the sound back.
    const r = outcropsNear(p.x, p.z, 420)[0]; if (r) { const d = Math.max(4, r.distance - r.radius * 0.7), back = this.#spot({ x: r.x, y: groundHeight(r.x, r.z), z: r.z }, 30, 1); v.wall = (2 * d) / SOUND_SPEED; this.#burst(back, this.brown, t + v.wall, { type: 'bandpass', f: v.f * 2.2, q: 1.4, gain: 0.5 * g * smoothstep(420, 20, d), attack: 0.006, decay: 0.09 }); }
    return (this.lastTap = v);
  }

  // --- Things that happen by themselves ---
  #call(player, near) { // glassy callers: a few falling pings, answered or not
    const a = rand(0, 6.28), d = rand(14, 70), x = near ? lerp(player.x, near.x, 0.2) + Math.cos(a) * d * 0.6 : player.x + Math.cos(a) * d, z = near ? lerp(player.z, near.z, 0.2) + Math.sin(a) * d * 0.6 : player.z + Math.sin(a) * d;
    const o = this.#spot({ x, y: groundHeight(x, z) + 0.2, z }, 5); const base = rand(1500, 2500), n = 2 + Math.floor(Math.random() * 5), gap = rand(0.07, 0.19); let t = this.ctx.currentTime + 0.05; this.log.calls++;
    for (let i = 0; i < n; i++) { const f = base * Math.pow(0.955, i); this.#tone(o, t, { f, gain: 0.05 * (1 - i / (n + 2)), attack: 0.004, decay: 0.05 }); this.#tone(o, t, { f: f * 2.76, gain: 0.014, attack: 0.002, decay: 0.022 }); t += gap * rand(0.9, 1.15); }
  }
  #boom(player) { // a far slip face letting go and singing
    const a = rand(0, 6.28), d = rand(500, 1100), x = player.x + Math.cos(a) * d, z = player.z + Math.sin(a) * d, o = this.#spot({ x, y: groundHeight(x, z), z }, 90, 1), t = this.ctx.currentTime + 0.1, f = rand(66, 92); this.log.booms++;
    for (const [m, g] of [[1, 0.5], [2.01, 0.16], [0.5, 0.3], [1.014, 0.35]]) { const osc = this.ctx.createOscillator(), gn = this.ctx.createGain(); osc.type = 'triangle'; osc.frequency.setValueAtTime(f * m * 0.94, t); osc.frequency.linearRampToValueAtTime(f * m, t + 3); osc.frequency.linearRampToValueAtTime(f * m * 0.9, t + 8); gn.gain.setValueAtTime(0, t); gn.gain.linearRampToValueAtTime(g * 0.6, t + 2.6); gn.gain.setTargetAtTime(0, t + 4, 1.1); osc.connect(gn).connect(o); osc.start(t); osc.stop(t + 8.6); }
  }

  /** The call of the Tinnin: air forced through a body two hundred metres long. */
  #groan(p, power) {
    const c = this.ctx, t = c.currentTime + 0.05, o = this.#spot(p, 60, 1), L = rand(4.5, 7), f = rand(33, 41), mix = c.createGain(), env = c.createGain(); (this.log.groans = (this.log.groans ?? 0) + 1);
    for (const [m, a, type] of [[1, 0.8, 'sawtooth'], [1.007, 0.6, 'sawtooth'], [2.02, 0.25, 'triangle'], [0.5, 0.6, 'sine']]) { const s = c.createOscillator(), g = c.createGain(); s.type = type; s.frequency.setValueAtTime(f * m * 0.8, t); s.frequency.linearRampToValueAtTime(f * m * 1.32, t + L * 0.35); s.frequency.linearRampToValueAtTime(f * m * 0.72, t + L); g.gain.value = a; s.connect(g).connect(mix); s.start(t); s.stop(t + L + 0.1); }
    const flap = c.createOscillator(), fg = c.createGain(); flap.frequency.setValueAtTime(13, t); flap.frequency.linearRampToValueAtTime(7, t + L); fg.gain.value = 0.35; flap.connect(fg).connect(env.gain); flap.start(t); flap.stop(t + L + 0.1);
    for (const [from, to, q, a] of [[120, 260, 3, 1.4], [340, 560, 5, 0.8], [900, 700, 4, 0.16]]) { const b = this.#filter('bandpass', from, q), g = c.createGain(); b.frequency.setValueAtTime(from, t); b.frequency.linearRampToValueAtTime(to, t + L * 0.4); b.frequency.linearRampToValueAtTime(from * 0.8, t + L); g.gain.value = a; mix.connect(b).connect(g).connect(env); }
    const out = c.createGain(); out.gain.setValueAtTime(0, t); out.gain.linearRampToValueAtTime(power, t + L * 0.3); out.gain.linearRampToValueAtTime(0, t + L); env.gain.value = 0.65; env.connect(out).connect(o);
  }
  #beast(t, T, player, p) {
    for (let e; (e = T.events.shift()); ) { this.score.mark(e); if (e === 'stir') { this.#tone(this.master, t + 0.4, { f: 31, gain: 0.5, attack: 1.4, decay: 1.6 }); } }
    const near = T.closeness, on = T.active ? 1 : 0; if (on) { this.#move(this.deep.panner, T.head.x, T.head.y, T.head.z, 0.15); const j = T.joints[Math.min(T.joints.length - 1, 10)]; this.#move(this.grind.panner, j.x, j.y, j.z, 0.15); const k = T.loud ?? j; this.#move(this.pour.panner, k.x, k.y, k.z, 0.2); }
    const heave = 0.7 + 0.6 * vnoise(t / 0.9, 2.2, 604); this.deep.gain.gain.setTargetAtTime(on * (0.9 + 1.5 * near) * heave, t, 0.4); this.grind.gain.gain.setTargetAtTime(on * near * 0.8 * heave, t, 0.3); this.pour.gain.gain.setTargetAtTime(on * smoothstep(0.35, 0.9, near) * 0.26 * heave, t, 0.4);
    this.subGain.gain.setTargetAtTime(0.15 * Math.pow(near, 1.4) * heave + 0.05 * smoothstep(0.35, 1, T.attention), t, 0.25); this.sub.frequency.setTargetAtTime(28 + 12 * near * heave, t, 0.3);
    if (on && near > 0.5 && T.offs[6] > 3 && t > this.nextGroan) { this.#groan(T.head, 0.9); this.nextGroan = t + rand(9, 15); }
  }
  /** Coat and knees going down on the sand. */
  kneel(p) { if (!this.ctx) return; const t = this.ctx.currentTime + 0.01, o = this.#spot(p, 1.4); this.#burst(o, this.white, t, { f: 900, q: 0.5, gain: 0.10, attack: 0.10, decay: 0.12 }); this.#burst(o, this.grit, t + 0.3, { f: 1200, q: 0.5, gain: 1.5, attack: 0.03, decay: 0.09 }); this.#tone(o, t + 0.3, { f: 62, drop: 1.5, gain: 0.12, decay: 0.05 }); }

  update(dt, { camera, player, wind, light, muted, volume, tinnin, drum, music = 0.7 }) {
    const c = this.ctx; if (!c || !this.master) return; const t = c.currentTime, L = c.listener, p = camera.position;
    this.master.gain.setTargetAtTime(muted ? 0 : volume * volume * 1.5, t, 0.12);
    const e = camera.matrixWorld.elements, fx = -e[8], fy = -e[9], fz = -e[10];
    if (L.positionX) { L.positionX.value = p.x; L.positionY.value = p.y; L.positionZ.value = p.z; L.forwardX.value = fx; L.forwardY.value = fy; L.forwardZ.value = fz; L.upX.value = e[4]; L.upY.value = e[5]; L.upZ.value = e[6]; }
    else { L.setPosition(p.x, p.y, p.z); L.setOrientation(fx, fy, fz, e[4], e[5], e[6]); }

    // Lee of a dune is quieter: compare our height with the ground upwind.
    this.scan -= dt;
    if (this.scan <= 0) {
      this.scan = 0.7; let ridge = 0; for (const d of [15, 35, 70]) ridge = Math.max(ridge, (groundHeight(p.x - wind.x * d, p.z - wind.z * d) - p.y) / d); this.shelterGoal = smoothstep(0.02, 0.34, ridge);
      const found = []; for (let i = 0; i < 18; i++) { const a = (i / 18) * 6.283 + rand(0, 0.3), d = i % 2 ? rand(10, 24) : rand(28, 60), x = p.x + Math.cos(a) * d, z = p.z + Math.sin(a) * d, f = sampleField(x, z); if (f.slip > 0.3 && f.rock < f.sand) found.push({ x, y: f.height, z, d }); }
      found.sort((a, b) => a.d - b.d); this.sand.forEach((v, i) => { const s = found[i * 2] ?? found[i]; v.goal = s ? 1 : 0; if (s) this.#move(v.panner, s.x, s.y, s.z, 0.5); });
      this.near = outcropsNear(p.x, p.z, 700)[0] ?? null; const nearness = this.near ? smoothstep(320, 40, this.near.distance - this.near.radius * 0.6) : 0; this.nearness = nearness; this.send.gain.setTargetAtTime(0.07 + 0.38 * nearness, t, 0.6);
      if (this.near) { const y = groundHeight(this.near.x, this.near.z) + 6; this.#move(this.stone.panner, this.near.x, y, this.near.z, 0.5); this.#move(this.stone2.panner, this.near.x + 30, y + 8, this.near.z - 20, 0.5); }
    }
    this.shelter = (this.shelter ?? 0) + ((this.shelterGoal ?? 0) - (this.shelter ?? 0)) * damp(1.2, dt);
    const vx = wind.x * wind.speed - player.velocity.x, vz = wind.z * wind.speed - player.velocity.z, rel = Math.hypot(vx, vz) * (1 - 0.6 * this.shelter), a = Math.atan2(-vz, -vx), force = saturate(rel / 12), gust = wind.gust;
    this.air.forEach((v, i) => { const b = a + v.offset + Math.sin(t * 0.23 + i * 2) * 0.35; this.#move(v.panner, p.x + Math.cos(b) * 5, p.y + 1 + i * 0.6, p.z + Math.sin(b) * 5, 0.1); const wob = 0.75 + 0.5 * vnoise(t / (1.3 + i * 0.7), i * 9.1, 602); v.filter.frequency.setTargetAtTime(v.base * (0.65 + 1.25 * force) * wob, t, 0.18); v.gain.gain.setTargetAtTime([1.5, 0.62, 0.5][i] * (0.17 + 1.25 * Math.pow(force, 1.5)) * wob, t, 0.2); });
    this.ear.gain.gain.setTargetAtTime(0.75 * Math.pow(force, 2.1) * (0.6 + 0.8 * vnoise(t / 0.21, 4.4, 603)), t, 0.05); this.whisper.gain.gain.setTargetAtTime(0.028 * Math.pow(gust, 1.4) * (1 - 0.5 * this.shelter), t, 0.25);
    for (const v of this.sand) { v.gain.gain.setTargetAtTime(v.goal * (0.012 + 0.34 * Math.pow(gust, 1.5)), t, 0.5); v.filter.frequency.setTargetAtTime(3300 + 2200 * gust, t, 0.3); }
    const hollow = (this.nearness ?? 0) * Math.pow(force, 1.6); this.stone.gain.gain.setTargetAtTime(2.4 * hollow, t, 0.5); this.stone.filter.frequency.setTargetAtTime(330 + 150 * force + 30 * Math.sin(t * 0.7), t, 0.4); this.stone2.gain.gain.setTargetAtTime(1.3 * hollow * gust, t, 0.5); this.stone2.filter.frequency.setTargetAtTime(560 + 210 * gust, t, 0.4);

    // A storm is heard coming: low and wide from upwind, then everywhere.
    const roar = Math.pow(wind.near, 2.2) * (1 - 0.45 * wind.inside); this.#move(this.roar.panner, p.x - wind.x * lerp(90, 14, wind.inside), p.y + 14, p.z - wind.z * lerp(90, 14, wind.inside), 0.4); this.roar.gain.gain.setTargetAtTime(1.5 * roar * (0.75 + 0.5 * vnoise(t / 1.9, 6.6, 605)), t, 0.4); this.roar.filter.frequency.setTargetAtTime(120 + 130 * wind.near, t, 0.6);
    this.pelt.gain.gain.setTargetAtTime(0.10 * wind.inside * (0.35 + 1.1 * vnoise(t / 0.35, 8.8, 606)), t, 0.08);
    if (tinnin) this.#beast(t, tinnin, player, p);
    if (drum) { if (drum.kneel > 0.12 && !this.down) { this.down = true; this.kneel(player.position); } else if (drum.kneel < 0.05) this.down = false; if (tinnin) this.score.update(dt, { volume: music, light, wind, drum, tinnin }); }

    if (t > this.nextCall) { const chance = (tinnin?.active ? 0 : 1) * light.night * (0.25 + 0.75 * (this.nearness ?? 0)) * (1 - 0.7 * gust); if (Math.random() < chance) this.#call(p, this.near && this.nearness > 0.1 ? this.near : null); this.nextCall = t + rand(1.5, 9); }
    if (t > this.nextBoom) { this.#boom(p); this.nextBoom = t + rand(70, 200); }
  }
  /** Loudness right now, for tests: RMS and the strongest frequency. */
  listen() { const d = new Float32Array(2048), f = new Float32Array(1024); this.meter.getFloatTimeDomainData(d); this.meter.getFloatFrequencyData(f); let s = 0, m = 0; for (const v of d) s += v * v; for (let i = 1; i < f.length; i++) if (f[i] > f[m]) m = i; return { rms: Math.sqrt(s / d.length), peakHz: (m * this.ctx.sampleRate) / 2048 }; }
}
