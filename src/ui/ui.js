import '@fontsource-variable/anybody/wdth.css';
import './style.css';
import { TIERS } from '../core/quality.js';
import { clamp, smoothstep, wrapAngle } from '../core/noise.js';

const $ = (q) => document.querySelector(q);
const TAU = Math.PI * 2;
const STORE = 'sarab.settings', OLD_STORE = 'ondesh.settings'; // the first name this world had

export const settings = Object.assign(
  { volume: 0.8, music: 0.7, muted: false, words: 'some', dayMinutes: 30, stormMinutes: 3, look: 1, tier: null },
  (() => { try { return JSON.parse(localStorage.getItem(STORE) ?? localStorage.getItem(OLD_STORE)) ?? {}; } catch { return {}; } })(),
);
export const save = () => { try { localStorage.setItem(STORE, JSON.stringify(settings)); } catch { /* private window */ } };

const hours = (t) => {
  const names = [[0.04, 'deep night'], [0.2, 'before dawn'], [0.245, 'first light'], [0.3, 'sunrise'], [0.45, 'morning'], [0.55, 'high sun'], [0.69, 'afternoon'], [0.755, 'sundown'], [0.81, 'dusk'], [0.96, 'night'], [1.01, 'deep night']];
  return names.find(([e]) => t < e)[1];
};

export class Interface {
  /** hooks: enter, resume, pause, setTier, setView, isThird, clock */
  constructor(hooks) {
    this.hooks = hooks; this.filament = $('#filament'); this.fx = this.filament.getContext('2d'); this.showUntil = 0; this.level = 0;
    this.enter = $('#enter'); this.enter.addEventListener('click', () => { document.body.classList.add('walking'); hooks.enter(); });
    this.#buildStrata();
  }
  ready() { const chip = this.hooks.chip(); if (/intel|uhd|iris/i.test(chip) && !/arc/i.test(chip)) $('#chip').textContent = `Your browser is drawing with ${chip}, a low-power chip. ${/^(localhost|127\.)/.test(location.hostname) ? 'If this computer has a second graphics card, close this and open Play Sarab instead: it runs far smoother.' : 'If this computer has a second graphics card, it will run far smoother there. In Windows: Settings, System, Display, Graphics, add your browser and choose High performance, then restart it.'}`; this.enter.disabled = false; this.enter.firstElementChild.textContent = 'Step onto the sand'; this.enter.focus({ preventScroll: true }); }
  fault(message) { const w = $('#whisper'); w.textContent = message; w.classList.add('on', 'fault'); }
  whisper(text, seconds = 1.8) { const w = $('#whisper'); w.textContent = text; w.classList.add('on'); clearTimeout(this.wt); this.wt = setTimeout(() => w.classList.remove('on'), seconds * 1000); }
  /** A line of text that comes and goes by itself, low on the screen. */
  verse(text) { const v = $('#verse'); v.textContent = text; v.classList.add('on'); clearTimeout(this.vt); this.vt = setTimeout(() => v.classList.remove('on'), 5200 + text.length * 45); }
  hush() { $('#verse').classList.remove('on'); }
  get busy() { return this.open || performance.now() < this.showUntil || $('#whisper').classList.contains('on') || $('#verse').classList.contains('on'); }
  get open() { return !this.strata.hidden; }

  // --- The filament: a thread of horizon that shows where things hang in the sky ---
  show(seconds) { this.showUntil = Math.max(this.showUntil, performance.now() + seconds * 1000); }
  drawFilament(held, yaw, clock, wind) {
    const on = held || performance.now() < this.showUntil; this.filament.classList.toggle('on', on);
    this.level += ((on ? 1 : 0) - this.level) * 0.06; if (this.level < 0.01) return;
    const c = this.filament, r = devicePixelRatio || 1, W = c.clientWidth, H = c.clientHeight, g = this.fx;
    if (c.width !== Math.round(W * r)) { c.width = Math.round(W * r); c.height = Math.round(H * r); }
    g.setTransform(r, 0, 0, r, 0, 0); g.clearRect(0, 0, W, H);
    const base = H * 0.66, span = Math.PI * 1.1, heading = Math.atan2(-Math.cos(yaw), -Math.sin(yaw)); // angle in the xz plane
    const place = (angle) => { const d = wrapAngle(angle - heading); return { x: W / 2 + (d / span) * W, d, a: 1 - smoothstep(span * 0.34, span * 0.5, Math.abs(d)) }; };
    const curve = (x) => { const k = (x / W) * 2 - 1; return base + k * k * 9; };
    g.shadowColor = 'rgba(8,10,12,.7)'; g.shadowBlur = 6; g.lineWidth = 1;
    const line = g.createLinearGradient(0, 0, W, 0); line.addColorStop(0, 'rgba(240,228,209,0)'); line.addColorStop(0.5, 'rgba(240,228,209,.85)'); line.addColorStop(1, 'rgba(240,228,209,0)');
    g.strokeStyle = line; g.beginPath(); for (let x = 0; x <= W; x += 6) g.lineTo(x, curve(x)); g.stroke();
    // Bearings: one to four strokes, sunrise side first.
    for (let i = 0; i < 16; i++) { const p = place((i / 16) * TAU); if (p.a <= 0) continue; g.globalAlpha = p.a * 0.9; g.strokeStyle = '#f0e4d1'; const y = curve(p.x), n = i % 4 ? 0 : i / 4 + 1; g.beginPath(); if (!n) { g.moveTo(p.x, y); g.lineTo(p.x, y + (i % 2 ? 3 : 6)); } else for (let k = 0; k < n; k++) { const x = p.x + (k - (n - 1) / 2) * 4.5; g.moveTo(x, y + 2); g.lineTo(x, y + 14); } g.stroke(); }
    // Wind: motes sliding the way the air goes.
    const w = place(Math.atan2(wind.z, wind.x)), dir = Math.sin(w.d); g.fillStyle = '#f0e4d1';
    for (let i = 0; i < 26; i++) { const u = (((i * 0.6180339 + performance.now() * 0.00002 * wind.speed * dir) % 1) + 1) % 1, x = u * W, k = 1 - Math.abs(u * 2 - 1); g.globalAlpha = k * clamp(wind.speed / 9, 0.12, 0.8) * 0.8; g.fillRect(x, curve(x) + 20 + ((i * 7) % 12), 2 + Math.abs(dir) * wind.speed * 0.7, 1); }
    const bead = (v, size, fill, ring) => { const p = place(Math.atan2(v.z, v.x)); if (p.a <= 0) return; const e = Math.asin(clamp(v.y, -1, 1)), y = curve(p.x) - (e / (Math.PI / 2)) * base * 0.92; const under = v.y < 0; g.globalAlpha = p.a * (under ? 0.35 : 1); g.beginPath(); g.arc(p.x, under ? Math.min(y, H - 5) : y, size, 0, TAU); if (under) { g.strokeStyle = fill; g.stroke(); } else { g.fillStyle = fill; g.fill(); if (ring) { g.strokeStyle = fill; g.beginPath(); g.arc(p.x, y, size + 3.5, 0, TAU); g.stroke(); } } };
    bead(clock.sun, 5.5, '#ffd9a0', true); bead(clock.ivo, 5, '#dfe6ea'); bead(clock.sarn, 3, '#e8986a');
    g.globalAlpha = 1; g.beginPath(); g.strokeStyle = '#f0e4d1'; g.moveTo(W / 2 - 4, curve(W / 2) - 5); g.lineTo(W / 2, curve(W / 2)); g.lineTo(W / 2 + 4, curve(W / 2) - 5); g.stroke();
  }

  // --- Strata ---
  #buildStrata() {
    const s = (this.strata = $('#strata')); s.innerHTML = '<div class="layers"></div><div class="foot"><p>M mutes at any time. R keeps walking on its own. Scroll moves the view in and out. <span class="chip"></span></p><button class="again">Wake somewhere else</button><button class="back">Back to the sand</button></div>';
    const layers = s.firstElementChild; this.sliders = [];
    const slider = (name, min, max, step, get, set, text) => {
      const id = 'l' + this.sliders.length, el = document.createElement('div'); el.className = 'layer';
      el.innerHTML = `<label for="${id}">${name}</label><div class="seam"><canvas></canvas><input id="${id}" type="range" min="${min}" max="${max}" step="${step}"></div><output for="${id}"></output>`;
      const input = el.querySelector('input'), out = el.querySelector('output'), canvas = el.querySelector('canvas'), seed = this.sliders.length * 1.7;
      const draw = () => { const v = (input.value - min) / (max - min), r = devicePixelRatio || 1, W = canvas.clientWidth, H = canvas.clientHeight; out.textContent = text(+input.value); input.setAttribute('aria-valuetext', out.textContent); if (!W) return; canvas.width = W * r; canvas.height = H * r; const g = canvas.getContext('2d'); g.scale(r, r);
        const y = (x) => { const u = (((x / W) * 3.2 + seed) % 1), k = 0.74; return H * 0.68 - (u < k ? Math.pow(u / k, 1.5) : 1 - smoothstep(k, 1, u)) * H * 0.32; };
        for (const [a, b, col, lw] of [[0, W, 'rgba(240,228,209,.28)', 1], [0, v * (W - 14) + 7, '#e8986a', 2]]) { g.beginPath(); g.strokeStyle = col; g.lineWidth = lw; for (let x = a; x <= b; x += 2) g.lineTo(x, y(x)); g.stroke(); }
        const x = v * (W - 14) + 7; g.beginPath(); g.fillStyle = '#f0e4d1'; g.arc(x, y(x) - 5, 5.5, 0, TAU); g.fill(); };
      input.addEventListener('input', () => { set(+input.value); draw(); save(); });
      this.sliders.push({ sync: () => { if (document.activeElement !== input || !input.matches(':active')) input.value = get(); draw(); } }); layers.append(el);
    };
    const pick = (name, options, get, set) => {
      const el = document.createElement('div'); el.className = 'layer pick'; el.innerHTML = `<span class="name">${name}</span><div class="choices" role="group" aria-label="${name}"></div>`;
      const sync = () => el.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === String(get()))));
      for (const [v, label] of options) { const b = document.createElement('button'); b.type = 'button'; b.dataset.v = v; b.textContent = label; b.addEventListener('click', () => { set(v); save(); sync(); }); el.lastElementChild.append(b); }
      this.sliders.push({ sync }); layers.append(el);
    };
    const { hooks } = this;
    slider('Sound', 0, 1, 0.01, () => (settings.muted ? 0 : settings.volume), (v) => { settings.volume = v; settings.muted = v === 0; }, (v) => (v === 0 ? 'silent' : `${Math.round(v * 100)}%`));
    slider('Music', 0, 1, 0.01, () => settings.music, (v) => { settings.music = v; }, (v) => (v === 0 ? 'none' : `${Math.round(v * 100)}%`));
    slider('Hour', 0, 0.999, 0.001, () => hooks.clock.time, (v) => { hooks.clock.time = v; }, hours);
    slider('Day lasts', 2, 120, 1, () => settings.dayMinutes, (v) => { settings.dayMinutes = v; }, (v) => `${v} minutes`);
    slider('Storms last', 1, 10, 0.5, () => settings.stormMinutes, (v) => { settings.stormMinutes = v; }, (v) => `${v} minute${v === 1 ? '' : 's'}`);
    slider('Look speed', 0.2, 2.5, 0.05, () => settings.look, (v) => { settings.look = v; }, (v) => `${Math.round(v * 100)}%`);
    pick('View', [['first', 'own eyes'], ['third', 'over the shoulder']], () => (hooks.isThird() ? 'third' : 'first'), (v) => hooks.setView(v === 'third'));
    pick('Air', [['open', 'as it comes'], ['storm', 'call a storm']], () => hooks.weather(), (v) => hooks.setWeather(v));
    pick('Words', [['some', 'now and then'], ['none', 'none']], () => settings.words, (v) => { settings.words = v; if (v === 'none') this.hush(); });
    pick('Detail', Object.entries(TIERS).map(([k, t]) => [k, t.label]), () => settings.tier, (v) => { settings.tier = v; hooks.setTier(v); });
    s.querySelector('.back').addEventListener('click', () => this.close());
    s.querySelector('.chip').textContent = `Drawn by ${hooks.chip()}.`; s.querySelector('.again').addEventListener('click', () => { hooks.elsewhere(); this.close(); });
    addEventListener('resize', () => this.open && this.sync());
  }
  sync() { for (const s of this.sliders) s.sync(); }
  openStrata() { if (this.open) return; this.strata.hidden = false; this.sync(); this.hooks.pause(); this.strata.querySelector('input').focus({ preventScroll: true }); }
  close() { if (!this.open) return; this.strata.hidden = true; this.hooks.resume(); }
}
