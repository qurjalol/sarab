import { vnoise, lerp, smoothstep, clamp, damp, saturate } from '../core/noise.js';
import { WIND_ANGLE } from '../world/field.js';
import { shared } from '../render/worldMaterial.js';

const rand = (a, b) => a + Math.random() * (b - a);
/**
 * How storms behave. Times are in seconds. `minutes` is the whole event and is
 * what the settings change; the shares say how it is spent.
 */
export const STORM = {
  minutes: 3, vary: 0.2, first: [240, 540], between: [420, 960],
  rising: 0.32, raging: 0.36, falling: 0.32, // shares of the whole
  wind: 21, density: 0.050, height: 95,       // m/s at the height of it; dust per metre; how deep the dust lies
};

/** Strength of wind and of airborne dust, 0..1, at a point `u` (0..1) through a storm. */
export function stormCourse(u) {
  const a = STORM.rising, b = a + STORM.raging, c = b + STORM.falling;
  // Wind leads on the way in and lets go first on the way out; dust follows it both times.
  return { wind: smoothstep(0, a * 0.92, u) * (1 - smoothstep(b, c, u)), dust: smoothstep(a * 0.28, a * 1.08, u) * (1 - smoothstep(b + 0.05, 1, u)) };
}

/**
 * Moving air. Speed follows the hour, calmest before dawn; gusts arrive in
 * waves, now and then a hard one; the direction wanders. Every so often it
 * works itself up into a dust storm, which builds, rages, and always blows out.
 */
export class Wind {
  constructor() {
    this.angle = WIND_ANGLE; this.speed = 4; this.gust = 0.2; this.shift = { x: 0, y: 0 }; this.x = 1; this.z = 0; this.t = Math.random() * 500; this.bias = 1; this.minutes = STORM.minutes;
    this.storm = null; this.inside = 0; this.near = 0; this.force = 0; this.untilStorm = rand(...STORM.first); this.crept = { x: 0, y: 0 };
    this.surge = 0; this.surgeIn = rand(6, 14); this.surgeLeft = 0; this.veer = 0;
  }
  /** Start a storm. `minutes` is how long it lasts from first stirring to clear air. */
  summonStorm(minutes = this.minutes * rand(1 - STORM.vary, 1 + STORM.vary)) { this.storm = { t: 0, length: Math.max(20, minutes * 60) }; return this.storm; }
  /** Let the present storm blow itself out early, from whatever strength it has reached. */
  calm() {
    if (!this.storm) return void (this.untilStorm = rand(...STORM.first));
    const s = this.storm, now = stormCourse(s.t / s.length).dust; let u = STORM.rising + STORM.raging; if (s.t / s.length > u) return;
    while (u < 1 && stormCourse(u).dust > now) u += 0.004; s.length = Math.min(s.length, 150); s.t = u * s.length; // join the way down at the same strength
  }

  update(dt, timeOfDay) {
    this.t += dt;
    const day = 0.5 - 0.5 * Math.cos((timeOfDay - 0.18) * Math.PI * 2);
    const slow = vnoise(this.t / 47, 3.3, 501), quick = vnoise(this.t / 7.5, 9.1, 502), flutter = vnoise(this.t / 1.7, 1.7, 503);

    if (!this.storm && (this.untilStorm -= dt) < 0) this.summonStorm();
    let blow = 0, dust = 0;
    if (this.storm) {
      const s = this.storm; s.t += dt; const at = stormCourse(s.t / s.length); blow = at.wind; dust = at.dust;
      if (s.t >= s.length) { this.storm = null; this.untilStorm = rand(...STORM.between); blow = dust = 0; }
    }
    this.force += (blow - this.force) * damp(2, dt); this.inside += (dust - this.inside) * damp(2, dt); if (!this.storm && this.inside < 0.002) this.inside = 0;
    this.near = saturate(this.force * (1 - this.inside)); // wind up, dust not yet here

    // Now and then the air leans in harder for a few seconds, and swings as it does.
    if ((this.surgeIn -= dt) < 0) { this.surgeIn = rand(7, 20) * lerp(1, 0.55, this.force); this.surgeLeft = rand(1.4, 3.6); this.turn = rand(-0.4, 0.4); }
    this.surgeLeft -= dt; const push = this.surgeLeft > 0 ? 1 : 0; this.surge += (push - this.surge) * damp(push ? 1.9 : 0.8, dt); this.veer += ((push ? this.turn ?? 0 : 0) - this.veer) * damp(0.9, dt);

    const F = this.force;
    this.gust = clamp(Math.pow(slow * 0.62 + quick * 0.38, 1.7) * 1.2 * (0.75 + 0.25 * flutter) * lerp(0.4, 1, day) * this.bias + 0.30 * this.surge * lerp(0.4, 1, day), 0, 1);
    this.speed = lerp(1.2, 2.6, day) * this.bias + this.gust * 8.5;
    this.speed = lerp(this.speed, STORM.wind * (0.72 + 0.26 * quick + 0.12 * flutter) + 7.5 * this.surge, F); this.gust = lerp(this.gust, clamp(0.55 + 0.25 * quick + 0.3 * this.surge, 0, 1), F);
    this.angle = WIND_ANGLE + (vnoise(this.t / 90, 5.5, 504) - 0.5) * 0.7 + F * (vnoise(this.t / 23, 2.5, 505) - 0.5) * 1.1 + this.veer * lerp(0.6, 1, F);
    this.x = Math.cos(this.angle); this.z = Math.sin(this.angle);
    this.shift.x += this.x * this.speed * dt; this.shift.y += this.z * this.speed * dt;
    // Ripples travel: millimetres a second in a breeze, a hand's breadth a minute in a storm.
    const creep = dt * 0.00022 * Math.pow(Math.max(0, this.speed - 3), 1.7); this.crept.x += this.x * creep; this.crept.y += this.z * creep;

    const D = this.inside; shared.uStorm.value.set(this.x, this.z, this.surge, this.force);
    shared.uStormTop.value.set(D > 0 ? STORM.density * Math.pow(D, 1.7) * (0.85 + 0.3 * this.surge + 0.2 * (quick - 0.5)) : 0, STORM.height, this.t, D);
  }
}
