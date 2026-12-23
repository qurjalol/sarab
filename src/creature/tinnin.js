/**
 * The Tinnin: something very large that lives under the sand and listens.
 *
 * Blows on open sand add to its attention, which fades again in quiet. When it
 * has heard enough it comes, circles the sound in long arches, and goes. It
 * never touches the walker. Its track is laid a little ahead of the head and
 * the whole body follows that track, up and over and down, like a train.
 */
import * as THREE from 'three';
import { sampleField, groundHeight, outcropsNear } from '../world/field.js';
import { worldify, shared } from '../render/worldMaterial.js';
import { clamp, damp, lerp, saturate, smoothstep, wrapAngle } from '../core/noise.js';
import { MARK } from '../sand/deform.js';
import { bodyGeometry, girth, LENGTH, PLATE } from './body.js';

const STEP = 2, JOINTS = 134, GAP = LENGTH / (JOINTS - 1), SWELLS = 14;
const V = THREE.Vector3;

/** Shared with the ground shader: rounds of raised sand, and the parts above ground that cast shade. */
export const swell = {
  uSwell: { value: Array.from({ length: SWELLS }, () => new THREE.Vector4(0, 0, 1, 0)) },
  uShade: { value: Array.from({ length: SWELLS }, () => new THREE.Vector4(0, -999, 0, 0)) },
  uSwellOn: { value: 0 }, uShadeOn: { value: 0 }, uSwellBox: { value: new THREE.Vector3() }, uShadeX: { value: new THREE.Vector3() }, uShadeY: { value: new THREE.Vector3() },
};
export const SWELL_GLSL = /* glsl */ `
uniform vec4 uSwell[${SWELLS}], uShade[${SWELLS}]; uniform float uSwellOn, uShadeOn; uniform vec3 uShadeX, uShadeY, uSwellBox;
bool swellNear(vec2 p) { vec2 d = p - uSwellBox.xy; return uSwellOn > 0.0 && dot(d, d) < uSwellBox.z; }
float swellHeight(vec2 p) { float h = 0.0; if (swellNear(p)) for (int i = 0; i < ${SWELLS}; i++) { vec2 d = p - uSwell[i].xy; h += uSwell[i].w * exp(-dot(d, d) / (uSwell[i].z * uSwell[i].z)); } return h; }
vec2 swellSlope(vec2 p) { vec2 g = vec2(0.0); if (swellNear(p)) for (int i = 0; i < ${SWELLS}; i++) { vec2 d = p - uSwell[i].xy; float r2 = uSwell[i].z * uSwell[i].z; g -= uSwell[i].w * exp(-dot(d, d) / r2) * 2.0 * d / r2; } return g; }
/** Light left after the body has taken its share. uShade holds the spine as seen from the sun: across, up, depth, radius. */
float swellLight(vec3 p, vec3 L) {
  if (uShadeOn < 0.5) return 1.0; vec2 q = vec2(dot(p, uShadeX), dot(p, uShadeY)); float deep = dot(p, L), lit = 1.0;
  for (int i = 0; i < ${SWELLS - 1}; i++) { vec4 a = uShade[i], b = uShade[i + 1]; if (a.w <= 0.0 && b.w <= 0.0) continue; vec2 ab = b.xy - a.xy, ap = q - a.xy; float t = clamp(dot(ap, ab) / max(dot(ab, ab), 1e-4), 0.0, 1.0), up = mix(a.z, b.z, t) - deep, r = mix(a.w, b.w, t);
    if (up > -r) { float soft = 0.3 + max(up, 0.0) * 0.010; lit = min(lit, max(smoothstep(r - soft, r + soft, length(ap - ab * t)), smoothstep(0.0, -r, up))); } }
  return lit; }`;

const SPINE = /* glsl */ `
uniform sampler2D uSpine; uniform float uBeat, uJaw; attribute vec4 aPart; varying vec4 vPart; varying vec3 vHide;
vec3 spine(float s) { float t = clamp(s / ${GAP.toFixed(6)}, 0.0, ${(JOINTS - 1.001).toFixed(3)}); int i = int(t); return mix(texelFetch(uSpine, ivec2(i, 0), 0).xyz, texelFetch(uSpine, ivec2(i + 1, 0), 0).xyz, t - float(i)); }`;
const BEND = /* glsl */ `
vPart = aPart; vec3 local = position, objectNormal = normal; float S = aPart.x, tip = aPart.z;
if (aPart.y == 1.0) { // oars row in a wave that runs down the flank
  float a = sin(uBeat - S * 0.11) * 0.30 * tip, c = cos(a), s = sin(a), side = sign(local.x);
  local.y += s * abs(local.x) * 0.30; local.z += (cos(uBeat - S * 0.11) * 0.20) * abs(local.x) * tip; objectNormal = normalize(vec3(objectNormal.x * c - side * objectNormal.y * s, objectNormal.y * c + side * objectNormal.x * s, objectNormal.z));
} else if (aPart.y == 2.0) { local.x += sin(uBeat * 0.7 + tip * 4.0 + S) * tip * 1.8; local.y += cos(uBeat * 0.53 + tip * 3.0 + S * 2.0) * tip * 1.5; }
else if (aPart.y == 3.0) { float a = uJaw * 0.40, arm = local.z + 13.0; local.y -= sin(a) * arm; local.z -= (1.0 - cos(a)) * arm; }
vHide = vec3(local.xy, S);
float at = S - local.z; vec3 C = spine(at), ahead = spine(at - 3.0), behind = spine(at + 3.0);
vec3 F = normalize(ahead - behind), R = normalize(cross(F, vec3(0.0, 1.0, 0.0))), U = cross(R, F);
objectNormal = normalize(R * objectNormal.x + U * objectNormal.y + F * objectNormal.z);`;
const HIDE = /* glsl */ `
{ vec3 n = normalize((vec4(normalize(vNormal), 0.0) * viewMatrix).xyz); float s = vHide.z, a = atan(vHide.x, vHide.y);
  vec2 q = vec2(s * 0.16, a * 1.3); vec4 c1 = texture2D(uStone, q), c2 = texture2D(uStone, q * 5.3 + 0.37), c3 = texture2D(uStone, vWorld.xz * 0.9);
  float relief = c1.z * 0.6 + c2.z * 0.4;
  vec3 e1 = normalize(cross(n, vec3(0.13, 0.97, 0.21))), e2 = cross(n, e1);
  n = normalize(n - e1 * ((c1.x - 0.5) * 1.5 + (c2.x - 0.5) * 1.3) - e2 * ((c1.y - 0.5) * 1.5 + (c2.y - 0.5) * 1.3));
  float u = (s - abs(a) * 2.6) / ${PLATE.toFixed(2)} + 40.0, f = fract(u), worn = smoothstep(0.62, 0.93, f) * (1.0 - smoothstep(0.93, 0.97, f)) * step(vPart.y, 0.5);
  vec3 slate = mix(vec3(0.050, 0.038, 0.036), vec3(0.165, 0.112, 0.086), relief), bone = vec3(0.42, 0.33, 0.235);
  vec3 c = mix(slate, bone, clamp(worn * 0.55 + exp(-a * a / 0.02) * 0.5 * smoothstep(0.35, 0.75, relief), 0.0, 0.8));
  c = mix(c, vec3(0.235, 0.150, 0.118), smoothstep(-0.25, -0.75, cos(a)) * step(vPart.y, 0.5) * 0.8); // softer underside
  if (vPart.y > 0.5 && vPart.y < 1.5) c = mix(vec3(0.11, 0.075, 0.066), vec3(0.30, 0.205, 0.15), vPart.z * 0.7 + relief * 0.2);
  if (vPart.y > 1.5 && vPart.y < 2.5) c = vec3(0.17, 0.11, 0.09);
  c *= mix(1.0, 0.35, smoothstep(0.93, 1.0, f) * step(vPart.y, 0.5) * step(26.0, s)); // gap under each plate
  float caked = smoothstep(0.35, 0.95, n.y + (relief - 0.5) * 0.9 + (c3.z - 0.5) * 0.5); c = mix(c, vec3(0.545, 0.355, 0.205), caked * (vPart.y > 0.5 && vPart.y < 1.5 ? 0.22 : 0.44));
  if (vPart.y > 2.5) c = mix(vec3(0.085, 0.040, 0.034), vec3(0.30, 0.20, 0.145), smoothstep(0.55, 0.95, abs(sin(s * 0.9 + vHide.x * 0.2))) * 0.6) * (0.7 + 0.6 * relief);
  float lift = vWorld.y - clipHeight(vWorld.xz); c = mix(vec3(0.545, 0.355, 0.205), c, smoothstep(-0.2, 2.2, lift + (c1.z - 0.5) * 1.6));
  gOpen = (0.42 + 0.58 * smoothstep(-0.8, 0.6, n.y)) * (0.55 + 0.45 * smoothstep(0.0, 6.0, lift)) * (0.6 + 0.4 * relief);
  diffuseColor.rgb = c; gNormal = n; gRough = 0.8; }`;

export class Tinnin {
  constructor(clip) {
    this.data = new Float32Array(JOINTS * 4); this.spine = new THREE.DataTexture(this.data, JOINTS, 1, THREE.RGBAFormat, THREE.FloatType); this.spine.needsUpdate = true;
    this.uniforms = { uSpine: { value: this.spine }, uBeat: { value: 0 }, uJaw: { value: 0 } };
    const material = worldify(new THREE.MeshStandardMaterial({ roughness: 0.8, side: THREE.DoubleSide }), clip, {
      uniforms: this.uniforms, vertexPars: SPINE, vertexNormal: BEND, vertex: 'vec3 transformed = C + R * local.x + U * local.y;', vertexWorld: 'vWorld = transformed;',
      fragmentPars: 'varying vec4 vPart; varying vec3 vHide; uniform sampler2D uStone; vec3 gNormal; float gRough;', surface: HIDE,
    }, 'tinnin');
    this.mesh = new THREE.Mesh(bodyGeometry(), material); this.mesh.frustumCulled = false; this.mesh.visible = false;
    this.attention = 0; this.state = 'away'; this.rest = 8; this.track = []; this.shake = 0; this.closeness = 0; this.head = new V(); this.visits = 0; this.speed = 0; this.events = []; this.joints = Array.from({ length: JOINTS }, () => new V()); this.offs = new Float32Array(JOINTS);
  }

  /** A blow on the ground. Loose, deep sand carries it; stone keeps it. */
  hear(power, surface) {
    if (this.state !== 'away' || this.rest > 0 || surface.kind === 'stone') return;
    const carry = smoothstep(0.3, 6, surface.depth), before = this.attention; this.attention = Math.min(1, before + 0.085 * power * carry);
    if (before < 0.42 && this.attention >= 0.42) this.events.push('stir');
  }
  get active() { return this.state !== 'away'; }

  begin(centre) {
    let best = null; // come from open sand
    for (let i = 0; i < 10; i++) { const a = Math.random() * Math.PI * 2; let cost = Math.random() * 0.5; for (const d of [420, 300, 200, 120]) { const f = sampleField(centre.x + Math.cos(a) * d, centre.z + Math.sin(a) * d); if (f.rock > f.sand - 12) cost++; } if (!best || cost < best.cost) best = { a, cost }; }
    this.centre = { x: centre.x, z: centre.z }; const x = centre.x + Math.cos(best.a) * 470, z = centre.z + Math.sin(best.a) * 470;
    this.turn = Math.random() < 0.5 ? 1 : -1; this.heading = best.a + Math.PI; this.radius = 62 + Math.random() * 12; this.swept = 0; this.wave = 0; this.leg = 'come'; this.off = -30; this.level = groundHeight(x, z); this.out = 0;
    this.track = []; this.base = 0; const bx = -Math.cos(this.heading) * STEP, bz = -Math.sin(this.heading) * STEP;
    for (let i = Math.ceil(LENGTH / STEP) + 4; i >= 0; i--) this.track.push([x + bx * i, this.level - 30, z + bz * i, -30]);
    this.along = LENGTH + 4; this.state = 'coming'; this.attention = 0; this.age = 0; this.speed = 20; this.mesh.visible = true; this.visits++; this.events.push('coming'); this.wakeAt = 0;
  }

  dismiss() { this.state = 'away'; this.mesh.visible = false; swell.uSwellOn.value = swell.uShadeOn.value = 0; this.shake = this.closeness = 0; }

  /** Lay the next two metres of track. */
  #lay() {
    const [x, , z] = this.track[this.track.length - 1], c = this.centre, dx = x - c.x, dz = z - c.z, d = Math.hypot(dx, dz), out = Math.atan2(dz, dx); let want, off;
    if (this.leg === 'come') {
      want = out + Math.PI - this.turn * Math.asin(clamp(this.radius / Math.max(d, this.radius), 0, 1)); off = lerp(-12.5, -30, smoothstep(170, 400, d));
      if (d < this.radius * 1.35) { this.leg = 'circle'; this.last = out; }
    } else if (this.leg === 'circle') {
      const da = wrapAngle(out - this.last); this.last = out; this.swept += Math.abs(da); this.wave += STEP;
      want = out + this.turn * (Math.PI / 2 + clamp((d - this.radius) / 26, -0.8, 0.8));
      const w = this.wave / 176, n = Math.floor(w), high = [23, 15, 20, 14][n % 4], rise = Math.sin(Math.PI * (w - n)); off = lerp(-12.5, high, rise * rise);
      if (this.swept > Math.PI * 2 * 1.3 && w - n > 0.93) { this.leg = 'go'; this.goal = out + this.turn * 0.9; }
    } else { want = this.goal; this.out += STEP; off = lerp(-12.5, -46, smoothstep(30, 260, this.out)); }
    this.heading += clamp(wrapAngle(want - this.heading), -STEP / 30, STEP / 30) + Math.sin(this.track.length * 0.045) * 0.004;
    const nx = x + Math.cos(this.heading) * STEP, nz = z + Math.sin(this.heading) * STEP;
    // Never through stone: go under it.
    const f = sampleField(x + Math.cos(this.heading) * 34, z + Math.sin(this.heading) * 34); if (f.rock > f.sand - 13) off = Math.min(off, -34); const g = f.height;
    const here = groundHeight(nx, nz); this.level += ((here * 0.6 + g * 0.4) - this.level) * 0.14;
    this.off += clamp((off - this.off) * 0.12, -0.75, 0.66); this.track.push([nx, this.level + this.off, nz, this.level + this.off - here]);
    if (this.track.length > 400) { this.track.splice(0, 120); this.base += 120; }
  }
  #at(s, out) { const t = s / STEP - this.base, i = clamp(Math.floor(t), 0, this.track.length - 2), k = saturate(t - i), a = this.track[i], b = this.track[i + 1]; out.set(lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)); return lerp(a[3], b[3], k); }

  update(dt, player, { billows, marks, particles, wind }) {
    const p = player.position; this.rest = Math.max(0, this.rest - dt);
    if (this.state === 'away') {
      this.attention = Math.max(0, this.attention - dt * 0.012); swell.uSwellOn.value = swell.uShadeOn.value = 0; this.shake *= 1 - damp(1.5, dt); this.closeness *= 1 - damp(0.5, dt);
      if (this.attention >= 0.995) this.begin(p); else return;
    }
    this.age += dt; const c = this.centre; if (this.leg !== 'go') { const k = damp(this.leg === 'come' ? 1.2 : 0.35, dt); c.x += (p.x - c.x) * k; c.z += (p.z - c.z) * k; }
    const pace = this.leg === 'come' ? 25 : this.leg === 'circle' ? 15.5 : 19; this.speed += (pace - this.speed) * damp(0.6, dt); this.along += this.speed * dt;
    for (let n = 0; n < 6 && (this.track.length + this.base) * STEP < this.along + 26; n++) this.#lay();

    const J = this.joints; let nearest = 1e9, highest = -99;
    for (let i = 0; i < JOINTS; i++) {
      const o = (this.offs[i] = this.#at(this.along - i * GAP, J[i])); this.data.set([J[i].x, J[i].y, J[i].z, 0], i * 4);
      if (o > -12) nearest = Math.min(nearest, Math.hypot(J[i].x - p.x, J[i].z - p.z)); if (i < 12) highest = Math.max(highest, o);
    }
    this.spine.needsUpdate = true; this.head.copy(J[0]); this.nearest = nearest;
    const u = this.uniforms; u.uBeat.value += dt * (1.1 + this.speed * 0.09); const yawn = this.leg === 'circle' && highest > 8 ? 1 : 0; this.jaw = (this.jaw ?? 0) + (yawn - (this.jaw ?? 0)) * damp(0.9, dt); u.uJaw.value = 0.12 + 0.88 * this.jaw;

    // Sand lifted over a shallow back, and shade under a raised one.
    let raised = 0, aloft = 0, cx = 0, cz = 0, reach = 0; const L = shared.uKeyDir.value, X = swell.uShadeX.value.set(L.z, 0, -L.x).normalize(), Y = swell.uShadeY.value.crossVectors(L, X);
    for (let k = 0; k < SWELLS; k++) {
      const i = Math.round((k + 0.35) * ((JOINTS - 1) / SWELLS)), g = girth(i * GAP), o = this.offs[i], big = g.up / 6, h = 3.4 * big * smoothstep(-21, -9, o) * (1 - smoothstep(-2, 6, o));
      swell.uSwell.value[k].set(J[i].x, J[i].z, 8 + 7 * big, h); raised = Math.max(raised, h); const up = o + g.up > 0; swell.uShade.value[k].set(J[i].dot(X), J[i].dot(Y), J[i].dot(L), up ? (g.w + g.up) * 0.52 : 0); if (up) aloft = 1; cx += J[i].x / SWELLS; cz += J[i].z / SWELLS;
    }
    for (const v of swell.uSwell.value) reach = Math.max(reach, Math.hypot(v.x - cx, v.y - cz) + v.z * 2.6); swell.uSwellBox.value.set(cx, cz, reach * reach); swell.uShadeOn.value = aloft; swell.uSwellOn.value = 1;

    // Where the hide breaks the surface the sand goes up with it.
    const wake = Math.floor(this.along / 6); this.spill = (this.spill ?? 0) + dt;
    if (wake !== this.wakeAt) { this.wakeAt = wake; const i = 7, o = this.offs[i]; if (Math.abs(o + 3) < 9) { const yaw = Math.atan2(J[i - 2].x - J[i + 2].x, J[i - 2].z - J[i + 2].z); marks.add(MARK.WAKE, J[i].x, J[i].z, yaw, 1, 1, 0.22); } }
    while (this.spill > 0.045) {
      this.spill -= 0.045;
      for (let tries = 0; tries < 5; tries++) {
        const i = 1 + Math.floor(Math.random() * (JOINTS - 12)), g = girth(i * GAP), o = this.offs[i], cut = o + g.up > -1.5 && o - g.down < 1.5; if (!cut && !(o > 4 && Math.random() < 0.18)) continue;
        const fx = J[i - 1].x - J[i].x, fz = J[i - 1].z - J[i].z, l = Math.hypot(fx, fz) || 1, side = Math.random() < 0.5 ? -1 : 1, w = side * g.w * (0.6 + Math.random() * 0.7), x = J[i].x - (fz / l) * w, z = J[i].z + (fx / l) * w, steep = Math.abs(this.offs[i - 1] - this.offs[i + 1]) / (2 * GAP);
        if (cut) { const y = groundHeight(x, z), power = 0.5 + 1.6 * steep; billows.add(x, y + 1, z, (-fz / l) * side * 5 + (fx / l) * 4, 3 + 7 * power * Math.random(), (fx / l) * side * 5 + (fz / l) * 4, 2.5 + 2.5 * Math.random(), 6 + 9 * power, 2.6 + 3.2 * Math.random(), 0.34 + 0.2 * power); }
        else billows.add(x * 0.75 + J[i].x * 0.25, J[i].y - g.down * 0.4, z * 0.75 + J[i].z * 0.25, (fx / l) * 3, -5, (fz / l) * 3, 1.2, 4.5, 1.8, 0.30); // sand still pouring off
        break;
      }
    }
    // Where it comes up and goes down the sand is thrown aside and hangs in the air.
    this.burst = (this.burst ?? 0) + dt; let crossings = 0;
    if (this.burst > 0.09) { this.burst = 0;
      for (let i = 2; i < JOINTS - 14 && crossings < 3; i += 1) {
        const a = this.offs[i - 1] + 2, b = this.offs[i] + 2; if (a * b > 0) continue; crossings++; if (crossings === 1) this.loud = J[i]; const g = girth(i * GAP), big = g.w / 12, rising = a > b, fx = J[i - 1].x - J[i].x, fz = J[i - 1].z - J[i].z, l = Math.hypot(fx, fz) || 1;
        for (let k = 0; k < 4; k++) { const th = (k + Math.random()) * 1.571, across = Math.cos(th) * g.w * 1.05, along = Math.sin(th) * 9 * big + (rising ? 3 : 5), x = J[i].x - (fz / l) * across + (fx / l) * along, z = J[i].z + (fx / l) * across + (fz / l) * along, y = groundHeight(x, z), q = Math.sign(across) * (3 + 4 * Math.random());
          billows.add(x, y + 0.8, z, (-fz / l) * q + (fx / l) * 5, (5 + 9 * Math.random()) * big, (fx / l) * q + (fz / l) * 5, 2.2 * big, (6 + 9 * Math.random()) * big, 2.4 + 2.8 * Math.random(), 0.62); }
      } }
    if (this.leg === 'circle' && Math.random() < dt * 1.6) { const i = 14 + Math.floor(Math.random() * 60), g = girth(i * GAP); if (this.offs[i] > 2) for (let k = 0; k < 4; k++) billows.add(J[i].x, J[i].y + g.up, J[i].z, wind.x * 3, 9 + 5 * Math.random(), wind.z * 3, 0.8, 4.5 + k, 2.4, 0.32); } // breath through the keel

    const near = 1 - smoothstep(35, 330, Math.hypot(this.head.x - p.x, this.head.z - p.z)), body = 1 - smoothstep(30, 200, nearest); this.closeness += (Math.max(near, body) - this.closeness) * damp(1.4, dt);
    const heave = 0.55 + 0.45 * Math.sin(this.age * 2.3) * Math.sin(this.age * 0.9 + 1); this.shake = Math.pow(this.closeness, 1.6) * heave;
    // Loose grains dance round the walker's feet.
    if (this.shake > 0.12 && player.grounded && player.surface.kind !== 'stone' && Math.random() < this.shake * dt * 26) { const a = Math.random() * 6.283, d = 0.3 + Math.random() * 2.2, x = p.x + Math.cos(a) * d, z = p.z + Math.sin(a) * d; particles.jump(x, groundHeight(x, z), z, 0.06 + 0.12 * this.shake, 0.5); }
    this.#repel(player, dt);
    if (this.leg === 'go' && this.offs[JOINTS - 20] < -24 && this.offs[0] < -30) { this.state = 'away'; this.rest = 75; this.mesh.visible = false; swell.uSwellOn.value = swell.uShadeOn.value = 0; this.events.push('gone'); }
  }
  /** Moving sand carries the walker aside long before the body arrives. */
  #repel(player, dt) {
    const p = player.position; for (let i = 0; i < JOINTS; i += 3) { if (this.offs[i] < -14 || this.offs[i] > 11) continue; const j = this.joints[i], dx = p.x - j.x, dz = p.z - j.z, d = Math.hypot(dx, dz), r = girth(i * GAP).w + 11; if (d < r && d > 0.01) { const k = Math.min(1, dt * 5) * (r - d); p.x += (dx / d) * k; p.z += (dz / d) * k; } }
  }
}
