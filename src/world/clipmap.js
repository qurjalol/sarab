import * as THREE from 'three';
import { Pass, arrayTarget, target } from '../render/pass.js';
import { FIELD_GLSL, fieldUniforms } from './field.glsl.js';
import { TNOISE_GLSL, randomNoise } from '../render/tnoise.js';

export const CLIP_LEVELS = 10;
export const CLIP_HALF = 40; // metres covered each side at level 0; doubles per level
export const CLIP_RANGE = 32; // distance at which level 0 has handed over to level 1

/** Shader access to the clipmap. Everything is a pure function of world xz. */
export const CLIP_GLSL = /* glsl */ `
uniform sampler2DArray uGround;   // height, height above the sand sheet
uniform sampler2DArray uSurface;  // normal.x, normal.z, sky openness, height above the sand sheet
uniform sampler2DArray uUmbra;    // shadow plane height above ground, occluder distance
uniform sampler2DArray uTint;     // parent rock, ripple patches (broad, fine), dark streaks
uniform vec4 uClip[${CLIP_LEVELS}];   // origin.xz, 1/extent, texel
uniform vec2 uFocus;
void clipBlend(vec2 p, out int k, out float a) {
  float x = length(p - uFocus) / ${CLIP_RANGE}.0;
  float l = max(0.0, ceil(log2(max(x, 1e-4) / 0.92)));
  k = int(min(l, ${CLIP_LEVELS - 1}.0));
  a = clamp((x * exp2(-l) - 0.68) / 0.24, 0.0, 1.0);
  if (k >= ${CLIP_LEVELS - 1}) a = 0.0;
}
vec3 clipUv(vec2 p, int k) { return vec3((p - uClip[k].xy) * uClip[k].z, float(k)); }
float heightAtLevel(vec2 p, int k) {
  ivec2 sz = textureSize(uGround, 0).xy;
  vec2 t = (p - uClip[k].xy) * uClip[k].z * vec2(sz) - 0.5;
  vec2 i = floor(t), f = t - i;
  ivec2 b = clamp(ivec2(i), ivec2(0), sz - 2);
  float h00 = texelFetch(uGround, ivec3(b, k), 0).r, h10 = texelFetch(uGround, ivec3(b + ivec2(1, 0), k), 0).r;
  float h01 = texelFetch(uGround, ivec3(b + ivec2(0, 1), k), 0).r, h11 = texelFetch(uGround, ivec3(b + ivec2(1, 1), k), 0).r;
  return mix(mix(h00, h10, f.x), mix(h01, h11, f.x), f.y);
}
float clipHeight(vec2 p) {
  int k; float a; clipBlend(p, k, a);
  float h = heightAtLevel(p, k);
  return a > 0.0 ? mix(h, heightAtLevel(p, k + 1), a) : h;
}
vec4 clipSurface(vec2 p) {
  int k; float a; clipBlend(p, k, a);
  vec4 s = textureLod(uSurface, clipUv(p, k), 0.0);
  return a > 0.0 ? mix(s, textureLod(uSurface, clipUv(p, k + 1), 0.0), a) : s;
}
vec4 clipTint(vec2 p) {
  int k; float a; clipBlend(p, k, a);
  vec4 s = textureLod(uTint, clipUv(p, k), 0.0);
  return a > 0.0 ? mix(s, textureLod(uTint, clipUv(p, k + 1), 0.0), a) : s;
}
/** 1 = the key light reaches a point 'above' metres over the ground at p. */
float clipLight(vec2 p, float above) {
  int k; float a; clipBlend(p, k, a);
  vec2 s = textureLod(uUmbra, clipUv(p, k), 0.0).rg;
  if (a > 0.0) s = mix(s, textureLod(uUmbra, clipUv(p, k + 1), 0.0).rg, a);
  return 1.0 - smoothstep(0.0, 0.035 + s.g * 0.013, s.r - above);
}
`;

const SURFACE = /* glsl */ `
uniform sampler2DArray uGround; uniform int uLayer; uniform float uTexel;
float H(ivec2 c, ivec2 sz) { return texelFetch(uGround, ivec3(clamp(c, ivec2(0), sz - 1), uLayer), 0).r; }
void main() {
  ivec2 sz = textureSize(uGround, 0).xy, c = ivec2(gl_FragCoord.xy);
  vec2 g = texelFetch(uGround, ivec3(c, uLayer), 0).rg;
  vec2 d = vec2(H(c + ivec2(1, 0), sz) - H(c - ivec2(1, 0), sz), H(c + ivec2(0, 1), sz) - H(c - ivec2(0, 1), sz)) / (2.0 * uTexel);
  vec3 n = normalize(vec3(-d.x, 1.0, -d.y));
  // Horizon-based openness over eight directions and three radii.
  float occ = 0.0;
  for (int i = 0; i < 8; i++) {
    float a = float(i) * 0.785398 + 0.3; vec2 dir = vec2(cos(a), sin(a)); float m = 0.0;
    for (int j = 0; j < 3; j++) { float r = j == 0 ? 3.0 : j == 1 ? 9.0 : 24.0;
      m = max(m, (H(c + ivec2(round(dir * r)), sz) - g.r) / (r * uTexel)); }
    occ += m / sqrt(1.0 + m * m);
  }
  o = vec4(n.x, n.z, 1.0 - occ / 8.0, g.g);
}`;

/** Slow variation of the ground, worked out once per patch of desert instead of for every pixel of every frame. */
const TINT = /* glsl */ `${TNOISE_GLSL}
uniform vec4 uTile; void main() { vec2 P = uTile.xy + vUv * uTile.z;
  vec2 lee = vec2(dot(P, vec2(0.913, 0.408)), dot(P, vec2(-0.408, 0.913)));
  o = vec4(clamp(tnoise(P / 1150.0, 210) * 0.80 + tnoise(P / 310.0, 203) * 0.46 - 0.02, 0.0, 1.0), tnoise(P / 23.0, 201), tnoise(P / 6.5, 202), tnoise(lee / vec2(150.0, 13.0), 205)); }`;

const UMBRA = /* glsl */ `
uniform sampler2DArray uGround, uUmbraIn; uniform vec4 uClip[${CLIP_LEVELS}];
uniform int uLayer; uniform vec3 uLight;
float hAt(vec2 p, int k) {
  vec2 sz = vec2(textureSize(uGround, 0).xy);
  vec2 t = (p - uClip[k].xy) * uClip[k].z * sz - 0.5, i = floor(t), f = t - i; ivec2 b = clamp(ivec2(i), ivec2(0), ivec2(sz) - 2);
  return mix(mix(texelFetch(uGround, ivec3(b, k), 0).r, texelFetch(uGround, ivec3(b + ivec2(1, 0), k), 0).r, f.x),
    mix(texelFetch(uGround, ivec3(b + ivec2(0, 1), k), 0).r, texelFetch(uGround, ivec3(b + ivec2(1, 1), k), 0).r, f.x), f.y);
}
void main() {
  vec4 c = uClip[uLayer]; float texel = c.w;
  vec2 p = c.xy + vUv / c.z; float h = texelFetch(uGround, ivec3(ivec2(gl_FragCoord.xy), uLayer), 0).r;
  float hl = max(length(uLight.xz), 1e-3); vec2 dir = uLight.xz / hl; float slope = uLight.y / hl;
  bool last = uLayer == ${CLIP_LEVELS - 1};
  float best = -1e4, dist = 0.0; const float N = 36.0;
  // March this level locally; the next coarser level has already marched the rest.
  for (float i = 1.0; i <= N; i++) {
    float t = i * texel * 1.05; float s = hAt(p + dir * t, uLayer) - t * slope;
    if (s > best) { best = s; dist = t; }
  }
  if (!last) {
    float t = N * texel * 1.05; vec2 q = p + dir * t; int k = uLayer + 1;
    vec2 u = textureLod(uUmbraIn, vec3((q - uClip[k].xy) * uClip[k].z, float(k)), 0.0).rg;
    float s = hAt(q, k) + u.r - t * slope;
    if (s > best) { best = s; dist = t + u.g; }
  }
  o = vec4(clamp(best - h, -200.0, 400.0), min(dist, 4000.0), 0.0, 1.0);
}`;

/**
 * Camera-centred stack of ground textures. Each level covers twice the area
 * of the one before at the same resolution, and is re-baked on the GPU when
 * the viewer has moved a few texels, so ground streams endlessly at fixed cost.
 */
export class GroundClipmap {
  constructor(renderer, size) {
    this.renderer = renderer;
    this.#allocate(size);
    this.clip = Array.from({ length: CLIP_LEVELS }, () => new THREE.Vector4());
    this.focus = new THREE.Vector2();
    this.uniforms = {
      uGround: { value: this.ground.texture }, uSurface: { value: this.surface.texture },
      uUmbra: { value: this.umbra.texture }, uTint: { value: this.tint.texture }, uClip: { value: this.clip }, uFocus: { value: this.focus },
    };
    this.#forget();
    this.light = new THREE.Vector3(0, 1, 0);

    this.heightPass = new Pass(`${FIELD_GLSL}
uniform vec4 uTile; void main() { o = vec4(fieldSample(uTile.xy + vUv * uTile.z, uTile.w), 0.0, 1.0); }`,
      { ...fieldUniforms(), uTile: { value: new THREE.Vector4() } });
    this.tintPass = new Pass(TINT, { uRandom: { value: randomNoise }, uTile: this.heightPass.uniforms.uTile });
    this.surfacePass = new Pass(SURFACE, { uGround: { value: this.ground.texture }, uLayer: { value: 0 }, uTexel: { value: 1 } });
    this.umbraPass = new Pass(UMBRA, {
      uGround: { value: this.ground.texture }, uUmbraIn: { value: this.umbra.texture }, uClip: { value: this.clip },
      uLayer: { value: 0 }, uLight: { value: this.light },
    });
    this.copyPass = new Pass('uniform sampler2D uSrc; void main(){ o = texelFetch(uSrc, ivec2(gl_FragCoord.xy), 0); }',
      { uSrc: { value: this.scratch.texture } });
  }

  #allocate(size) {
    this.size = size;
    const near = { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter };
    this.ground = arrayTarget(size, CLIP_LEVELS, { type: THREE.FloatType, format: THREE.RGFormat, ...near });
    this.surface = arrayTarget(size, CLIP_LEVELS);
    this.umbra = arrayTarget(size, CLIP_LEVELS, { format: THREE.RGFormat });
    this.tint = arrayTarget(size / 2, CLIP_LEVELS, { type: THREE.UnsignedByteType });
    // A level reads its coarser neighbour from the stack, so it is computed off to the side.
    this.scratch = target(size, size, { format: THREE.RGFormat, ...near });
  }
  #forget() {
    this.origins = Array.from({ length: CLIP_LEVELS }, () => ({ x: NaN, z: NaN }));
    this.lit = Array.from({ length: CLIP_LEVELS }, () => new THREE.Vector3(9, 9, 9));
  }

  /** Change texture resolution in place; materials keep their uniforms. */
  resize(size) {
    if (size === this.size) return;
    for (const t of [this.ground, this.surface, this.umbra, this.tint, this.scratch]) t.dispose();
    this.#allocate(size); this.#forget();
    this.uniforms.uGround.value = this.surfacePass.uniforms.uGround.value = this.umbraPass.uniforms.uGround.value = this.ground.texture;
    this.uniforms.uSurface.value = this.surface.texture; this.uniforms.uTint.value = this.tint.texture;
    this.uniforms.uUmbra.value = this.umbraPass.uniforms.uUmbraIn.value = this.umbra.texture;
    this.copyPass.uniforms.uSrc.value = this.scratch.texture;
    this.update(this.focus.x, this.focus.y, this.light.clone(), { all: true });
  }

  #bakeLevel(k, ox, oz) {
    const extent = CLIP_HALF * 2 * 2 ** k, texel = extent / this.size;
    this.origins[k].x = ox; this.origins[k].z = oz;
    this.clip[k].set(ox, oz, 1 / extent, texel);
    this.heightPass.uniforms.uTile.value.set(ox, oz, extent, texel);
    this.heightPass.render(this.renderer, this.ground, k); this.tintPass.render(this.renderer, this.tint, k);
    this.surfacePass.uniforms.uLayer.value = k;
    this.surfacePass.uniforms.uTexel.value = texel;
    this.surfacePass.render(this.renderer, this.surface, k);
  }

  #bakeUmbra(k) {
    this.umbraPass.uniforms.uLayer.value = k;
    this.umbraPass.render(this.renderer, this.scratch);
    this.copyPass.render(this.renderer, this.umbra, k);
    this.lit[k].copy(this.light);
  }

  /** Recentre on (x, z) and refresh shadows for the light direction. */
  update(x, z, light, { all = false } = {}) {
    this.focus.set(x, z);
    this.light.copy(light);
    // One heavy job a frame: a patch to redraw, or one level of shadow. Never both, so no frame runs long.
    let job = -1;
    for (let k = 0; k < CLIP_LEVELS; k++) {
      const extent = CLIP_HALF * 2 * 2 ** k, snap = (extent / this.size) * 16;
      const ox = Math.round((x - extent / 2) / snap) * snap, oz = Math.round((z - extent / 2) / snap) * snap, o = this.origins[k];
      const far = !(Math.max(Math.abs(o.x - ox), Math.abs(o.z - oz)) < snap * 1.5);
      if (all || far) { this.#bakeLevel(k, ox, oz); job = k; if (!all) break; }
    }
    if (all) { for (let k = CLIP_LEVELS - 1; k >= 0; k--) this.#bakeUmbra(k); return; }
    if (job >= 0) return void this.#bakeUmbra(job); // its old shadows belong to the old place
    // Shadows follow the light: whichever level has fallen furthest behind goes next, if the light has moved enough to see.
    let worst = 1;
    for (let k = 0; k < CLIP_LEVELS; k++) { const lag = Math.sqrt(this.lit[k].distanceToSquared(this.light)) / (k < 4 ? 0.0006 : 0.0022); if (lag > worst) { worst = lag; job = k; } }
    if (job >= 0) this.#bakeUmbra(job);
  }

  dispose() {
    for (const t of [this.ground, this.surface, this.umbra, this.tint, this.scratch]) t.dispose();
    for (const p of [this.tintPass, this.heightPass, this.surfacePass, this.umbraPass, this.copyPass]) p.dispose();
  }
}
