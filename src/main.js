import * as THREE from 'three';
import { Input } from './core/input.js';
import { TIERS, MAX_DRIFT, guessTier, Governor } from './core/quality.js';
import { clamp, saturate, smoothstep } from './core/noise.js';
import { groundHeight, sampleField } from './world/field.js';
import { GroundClipmap } from './world/clipmap.js';
import { Terrain } from './world/terrain.js';
import { Boulders } from './world/boulders.js';
import { bakeTextures } from './world/textures.js';
import { shared } from './render/worldMaterial.js';
import { Post } from './render/post.js';
import { SkyTexture } from './sky/atmosphere.js';
import { Clock } from './sky/clock.js';
import { Dome } from './sky/dome.js';
import { SkyLight } from './sky/light.js';
import { SandMarks, MARK } from './sand/deform.js';
import { SandParticles } from './sand/particles.js';
import { Billows } from './sand/billows.js';
import { Tinnin } from './creature/tinnin.js';
import { chooseStart } from './world/spawn.js';
import { Drum } from './player/drum.js';
import { Wind } from './weather/wind.js';
import { Verses } from './ui/lines.js';
import { StormSand } from './sand/storm.js';
import { Player, surfaceAt } from './player/player.js';
import { Gait } from './player/gait.js';
import { ViewCamera } from './player/camera.js';
import { Traveller } from './player/traveller.js';
import { Soundscape } from './audio/soundscape.js';
import { Interface, settings, save } from './ui/ui.js';

/** ?at=x,z begins at a chosen place; otherwise every walk begins somewhere new. */
const fixed = new URLSearchParams(location.search).get('at')?.split(',').map(Number);
const firstPlace = () => (fixed?.length >= 2 && fixed.every(Number.isFinite) ? { x: fixed[0], z: fixed[1], yaw: fixed[2] ?? -0.86, pitch: -0.03 } : chooseStart());
const DUST = 1;

class Sarab {
  constructor(canvas) {
    const renderer = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', alpha: false, stencil: false, depth: false }));
    if (!renderer.extensions.has('EXT_color_buffer_float')) throw new Error('This graphics card cannot draw to float textures, which the terrain needs.');
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.toneMapping = THREE.NoToneMapping; renderer.info.autoReset = false;
    settings.tier ??= guessTier(renderer); this.tier = TIERS[settings.tier];
    this.scene = new THREE.Scene(); this.skyIn = 0; this.beam = new THREE.Vector3(); this.time = 0; this.walking = false; this.veil = 1;

    this.clock = new Clock(); this.wind = new Wind(); const START = (this.start = firstPlace()); this.player = new Player(START.x, START.z); this.gait = new Gait(this.player); this.drum = new Drum(this.player);
    this.view = new ViewCamera(innerWidth / innerHeight); this.view.yaw = START.yaw; this.view.pitch = START.pitch;
    this.player.facing = Math.atan2(-Math.sin(START.yaw), -Math.cos(START.yaw)); this.gait.reset();
    this.input = new Input(canvas); this.input.wantLock = true;

    this.#bake();
    this.sky = new SkyTexture(); shared.uSky.value = this.sky.target.texture;
    this.clip = new GroundClipmap(renderer, this.tier.clip);
    this.marks = new SandMarks(renderer, this.tier.marks);
    this.terrain = new Terrain(this.clip, this.marks, this.tier.grid);
    this.boulders = new Boulders(this.clip); this.traveller = new Traveller(this.clip, this.tier.figure ?? 1);
    this.particles = new SandParticles(this.clip, MAX_DRIFT); this.billows = new Billows(this.clip); this.stormSand = new StormSand(this.clip); this.tinnin = new Tinnin(this.clip); this.dome = new Dome(renderer, this.sky.target.texture, this.clock);
    this.light = new SkyLight(this.scene, this.clock, this.sky, this.tier.shadow); this.light.moonAir = this.dome.uniforms.uMoonAir.value;
    this.scene.add(this.terrain.mesh, this.boulders.group, this.traveller.group, this.particles.group, this.billows.mesh, this.stormSand.group, this.tinnin.mesh, this.dome.group);
    this.post = new Post(renderer, this.tier.samples); this.sound = new Soundscape();
    this.verses = new Verses((line) => this.ui.verse(line)); this.governor = new Governor(() => this.resize(), renderer.getContext());
    this.#wire(); this.applyTier(); this.resize(); addEventListener('resize', () => this.resize());
    canvas.addEventListener('webglcontextrestored', () => this.rebuild());
  }

  #wire() {
    this.ui = new Interface({
      clock: this.clock, isThird: () => this.view.third, setView: (v) => { this.view.third = v; },
      enter: () => { this.sound.start(); this.walking = this.input.active = true; this.input.lock(); this.renderer.domElement.focus(); this.ui.show(9); },
      pause: () => { this.input.active = false; this.input.keys.clear(); this.input.unlock(); },
      resume: () => { this.input.active = true; this.input.lock(); this.renderer.domElement.focus(); },
      weather: () => (this.wind.storm ? 'storm' : 'open'),
      setWeather: (v) => { if (v === 'storm') { if (!this.wind.storm) this.wind.summonStorm(); } else this.wind.calm(); },
      elsewhere: () => this.beginAgain(),
      chip: () => { const gl = this.renderer.getContext(), e = gl.getExtension('WEBGL_debug_renderer_info'), n = String(gl.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : gl.RENDERER)); return (n.match(/ANGLE \([^,]+, ([^,]+)/)?.[1] ?? n).replace(/ \(0x.*| Direct3D.*/, '').replace(/\((R|TM)\)/gi, '').trim(); },
      setTier: (k) => { this.tier = TIERS[k]; this.applyTier(); this.governor.reset(); this.resize(); },
    });
    this.input.on('lock', (locked, released) => { document.body.classList.toggle('locked', locked); if (!locked && released && this.walking && this.input.active && !this.ui.open) this.ui.openStrata(); });
    this.input.on('key', (code) => {
      if (code === 'KeyV') { this.view.toggle(); }
      else if (code === 'Space') this.player.jump = true;
      else if (code === 'KeyR') { this.player.auto = !this.player.auto; this.ui.whisper(this.player.auto ? 'walking on' : 'your own pace'); }
      else if (code === 'KeyM') { settings.muted = !settings.muted; save(); this.ui.whisper(settings.muted ? 'silence' : 'sound'); }
      else if (code === 'Tab') this.ui.openStrata();
    });
    addEventListener('keydown', (e) => { if (this.ui.open && e.code === 'Escape') { e.preventDefault(); this.ui.close(); } });
    this.input.on('strike', (force) => this.drum.once(force)); this.drum.onStrike = (at, power) => this.strike(at, power);
    this.gait.onStep = (foot, power) => this.#step(foot, power);
  }

  #bake() { const t = bakeTextures(this.renderer); shared.uRipple.value = t.ripple; shared.uStone.value = t.stone; }
  /** After a driver reset or a GPU switch everything computed on the card is gone: compute it again. */
  rebuild() {
    this.#bake(); this.dome.bake(this.renderer); this.marks.dirty = true; this.primed = false; this.governor.forget(); // the ground follows on the next step
  }
  applyTier() {
    const t = this.tier; this.governor.budget = t.budget; this.clip.resize(t.clip); this.marks.resize(t.marks); this.terrain.setGrid(t.grid); this.terrain.setLight(!!t.light);
    this.particles.driftGeometry.instanceCount = t.drift; this.stormSand.share = t.storm; this.post.samples = t.samples;
    const s = this.light.key.shadow; if (s.mapSize.x !== t.shadow) { s.mapSize.set(t.shadow, t.shadow); s.map?.dispose(); s.map = null; }
  }
  resize() {
    const w = innerWidth, h = innerHeight, r = Math.min(devicePixelRatio || 1, 2) * Math.min(1, this.tier.pixelRatio) * this.governor.scale, cap = this.tier.pixelRatio >= 2 ? 9e6 : this.tier.pixelRatio > 1 ? 4.2e6 : 2.4e6;
    this.pixelRatio = Math.min(r, Math.sqrt(cap / (w * h)));
    this.renderer.setPixelRatio(this.pixelRatio); this.renderer.setSize(w, h, false);
    this.post.resize(this.renderer.domElement.width, this.renderer.domElement.height);
    this.view.camera.aspect = w / h; this.view.camera.updateProjectionMatrix();
  }

  // --- Contact with the ground ---
  #step(foot, power) {
    const { x, z } = foot.pos, s = surfaceAt(x, z), p = this.player;
    const heavy = this.pendingLanding ?? 0; power = Math.min(1.5, power + heavy * 0.5);
    if (s.kind !== 'stone') {
      const firm = s.kind === 'packed' ? 0.45 : 1;
      this.marks.add(MARK.BOOT, x, z, foot.yaw, foot.side, (0.65 + 0.45 * power) * firm, 0.7 + 0.9 * saturate(1 - s.depth / 30));
      const l = Math.max(0.3, p.speed); this.particles.kick(x, foot.pos.y, z, (p.velocity.x / l) * 0.6, (p.velocity.z / l) * 0.6, 0.18 * power + 0.55 * this.gait.run * power, firm);
      if (s.grade > 0.46) { // loose slope: the step sets off a small slide
        const down = Math.atan2(s.normal.x, s.normal.z), k = saturate((s.grade - 0.42) / 0.2);
        this.marks.add(MARK.SLIDE, x, z, down + (Math.random() - 0.5) * 0.3, 0.55 + 0.6 * Math.random() * power, 0.5 + 0.5 * k, 1);
        this.particles.kick(x, foot.pos.y, z, s.normal.x * 2.2, s.normal.z * 2.2, 0.35 * k, 1.3); this.sound.slide(foot.pos, k * power);
      }
    }
    this.sound.step(foot.pos, s, power, foot.side);
  }
  #land(power) {
    this.view.land(power); this.gait.feet.forEach((f) => { f.air = false; const s = Math.sin(this.player.facing), c = Math.cos(this.player.facing); f.pos.set(this.player.position.x - c * f.side * 0.11, 0, this.player.position.z + s * f.side * 0.11); f.pos.y = groundHeight(f.pos.x, f.pos.z); f.yaw = this.player.facing; f.pitch = 0; this.#step(f, 0.6 + power * 0.6); });
    const { x, y, z } = this.player.position, k = this.player.surface.kind;
    if (k !== 'stone' && power > 0.35) { this.marks.add(MARK.SCUFF, x, z, 0, 0.55 + 0.3 * power, 0.5 * power, 1); this.particles.jump(x, y, z, 0.35 * power, 1); }
  }

  /** The palm has met the ground at `at`. */
  strike(at, power) {
    const s = surfaceAt(at.x, at.z), loose = s.kind === 'stone' ? 0.06 : s.kind === 'packed' ? 0.45 : 1;
    if (s.kind !== 'stone') this.marks.add(MARK.TAP, at.x, at.z, 0, 0.22 + 0.34 * power, (0.35 + 0.65 * power) * loose, 1);
    if (s.grade > 0.5 && s.kind !== 'stone') { this.marks.add(MARK.SLIDE, at.x, at.z, Math.atan2(s.normal.x, s.normal.z), 0.5 + power * 0.5, 0.8, 1); this.sound.slide(at, power * 0.7); }
    this.particles.jump(at.x, at.y, at.z, 0.55 * power, loose); this.sound.tap(at, s, power); this.tinnin.hear(power, s);
  }
  /** Wake up somewhere else. */
  beginAgain() {
    const s = (this.start = chooseStart(Math.random, this.player.position)), p = this.player; p.teleport(s.x, s.z); p.auto = false; this.drum.cancel(); this.drum.kneel = 0; this.view.yaw = s.yaw; this.view.pitch = s.pitch;
    p.facing = Math.atan2(-Math.sin(s.yaw), -Math.cos(s.yaw)); this.gait.reset(); if (this.wind.storm) { this.wind.storm = null; this.wind.untilStorm = 200; } if (this.tinnin.active) this.tinnin.dismiss(); this.tinnin.attention = 0; this.tinnin.rest = 8; this.veil = 0;
  }
  /** Sand smoking off the brinks upwind of the walker. */
  #spindrift(dt) {
    const w = this.wind, p = this.player.position, want = Math.max(0, w.gust - 0.32) * 9 + w.force * 14; this.smoke = (this.smoke ?? 0) + dt * want;
    for (let n = 0; this.smoke > 1 && n < 3; n++) {
      this.smoke--; const a = Math.random() * 6.283, d = (w.inside > 0.4 ? 5 : 14) + Math.random() * (w.inside > 0.4 ? 45 : 110); let x = p.x + Math.cos(a) * d, z = p.z + Math.sin(a) * d;
      if (w.inside > 0.4 && Math.random() < 0.6) { this.billows.add(x, groundHeight(x, z) + 1, z, w.x * 9, 0.6, w.z * 9, 2, 7, 2.2, 0.20); continue; }
      for (let i = 0; i < 14; i++) { // walk downwind to where the ground lets go
        const f = sampleField(x + w.x * 3, z + w.z * 3); if (f.slip > 0.4 && f.rock < f.sand) { this.billows.add(x, groundHeight(x, z) + 0.25, z, w.x * w.speed * 0.6, 0.35, w.z * w.speed * 0.6, 0.5, 2.6 + 2.5 * w.gust, 1.5 + Math.random(), 0.12 + 0.13 * w.gust); break; }
        x += w.x * 3; z += w.z * 3;
      }
    }
  }

  // --- One moment ---
  step(dt) {
    const { player, view, gait, clock, wind, clip, light } = this, cam = view.camera; this.time += dt;
    clock.dayLength = settings.dayMinutes * 60; clock.update(dt); wind.minutes = settings.stormMinutes; wind.update(dt, clock.time); if (this.veil < 1) this.veil = Math.min(1, this.veil + dt / 1.6);
    player.blow = { x: wind.x * wind.inside, z: wind.z * wind.inside };
    const { drum, tinnin } = this, moving = this.input.axis(['KeyS', 'ArrowDown'], ['KeyW', 'ArrowUp']) || this.input.axis(['KeyA', 'ArrowLeft'], ['KeyD', 'ArrowRight']); drum.update(dt, this.input.striking, moving !== 0);
    view.sensitivity = 0.0021 * settings.look;
    player.gaze = view.third ? undefined : Math.atan2(-Math.sin(view.yaw), -Math.cos(view.yaw)); player.update(dt, this.input, view.yaw, this.boulders); gait.update(dt);
    if (player.leapt) { player.leapt = false; this.sound.step(player.position, player.surface, 0.6, 0); }
    if (player.landed) this.#land(player.landed);
    this.marksReady = true; tinnin.update(dt, player, this); this.#spindrift(dt); this.billows.update(dt);
    view.update(dt, this.input, player, gait, drum.kneel, Math.min(1.2, tinnin.shake + wind.inside * 0.10));

    shared.uTime.value = this.time; shared.uWind.value.set(wind.x, wind.z, wind.speed, wind.gust); shared.uWindShift.value.set(wind.shift.x, wind.shift.y);
    shared.uRippleShift.value.set(wind.crept.x, wind.crept.y);
    const dust = DUST * (0.95 + 0.25 * wind.gust + 2.0 * wind.force + 3 * wind.inside); shared.uHaze.value = 1.0 + 0.5 * wind.gust * (1 - wind.inside) + 1.6 * wind.force;
    light.update(dt, dust, player.position); this.dome.uniforms.uSunColor.value.set(...light.sunColor);
    this.dome.update(this.time, light.night, this.pixelRatio);
    clip.update(cam.position.x, cam.position.z, this.beam.subVectors(light.key.position, light.key.target.position).normalize(), { all: !this.primed || player.moved }); this.primed = true; player.moved = false;
    this.marks.update(dt, cam.position, wind);
    if (!this.skyIn-- || dt === 0) { this.sky.render(this.renderer, dust); this.skyIn = this.tier.skyEvery ?? 2; } // it changes far slower than frames do
    this.boulders.update(player.position.x, player.position.z);
    this.terrain.update(cam); this.traveller.setView(view.firstPerson); this.traveller.update(dt, player, gait, wind, view, drum);
    this.stormSand.update(wind, this.post.scene.height / (2 * Math.tan((cam.fov * Math.PI) / 360))); this.particles.update(dt, this.post.scene.height / (2 * Math.tan((cam.fov * Math.PI) / 360)));
    if (this.walking && settings.words !== 'none') this.verses.update(dt, { moving: player.speed > 0.6, busy: this.ui.busy || this.input.keys.has('KeyQ') || drum.kneel > 0 || tinnin.active, night: light.night, low: 1 - Math.min(1, Math.abs(clock.sun.y) / 0.22), storm: wind.inside, attention: tinnin.attention });
    this.sound.update(dt, { tinnin, drum, music: settings.music, camera: cam, player, wind, clock, light, muted: settings.muted, volume: settings.volume });
  }
  /** Draw everything once that normally hides, so nothing compiles or uploads mid-walk. */
  warm() {
    // A full storm, with grains really on screen: drivers finish a shader only when it first colours a pixel.
    const top = shared.uStormTop.value.clone(), wind = shared.uStorm.value.clone(); shared.uStormTop.value.set(0.03, 95, 0, 1); shared.uStorm.value.w = 1; this.stormSand.update({ inside: 1, force: 1 }, 1000);
    const hidden = [this.tinnin.mesh, this.billows.mesh, this.stormSand.group], was = hidden.map((m) => m.visible), t = this.tier; hidden.forEach((m) => { m.visible = true; }); const view = this.view.firstPerson;
    for (const first of [view, !view]) { this.traveller.setView(first); this.draw(); } hidden.forEach((m, i) => { m.visible = was[i]; }); this.traveller.setView(view); shared.uStormTop.value.copy(top); shared.uStorm.value.copy(wind); this.stormSand.update(this.wind, 1000); this.warmed = t;
  }
  draw() {
    const r = this.renderer, l = this.light, cam = this.view.camera; r.info.reset();
    r.setRenderTarget(this.post.scene); r.setClearColor(0, 1); r.clear(); r.render(this.scene, cam);
    const heat = smoothstep(0.35, 0.85, this.clock.sun.y), horizon = 0.5 - Math.tan(this.view.pitch) / (2 * Math.tan((cam.fov * Math.PI) / 360));
    this.post.finish(this.time, l.exposure, l.night, heat, clamp(horizon, -2, 3), this.veil);
    this.ui.drawFilament(this.input.active && this.input.keys.has('KeyQ'), this.view.yaw, this.clock, this.wind);
  }
  run() {
    let last = performance.now();
    this.renderer.setAnimationLoop((now) => { const raw = Math.max(0, (now - last) / 1000); last = now; if (this.held) return; this.governor.frame(raw); this.governor.begin(); this.step(Math.min(raw, 0.066)); this.draw(); this.governor.end(); });
  }
}

try {
  const world = new Sarab(document.querySelector('#world'));
  world.step(0); world.warm(); world.draw(); world.run(); world.ui.ready();
  if (import.meta.env.DEV || location.search.includes('debug')) window.sarab = Object.assign(world, { THREE, settings });
  if (location.search.includes('debug')) import('./dev.js').then((m) => m.attach(world));
  if (location.search.includes('selftest')) import('./selftest.js').then((m) => m.run(world));
} catch (e) {
  console.error(e);
  document.querySelector('#whisper').textContent = `Sarab could not start. ${e.message} It needs a desktop browser with WebGL 2.`;
  document.querySelector('#whisper').classList.add('on', 'fault');
}
