import * as THREE from 'three';
import { groundHeight } from '../world/field.js';
import { clamp, damp, lerp, smoothstep } from '../core/noise.js';

/** One camera that glides between the traveller's eyes and a place behind the shoulder. */
export class ViewCamera {
  constructor(aspect) {
    this.camera = new THREE.PerspectiveCamera(62, aspect, 0.09, 30000);
    this.camera.rotation.order = 'YXZ';
    this.yaw = 0; this.pitch = 0; this.vy = 0; this.vp = 0; this.third = false; this.blend = 0; this.distance = 4.2; this.reach = 4.2;
    this.anchor = new THREE.Vector3(NaN, 0, 0); this.sensitivity = 0.0021; this.dip = 0; this.t = 0;
  }
  toggle() { this.third = !this.third; }
  get firstPerson() { return this.blend < 0.12; }
  land(power) { this.dip = Math.min(0.28, 0.16 * power); }

  update(dt, input, player, gait, kneel = 0, shake = 0) {
    const look = input.takeLook(), wheel = input.takeWheel(); this.t += dt;
    this.vy -= look.x * this.sensitivity; this.vp -= look.y * this.sensitivity;
    const k = damp(32, dt), dy = this.vy * k, dp = this.vp * k; // light smoothing, no lost motion
    this.vy -= dy; this.vp -= dp; this.yaw += dy; this.pitch = clamp(this.pitch + dp, -1.45, 1.45);
    if (wheel) { if (!this.third && wheel > 0) { this.third = true; this.distance = 2.4; } else { this.distance *= 1 + wheel * 0.13; if (this.distance < 1.7) { this.third = false; this.distance = 2.4; } } this.distance = clamp(this.distance, 1.7, 14); }
    const watch = kneel > 0.01 && kneel >= (this.kneltAt ?? 0), D = this.third ? this.distance : 2.7; this.kneltAt = kneel; // drumming is seen from just behind the shoulder, then back to the eyes
    this.blend = this.third || watch ? Math.min(1, this.blend + dt / 0.75) : Math.max(0, this.blend - dt / 0.6);
    const b = smoothstep(0, 1, this.blend);

    const p = player.position; const a = this.anchor;
    if (Number.isNaN(a.x) || a.distanceToSquared(p) > 400) a.copy(p);
    a.x = p.x; a.z = p.z; a.y += (p.y - a.y) * damp(player.grounded ? 14 : 30, dt); // step risers and ripples are felt, not seen
    this.dip *= 1 - damp(7, dt);

    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw), cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const fx = -sy * cp, fy = sp, fz = -cy * cp;
    const breath = Math.sin(this.t * 1.35) * 0.0035;
    const lean = 0.13 + 0.24 * smoothstep(-0.45, -1.2, this.pitch); // the head goes out over the boots to look down
    const low = smoothstep(0, 1, kneel), out = lean + 0.06 * low;
    const ex = a.x - sy * out + cy * gait.sway, ey = a.y + lerp(1.66, 0.86, low) + gait.bob - this.dip + breath, ez = a.z - cy * out - sy * gait.sway;

    // Third person: over the right shoulder, pulled in where a dune is in the way.
    const side = 0.42 * smoothstep(9, 3, D), tx = a.x + cy * side, ty = a.y + lerp(1.5, 0.95, low) - this.dip * 0.5 + gait.bob * 0.4, tz = a.z - sy * side;
    let free = D;
    for (let i = 1; i <= 10; i++) { const d = (D * i) / 10; if (ty - fy * d < groundHeight(tx - fx * d, tz - fz * d) + 0.28) { free = Math.max(0.9, (D * (i - 1)) / 10); break; } }
    this.reach += (Math.min(free, D) - this.reach) * damp(free < this.reach ? 16 : 3, dt);
    const d = this.reach; let bx = tx - fx * d, by = ty - fy * d, bz = tz - fz * d;
    by = Math.max(by, groundHeight(bx, bz) + 0.3);

    const c = this.camera; c.position.set(lerp(ex, bx, b), lerp(ey, by, b), lerp(ez, bz, b));
    c.position.y = Math.max(c.position.y, groundHeight(c.position.x, c.position.z) + 0.18);
    const tremble = 0.0009, j = shake * 0.02, q = (f, o) => (Math.sin(this.t * f + o) + Math.sin(this.t * f * 1.73 + o * 2.1)) * 0.5;
    c.position.x += q(31, 1) * j; c.position.y += q(37, 4) * j * 1.4; c.position.z += q(29, 2) * j; const bow = low * (1 - b) * clamp(-0.62 - this.pitch, -0.62, 0) * 0.78; // the eyes drop to the hands, but can still be raised
    c.rotation.set(this.pitch + Math.sin(this.t * 0.73) * tremble + q(26, 3) * j * 0.35, this.yaw + Math.sin(this.t * 0.51 + 2) * tremble, -gait.sway * 0.12 * (1 - b));
    const fov = lerp(64, 52, b) + 5 * (gait.run ?? 0); c.fov += (fov - c.fov) * damp(4, dt);
    c.updateProjectionMatrix(); c.updateMatrixWorld();
  }
}
