import * as THREE from 'three';
import { groundHeight } from '../world/field.js';
import { clamp, damp, saturate, smoothstep } from '../core/noise.js';

const DOWN = 0.55, UP = 0.6, CONTACT = 0.56;
const ACCENT = [1, 0.5, 0.74, 0.56, 0.9, 0.48, 0.66, 0.78];

/**
 * Drumming on the ground: the traveller kneels and strikes the sand by hand.
 * A blow lands when, and where, the palm meets the ground in front of the
 * knee, so sound, dust and the visible hand always agree. Nothing happens
 * unless the traveller is standing on something.
 */
export class Drum {
  constructor(player) {
    this.player = player; this.kneel = 0; this.phase = 0; this.beat = 0; this.power = 0; this.linger = 0; this.queued = 0; this.engaged = false; this.jolt = 0;
    this.hands = [-1, 1].map((side) => ({ side, lift: 0.1, press: 0, at: new THREE.Vector3() })); this.onStrike = () => {}; this.period = 0.66;
  }
  /** One beat, for a click too short to count as holding. */
  once(power) { if (!this.player.grounded) return false; this.queued = Math.max(this.queued, power); return true; }
  cancel() { this.engaged = false; this.queued = 0; this.linger = 0; }

  /** Where a hand meets the ground: within arm's reach of the knee, never further. */
  place(side, out) {
    const p = this.player.position, a = this.player.facing, s = Math.sin(a), c = Math.cos(a);
    const x = p.x + s * 0.37 - c * side * 0.12, z = p.z + c * 0.37 + s * side * 0.12;
    return out.set(x, groundHeight(x, z), z);
  }

  update(dt, held, moving) {
    const { player } = this; const footing = player.grounded && player.surface.grade < 1.1;
    if (!footing) this.cancel();
    const ask = Math.max(held, this.queued);
    if (ask && footing) { this.engaged = true; this.power = ask; this.linger = 0.9; }
    else if (moving) this.linger = 0;
    if (this.engaged && !ask && (this.linger -= dt) <= 0 && this.phase === 0) this.engaged = false;

    const still = player.speed < 0.5;
    if (this.engaged && still) this.kneel = Math.min(1, this.kneel + dt / DOWN);
    else if (!this.engaged) this.kneel = Math.max(0, this.kneel - dt / (footing ? UP : 0.2));
    player.held = this.engaged || this.kneel > 0.35;

    if (this.kneel >= 0.94 && (this.phase > 0 || ask)) {
      if (this.phase === 0) { this.accent = ACCENT[this.beat % ACCENT.length]; this.period = (0.60 + 0.16 * this.power) * (0.97 + Math.random() * 0.06); }
      const before = this.phase; this.phase += dt / this.period;
      const hand = this.hands[this.beat & 1];
      if (before < CONTACT && this.phase >= CONTACT) {
        const force = this.power * (0.62 + 0.38 * this.accent); this.place(hand.side, hand.at); this.jolt = force; this.onStrike(hand.at, force); this.queued = 0;
      }
      if (this.phase >= 1) { this.phase = 0; this.beat++; }
    } else if (this.kneel < 0.9) this.phase = 0;

    // Hand height over the ground: a slow lift, a fast fall, a moment of weight.
    this.hands.forEach((h, i) => {
      let lift = 0.09, press = 0; const f = this.phase;
      if (i === (this.beat & 1) && f > 0) {
        const high = (0.17 + 0.25 * this.power) * (0.75 + 0.25 * (this.accent ?? 1));
        if (f < 0.4) lift = 0.09 + (high - 0.09) * smoothstep(0, 1, f / 0.4);
        else if (f < CONTACT) { const u = (f - 0.4) / (CONTACT - 0.4); lift = high * (1 - u * u); }
        else if (f < 0.72) { lift = 0; press = 1 - smoothstep(0.62, 0.72, f); }
        else lift = 0.09 * smoothstep(0, 1, (f - 0.72) / 0.28);
      }
      const hit = i === (this.beat & 1) && f >= CONTACT && f < 0.72; h.lift = hit ? lift : h.lift + (lift - h.lift) * damp(i === (this.beat & 1) && f >= 0.4 ? 90 : 14, dt); h.press = press; this.place(h.side, h.at);
    });
    // Weight goes over the hand that is about to land.
    const lean = this.phase > 0 ? (this.beat & 1 ? 1 : -1) * Math.sin(Math.PI * clamp(this.phase, 0, 1)) : 0;
    this.sway = (this.sway ?? 0) + (lean * saturate(this.power) - (this.sway ?? 0)) * damp(10, dt); this.jolt *= 1 - damp(9, dt);
  }
}
