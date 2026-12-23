/** ?selftest : compares the GPU height field with the JavaScript one used for physics. */
import { sampleField } from './world/field.js';
export function run(world) {
  const { clip, renderer } = world, n = clip.size, rows = [], buffer = new Float32Array(16 * 16 * 4);
  for (let k = 0; k < 10; k++) {
    let worst = 0, sum = 0, count = 0; const o = clip.clip[k];
    for (let i = 0; i < 6; i++) {
      const x = Math.floor(((i * 0.37 + 0.1) % 0.95) * n), y = Math.floor(((i * 0.61 + 0.07) % 0.95) * n);
      const gl = renderer.getContext(), fb = gl.createFramebuffer(), tex = renderer.properties.get(clip.ground.texture).__webglTexture;
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, tex, 0, k); gl.readPixels(x, y, 16, 16, gl.RGBA, gl.FLOAT, buffer); gl.deleteFramebuffer(fb); renderer.resetState();
      for (let j = 0; j < 256; j += 17) { const px = o.x + (x + (j % 16) + 0.5) * o.w, pz = o.y + (y + Math.floor(j / 16) + 0.5) * o.w, d = Math.abs(sampleField(px, pz).height - buffer[j * 4]); worst = Math.max(worst, d); sum += d; count++; }
    }
    rows.push({ level: k, texel: +o.w.toFixed(3), mean: +(sum / count).toFixed(5), worst: +worst.toFixed(5) });
  }
  console.table(rows); return (world.fieldReport = rows);
}
