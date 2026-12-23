import * as THREE from 'three';
import { sampleField, groundHeight, groundNormal } from '../world/field.js';
import { clamp, damp, lerp, saturate, smoothstep, wrapAngle } from '../core/noise.js';

const WALK = 1.8, RUN = 5.2, GRAVITY = 9.2;

/** What is underfoot at a point: kind, loose-sand depth in metres, steepness. */
export function surfaceAt(x, z) {
  const f = sampleField(x, z), over = f.rock - f.sand, slip = f.slip;
  const n = groundNormal(x, z, { x: 0, y: 1, z: 0 }), grade = Math.hypot(n.x, n.z) / n.y;
  const depth = Math.max(0, -over);
  const kind = over > 0.06 ? 'stone' : slip > 0.4 && grade > 0.44 ? 'slip' : depth < 1.1 ? 'packed' : 'sand';
  return { kind, depth, grade, normal: n };
}

/** A body with weight: speed answers to slope, and steep loose sand carries you down. */
export class Player {
  constructor(x, z) {
    this.position = new THREE.Vector3(x, groundHeight(x, z), z);
    this.velocity = new THREE.Vector3(); this.facing = 0; this.turn = 0; this.speed = 0; this.grounded = true; this.running = false; this.fallSpeed = 0;
    this.surface = surfaceAt(x, z); this.auto = false; this.landed = 0;
  }
  teleport(x, z) { this.position.set(x, groundHeight(x, z), z); this.velocity.set(0, 0, 0); this.surface = surfaceAt(x, z); this.moved = true; }

  update(dt, input, yaw, boulders) {
    let f = input.axis(['KeyS', 'ArrowDown'], ['KeyW', 'ArrowUp']); const r = input.axis(['KeyA', 'ArrowLeft'], ['KeyD', 'ArrowRight']);
    if (f) this.auto = false; if (this.auto) f = 1;
    const p = this.position, v = this.velocity, s = (this.surface = surfaceAt(p.x, p.z)), n = s.normal;
    this.running = input.keys.has('ShiftLeft') || input.keys.has('ShiftRight');
    let wx = -Math.sin(yaw) * f + Math.cos(yaw) * r, wz = -Math.cos(yaw) * f - Math.sin(yaw) * r;
    if (this.held) wx = wz = 0; // kneeling
    const wl = Math.hypot(wx, wz);
    if (wl > 0) { wx /= wl; wz /= wl; }
    const climb = wl > 0 ? -(n.x * wx + n.z * wz) / n.y : 0; // rise per metre in the wished direction
    let top = this.running ? RUN : WALK;
    top *= climb > 0 ? 1 / (1 + climb * (s.kind === 'slip' ? 3.4 : 2.1)) : 1 + Math.min(0.28, -climb * 0.5);
    if (s.kind === 'sand' || s.kind === 'slip') top *= 0.93;
    const blow = this.blow ?? { x: 0, z: 0 }; top *= clamp(1 + (blow.x * wx + blow.z * wz) * 0.34, 0.6, 1.15); // leaning into a storm
    if (this.grounded) {
      const k = damp(wl > 0 ? (this.running ? 3.2 : 4.6) : 5.2, dt); // a body gathers way and gives it up again
      v.x = lerp(v.x, wx * top * Math.min(1, wl), k); v.z = lerp(v.z, wz * top * Math.min(1, wl), k);
      if (s.kind === 'slip') { const g = saturate((s.grade - 0.46) / 0.16) * 2.1 * dt * 6; v.x += n.x * g; v.z += n.z * g; }
      if (s.kind === 'stone' && s.grade > 1.15) { // too steep to stand: no climbing, slide off
        const up = -(v.x * n.x + v.z * n.z) / Math.hypot(n.x, n.z);
        if (up > 0) { const l = Math.hypot(n.x, n.z); v.x += (n.x / l) * up; v.z += (n.z / l) * up; }
        v.x += n.x * 9 * dt; v.z += n.z * 9 * dt;
      }
    } else { v.x += wx * 2.2 * dt; v.z += wz * 2.2 * dt; }

    const ox = p.x, oz = p.z; p.x += v.x * dt; p.z += v.z * dt;
    boulders?.push(p, 0.3);
    let h = groundHeight(p.x, p.z);
    const run = Math.hypot(p.x - ox, p.z - oz);
    if (this.grounded && h - p.y > run * 1.5 + 0.04) { // a riser: try to slip along it, otherwise stop
      const hx = groundHeight(p.x, oz), hz = groundHeight(ox, p.z), lim = p.y + run * 1.5 + 0.04;
      if (hx <= lim) p.z = oz; else if (hz <= lim) p.x = ox; else { p.x = ox; p.z = oz; }
      h = groundHeight(p.x, p.z);
    }
    if (dt > 0) { const k = 1 / dt; const rx = (p.x - ox) * k, rz = (p.z - oz) * k; if (Math.hypot(rx - v.x, rz - v.z) > 0.6) { v.x = rx; v.z = rz; } }

    this.landed = 0;
    if (this.grounded) {
      if (this.jump && !this.held) { this.fallSpeed = 3.3; this.grounded = false; this.leapt = true; p.y += 0.02; }
      else if (p.y - h > 0.22 + run * 1.2) { this.grounded = false; this.fallSpeed = 0; }
      else p.y = h;
    }
    if (!this.grounded) {
      this.fallSpeed -= GRAVITY * dt; p.y += this.fallSpeed * dt;
      if (p.y <= h) { this.landed = clamp(-this.fallSpeed / 6, 0.1, 1.6); p.y = h; this.grounded = true; this.fallSpeed = 0; const k = 1 - 0.25 * this.landed; v.x *= k; v.z *= k; }
    }
    this.jump = false;
    this.speed = Math.hypot(v.x, v.z);
    // Turning: the body swings towards where it is going at a rate a person can manage, slower at a run.
    const before = this.facing; let to = null, most = 0;
    if (!this.held && wl > 0 && this.speed > 0.12) { to = Math.atan2(wx, wz); most = lerp(5.2, 3.6, saturate(this.speed / RUN)); }
    else if (!this.held && this.gaze !== undefined && this.grounded) { const off = wrapAngle(this.gaze - this.facing); if (Math.abs(off) > 1.05) this.pivot = true; if (this.pivot) { to = this.gaze; most = 2.4; if (Math.abs(off) < 0.2) this.pivot = false; } } // standing: the feet follow once the neck will not
    const want = to === null ? 0 : clamp(wrapAngle(to - this.facing) * 7, -most, most); this.turn = lerp(this.turn, want, damp(11, dt)); this.facing = wrapAngle(this.facing + this.turn * dt);
    this.turned = wrapAngle(this.facing - before);
    this.effort = saturate(this.speed / RUN) * (1 + Math.max(0, climb) * 1.5);
    this.lean = smoothstep(0, 1, saturate(climb));
  }
}
