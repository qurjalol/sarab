/**
 * Everything solid on Sarab is lit the same way: three.js standard shading,
 * plus long dune shadows from the clipmap and air drawn from the sky texture.
 * worldify() adds that to any MeshStandardMaterial.
 */
import * as THREE from 'three';
import { CLIP_GLSL } from '../world/clipmap.js';
import { SKY_UV_GLSL } from '../sky/atmosphere.js';
import { TNOISE_GLSL, randomNoise } from './tnoise.js';
export { TNOISE_GLSL };

/** Uniforms shared by every world material; systems fill these in. */
export const shared = {
  uSky: { value: null }, uKeyDir: { value: new THREE.Vector3(0, 1, 0) }, uKeyColor: { value: new THREE.Vector3() },
  uAmbient: { value: new THREE.Vector3() }, uTime: { value: 0 }, uHaze: { value: 1 },
  uWind: { value: new THREE.Vector4(1, 0, 4, 0) }, // direction.xz, speed, gust 0..1
  uWindShift: { value: new THREE.Vector2() }, // metres of air that have passed, for scrolling patterns
  uAnchor: { value: new THREE.Vector2() }, uSH: { value: [0, 1, 2, 3].map(() => new THREE.Vector3()) },
  uRipple: { value: null }, uStone: { value: null }, uRandom: { value: randomNoise }, uRippleShift: { value: new THREE.Vector2() },
  uStorm: { value: new THREE.Vector4(1, 0, 0, 0) }, // wind direction.xz, hard gust 0..1, wind strength 0..1
  uStormTop: { value: new THREE.Vector4(0, 95, 0, 0) }, // dust per metre, depth of the layer, seconds, how thick the storm is 0..1
  uStormColor: { value: new THREE.Vector3() },
};

/** Dust in the air during a storm: it lies thickest on the ground and drifts past in banks. The grains themselves are in sand/storm.js. */
export const STORM_GLSL = /* glsl */ `
${TNOISE_GLSL}
uniform vec4 uStorm, uStormTop; uniform vec3 uStormColor; uniform vec2 uWindShift;
vec3 stormOver(vec3 c, vec3 from, vec3 ray, float d) {
  if (uStormTop.x <= 0.0) return c;
  float rise = ray.y * d / uStormTop.y, path = d * (abs(rise) > 1e-3 ? (1.0 - exp(-rise)) / rise : 1.0);
  // Two looks along the ray, near and further on: banks of thicker and thinner sand going by.
  vec2 side = vec2(-uStorm.y, uStorm.x); vec3 a = from + ray * min(d * 0.6, 9.0), b = from + ray * min(d * 0.8, 42.0); vec2 qa = a.xz - uWindShift, qb = b.xz - uWindShift * 0.92;
  float banks = tnoise(vec2(dot(qa, uStorm.xy) / 11.0, dot(qa, side) / 5.0 + a.y / 3.5), 406) * 0.42 + tnoise(vec2(dot(qb, uStorm.xy) / 46.0, dot(qb, side) / 19.0 + b.y / 12.0), 407) * 0.58;
  float od = uStormTop.x * path * mix(0.19 + 1.62 * smoothstep(0.12, 0.88, banks), 1.0, smoothstep(50.0, 300.0, d)); // over a long way thick and thin even out
  vec3 T = exp(-od * vec3(0.88, 1.0, 1.18));
  return mix(uStormColor * (0.78 + 0.44 * smoothstep(0.15, 0.85, banks)) * (1.0 + 0.16 * clamp(ray.y * 3.0, -1.0, 1.0)), c, T);
}`;

export const AIR_GLSL = /* glsl */ `
${STORM_GLSL}
uniform sampler2D uSky; uniform vec3 uKeyDir, uKeyColor, uAmbient; uniform float uTime, uHaze; uniform vec4 uWind; uniform vec3 uSH[4];
${SKY_UV_GLSL}
/** Extinction and in-scatter between the eye and a point. */
vec3 throughAir(vec3 c, vec3 wp) {
  vec3 ray = wp - cameraPosition; float d = length(ray); ray /= max(d, 1e-4);
  const float k = 1.0 / 140.0;
  float rise = ray.y * k * d;
  float low = exp(-max(cameraPosition.y, -40.0) * k) * (abs(rise) > 1e-3 ? (1.0 - exp(-rise)) / rise : 1.0);
  float od = d * uHaze * (0.75e-4 + 1.05e-4 * min(low, 6.0));
  vec3 T = exp(-od * vec3(0.82, 1.0, 1.24));
  vec3 s = ray; s.y = s.y < 0.015 ? 0.015 + (0.015 - s.y) * 1.7 : s.y; // looking down, the glow folds back up
  c = c * T + textureLod(uSky, skyUv(normalize(s)), 0.0).rgb * (1.0 - T);
  return uStormTop.x > 0.0 ? stormOver(c, cameraPosition, ray, d) : c;
}`;

export const STONE_GLSL = /* glsl */ `
uniform sampler2D uStone;
/** Bedded, wind-scoured stone. Returns albedo; bends N; w = sand resting on ledges. */
vec4 stoneSurface(vec3 p, inout vec3 N, float detail) {
  vec3 w = pow(abs(N), vec3(4.0)); w /= w.x + w.y + w.z;
  vec3 q = p / 8.0, dx = dFdx(q), dy = dFdy(q);
  vec3 bump = vec3(0.0); float h = 0.0;
  const int octaves = 2;
  for (int i = 0; i < octaves; i++) { float s = i == 0 ? 0.37 : 2.0, a = i == 0 ? 0.62 : 0.38;
    vec3 tx = textureGrad(uStone, q.zy * s, dx.zy * s, dy.zy * s).xyz, ty = textureGrad(uStone, q.xz * s, dx.xz * s, dy.xz * s).xyz, tz = textureGrad(uStone, q.xy * s, dx.xy * s, dy.xy * s).xyz;
    h += a * (tx.z * w.x + ty.z * w.y + tz.z * w.z);
    bump += a * (vec3(0.0, tx.y - 0.5, tx.x - 0.5) * w.x + vec3(ty.x - 0.5, 0.0, ty.y - 0.5) * w.y + vec3(tz.x - 0.5, tz.y - 0.5, 0.0) * w.z);
  }
  vec3 G = N; N = normalize(N - bump * 2.6 * detail);
  float bed = p.y + p.x * 0.05 + p.z * 0.03 + (h - 0.5) * 1.6;
  float b1 = 0.5 + 0.5 * sin(bed * 1.9 + sin(bed * 0.63) * 2.0), b2 = 0.5 + 0.5 * sin(bed * 7.3 + 1.0);
  vec3 c = mix(vec3(0.125, 0.098, 0.105), vec3(0.255, 0.18, 0.155), b1 * 0.7 + b2 * 0.2);
  c = mix(c, vec3(0.31, 0.245, 0.2), smoothstep(0.86, 0.98, b1) * 0.6);
  c *= 0.55 + 0.85 * smoothstep(0.25, 0.85, h);
  float dust = smoothstep(0.72, 0.93, G.y + (h - 0.55) * 0.35);
  return vec4(c, dust);
}`;

/** Adds world lighting to a material. `hooks` edits the shader further. */
export function worldify(material, clip, hooks = {}, key = 'world') {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared, clip.uniforms, hooks.uniforms);
    const swap = (src, a, b) => {
      if (!src.includes(a)) throw new Error(`Shader anchor missing: ${a}`);
      return src.replace(a, () => b);
    };
    let v = shader.vertexShader, f = shader.fragmentShader;
    v = swap(v, '#include <common>', `#include <common>\nvarying vec3 vWorld;\n${hooks.vertexPars ?? ''}`);
    if (hooks.vertexNormal) v = swap(v, '#include <beginnormal_vertex>', hooks.vertexNormal);
    if (hooks.vertex) v = swap(v, '#include <begin_vertex>', hooks.vertex);
    v = swap(v, '#include <fog_vertex>', hooks.vertexWorld ?? /* glsl */ `{ vec4 w = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        w = instanceMatrix * w;
      #endif
      vWorld = (modelMatrix * w).xyz; }`);
    f = swap(f, '#include <common>', `#include <common>\n#ifdef LIGHT\n#define SHADOW_TAPS 6\n#else\n#define SHADOW_TAPS 16\n#endif\nprecision highp sampler2DArray;\nvarying vec3 vWorld;\n${CLIP_GLSL}\n${AIR_GLSL}\nfloat gOpen = 1.0; vec3 gAdd = vec3(0.0);\n${hooks.fragmentPars ?? ''}`);
    if (hooks.surface) {
      f = swap(f, '#include <map_fragment>', hooks.surface);
      f = swap(f, '#include <roughnessmap_fragment>', 'float roughnessFactor = gRough;');
      f = swap(f, '#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(gNormal, 0.0)).xyz);');
    }
    if (hooks.color) f = swap(f, '#include <map_fragment>', hooks.color);
    if (hooks.bump) f = swap(f, '#include <normal_fragment_maps>', hooks.bump);
    if (hooks.rough) f = swap(f, '#include <roughnessmap_fragment>', hooks.rough);
    const light = hooks.keyLight ?? 'clipLight(vWorld.xz, max(0.0, vWorld.y - clipHeight(vWorld.xz)))';
    const chunk = THREE.ShaderChunk.lights_fragment_begin.replace(
      'getDirectionalLightInfo( directionalLight, directLight );',
      `getDirectionalLightInfo( directionalLight, directLight );
		#if UNROLLED_LOOP_INDEX == 0
			directLight.color *= gKey;
		#endif`).replace(
      'vec3 irradiance = getAmbientLightIrradiance( ambientLightColor );',
      `vec3 skyN = (vec4(geometryNormal, 0.0) * viewMatrix).xyz;
	vec3 irradiance = max(vec3(0.0), 0.886227 * uSH[0] + 1.023328 * (uSH[1] * skyN.y + uSH[2] * skyN.z + uSH[3] * skyN.x));`);
    if (!chunk.includes('gKey') || !chunk.includes('uSH')) throw new Error('three.js lighting chunk changed');
    f = swap(f, '#include <lights_fragment_begin>', `float gKey = ${light};\n${chunk}`);
    // Sixteen filtered taps instead of five: smooth penumbrae without dither.
    const pcf = THREE.ShaderChunk.shadowmap_pars_fragment.replace(/shadow = \(\s*texture\( shadowMap, vec3\( shadowCoord\.xy \+ vogelDiskSample\( 0, 5[\s\S]*?\) \* 0\.2;/,
      'shadow = 0.0; for (int i = 0; i < SHADOW_TAPS; i++) shadow += texture(shadowMap, vec3(shadowCoord.xy + vogelDiskSample(i, SHADOW_TAPS, phi * 0.25) * radius, shadowCoord.z)); shadow /= float(SHADOW_TAPS);');
    if (!pcf.includes('SHADOW_TAPS')) throw new Error('three.js shadow chunk changed');
    f = swap(f, '#include <shadowmap_pars_fragment>', pcf);
    f = swap(f, '#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>
#ifdef LIGHT // dry sand has no shine worth paying for
void RE_Direct_Matte( const in IncidentLight directLight, const in vec3 p, const in vec3 n, const in vec3 v, const in vec3 c, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
  if (directLight.color.g > 0.0) reflectedLight.directDiffuse += saturate(dot(n, directLight.direction)) * directLight.color * BRDF_Lambert(material.diffuseColor); }
#undef RE_Direct
#define RE_Direct RE_Direct_Matte
#endif`);
    f = swap(f, '#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= gOpen / (1.0 - diffuseColor.rgb * (1.0 - gOpen) * 1.25); // light trapped in hollows takes the colour of the ground');
    f = swap(f, '#include <opaque_fragment>', 'outgoingLight += gAdd;\n#include <opaque_fragment>');
    f = swap(f, '#include <fog_fragment>', 'gl_FragColor.rgb = throughAir(gl_FragColor.rgb, vWorld);');
    shader.vertexShader = v; shader.fragmentShader = f;
  };
  material.customProgramCacheKey = () => key;
  material.fog = false;
  return material;
}
