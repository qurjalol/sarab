/**
 * The music of Sarab: composed as you walk. It never stops and never
 * comes back to a beginning, so there is no seam to hear.
 *
 * Instruments are built from oscillators and breath noise: a ney, a duduk, a
 * few wordless voices, a frame drum and a bed of drones. Each walk makes up
 * its own short motifs in one of three old modes, then plays them back varied:
 * shifted, turned over, cut short, ornamented. Under them lies a carpet of long chords,
 * each begun well before the last has faded, that sounds from the first step
 * until the end whatever else goes on. What is played over it, and how often, follows the hour, the weather, the traveller's
 * own drumming and the thing under the sand.
 */
import { clamp, damp, lerp, saturate } from '../core/noise.js';

const rand = (a, b) => a + Math.random() * (b - a), pick = (a) => a[Math.floor(Math.random() * a.length)];
/** Steps in cents above the tonic. The flat, "in-between" seconds are intended. */
export const MODES = { hijaz: [0, 100, 400, 500, 700, 800, 1000], bayati: [0, 150, 300, 500, 700, 800, 1000], saba: [0, 150, 300, 400, 700, 800, 1000] };
const TONIC = 73.42; // D2

export class Score {
  constructor(ctx, out, noise) {
    const c = (this.c = ctx); this.noise = noise; this.level = c.createGain(); this.level.gain.value = 0; this.level.connect(out);
    this.dry = c.createGain(); this.dry.gain.value = 0.62; this.dry.connect(this.level); this.wet = c.createGain(); this.wet.gain.value = 0.85;
    const hall = c.createConvolver(); hall.buffer = this.#hall(); const dark = c.createBiquadFilter(); dark.type = 'lowpass'; dark.frequency.value = 3600; this.wet.connect(hall).connect(dark).connect(this.level);
    const wave = (a) => { const re = new Float32Array(a.length + 1), im = new Float32Array(a.length + 1); a.forEach((v, i) => { im[i + 1] = v; }); return c.createPeriodicWave(re, im); };
    this.waves = { duduk: wave([1, 0.62, 0.50, 0.30, 0.21, 0.12, 0.085, 0.05, 0.03, 0.02]), ney: wave([1, 0.36, 0.17, 0.06, 0.035, 0.012]), voice: wave([1, 0.7, 0.5, 0.42, 0.33, 0.27, 0.22, 0.18, 0.14, 0.11, 0.09, 0.07, 0.05, 0.04, 0.03]) };
    this.key = 0; this.mode = pick(['hijaz', 'bayati']); this.#compose(); this.next = c.currentTime + rand(6, 9); this.carpetAt = c.currentTime + 0.05; this.chord = -1; this.last = ''; this.changeAt = c.currentTime + rand(150, 260); this.pulseAt = 0; this.beat = 0; this.tension = 0; this.log = [];
    this.#drones(); this.#carpet(); this.timer = setInterval(() => this.#carpet(), 700); // its own clock: a slow frame or a hidden window cannot leave a gap
  }

  /** Keep the carpet laid a good way ahead of the ear. */
  #carpet() {
    const c = this.c, chords = [[0, 4, 7], [0, 3, 7], [-3, 0, 4], [0, 4, 9], [-1, 3, 7], [0, 2, 4]]; if (this.carpetAt < c.currentTime) this.carpetAt = c.currentTime + 0.05; // after the computer has slept
    while (this.carpetAt < c.currentTime + 14) {
      const T = this.tension ?? 0; let k = Math.floor(Math.random() * chords.length); if (k === this.chord) k = (k + 1) % chords.length; this.chord = k; const L = rand(17, 23);
      this.pad(this.carpetAt, L, T > 0.5 ? [0, 1, 4] : chords[k], { dark: T, first: !this.laid }); this.laid = (this.laid ?? 0) + 1; this.carpetAt += L * rand(0.42, 0.5);
    }
  }
  /** A long chord of bowed, breathy strings that opens and closes like a slow tide. */
  pad(at, length, degrees, { dark = 0, first = false } = {}) {
    const c = this.c, env = c.createGain(), tone = c.createBiquadFilter(), srcs = []; tone.type = 'lowpass'; tone.Q.value = 0.4; const open = lerp(rand(620, 900), 420, dark); tone.frequency.setValueAtTime(260, at); tone.frequency.linearRampToValueAtTime(open, at + length * 0.45); tone.frequency.linearRampToValueAtTime(240, at + length);
    degrees.forEach((d, i) => { const f = this.pitch(d, 1), place = c.createStereoPanner(), g = c.createGain(); place.pan.value = lerp(-0.6, 0.6, i / Math.max(1, degrees.length - 1)); g.gain.value = [1, 0.72, 0.5][i] ?? 0.5;
      for (const cents of [-6, 5]) { const o = c.createOscillator(); o.setPeriodicWave(this.waves.duduk); o.frequency.value = f; o.detune.value = cents + rand(-2, 2); o.connect(g); srcs.push(o); }
      const l = c.createOscillator(), depth = c.createGain(); l.frequency.value = rand(0.11, 0.24); depth.gain.value = 0.24; l.connect(depth).connect(g.gain); srcs.push(l); g.connect(place).connect(tone); });
    const v = 0.052, inn = first ? 0.12 : 0.45; env.gain.setValueAtTime(0, at); env.gain.setValueCurveAtTime(Float32Array.from({ length: 24 }, (_, i) => v * Math.sin((i / 23) * Math.PI / 2)), at, length * inn); env.gain.setValueCurveAtTime(Float32Array.from({ length: 24 }, (_, i) => v * Math.cos((i / 23) * Math.PI / 2)), at + length * 0.52, length * 0.46); // equal-power, so two overlapping chords keep one level
    tone.connect(env); env.connect(this.wet); const near = c.createGain(); near.gain.value = 0.7; env.connect(near).connect(this.dry); srcs.forEach((o) => { o.start(at); o.stop(at + length); }); srcs[0].onended = () => { env.disconnect(); near.disconnect(); };
  }
  #hall() { const c = this.c, n = Math.floor(c.sampleRate * 5.2), b = c.createBuffer(2, n, c.sampleRate); for (let ch = 0; ch < 2; ch++) { const d = b.getChannelData(ch); let l = 0; for (let i = 0; i < n; i++) { const t = i / c.sampleRate; l += (Math.random() * 2 - 1 - l) * lerp(0.6, 0.06, saturate(t / 3)); d[i] = l * Math.exp(-t * 1.25) * Math.min(1, t / 0.035) * 0.34; } } return b; }

  // --- Melody -------------------------------------------------------------
  /** Three short ideas that this walk will keep returning to. */
  #compose() {
    this.motifs = Array.from({ length: 3 }, () => { let d = pick([0, 0, 2, 4]); const n = 3 + Math.floor(Math.random() * 3), notes = []; for (let i = 0; i < n; i++) { notes.push([d, pick([1, 1, 1.5, 2, 0.5])]); d = clamp(d + pick([-1, -1, 1, 1, 2, -2, 3]), -2, 7); } return notes; });
  }
  pitch(degree, octave = 2) { const m = MODES[this.mode], o = Math.floor(degree / 7), k = ((degree % 7) + 7) % 7; return TONIC * 2 ** (octave + o + (m[k] + this.key * 100) / 1200); }
  /** One motif, varied, and brought to rest on the tonic or the fifth. */
  #vary() {
    let m = pick(this.motifs).map((n) => [...n]); const turn = Math.random();
    if (turn < 0.25) { const k = pick([-1, 1, 2]); m.forEach((n) => { n[0] += k; }); } else if (turn < 0.42) { const a = m[0][0]; m.forEach((n) => { n[0] = a - (n[0] - a); }); } else if (turn < 0.55) m = m.slice(0, 2 + Math.floor(Math.random() * 2)); else if (turn < 0.68) m = [...m, ...m.slice(1, 3).map(([d, l]) => [d - 1, l * 0.8])];
    m.forEach((n) => { n[0] = clamp(n[0], -3, 8); }); const rest = pick([0, 0, 0, 4]); const before = m[m.length - 1][0]; if (Math.abs(before - rest) > 2) m.push([rest + Math.sign(before - rest), 0.7]); m.push([rest, rand(3, 4.6)]); return m;
  }

  /** One breath: a single sounding tube whose pitch and pressure are drawn note by note. */
  breath(kind, at, notes, { beat = 0.9, octave = kind === 'ney' ? 3 : 2, gain = 1, pan = 0 } = {}) {
    const c = this.c, ney = kind === 'ney', o = c.createOscillator(), o2 = c.createOscillator(), amp = c.createGain(), tone = c.createBiquadFilter(), body = c.createBiquadFilter(), place = c.createStereoPanner(); place.pan.value = pan;
    o.setPeriodicWave(this.waves[kind]); o2.setPeriodicWave(this.waves[kind]); o2.detune.value = ney ? 3 : -5; const second = c.createGain(); second.gain.value = 0.3;
    tone.type = 'lowpass'; tone.Q.value = 0.6; body.type = 'peaking'; body.frequency.value = ney ? 950 : 520; body.Q.value = 1.1; body.gain.value = ney ? 3 : 8; amp.gain.value = 0;
    const wind = c.createBufferSource(); wind.buffer = this.noise; wind.loop = true; const near = c.createBiquadFilter(); near.type = 'bandpass'; near.Q.value = ney ? 5 : 2.5; const hiss = c.createGain(); hiss.gain.value = ney ? 0.30 : 0.05; const air = c.createBiquadFilter(); air.type = 'bandpass'; air.frequency.value = 3400; air.Q.value = 0.5; const airy = c.createGain(); airy.gain.value = ney ? 0.030 : 0.006;
    const lfo = c.createOscillator(), depth = c.createGain(), trem = c.createGain(); lfo.frequency.value = ney ? rand(4.8, 5.5) : rand(4.1, 4.8); depth.gain.value = 0; trem.gain.value = 0; lfo.connect(depth); depth.connect(o.detune); depth.connect(o2.detune);
    const drift = c.createOscillator(), wander = c.createGain(); drift.frequency.value = rand(0.13, 0.3); wander.gain.value = 5; drift.connect(wander); wander.connect(o.detune);
    o.connect(tone); o2.connect(second).connect(tone); tone.connect(body).connect(amp); wind.connect(near).connect(hiss).connect(amp); wind.connect(air).connect(airy).connect(amp); lfo.connect(trem).connect(amp.gain);
    amp.connect(place); place.connect(this.dry); place.connect(this.wet);
    const top = (ney ? 0.13 : 0.115) * gain; let t = at; const first = this.pitch(notes[0][0], octave);
    for (const x of [o.frequency, o2.frequency]) x.setValueAtTime(first * (ney ? 0.955 : 0.93), at); near.frequency.setValueAtTime(first, at); amp.gain.setValueAtTime(0, at); tone.frequency.setValueAtTime(700, at);
    notes.forEach(([deg, len], i) => {
      const f = this.pitch(deg, octave), L = len * beat * rand(0.92, 1.1), lastOne = i === notes.length - 1, prev = i ? this.pitch(notes[i - 1][0], octave) : f; const glide = i === 0 ? 0.09 : pick([0.02, 0.03, 0.07]) * (ney ? 1 : 1.4), orn = i && L > 0.6 ? Math.random() : 1;
      const go = (x, when, k) => { o.frequency.setTargetAtTime(x, when, k); o2.frequency.setTargetAtTime(x, when, k); near.frequency.setTargetAtTime(x, when, k); };
      if (orn < 0.26) { go(this.pitch(deg + 1, octave), t, 0.012); go(f, t + 0.085, 0.016); } // a quick step from above
      else if (orn < 0.40) { go(f, t, glide); go(this.pitch(deg + 1, octave), t + 0.20, 0.014); go(f, t + 0.29, 0.016); go(this.pitch(deg - 1, octave), t + 0.40, 0.014); go(f, t + 0.49, 0.02); } // a turn
      else go(f, t, prev === f ? 0.01 : glide);
      const v = top * rand(0.75, 1) * (lastOne ? 0.92 : 1), soft = ney ? 0.055 : 0.09; amp.gain.setTargetAtTime(v * 0.62, t, 0.02); amp.gain.setTargetAtTime(v, t + 0.05, soft); amp.gain.setTargetAtTime(v * 0.72, t + L * 0.55, L * 0.3);
      tone.frequency.setTargetAtTime(f * (ney ? 4.2 : 5.2) + 500, t, 0.08); tone.frequency.setTargetAtTime(f * (ney ? 2.6 : 3.0) + 300, t + L * 0.6, L * 0.3);
      depth.gain.setTargetAtTime(2, t, 0.03); if (L > 0.8) { depth.gain.setTargetAtTime(ney ? 17 : 21, t + L * 0.35, L * 0.22); trem.gain.setTargetAtTime(v * 0.10, t + L * 0.35, L * 0.2); }
      if (lastOne) { amp.gain.setTargetAtTime(0, t + L * 0.72, L * 0.13); trem.gain.setTargetAtTime(0, t + L * 0.72, L * 0.1); o.detune.setTargetAtTime(-28, t + L * 0.78, L * 0.12); }
      t += L;
    });
    const end = t + 1.2; for (const s of [o, o2, wind, lfo, drift]) { s.start(at, s === wind ? Math.random() * 2 : undefined); s.stop(end); } o.onended = () => { place.disconnect(); }; return t;
  }

  /** Voices without words: throats opening and closing on one or two notes. */
  voices(at, length, degrees, { octave = 1, gain = 1, dark = 0 } = {}) {
    const c = this.c; degrees.forEach((d, i) => {
      const f = this.pitch(d, octave), sum = c.createGain(), env = c.createGain(), place = c.createStereoPanner(); place.pan.value = degrees.length > 1 ? lerp(-0.7, 0.7, i / (degrees.length - 1)) : 0; const srcs = [];
      for (let k = 0; k < 3; k++) { const o = c.createOscillator(); o.setPeriodicWave(this.waves.voice); o.frequency.setValueAtTime(f * 0.985, at); o.frequency.setTargetAtTime(f, at + 0.5, 1.1); o.detune.value = rand(-13, 13); const l = c.createOscillator(), g = c.createGain(); l.frequency.value = rand(3.6, 5.2); g.gain.value = rand(5, 12); l.connect(g).connect(o.detune); o.connect(sum); srcs.push(o, l); }
      for (const [from, to, q, a] of [[330 - 60 * dark, 610 - 230 * dark, 7, 1], [760, 1080 - 320 * dark, 9, 0.55], [2400, 2650, 10, 0.10]]) { const b = c.createBiquadFilter(), g = c.createGain(); b.type = 'bandpass'; b.Q.value = q; b.frequency.setValueAtTime(from, at); b.frequency.linearRampToValueAtTime(to, at + length * 0.5); b.frequency.linearRampToValueAtTime(from * 0.95, at + length); g.gain.value = a; sum.connect(b).connect(g).connect(env); }
      const v = 0.66 * gain / Math.sqrt(degrees.length); env.gain.setValueAtTime(0, at); env.gain.linearRampToValueAtTime(v, at + length * 0.42); env.gain.setValueAtTime(v, at + length * 0.55); env.gain.linearRampToValueAtTime(0, at + length); env.connect(place); place.connect(this.wet); const near = c.createGain(); near.gain.value = 0.35; place.connect(near).connect(this.dry);
      srcs.forEach((s) => { s.start(at); s.stop(at + length + 0.1); }); srcs[0].onended = () => { place.disconnect(); near.disconnect(); };
    }); return at + length;
  }

  /** Frame drum. `low` is the open centre stroke, otherwise the dry edge. */
  skin(at, low, gain = 1) {
    const c = this.c, g = c.createGain(), o = c.createOscillator(), n = c.createBufferSource(), nf = c.createBiquadFilter(), ng = c.createGain(); n.buffer = this.noise; nf.type = 'bandpass'; const f = low ? rand(58, 63) : rand(228, 246);
    o.frequency.setValueAtTime(f * (low ? 1.9 : 1.25), at); o.frequency.setTargetAtTime(f, at, low ? 0.030 : 0.010); g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime((low ? 0.40 : 0.055) * gain, at + 0.004); g.gain.setTargetAtTime(0, at + 0.01, low ? 0.24 : 0.045);
    nf.frequency.value = low ? 420 : 2300; nf.Q.value = 0.7; ng.gain.setValueAtTime(0, at); ng.gain.linearRampToValueAtTime((low ? 0.11 : 0.10) * gain, at + 0.002); ng.gain.setTargetAtTime(0, at + 0.004, low ? 0.035 : 0.022);
    o.connect(g); n.connect(nf).connect(ng); for (const x of [g, ng]) { x.connect(this.dry); x.connect(this.wet); } o.start(at); n.start(at, Math.random() * 2); o.stop(at + 1.8); n.stop(at + 0.4); o.onended = () => { g.disconnect(); ng.disconnect(); };
  }

  #drones() {
    const c = this.c; this.bed = [[0, 0.5, 'triangle', 1], [0.05, 1, 'sawtooth', 0.32], [-0.06, 1, 'sawtooth', 0.32], [7.02, 1, 'sawtooth', 0.20], [1.0, 1, 'sawtooth', 0]].map(([semi, oct, type, a]) => { const o = c.createOscillator(), g = c.createGain(), f = c.createBiquadFilter(); o.type = type; f.type = 'lowpass'; f.frequency.value = 160; f.Q.value = 1.5; g.gain.value = 0; o.frequency.value = TONIC * oct * 2 ** (semi / 12); o.connect(f).connect(g); g.connect(this.wet); g.connect(this.dry); o.start(); return { o, g, f, a, semi, oct }; });
  }

  // --- What to play next ---------------------------------------------------
  #scene(now, s) {
    const night = s.night, day = 1 - night, list = [];
    if (s.presence > 0.35) list.push(['deep', 3], ['choir', 3]);
    else if (s.storm > 0.5) list.push(['choir', 2], ['murmur', 2]);
    else list.push(['ney', 1 + 1.6 * day + 1.2 * s.low], ['duduk', 1 + 1.6 * night + 1.4 * s.low], ['answer', 0.9 + 0.8 * s.low], ['choir', 0.5 + 0.9 * night], ['skins', 0.5 + s.attention * 2], ['murmur', 0.7]);
    const free = list.filter(([k]) => k !== this.last), total = free.reduce((a, [, w]) => a + w, 0); let r = Math.random() * total, kind = free[0][0]; for (const [k, w] of free) { if ((r -= w) <= 0) { kind = k; break; } }
    this.last = kind; const end = this.play(kind, now + 0.25, s), calm = 1 - Math.max(s.presence, s.drumming * 0.6, s.storm * 0.4); this.next = end + rand(2, 5) + calm * rand(3, 14); return kind;
  }
  /** Plays one scene and returns when it ends. */
  play(kind, t, s = { night: 0, presence: 0, attention: 0 }) {
    this.log.push(kind); if (this.log.length > 40) this.log.shift(); const slow = rand(0.85, 1.15);
    if (kind === 'ney') { let e = this.breath('ney', t, this.#vary(), { beat: 0.82 * slow, pan: rand(-0.4, 0.4) }); if (Math.random() < 0.65) e = this.breath('ney', e + rand(0.6, 1.8), this.#vary(), { beat: 0.9 * slow, gain: 0.85, octave: Math.random() < 0.3 ? 2 : 3 }); return e; }
    if (kind === 'duduk') { this.#held(t, 15); let e = this.breath('duduk', t + 1.4, this.#vary(), { beat: 1.15 * slow }); if (Math.random() < 0.7) e = this.breath('duduk', e + rand(0.4, 1.4), this.#vary(), { beat: 1.2 * slow, gain: 0.9 }); return e; }
    if (kind === 'answer') { const a = this.breath('duduk', t, this.#vary(), { beat: 1.05 * slow, pan: -0.35 }), b = this.breath('ney', a - rand(0.2, 1), this.#vary(), { beat: 0.9 * slow, pan: 0.4, gain: 0.8 }); return Math.random() < 0.5 ? this.breath('duduk', b + 0.2, this.#vary().slice(-2), { beat: 1.2, pan: -0.35, gain: 0.8 }) : b; }
    if (kind === 'choir') { const rub = s.presence > 0.35 || s.storm > 0.5 ? [0, 1, 4] : pick([[0, 4], [0, 3], [0, 4, 7]]), L = rand(10, 15); this.voices(t, L, rub, { dark: s.presence, gain: 0.8 + 0.5 * (s.presence ?? 0) }); return this.voices(t + L * 0.7, L * 0.9, [rub[0] - 1, rub[1]], { dark: 0.6, gain: 0.7 }); }
    if (kind === 'skins') { const step = rand(0.30, 0.36), cycle = pick([[1, 0, 0, 2, 0, 0, 1, 0, 2, 0], [1, 0, 0, 0, 2, 0, 0, 1, 0, 0, 2, 2], [1, 0, 2, 0, 0, 1, 0]]); let u = t; for (let k = 0; k < 4; k++) { const fade = Math.sin((Math.PI * (k + 0.8)) / 4.6); for (const h of cycle) { if (h && Math.random() < 0.9) this.skin(u + rand(-0.012, 0.012), h === 1, fade * rand(0.55, 0.85)); u += step; } } return u; }
    if (kind === 'deep') { const e = this.breath('duduk', t, this.#vary(), { beat: 1.5, octave: 1, gain: 1.35 }); this.voices(t + 1, 11, [0, 1], { octave: 0, dark: 1, gain: 1.3 }); return Math.max(e, t + 10); }
    this.voices(t, rand(8, 12), [pick([0, 4])], { octave: 2, dark: 0.35, gain: 0.45 }); return t + 9; // murmur
  }
  /** The second duduk, holding the tonic under the first. */
  #held(t, length) { this.breath('duduk', t, [[0, length]], { beat: 1, octave: 1, gain: 0.36, pan: 0.3 }); }

  update(dt, { volume, light, wind, drum, tinnin }) {
    this.#carpet(); const now = this.c.currentTime, s = (this.state = { night: light.night, low: saturate(1 - Math.abs(light.night - 0.5) * 2.2), storm: Math.max(wind.inside, wind.near * 0.7), drumming: drum.kneel, attention: tinnin.attention, presence: tinnin.active ? Math.max(0.4, tinnin.closeness) : tinnin.closeness });
    this.level.gain.setTargetAtTime(volume * volume * 1.25 * (1 + 0.45 * wind.inside), now, 0.3);
    if (now > this.changeAt && s.presence < 0.1) { this.changeAt = now + rand(150, 280); this.mode = pick(Object.keys(MODES).filter((m) => m !== this.mode)); this.key = pick([-2, 0, 0, 3]); if (Math.random() < 0.5) this.#compose(); }
    if (s.presence > 0.3 && this.mode !== 'saba') { this.mode = 'saba'; this.changeAt = now + 120; }
    // The drones breathe slowly, and lean in when something is listening.
    const want = Math.max(s.presence, s.attention * 0.75, s.storm * 0.55); this.tension += (want - this.tension) * damp(0.25, dt); const T = this.tension, sway = 0.5 + 0.5 * Math.sin(now * 0.071) * Math.sin(now * 0.029 + 1);
    this.bed.forEach((b, i) => { const rub = i === 4; b.g.gain.setTargetAtTime(rub ? 0.10 * Math.max(0, T - 0.45) : b.a * (0.045 + 0.050 * sway * (0.5 + 0.5 * s.night) + 0.13 * T), now, 1.2); b.f.frequency.setTargetAtTime(125 + 120 * sway + 330 * T, now, 1); b.o.frequency.setTargetAtTime(TONIC * b.oct * 2 ** ((b.semi + this.key) / 12), now, 2.5); });
    // A slow pulse while it is near, quickening as it closes in.
    if (s.presence > 0.3) { if (now > this.pulseAt - 0.15) { const at = Math.max(now + 0.02, this.pulseAt), gap = lerp(1.5, 0.72, saturate(s.presence)); this.skin(at, true, 0.35 + 0.6 * s.presence); if (this.beat % 4 === 2) this.skin(at + gap * 0.5, true, 0.25 + 0.3 * s.presence); if (s.presence > 0.6 && this.beat % 2) this.skin(at + gap * 0.75, false, 0.5); this.beat++; this.pulseAt = at + gap; } } else this.pulseAt = 0;
    if (now > this.next && now - (this.quietSince ?? -99) > 0) this.#scene(now, s);
  }
  /** Something happened under the sand. */
  mark(event) {
    const t = this.c.currentTime + 0.05; if (event === 'stir') this.voices(t, 9, [0, 1], { octave: 0, dark: 1, gain: 1.1 });
    if (event === 'coming') { this.mode = 'saba'; this.voices(t + 1, 14, [0, 1, 4], { octave: 1, dark: 0.8, gain: 1.2 }); this.next = t + 11; }
    if (event === 'gone') { this.next = t + 20; this.breath('ney', t + 7, [[4, 1.4], [3, 0.8], [1, 0.8], [0, 4.5]], { beat: 1.1, gain: 0.8 }); }
  }
}
