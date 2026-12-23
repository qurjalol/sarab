import * as THREE from 'three';
import { groundHeight } from '../world/field.js';
import { clamp, damp, lerp, saturate, smoothstep, wrapAngle } from '../core/noise.js';

const TAU = Math.PI * 2;
/** From the ankle: how far ahead the ball of the foot is, how far behind the heel. */
export const BALL = 0.115, HEEL = 0.075;

/**
 * Walking as a sequence of planted feet. A foot on the ground stays where it
 * was put until it is lifted, so prints, sounds and the visible leg all agree.
 * It lands on the heel, rolls flat, and leaves over the ball: `pitch` is that
 * roll (toes up below zero, heel up above it), and it runs without a break
 * from step to swing to step.
 */
export class Gait {
  constructor(player) {
    this.player = player; this.cycle = 0; this.onStep = () => {}; this.amount = 0; this.run = 0; this.bob = this.sway = this.shift = this.reachDiff = 0;
    this.feet = [-1, 1].map((side) => ({ side, pos: new THREE.Vector3(), from: new THREE.Vector3(), yaw: 0, pitch: 0, swing: false, solo: 0, fore: 0 })); this.target = new THREE.Vector3();
    this.reset();
  }
  reset() { for (const f of this.feet) { this.#home(f, f.pos, 0); f.swing = f.air = false; f.solo = 0; f.yaw = this.player.facing; f.pitch = 0; } }
  /** Where a foot belongs. Feet pass close under the body when walking and stand a little apart at rest. */
  #home(f, out, ahead) {
    const p = this.player, s = Math.sin(p.facing), c = Math.cos(p.facing), wide = lerp(0.092, lerp(0.056, 0.04, this.run), this.amount);
    const x = p.position.x + p.velocity.x * ahead - c * f.side * wide, z = p.position.z + p.velocity.z * ahead + s * f.side * wide;
    return out.set(x, groundHeight(x, z), z);
  }
  #plant(f, power) { f.swing = false; f.solo = 0; this.onStep(f, power); }
  #toe(f) { return this.player.facing - f.side * lerp(0.20, 0.09, this.amount); } // toes turn out a little, more at rest

  update(dt) {
    const p = this.player, speed = p.speed, back = p.velocity.x * Math.sin(p.facing) + p.velocity.z * Math.cos(p.facing) < -0.1 ? -1 : 1;
    const run = saturate((speed - 2.5) / 2), stride = 0.42 + 0.235 * speed, part = 0.39 + 0.21 * run;
    const moving = speed > 0.2 && p.grounded, rate = moving ? speed / (2 * stride) : 0, amount = moving ? saturate(speed / 1.3) : 0;
    this.amount += (amount - this.amount) * damp(7, dt); this.cycle += rate * dt; this.run += (run - this.run) * damp(8, dt); this.moving = moving; this.part = part;
    const up = lerp(0.62, 0.95, run) * amount, strike = lerp(0.30, 0.06, run) * amount, target = this.target;
    this.feet.forEach((f, i) => {
      if (!p.grounded) { // trailing legs in the air
        this.#home(f, target, 0.02 * f.side); target.y = p.position.y + 0.08 + 0.10 * (i ? 1 : 0);
        f.pos.lerp(target, damp(14, dt)); f.swing = false; f.air = true; f.yaw = p.facing; f.pitch += (0.42 - f.pitch) * damp(12, dt); f.fore *= 1 - damp(6, dt); return;
      }
      if (f.air) { f.air = false; this.#home(f, f.pos, 0); f.pitch = 0; return; } // the landing itself is reported by the player
      const ph = (this.cycle + i * 0.5) % 1;
      if (moving) {
        if (ph < part) {
          if (!f.swing) { f.swing = true; f.from.copy(f.pos); f.start = ph; f.lift = f.pitch; f.solo = 0; }
          const t = saturate((ph - f.start) / Math.max(0.05, part - f.start)), left = (part - ph) / rate, stance = (1 - part) / rate;
          this.#home(f, target, left + stance * 0.5);
          // The knee pulls through first; the foot is quickest in the middle and slows to meet the ground.
          const e = t * t * t * (t * (t * 6 - 15) + 10); f.pos.lerpVectors(f.from, target, lerp(e, t, 0.18));
          const ground = groundHeight(f.pos.x, f.pos.z);
          f.pos.y = Math.max(ground, f.pos.y) + Math.sin(Math.PI * Math.pow(t, 0.78)) * (0.036 + 0.15 * run) * (0.4 + 0.6 * amount);
          f.yaw += wrapAngle(this.#toe(f) - f.yaw) * damp(9, dt);
          f.pitch = f.lift * (1 - smoothstep(0, 0.62, t)) - strike * smoothstep(0.42, 0.94, t); f.fore = -Math.cos(Math.PI * t) * back;
        } else {
          if (f.swing) { f.landed = f.pitch; this.#plant(f, 0.5 + 0.45 * run + 0.1 * p.lean); }
          const s = (ph - part) / (1 - part); f.solo = 0; f.settle = false;
          f.pitch = (f.landed ?? 0) * (1 - smoothstep(0, 0.17, s)) + up * smoothstep(0.52, 1, s) ** 1.35; f.fore = Math.cos(Math.PI * s) * back;
        }
      } else if (f.swing || f.solo > 0) { // finish the step begun, then stand
        if (!f.settle) { f.from.copy(f.pos); f.settle = true; f.solo = 0; f.swing = false; } f.solo += dt / 0.36; this.#home(f, target, 0);
        const t = saturate(f.solo), a = f.from; f.pos.lerpVectors(a, target, smoothstep(0, 1, t)); f.pos.y = Math.max(groundHeight(f.pos.x, f.pos.z), f.pos.y) + Math.sin(Math.PI * t) * 0.035 * Math.min(1, Math.hypot(target.x - a.x, target.z - a.z) * 6);
        f.yaw += wrapAngle(this.#toe(f) - f.yaw) * damp(8, dt); f.pitch *= 1 - damp(10, dt); f.fore *= 1 - damp(8, dt);
        if (t >= 1) { f.settle = false; f.landed = 0; this.#plant(f, 0.3); f.pos.y = groundHeight(f.pos.x, f.pos.z); }
      } else {
        this.#home(f, target, 0); const other = this.feet[1 - i]; f.pitch *= 1 - damp(9, dt); f.fore *= 1 - damp(7, dt);
        if (!other.swing && !other.solo && (Math.hypot(target.x - f.pos.x, target.z - f.pos.z) > 0.15 || Math.abs(wrapAngle(this.#toe(f) - f.yaw)) > 0.5)) { f.solo = 1e-4; f.settle = false; }
        else f.pos.y = groundHeight(f.pos.x, f.pos.z);
      }
    });
    // Over the standing leg the body is highest and furthest to that side; at a run it is lowest there, sprung on a bent knee.
    const over = TAU * (this.cycle - part / 2), a = this.amount, k = damp(22, dt);
    this.bob += (Math.cos(over * 2) * a * lerp(0.016, -0.036, this.run) - this.bob) * k;
    this.sway += (Math.cos(over) * a * lerp(0.017, 0.010, this.run) - this.sway) * k; this.shift += (Math.cos(over) * a - this.shift) * k;
    this.reachDiff += ((this.feet[0].fore - this.feet[1].fore) * 0.5 * a - this.reachDiff) * k; // +1 when the left foot is furthest ahead
  }
}
