import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { sampleField, groundNormal } from './field.js';
import { hash2, rng, vnoise } from '../core/noise.js';
import { worldify, shared, STONE_GLSL } from '../render/worldMaterial.js';

const CHUNK = 64, REACH = 5, TRIES = 80, CAPACITY = 1400, SHAPES = 4;

const NEAR = 46, STEP = 16; // metres within which stones are finely cut and cast shadows; how far one walks before sorting them again
function boulderGeometry(seed, detail) {
  const r = rng(seed), g = mergeVertices(new THREE.IcosahedronGeometry(1, detail).deleteAttribute('uv').deleteAttribute('normal'));
  const planes = Array.from({ length: 13 }, () => { const n = new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize(); return { n, d: 0.62 + r() * 0.4 }; });
  const p = g.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize(); let m = 1.12;
    for (const { n, d } of planes) { const c = n.dot(v); if (c > 0.05) m = Math.min(m, d / c); }
    m += (vnoise(v.x * 3 + 9, v.y * 3 + v.z * 4, seed) - 0.5) * 0.12 + (vnoise(v.x * 9 + 9, v.y * 9 + v.z * 11, seed + 1) - 0.5) * 0.035;
    v.multiplyScalar(m); p.setXYZ(i, v.x, v.y * 0.82, v.z);
  }
  g.computeVertexNormals(); return g;
}

/** Fallen stone around the outcrops, streamed in cells and solid to walk into. */
export class Boulders {
  constructor(clip) {
    this.cells = new Map(); this.group = new THREE.Group();
    const material = worldify(new THREE.MeshStandardMaterial({ roughness: 0.85 }), clip, {
      fragmentPars: `vec3 gNormal; float gRough;\n${STONE_GLSL}`,
      surface: `gNormal = normalize((vec4(normalize(vNormal), 0.0) * viewMatrix).xyz);
        { vec4 st = stoneSurface(vWorld * 1.7, gNormal, 0.8); diffuseColor.rgb = mix(st.rgb, vec3(0.55, 0.385, 0.262), st.w * 0.6); gRough = 0.85;
          float lift = vWorld.y - clipHeight(vWorld.xz); gOpen = 0.45 + 0.55 * smoothstep(0.0, 0.7, lift);
          diffuseColor.rgb = mix(vec3(0.55, 0.385, 0.262), diffuseColor.rgb, smoothstep(-0.01, 0.09, lift)); }`,
    }, 'boulder');
    this.meshes = Array.from({ length: SHAPES * 2 }, (_, i) => {
      const far = i >= SHAPES, m = new THREE.InstancedMesh(boulderGeometry(900 + (i % SHAPES) * 7, far ? 3 : 8), material, CAPACITY);
      m.count = 0; m.castShadow = !far; m.receiveShadow = true; m.frustumCulled = false; this.group.add(m); return m;
    });
    this.queue = [];
    this.key = '';
  }
  #cell(X, Z) {
    const list = [], up = new THREE.Vector3(0, 1, 0), n = new THREE.Vector3();
    // Cheap rejection: is there any near-surface stone in this cell at all?
    let near = false; for (let i = 0; i < 9 && !near; i++) { const s = sampleField((X + ((i % 3) + 0.5) / 3) * CHUNK, (Z + (Math.floor(i / 3) + 0.5) / 3) * CHUNK); near = s.open < 0.5 && s.rock - s.sand > -14; }
    if (!near) return list;
    for (let i = 0; i < TRIES; i++) {
      const a = X * 131 + i, x = (X + hash2(a, Z, 701)) * CHUNK, z = (Z + hash2(a, Z, 702)) * CHUNK, s = sampleField(x, z), over = s.rock - s.sand, y = s.height;
      if (s.open > 0.42 || over < -5.5 || over > 2.5 || hash2(a, Z, 703) > 1.05 - Math.abs(over) * 0.17) continue;
      groundNormal(x, z, n, 0.6); if (n.y < 0.8) continue;
      const size = 0.13 + 2.3 * Math.pow(hash2(a, Z, 704), 5.5);
      const q = new THREE.Quaternion().setFromUnitVectors(up, n).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(hash2(a, Z, 705) * 0.7, hash2(a, Z, 706) * 6.28, hash2(a, Z, 707) * 0.7)));
      const scale = new THREE.Vector3(size * (0.8 + 0.5 * hash2(a, Z, 708)), size * (0.6 + 0.6 * hash2(a, Z, 709)), size);
      const centre = new THREE.Vector3(x, y + size * 0.22, z);
      list.push({ shape: Math.floor(hash2(a, Z, 710) * SHAPES), x, y: centre.y, z, r: size, matrix: new THREE.Matrix4().compose(centre, q, scale) });
    }
    return list;
  }
  /** New ground is searched for stones one cell a frame, so crossing into it is never felt. */
  update(x, z, atOnce = !this.cells.size) {
    const X = Math.floor(x / CHUNK), Z = Math.floor(z / CHUNK), cell = `${X},${Z}`;
    if (cell !== this.cell) {
      this.cell = cell; const next = new Map(); this.queue.length = 0;
      for (let j = -REACH; j <= REACH; j++) for (let i = -REACH; i <= REACH; i++) { const k = `${X + i},${Z + j}`, list = this.cells.get(k); if (list) next.set(k, list); else this.queue.push({ k, X: X + i, Z: Z + j, d: i * i + j * j }); }
      this.cells = next; this.queue.sort((a, b) => b.d - a.d); this.key = '';
    }
    let found = false;
    do { const q = this.queue.pop(); if (!q) break; const list = this.#cell(q.X, q.Z); this.cells.set(q.k, list); found ||= list.length > 0; } while (atOnce);
    const key = `${Math.floor(x / STEP)},${Math.floor(z / STEP)}`; if (key === this.key && !(found && !this.queue.length)) return; this.key = key;
    const counts = (this.counts ??= new Array(SHAPES * 2)).fill(0); this.solid = [];
    for (const list of this.cells.values()) for (const b of list) {
      const d = Math.hypot(b.x - x, b.z - z); if (d > 150 && b.r < 0.35) continue; const m = d < NEAR ? b.shape : b.shape + SHAPES;
      if (counts[m] < CAPACITY) this.meshes[m].setMatrixAt(counts[m]++, b.matrix); if (d < NEAR && b.r > 0.38) this.solid.push(b);
    }
    this.meshes.forEach((m, i) => { m.count = counts[i]; m.visible = counts[i] > 0; m.instanceMatrix.clearUpdateRanges(); m.instanceMatrix.addUpdateRange(0, counts[i] * 16); m.instanceMatrix.needsUpdate = true; });
  }
  /** Move a point out of any boulder it has entered. */
  push(p, radius) {
    for (const b of this.solid ?? []) {
      const dx = p.x - b.x, dz = p.z - b.z, r = b.r * 0.86 + radius, d2 = dx * dx + dz * dz;
      if (d2 < r * r && p.y < b.y + b.r * 0.6) { const d = Math.sqrt(d2) || 1e-3; p.x = b.x + (dx / d) * r; p.z = b.z + (dz / d) * r; }
    }
  }
}
