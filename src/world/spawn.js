import { sampleField, groundHeight, groundNormal, outcropsNear } from './field.js';

/** Half the width of the region a walk may begin in, metres. */
export const REGION = 9000;

/** Open, level, walkable sand clear of stone. */
export function standable(x, z) {
  const f = sampleField(x, z), depth = f.sand - f.rock; if (!(depth > 3) || f.slip > 0.05) return false;
  const n = groundNormal(x, z, { x: 0, y: 1, z: 0 }); if (Math.hypot(n.x, n.z) / n.y > 0.26) return false;
  if (outcropsNear(x, z, 420).some((o) => o.distance < o.radius * 1.5 + 25)) return false;
  // Room to take a few steps any way without meeting a wall.
  const y = groundHeight(x, z); for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; if (Math.abs(groundHeight(x + Math.cos(a) * 6, z + Math.sin(a) * 6) - y) > 4.2) return false; }
  return true;
}

/** How far one can see from eye height in a direction, up to 1.2 km. */
function sight(x, y, z, a) {
  const dx = Math.cos(a), dz = Math.sin(a); let low = -0.05;
  for (let d = 12; d < 1200; d *= 1.35) { const rise = (groundHeight(x + dx * d, z + dz * d) - y) / d; if (rise > 0.03) return d; low = Math.max(low, rise); }
  return 1200;
}

/** A place to wake up: always valid, different each time, facing something worth walking to. */
export function chooseStart(random = Math.random, avoid = null) {
  let best = null;
  for (let tries = 0, found = 0; tries < 600 && found < 14; tries++) {
    const x = (random() * 2 - 1) * REGION, z = (random() * 2 - 1) * REGION;
    if (avoid && Math.hypot(x - avoid.x, z - avoid.z) < 800) continue;
    if (!standable(x, z)) continue; found++;
    const y = groundHeight(x, z) + 1.7, stone = outcropsNear(x, z, 1500)[0]; let view = null;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2, open = sight(x, y, z, a);
      const toStone = stone ? Math.max(0, Math.cos(a - Math.atan2(stone.z - z, stone.x - x))) ** 6 : 0;
      const score = open / 1200 + toStone * 0.55 * Math.min(1, open / 400); if (!view || score > view.score) view = { a, score };
    }
    const score = view.score + random() * 0.35; if (!best || score > best.score) best = { x, z, score, a: view.a };
  }
  best ??= { x: -4327, z: -2187, a: -0.71 };
  // The camera looks along (-sin yaw, -cos yaw).
  return { x: best.x, z: best.z, yaw: Math.atan2(-Math.cos(best.a), -Math.sin(best.a)), pitch: -0.03 };
}
