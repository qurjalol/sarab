/** Value noise from one filtered fetch. For looks only: the ground itself uses the exact hash. */
import * as THREE from 'three';
import { rng } from '../core/noise.js';

export const randomNoise = (() => {
  const n = 256, d = new Uint8Array(n * n), r = rng(909); for (let i = 0; i < d.length; i++) d[i] = Math.floor(r() * 256);
  const t = new THREE.DataTexture(d, n, n, THREE.RedFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
})();
export const TNOISE_GLSL = /* glsl */ `
uniform sampler2D uRandom;
float tnoise(vec2 p, int seed) {
  vec2 i = floor(p), f = p - i; f = f * f * (3.0 - 2.0 * f);
  return textureLod(uRandom, (mod(i, 256.0) + f + 0.5 + vec2(float((seed * 37) & 255), float((seed * 91) & 255))) / 256.0, 0.0).r;
}`;
