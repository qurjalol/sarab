/**
 * The traveller: someone who has lived out here a long time. Wound head cloth,
 * veil to the eyes, a dark coat gone pale with dust, bound shins and hands.
 * Legs reach for the feet the gait has planted, hands for the ground when
 * drumming; coat and cloth answer to the legs, movement and wind.
 */
import * as THREE from 'three';
import { groundHeight } from '../world/field.js';
import { worldify } from '../render/worldMaterial.js';
import { TNOISE_GLSL } from '../render/worldMaterial.js';
import { boot, forearm, hand, head, paint, setFineness, shin, thigh, torso, upperArm } from './figure.js';
import { BALL, HEEL } from './gait.js';
import { clamp, damp, lerp, saturate, smoothstep, wrapAngle } from '../core/noise.js';

const V = THREE.Vector3;
// Woven cloth with worn highs, stains and stitching wear, and sand settled on whatever faces up or drags low.
const FABRIC = {
  uniforms: { uFoot: { value: new THREE.Vector3() }, uCaked: { value: 0 } },
  vertexPars: 'attribute vec2 aStuff; varying vec2 vStuff, vCloth;',
  vertex: '#include <begin_vertex>\nvStuff = aStuff; vCloth = uv;',
  fragmentPars: 'uniform vec3 uFoot; uniform float uCaked; varying vec2 vStuff, vCloth; float gThread, gFuzz;',
  color: `diffuseColor.rgb *= vColor.rgb;
  { vec3 q = vWorld - uFoot; vec2 c = vCloth; float w = vStuff.y; vec2 th = c * vec2(2600.0); float fine = 1.0 - smoothstep(0.35, 1.3, max(fwidth(th.x), fwidth(th.y)) * 0.5);
    float slub = tnoise(vec2(c.x * 38.0, c.y * 420.0), 821) * 0.5 + tnoise(vec2(c.x * 420.0, c.y * 38.0), 822) * 0.5; gThread = sin(th.x) * sin(th.y);
    float blot = tnoise(c * 9.0 + 3.0, 823) * 0.6 + tnoise(c * 31.0, 824) * 0.4, scuff = smoothstep(0.52, 0.8, tnoise(c * vec2(17.0, 23.0), 825) * 0.65 + slub * 0.35);
    diffuseColor.rgb *= mix(vec3(0.88 + 0.24 * blot), vec3((0.70 + 0.30 * gThread * fine + 0.34 * slub) * (0.74 + 0.52 * blot)), w);
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.9 + 0.012, scuff * w * 0.42);
    vec3 up = (vec4(normalize(vNormal), 0.0) * viewMatrix).xyz; if (!gl_FrontFacing) up = -up;
    float low = 1.0 - smoothstep(0.05, 0.95, q.y + blot * 0.35), rest = smoothstep(0.25, 0.95, up.y + (blot - 0.5) * 0.6), dust = clamp(low * 0.40 + rest * 0.26 * step(0.05, w) + uCaked * (0.3 + 0.35 * blot), 0.0, 0.8) * (0.35 + 0.65 * smoothstep(0.02, 0.4, w + 0.12));
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.455, 0.300, 0.180), dust); gFuzz = slub; gOpen = 0.78 + 0.22 * smoothstep(-0.6, 0.5, up.y); }`,
  rough: 'float roughnessFactor = vStuff.x;',
  bump: `{ vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition); vec2 tx = dFdx(vCloth), ty = dFdy(vCloth); float det = tx.x * ty.y - tx.y * ty.x;
    if (abs(det) > 1e-12 && vStuff.y > 0.0) { vec3 T = normalize((px * ty.y - py * tx.y) * sign(det)), B = normalize((py * tx.x - px * ty.x) * sign(det)); vec2 th = vCloth * 2600.0; float fine = 1.0 - smoothstep(0.35, 1.3, max(fwidth(th.x), fwidth(th.y)) * 0.5);
      vec2 e = vec2(0.004, 0.0); float a0 = tnoise(vCloth * vec2(70.0, 44.0), 826); vec2 crease = vec2(tnoise((vCloth + e.xy) * vec2(70.0, 44.0), 826) - a0, tnoise((vCloth + e.yx) * vec2(70.0, 44.0), 826) - a0);
      normal = normalize(normal - (T * (cos(th.x) * sin(th.y) * 0.30 * fine + crease.x * 0.9) + B * (sin(th.x) * cos(th.y) * 0.30 * fine + crease.y * 0.9)) * vStuff.y); } }`,
};
const THIGH = 0.435, SHIN = 0.43, ANKLE = 0.085, ARM = 0.30, FORE = 0.265, HIP_W = 0.082;
const HIP_Y = ANKLE + (THIGH + SHIN) * 0.985 + 0.004; // standing: legs all but straight, knees not locked

/** Scratch vectors, handed out in turn and all taken back at the start of a frame, so walking leaves no litter behind it. */
const pool = Array.from({ length: 320 }, () => new V()); let used = 0;
const v = (x = 0, y = 0, z = 0) => pool[used++ % pool.length].set(x, y, z), dup = (a) => v(a.x, a.y, a.z);
const M4 = new THREE.Matrix4(), Q4 = new THREE.Quaternion();

class Cloth {
  constructor(cols, rows, width, length) {
    this.cols = cols; this.rows = rows; this.dx = width / (cols - 1); this.dy = length / (rows - 1);
    const n = cols * rows; this.p = Array.from({ length: n }, () => new V()); this.q = Array.from({ length: n }, () => new V());
    this.geometry = new THREE.PlaneGeometry(1, 1, cols - 1, rows - 1); this.fresh = true; this.tmp = new V();
  }
  /** pins: positions for the top row; bodies: [{a,b,r}] capsules to stay outside of. */
  step(dt, pins, bodies, wind, ground, t) {
    const { cols, rows, p, q } = this, force = wind.length();
    if (this.fresh || p[0].distanceToSquared(pins[0]) > 4) { for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) { p[j * cols + i].copy(pins[i]); p[j * cols + i].y -= j * this.dy; q[j * cols + i].copy(p[j * cols + i]); } this.fresh = false; }
    const sub = Math.min(3, Math.max(1, Math.ceil(dt / 0.012))), h = Math.min(dt, 0.05) / sub, tmp = this.tmp;
    for (let s = 0; s < sub; s++) {
      for (let j = 1; j < rows; j++) for (let i = 0; i < cols; i++) {
        const k = j * cols + i, a = p[k], b = q[k]; const flutter = Math.sin(t * 10 - j * 1.15 + i * 0.55) * 0.5 + Math.sin(t * 6.1 - j * 0.6 + i * 1.7) * 0.4; // waves run toward the free edge
        const vx = (a.x - b.x) / h, vy = (a.y - b.y) / h, vz = (a.z - b.z) / h, drag = this.drag ?? 1.0;
        b.copy(a);
        a.x += vx * h * 0.985 + ((wind.x - vx) * drag + flutter * wind.z * 1.1) * h * h; a.y += vy * h * 0.985 + (-9 + (0 - vy) * drag * 0.6 + flutter * force * 1.5 + force * 0.12) * h * h; a.z += vz * h * 0.985 + ((wind.z - vz) * drag - flutter * wind.x * 1.1) * h * h;
      }
      for (let it = 0; it < 5; it++) {
        for (let i = 0; i < cols; i++) p[i].copy(pins[i]);
        const link = (a, b, len, wa) => { tmp.subVectors(p[b], p[a]); const d = tmp.length() || 1e-5, e = (d - len) / d; p[a].addScaledVector(tmp, e * wa); p[b].addScaledVector(tmp, -e * (1 - wa)); };
        for (let j = 1; j < rows; j++) for (let i = 0; i < cols; i++) { link((j - 1) * cols + i, j * cols + i, this.dy, j === 1 ? 0 : 0.5); if (i) link(j * cols + i - 1, j * cols + i, this.dx * (1 + 0.25 * (j / rows)), 0.5); }
        for (let k = cols; k < p.length; k++) {
          const a = p[k];
          for (const b of bodies) { const ab = tmp.subVectors(b.b, b.a), u = saturate(((a.x - b.a.x) * ab.x + (a.y - b.a.y) * ab.y + (a.z - b.a.z) * ab.z) / ab.lengthSq()); const cx = b.a.x + ab.x * u, cy = b.a.y + ab.y * u, cz = b.a.z + ab.z * u, r = b.r + (b.r2 - b.r) * u; const dx = a.x - cx, dy = a.y - cy, dz = a.z - cz, d = Math.hypot(dx, dy, dz) || 1e-4; if (d < r) { const m = r / d; a.set(cx + dx * m, cy + dy * m, cz + dz * m); } }
          if (a.y < ground + 0.03) a.y = ground + 0.03;
        }
      }
    }
    const pos = this.geometry.attributes.position; for (let k = 0; k < p.length; k++) pos.setXYZ(k, p[k].x, p[k].y, p[k].z);
    pos.needsUpdate = true; this.geometry.computeVertexNormals();
  }
}

export class Traveller {
  constructor(clip, fineness = 1) {
    setFineness(fineness); const solid = worldify(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide }), clip, FABRIC, 'traveller');
    this.group = new THREE.Group(); this.upper = []; this.lower = []; this.reach = [];
    const ghost = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide });
    const add = (geometry, list, parent = this.group) => { const m = new THREE.Mesh(geometry, solid); m.castShadow = m.receiveShadow = true; m.frustumCulled = false; m.userData = { solid, ghost }; parent.add(m); list.push(m); return m; };
    const G = { thigh: thigh(), shin: shin(), boot: boot(), arm: upperArm(), fore: forearm() };
    this.legs = [0, 1].map(() => ({ thigh: add(G.thigh, this.lower), shin: add(G.shin, this.lower), boot: add(G.boot, this.lower) }));
    this.torso = new THREE.Group(); this.group.add(this.torso); const up = this.upper; add(torso(), up, this.torso); // origin at the pelvis
    this.head = new THREE.Group(); this.head.position.set(0, 0.575, 0.012); this.torso.add(this.head); add(head(), up, this.head);
    this.arms = [-1, 1].map((side) => ({ side, a: add(G.arm, up), b: add(G.fore, this.reach), hand: add(hand(side), this.reach) }));

    // Skirt of the coat, deformed every frame.
    this.rings = 11; this.seg = 56; const sk = new THREE.CylinderGeometry(1, 1, 1, this.seg, this.rings, true); this.skirt = add(paint(sk, 'coat', 0.92), up); { const uv = sk.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 1.15, uv.getY(i) * 0.7); }
    this.cloth = new Cloth(9, 11, 0.42, 0.66); this.cape = add(paint(this.cloth.geometry, 'shawl', 0.92), up); { const uv = this.cloth.geometry.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 0.42, uv.getY(i) * 0.8); }
    this.tail = new Cloth(3, 8, 0.085, 0.36); this.scarf = add(paint(this.tail.geometry, 'wrap'), up); { const uv = this.tail.geometry.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 0.085, uv.getY(i) * 0.36); }
    this.pelvis = new V(); this.pitch = 0; this.roll = 0; this.lag = new V(); this.lagV = new V(); this.first = new V(); this.t = 0;
    const some = (n) => Array.from({ length: n }, () => new V()); this.pins = some(9); this.tie = some(3); this.bodies = Array.from({ length: 5 }, () => ({ a: new V(), b: new V(), r: 0, r2: 0 })); this.capeAgainst = this.bodies.slice(0, 3); this.tailAgainst = [this.bodies[3], this.bodies[4], this.bodies[2]];
  }

  /** Aim a part's -y from a to b. `front` keeps its front facing the way the body faces; `length` is what it was modelled at. */
  #aim(mesh, a, b, front, length = 0) { mesh.position.copy(a); const y = v().subVectors(a, b), l = y.length() || 1; y.divideScalar(l); const z = dup(front).addScaledVector(y, -front.dot(y)).normalize(), x = v().crossVectors(y, z); mesh.quaternion.setFromRotationMatrix(M4.makeBasis(x, y, z)); if (length) mesh.scale.y = l / length; }
  #joint(a, c, l1, l2, pole) { // two-bone reach
    const d = v().subVectors(c, a); let L = d.length(); const max = (l1 + l2) * 0.998; if (L > max) { d.multiplyScalar(max / L); L = max; }
    const x = (l1 * l1 - l2 * l2 + L * L) / (2 * L), y = Math.sqrt(Math.max(0, l1 * l1 - x * x)); d.normalize();
    const n = dup(pole).addScaledVector(d, -pole.dot(d)).normalize(); return dup(a).addScaledVector(d, x).addScaledVector(n, y);
  }

  update(dt, player, gait, wind, view, drum) {
    used = 0; this.t += dt; const p = player.position, yaw = player.facing, s = Math.sin(yaw), c = Math.cos(yaw), run = gait.run, A = gait.amount, D = gait.reachDiff, t = this.t;
    const fwd = v(s, 0, c), right = v(-c, 0, s), ease = (name, to, rate) => (this[name] = (this[name] ?? to) + (to - (this[name] ?? to)) * damp(rate, dt));
    this.group.position.copy(p); FABRIC.uniforms.uFoot.value.copy(p); // children are relative to the ground point
    const low0 = drum?.kneel ?? 0, K = smoothstep(0, 1, low0), dip = Math.sin(Math.PI * low0), idle = (1 - A) * (1 - K), storm = wind.force ?? 0;
    FABRIC.uniforms.uCaked.value += ((wind.inside ?? 0) * 0.55 - FABRIC.uniforms.uCaked.value) * damp(0.05, dt);

    // --- What the body answers to: pace, turning, slope, the push of the air ---
    const accel = clamp(((player.velocity.x - this.first.x) * fwd.x + (player.velocity.z - this.first.z) * fwd.z) / Math.max(dt, 1e-3), -8, 8); this.first.copy(player.velocity);
    const push = ease('push', accel, 5), turn = ease('turning', player.turn ?? 0, 7), head_ = -(wind.x * fwd.x + wind.z * fwd.z) * storm, cross = (wind.x * right.x + wind.z * right.z) * storm;
    const lean = 0.035 + 0.030 * A + 0.15 * run + player.lean * 0.20 + push * 0.018 + 0.15 * head_ * (1 + 0.25 * (wind.surge ?? 0)); // from the ankles up
    ease('pitch', lean, 5); ease('roll', clamp(-turn * player.speed * 0.022, -0.13, 0.13) - cross * 0.09 + gait.shift * 0.018 * (1 - run), 6);
    // At rest the weight settles on one leg, then after a while the other. Breath never stops, and deepens after a run.
    const rest = ease('rest', idle * Math.tanh(2.4 * Math.sin(t * 0.21 + 0.6 * Math.sin(t * 0.13))), 1.6), puff = ease('puff', saturate(player.effort ?? 0), 0.25), breath = Math.sin((this.air = (this.air ?? 0) + dt * (1.3 + 2.6 * puff))) * (0.006 + 0.012 * puff);

    const rel = gait.feet.map((f) => v().subVectors(f.pos, p));
    // Kneeling: the feet go back one after the other and tuck under, toes in the sand.
    const Ks = [smoothstep(0.32, 1, low0), smoothstep(0, 0.7, low0)]; // right knee first, then the left
    if (K > 0) rel.forEach((q, i) => { const k = Ks[i]; if (k <= 0) return; const o = dup(fwd).multiplyScalar(-0.27).addScaledVector(right, gait.feet[i].side * 0.085), y = groundHeight(p.x + o.x, p.z + o.z) - p.y; q.lerp(v(o.x, y, o.z), k); q.y += Math.sin(Math.PI * k) * 0.07; });
    const plant = this.legs.map((leg, i) => { // the ankle, given how far the foot has rolled over its heel or its ball
      const f = gait.feet[i], fs = Math.sin(f.yaw), fc = Math.cos(f.yaw), toes = Ks[i], on = player.grounded ? 1 : 0, { x, z } = f.pos;
      const tip = Math.atan((groundHeight(x + fs * 0.13, z + fc * 0.13) - groundHeight(x - fs * 0.1, z - fc * 0.1)) / 0.23), tilt = Math.atan((groundHeight(x + fc * 0.05, z - fs * 0.05) - groundHeight(x - fc * 0.05, z + fs * 0.05)) / 0.1), firm = f.swing || f.solo ? 0.7 : 1;
      leg.tip = (leg.tip ?? 0) + (clamp(tip, -0.7, 0.7) * on * firm - (leg.tip ?? 0)) * damp(18, dt); leg.tilt = (leg.tilt ?? 0) + (clamp(tilt, -0.6, 0.6) * on * firm - (leg.tilt ?? 0)) * damp(18, dt);
      const a = lerp(f.pitch, 0, toes), base = -leg.tip * (1 - toes), rot = base + a, hinge = a > 0 ? BALL : -HEEL; // turn about the point that touches
      // hinge point on the slope, then back from it to the ankle along the rolled foot
      const hx = hinge * Math.cos(base), hy = -hinge * Math.sin(base), ax = hx - hinge * Math.cos(rot) + ANKLE * Math.sin(rot), ay = hy + hinge * Math.sin(rot) + ANKLE * Math.cos(rot), sink = f.swing || f.solo || !on ? 0 : 0.016 * (1 - toes);
      const n = dup(rel[i]); n.x += fs * (ax - 0.05 * toes); n.z += fc * (ax - 0.05 * toes); n.y += ay - sink + 0.065 * toes; leg.rot = rot; return n;
    });

    // --- Pelvis: carried as high as the standing leg lets it be, so the knees do the work of the ground ---
    const reach = (THIGH + SHIN) * 0.992; let top = HIP_Y - 0.012 * A - 0.045 * run - 0.02 * storm - 0.010 * Math.abs(rest) + gait.bob - (view.dip ?? 0) * 0.55;
    if (player.grounded) this.legs.forEach((leg, i) => { const f = gait.feet[i], q = plant[i], h = Math.hypot(q.x - right.x * f.side * HIP_W, q.z - right.z * f.side * HIP_W), hold = f.swing ? 0.10 : 0; top = Math.min(top, q.y + Math.sqrt(Math.max(0.05, reach * reach - Math.min(h, 0.8) ** 2)) + hold); });
    const y0 = lerp(top, 0, 0); this.hipY = (this.hipY ?? y0) + (y0 - (this.hipY ?? y0)) * damp(y0 < (this.hipY ?? y0) ? 40 : 14, dt);
    this.pelvis.set(0, this.hipY, 0).addScaledVector(right, gait.sway + rest * 0.026).addScaledVector(fwd, 0.004 + 0.045 * run + push * 0.004);
    const jolt = drum?.jolt ?? 0, lob = (drum?.sway ?? 0) * K; if (K > 0) { this.pelvis.y = lerp(this.pelvis.y, 0.36 + groundHeight(p.x - fwd.x * 0.1, p.z - fwd.z * 0.1) - p.y - 0.012 * jolt, K); this.pelvis.addScaledVector(fwd, -0.25 * K - 0.10 * dip).addScaledVector(right, lob * 0.028); }
    const list = (gait.shift * 0.045 * (1 - run * 0.5) + rest * 0.055) * (1 - K), twist = -D * lerp(0.085, 0.13, run); // the hip drops over the leg that swings, and goes forward with it

    this.legs.forEach((leg, i) => {
      const f = gait.feet[i], side = f.side, hip = dup(this.pelvis).addScaledVector(right, side * HIP_W).addScaledVector(fwd, (side < 0 ? 1 : -1) * D * 0.012 * (1 - K)); hip.y += side * list * HIP_W;
      const fs = Math.sin(f.yaw), fc = Math.cos(f.yaw), toes = Ks[i], ankle = plant[i], r0 = v().subVectors(ankle, hip), L = r0.length(), max = (THIGH + SHIN) * 0.998; if (L > max) ankle.copy(hip).addScaledVector(r0, max / L);
      const knee = this.#joint(hip, ankle, THIGH, SHIN, v(fs, 0.1, fc).addScaledVector(right, side * (0.05 + 0.23 * toes)));
      const face = v(fs, 0.02, fc); this.#aim(leg.thigh, hip, knee, face, 0.45); this.#aim(leg.shin, knee, ankle, face, 0.45);
      leg.boot.rotation.set(leg.rot + toes * 1.12, f.yaw, leg.tilt * (1 - toes), 'YXZ'); leg.boot.position.copy(v(0, -ANKLE, 0).applyQuaternion(leg.boot.quaternion)).add(ankle);
      leg.k = knee; leg.a = ankle; leg.h = hip;
    });

    // --- Chest and head: the chest answers the hips, the head stays level and looks where it is going ---
    const T = this.torso; T.position.copy(this.pelvis);
    if (K > 0) { // bow just far enough that both palms can meet the ground
      let bow = 0.86; const far = Math.min(drum.hands[0].at.y, drum.hands[1].at.y) - p.y + 0.034; for (; bow < 1.5; bow += 0.03) { const y = this.pelvis.y + Math.cos(bow) * 0.385 - Math.sin(bow) * 0.03, z = -0.25 + Math.sin(bow) * 0.385 + Math.cos(bow) * 0.03; if (Math.hypot(0.285 - z, y - far, 0.05) < 0.535) break; }
      this.bow = (this.bow ?? bow) + (bow - (this.bow ?? bow)) * damp(8, dt); } else this.bow = undefined;
    const counter = D * lerp(0.075, 0.17, run) + turn * 0.045, chest = (this.pitch + breath * 0.5 + 0.012 * Math.cos((gait.cycle - gait.part / 2) * 12.566 + 0.9) * A) * (1 - K) + K * ((this.bow ?? 0) + 0.06 * jolt + 0.03 * Math.abs(lob)), tilt = this.roll - rest * 0.035 + lob * 0.085;
    T.rotation.set(chest, yaw + (counter + rest * 0.03) * (1 - K) - lob * 0.17, tilt, 'YXZ');
    const gaze = wrapAngle(Math.atan2(-Math.sin(view.yaw), -Math.cos(view.yaw)) - yaw), look = Math.abs(gaze) > 2.0 ? 0 : clamp(gaze, -1.05, 1.05), swing = ease('look', (look * (0.35 + 0.45 * idle) + turn * 0.10) * (1 - K), 4.5), brow = ease('brow', clamp(-view.pitch, -0.5, 0.6) * 0.5 * (1 - K) + 0.16 * Math.max(0, head_), 5);
    this.head.rotation.set(-chest * lerp(0.82, 0.60 / Math.max(0.6, chest), K) + brow + 0.05 * jolt - 0.02, swing * 0.82 - counter * 0.8 * (1 - K) + lob * 0.10, -tilt * 0.75 - swing * 0.06 - lob * 0.05, 'YXZ');
    T.updateMatrix(); const at = (x, y, z) => v(x, y, z).applyMatrix4(T.matrix), cf = v(0, 0, 1).applyQuaternion(T.quaternion), cr = v(-1, 0, 0).applyQuaternion(T.quaternion); cf.y = 0; cf.normalize(); cr.y = 0; cr.normalize();

    // --- Arms: hung from relaxed shoulders, swinging late and a little across the body; elbows never lock ---
    const guard = ease('guard', saturate((head_ - 0.45) * 2.4) * (1 - run) * (1 - K), 1.6); // a forearm goes up against blown sand
    this.arms.forEach((arm, i) => {
      const goal0 = arm.side * D * lerp(0.31, 0.62, run); arm.sw = (arm.sw ?? 0) + (goal0 - (arm.sw ?? 0)) * damp(13, dt); arm.late = (arm.late ?? 0) + (arm.sw - (arm.late ?? 0)) * damp(9, dt);
      const sh = at(-arm.side * 0.160, 0.398 + breath * 0.5 - 0.02 * K, -0.002 + 0.03 * K), swing_ = arm.sw - 0.05 + push * 0.010, bend = lerp(0.24, 1.35, run) + Math.max(0, arm.late) * lerp(0.55, 0.35, run) + 0.05 * storm, out = 0.135 + 0.03 * run + 0.03 * Math.abs(cross);
      const bone = (from, len, ang, wide) => dup(from).addScaledVector(cf, Math.sin(ang) * Math.cos(wide) * len).addScaledVector(cr, arm.side * Math.sin(wide) * len).add(v(0, -Math.cos(ang) * Math.cos(wide) * len, 0));
      let e = bone(sh, ARM, swing_, out), w = bone(e, FORE, swing_ + bend, -0.10 - 0.10 * run - 0.12 * Math.max(0, arm.late)), palm = 0;
      if (guard > 0.01 && arm.side > 0) { const g = v(0, 0, 0).applyMatrix4(M4.multiplyMatrices(T.matrix, this.head.matrix.compose(this.head.position, this.head.quaternion, this.head.scale))).addScaledVector(cf, 0.21).add(v(0, 0.13, 0)).addScaledVector(cr, -0.05), h = dup(w).lerp(g, smoothstep(0, 1, guard)); e = this.#joint(sh, h, ARM, FORE, dup(cr).add(v(0, -0.45, 0))); w = v().subVectors(h, sh); const m = (ARM + FORE) * 0.99; if (w.length() > m) w.setLength(m); w.add(sh); }
      if (K > 0) { // the palm goes to the exact spot the blow is reported at
        const h = drum.hands[i], target = v().subVectors(h.at, p); target.y += h.lift; palm = K; const flat = 1 - smoothstep(0.0, 0.16, h.lift); // fingers lead on the way up, the whole palm lands
        const wrist = dup(target).addScaledVector(fwd, -0.085 * (0.55 + 0.45 * flat)); wrist.y += 0.034 + 0.05 * (1 - flat) - 0.008 * h.press; const goal = dup(w).lerp(wrist, K), d = goal.distanceTo(sh), most = (ARM + FORE) * 0.997; if (d > most) goal.sub(sh).multiplyScalar(most / d).add(sh);
        e = this.#joint(sh, goal, ARM, FORE, dup(right).multiplyScalar(arm.side * 0.85).addScaledVector(fwd, -0.55).add(v(0, 0.1, 0))); w = goal; arm.tip = target;
      }
      this.#aim(arm.a, sh, e, cf); this.#aim(arm.b, e, w, cf); arm.hand.position.copy(w); arm.hand.quaternion.copy(arm.b.quaternion).multiply(Q4.setFromAxisAngle(v(1, 0, 0), 0.10 + (arm.late - arm.sw) * 0.5)); // a loose wrist
      if (palm > 0) { const y = v().subVectors(w, arm.tip).normalize(), n = v(0, 1, 0).addScaledVector(y, -y.y).normalize(), x = dup(n).multiplyScalar(arm.side), z = v().crossVectors(x, y); arm.hand.quaternion.slerp(Q4.setFromRotationMatrix(M4.makeBasis(x, y, z)), palm); }
    });

    // --- Coat skirt: hung from the hips, opened by the knees, dragged by its own weight ---
    const speed = wind.speed, wv = v(wind.x * speed, 0, wind.z * speed), blow = dup(wv).multiplyScalar(0.0075 + 0.004 * storm).addScaledVector(player.velocity, -0.022); if (blow.length() > 0.20) blow.setLength(0.20);
    const spring = this.lagV, sub = Math.min(dt, 0.04); spring.addScaledVector(v().subVectors(blow, this.lag), 46 * sub).multiplyScalar(Math.exp(-5.2 * sub)); this.lag.addScaledVector(spring, sub); // overshoots and swings back
    const pos = this.skirt.geometry.attributes.position, seg = this.seg, floor0 = Math.min(rel[0].y, rel[1].y), hem = lerp(0.60, 0.42, K), cy = Math.cos(yaw + twist), sy = Math.sin(yaw + twist);
    const lagL = Math.hypot(this.lag.x, this.lag.z) || 1, lx = this.lag.x / lagL, lz = this.lag.z / lagL;
    for (let j = 0; j <= this.rings; j++) {
      const u = j / this.rings, drop = this.pelvis.y + 0.05 - u * hem, base = lerp(0.150, 0.196 + 0.095 * K, Math.pow(u, 0.75)); let ax = 0, az = 0, bx = 0, bz = 0;
      for (let i = 0; i < 2; i++) { const l = this.legs[i], up = drop > l.k.y, a = up ? l.h : l.k, b = up ? l.k : l.a, k = saturate((a.y - drop) / Math.max(0.05, a.y - b.y)), x = lerp(a.x, b.x, k), z = lerp(a.z, b.z, k); if (i) { bx = x; bz = z; } else { ax = x; az = z; } }
      const cx = lerp(this.pelvis.x, (ax + bx) / 2, u * 0.6), cz = lerp(this.pelvis.z, (az + bz) / 2, u * 0.6), lift = u * u;
      for (let i = 0; i <= seg; i++) {
        const a = ((i % seg) / seg) * 6.2831853, ca = Math.cos(a), sa = Math.sin(a), dx = sa * cy + ca * sy, dz = ca * cy - sa * sy; let r = base * (1 - 0.22 * ca * ca); // flatter front to back
        if (j === 0) r = 0.01; // closed at the waist
        else for (let q = 0; q < 2; q++) { const m = ((q ? bx : ax) - cx) * dx + ((q ? bz : az) - cz) * dz + 0.094 + 0.006 * u, h = saturate(0.5 + (0.5 * (m - r)) / 0.07); r = lerp(r, m, h) + 0.07 * h * (1 - h); }
        const most = base * 1.10 + 0.025 + 0.085 * u + 0.30 * K; if (r > most) r = most + 0.05 * (1 - Math.exp(-(r - most) / 0.12)); // cloth has only so much width
        // Gathered under the belt, it falls in deep uneven pleats that soften where a leg fills them.
        const pl = Math.sin(a * 9 + 0.7 * Math.sin(a * 2 + 1)) * 0.6 + Math.sin(a * 14 + 2.1 + u) * 0.4, slack = saturate(1 - (r - base) * 9); r += (pl > 0 ? pl * 0.7 : pl) * 0.019 * Math.pow(u, 0.7) * (0.45 + 0.55 * slack);
        const ripple = Math.sin(t * (5 + speed * 0.22) - u * 4.5 + a * 2) * 0.0024 * Math.min(speed, 16) * lift, down = Math.max(drop - 0.030 * lift * Math.sin(a * 2 + 0.8) - 0.012 * lift * Math.sin(a * 5), floor0 + 0.035);
        // The windward side is pressed against the legs; only the lee side has cloth to give, and it goes in billows, not as a board.
        const lee = saturate(0.5 + 0.5 * (dx * lx + dz * lz)), give = lift * (0.16 + 1.14 * lee * lee) * (0.86 + 0.20 * Math.sin(t * (4.2 + speed * 0.12) + a * 3 - u * 3.2)), belly = Math.sin(u * 2.6) * 0.16 * lagL * lee;
        pos.setXYZ(j * (seg + 1) + i, cx + dx * r + this.lag.x * give + lx * belly + wind.x * ripple, down + lagL * give * 0.42, cz + dz * r + this.lag.z * give + lz * belly + wind.z * ripple);
      }
    }
    pos.needsUpdate = true; this.skirt.geometry.computeVertexNormals();

    // Weather cloth, simulated in world space so it lags behind real motion.
    this.group.updateMatrixWorld(true); const world = (x, y, z) => at(x, y, z).add(p), pins = this.pins, B = this.bodies;
    for (let i = 0; i < 9; i++) { const k = i / 8 - 0.5; pins[i].copy(world(k * 0.33, 0.437 - k * k * 0.16, -0.128 - 0.036 * (1 - 4 * k * k))); }
    const set = (o, a, b, r, r2) => { o.a.copy(a); o.b.copy(b); o.r = r; o.r2 = r2; }, floor = groundHeight(p.x, p.z), waist = world(0, 0, 0);
    set(B[0], world(0, 0.42, 0), waist, 0.172, 0.188); set(B[1], waist, v(p.x + this.lag.x + this.pelvis.x, p.y + 0.30, p.z + this.lag.z + this.pelvis.z), 0.19, 0.25 + 0.05 * K); set(B[2], world(-0.16, 0.13, -0.160), world(0.16, 0.13, -0.160), 0.092, 0.092); set(B[3], world(0, 0.52, 0), world(0, 0.2, 0), 0.13, 0.18); set(B[4], world(0, 0.7, -0.01), world(0, 0.58, 0), 0.112, 0.10);
    wv.multiplyScalar(0.80 / (1 + speed / 17)); this.cloth.step(dt || 1 / 60, pins, this.capeAgainst, wv, floor, t); this.cape.position.copy(p).negate();
    // The loose end of the head cloth.
    const M = this.head.matrixWorld; for (let k = 0; k < 3; k++) this.tie[k].set(0.030 + (k - 1) * 0.004, 0.155 + (k - 1) * 0.036, -0.122).applyMatrix4(M);
    this.tail.step(dt || 1 / 60, this.tie, this.tailAgainst, wv.multiplyScalar(1.05), floor, t + 3); this.scarf.position.copy(p).negate();
  }
  /** In first person the upper body still casts a shadow but is not drawn. */
  setView(first) { for (const m of [...this.upper, ...this.reach]) m.material = first ? m.userData.ghost : m.userData.solid; }
}
