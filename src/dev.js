/** Development only (?debug): drive the world by hand when the page is throttled. */
import { TIERS } from './core/quality.js';
export function attach(world) {
  world.input.wantLock = false;
  const key = (t, c) => dispatchEvent(new KeyboardEvent(t, { code: c, bubbles: true }));
  Object.assign(window, {
    key,
    tier(name) { world.tier = TIERS[name]; world.applyTier(); world.resize(); },
    /** Advance `sec` seconds at 60 Hz while holding keys, then draw one frame. */
    sim(sec, keys = []) { world.held = true; keys.forEach((k) => key('keydown', k)); for (let i = 0; i < sec * 60; i++) world.step(1 / 60); keys.forEach((k) => key('keyup', k)); world.draw(); },
    /** Jump the clock and let exposure settle. */
    at(day) { world.held = true; world.clock.days = day; world.clock.update(0); world.light.fade = 1; world.light.exposure = 0; for (let i = 0; i < 40; i++) world.step(1 / 60); world.light.exposure = 0; world.step(1 / 60); world.draw(); },
    /** Render one frame at a fixed size and hand it to a local receiver. */
    async snap(name, w = 1280, h = 720, fov = 0) {
      const { renderer: r, post, view } = world, c = view.camera;
      r.setPixelRatio(1); r.setSize(w, h, false); post.resize(w, h); c.aspect = w / h; if (fov) c.fov = fov; c.updateProjectionMatrix(); world.terrain.update(c); world.draw();
      const blob = await new Promise((ok) => r.domElement.toBlob(ok, 'image/jpeg', 0.9));
      const said = await (await fetch(`http://localhost:5199/${name}`, { method: 'POST', body: blob })).text(); world.resize(); world.draw(); return said;
    },
  });
}
