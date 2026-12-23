import * as THREE from 'three';

const TAU = Math.PI * 2;
const LATITUDE = 0.42;

/** Orbits as seen from the ground. `period` is in days of Sarab. */
const BODIES = {
  sun: { decl: 0.1, period: Infinity, offset: 0 },
  ivo: { decl: -0.16, period: 9.7, offset: 0.4, radius: 0.058 }, // the pale, ringed moon
  sarn: { decl: 0.36, period: 2.9, offset: 0.17, radius: 0.019 }, // small, copper, quick
};

/** Keeps the time and says where everything in the sky is. */
export class Clock {
  constructor() {
    this.dayLength = 1800; // real seconds per day of Sarab
    this.days = 0.285; // whole days elapsed; the fraction is the time of day (0.5 = noon)
    this.sun = new THREE.Vector3(); this.ivo = new THREE.Vector3(); this.sarn = new THREE.Vector3();
    this.radius = { ivo: BODIES.ivo.radius, sarn: BODIES.sarn.radius };
    this.pole = new THREE.Vector3(0, Math.sin(LATITUDE), -Math.cos(LATITUDE));
    this.stars = new THREE.Matrix3();
    this.rush = 0; // extra days per second while the hand is on the dial
    this.update(0);
  }
  get time() { return this.days - Math.floor(this.days); }
  set time(t) { this.days = Math.floor(this.days) + t; }

  #place(body, out) {
    const hour = TAU * (this.days * (1 - 1 / body.period) - body.offset) - Math.PI / 2;
    const c = Math.cos(body.decl), x = c * Math.cos(hour), y = c * Math.sin(hour), z = -Math.sin(body.decl);
    // Rotate the equatorial frame so its axis meets the pole.
    const s = Math.sin(LATITUDE), k = Math.cos(LATITUDE);
    return out.set(x, y * k - z * s, y * s + z * k);
  }
  update(dt) {
    this.days += dt / this.dayLength + dt * this.rush;
    this.#place(BODIES.sun, this.sun);
    this.#place(BODIES.ivo, this.ivo);
    this.#place(BODIES.sarn, this.sarn);
    const a = -TAU * this.days * 1.0027;
    this.stars.setFromMatrix4(new THREE.Matrix4().makeRotationAxis(this.pole, a));
  }
  /** Lit fraction of a moon, 0 new .. 1 full. */
  phase(name) { return 0.5 - 0.5 * this.sun.dot(this[name]); }
}
