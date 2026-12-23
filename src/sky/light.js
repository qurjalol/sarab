/** Turns the positions of sun and moons into lights, ambient light and exposure. */
import * as THREE from 'three';
import { SUN_POWER, transmittance, skyRadiance } from './atmosphere.js';
import { shared } from '../render/worldMaterial.js';
import { smoothstep, damp, saturate } from '../core/noise.js';

const MOONS = { ivo: { power: 0.075, tint: [0.80, 0.90, 1.06] }, sarn: { power: 0.012, tint: [1.15, 0.78, 0.55] } };
const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const SHADOW_REACH = 24;

export class SkyLight {
  constructor(scene, clock, sky, shadowSize) {
    this.clock = clock; this.sky = sky;
    this.key = new THREE.DirectionalLight(0xffffff, 1); this.fill = new THREE.DirectionalLight(0xffffff, 0);
    const s = this.key.shadow; this.key.castShadow = true;
    s.mapSize.set(shadowSize, shadowSize); s.bias = -0.0006; s.normalBias = 0.035; s.radius = 2.2;
    Object.assign(s.camera, { left: -SHADOW_REACH, right: SHADOW_REACH, top: SHADOW_REACH, bottom: -SHADOW_REACH, near: 1, far: 260 });
    s.camera.updateProjectionMatrix();
    scene.add(this.key, this.key.target, this.fill, this.fill.target);
    this.source = 'sun'; this.fade = 1; this.night = 0; this.exposure = 0; this.frame = 0;
    this.sh = shared.uSH.value;
    this.dirs = [];
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; for (const [e, w] of [[0.12, 0.42], [0.7, 0.5]]) this.dirs.push({ d: new THREE.Vector3(Math.cos(a + e) * Math.cos(e), Math.sin(e), Math.sin(a + e) * Math.cos(e)), w }); }
    this.dirs.push({ d: new THREE.Vector3(0, 1, 0), w: 0.76 });
    this.tmp = [0, 0, 0];
  }

  update(dt, dust, focus, eyes = 1) {
    const { clock } = this, sun = clock.sun;
    this.night = smoothstep(0.02, -0.2, sun.y);
    const sunT = transmittance(sun, dust), up = smoothstep(-0.018, 0.02, sun.y);
    const beams = { sun: { dir: sun, c: sunT.map((v) => v * SUN_POWER * up) } };
    const moonGate = smoothstep(-0.025, -0.085, sun.y);
    for (const [name, m] of Object.entries(MOONS)) {
      const dir = clock[name], T = transmittance(dir, dust), a = m.power * Math.pow(clock.phase(name), 1.4) * smoothstep(-0.03, 0.05, dir.y);
      beams[name] = { dir, raw: m.tint.map((t) => t * a), c: m.tint.map((t, i) => t * a * T[i]) };
      this.sky.power[name === 'ivo' ? 1 : 2].fromArray(beams[name].raw); this.sky.dirs[name === 'ivo' ? 1 : 2].copy(dir);
      this.moonAir?.[name === 'ivo' ? 0 : 1].set(...T);
    }
    this.sky.dirs[0].copy(sun); this.sky.power[0].setScalar(SUN_POWER);
    this.sunColor = beams.sun.c;

    // One light casts long shadows at a time; hand over only while it is dark.
    const best = sun.y > -0.022 ? 'sun' : lum(beams.ivo.c) * Math.max(0, clock.ivo.y) >= lum(beams.sarn.c) * Math.max(0, clock.sarn.y) ? 'ivo' : 'sarn';
    if (best !== this.source) {
      this.fade -= dt / 1.2;
      if (this.fade <= 0 || this.source === 'sun' || best === 'sun') { this.source = best; this.fade = 0; }
    } else this.fade = Math.min(1, this.fade + dt / 1.2);
    const key = beams[this.source], gain = this.source === 'sun' ? 1 : moonGate * this.fade;
    const other = this.source === 'ivo' ? 'sarn' : 'ivo';
    this.key.color.setRGB(...key.c.map((v) => v * gain)); this.fill.color.setRGB(...beams[other].c.map((v) => v * moonGate));
    this.fill.intensity = 1; this.fill.visible = true;
    shared.uKeyDir.value.copy(key.dir); shared.uKeyColor.value.set(...key.c.map((v) => v * gain));

    // Snap the shadow frustum to its own texels so edges do not crawl.
    const cam = this.key.shadow.camera, texel = (SHADOW_REACH * 2) / this.key.shadow.mapSize.x;
    const low = new THREE.Vector3(key.dir.x, Math.max(key.dir.y, 0.03), key.dir.z).normalize();
    this.key.target.position.copy(focus); this.key.position.copy(focus).addScaledVector(low, 130);
    this.key.updateMatrixWorld(); this.key.target.updateMatrixWorld();
    cam.position.copy(this.key.position); cam.lookAt(focus); cam.updateMatrixWorld();
    const p = focus.clone().applyMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(cam.quaternion).invert());
    const off = new THREE.Vector3(Math.round(p.x / texel) * texel - p.x, Math.round(p.y / texel) * texel - p.y, 0).applyQuaternion(cam.quaternion);
    this.key.position.add(off); this.key.target.position.add(off);
    this.fill.target.position.copy(focus); this.fill.position.copy(focus).addScaledVector(beams[other].dir, 100);

    // Blown dust glows with whatever light reaches it.
    const lift = 0.10 + 0.20 * Math.max(0, key.dir.y), deep = 1 - 0.45 * shared.uStormTop.value.w, k = shared.uKeyColor.value, am = shared.uAmbient.value;
    shared.uStormColor.value.set(0.60 * (k.x * lift + am.x * 0.32) * deep, 0.385 * (k.y * lift + am.y * 0.32) * deep, 0.215 * (k.z * lift + am.z * 0.32) * deep);
    const dim = 1 - 0.86 * Math.pow(shared.uStormTop.value.w, 1.3); this.key.color.multiplyScalar(dim); this.fill.color.multiplyScalar(dim); shared.uKeyColor.value.multiplyScalar(dim); this.dim = dim; // the sun is a smear behind the dust
    if (this.frame++ % 4 === 0 || dt === 0) this.#ambient(beams, dust, key, gain);

    const E = lum(key.c) * gain * (0.20 + 0.80 * Math.max(0, key.dir.y)) + this.skyLum;
    const L = Math.max(1e-6, (0.42 * E) / Math.PI), goal = (0.74 * Math.pow(L / 2, 0.4)) / L * eyes * (1 + 1.1 * this.night); // eyes used to the dark
    this.exposure = this.exposure === 0 || dt === 0 ? goal : Math.exp(Math.log(this.exposure) + (Math.log(goal) - Math.log(this.exposure)) * damp(0.9, dt));
  }

  #ambient(beams, dust, key, gain) {
    const lights = [{ dir: this.clock.sun, power: [SUN_POWER, SUN_POWER, SUN_POWER] }, { dir: beams.ivo.dir, power: beams.ivo.raw }, { dir: beams.sarn.dir, power: beams.sarn.raw }];
    if (this.clock.sun.y > 0.05) lights.length = 1;
    for (const c of this.sh) c.set(0, 0, 0);
    const up = [0, 0, 0], add = (d, L, w) => {
      const b = [0.282095, 0.488603 * d.y, 0.488603 * d.z, 0.488603 * d.x];
      for (let i = 0; i < 4; i++) { this.sh[i].x += L[0] * w * b[i]; this.sh[i].y += L[1] * w * b[i]; this.sh[i].z += L[2] * w * b[i]; }
    };
    const floor = [0.0014, 0.0021, 0.0029]; // starlight
    for (const { d, w } of this.dirs) {
      const L = skyRadiance(d, lights, dust, this.tmp); for (let i = 0; i < 3; i++) { L[i] += floor[i]; up[i] += L[i] * w * d.y; }
      const grey = lum(L); add(d, L.map((v) => v + (grey - v) * 0.22), w);
    }
    const sand = [0.55, 0.385, 0.265], sinEl = Math.max(0, key.dir.y);
    const bounce = sand.map((a, i) => (a * (key.c[i] * gain * sinEl * 0.75 + up[i])) / Math.PI);
    for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2; add({ x: Math.cos(a) * 0.8, y: -0.6, z: Math.sin(a) * 0.8 }, bounce, (Math.PI * 2) / 5); }
    const glow = shared.uStormTop.value.w; if (glow > 0) { const t = shared.uStormColor.value; for (const c of this.sh) c.multiplyScalar(1 - 0.45 * glow); const g = 0.45 * t.x + 0.45 * t.y + 0.1 * t.z, k = 1.5 * glow; this.sh[0].x += k * (t.x * 0.5 + g * 0.5); this.sh[0].y += k * (t.y * 0.5 + g * 0.5); this.sh[0].z += k * (t.z * 0.5 + g * 0.5); } // light from every side, the colour of the dust
    shared.uAmbient.value.set(...up); this.skyLum = lum(up); this.daylight = saturate(lum(up) / 2);
  }
}
