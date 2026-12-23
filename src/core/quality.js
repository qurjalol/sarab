/** Detail tiers. Resolution also adapts on its own if frames run long. */
export const TIERS = {
  low: { label: 'light', pixelRatio: 1, clip: 512, grid: 24, light: true, shadow: 1024, budget: 11, figure: 0.6, samples: 0, skyEvery: 6, marks: 1024, drift: 1200, storm: 0.38 },
  medium: { label: 'medium', pixelRatio: 1, clip: 1024, grid: 28, budget: 7.6, figure: 0.8, shadow: 2048, samples: 2, skyEvery: 4, marks: 1536, drift: 3000, storm: 0.6 },
  high: { label: 'high', pixelRatio: 1.5, clip: 1024, grid: 32, budget: 7.6, shadow: 2048, samples: 4, marks: 2048, drift: 5000, storm: 1 },
  ultra: { label: 'ultra', pixelRatio: 2, clip: 1024, grid: 40, budget: 7.6, shadow: 4096, samples: 4, marks: 2048, drift: 7000, storm: 1 },
};
export const MAX_DRIFT = 7000;

export function guessTier(renderer) {
  const gl = renderer.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info');
  const name = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
  if (/swiftshader|llvmpipe|basic render/i.test(name)) return 'low';
  if (/intel|uhd|iris|mali|adreno/i.test(name) && !/arc/i.test(name)) return 'low';
  if (/rtx|radeon rx|apple m|arc/i.test(name)) return 'high';
  return 'medium';
}

/**
 * Keeps motion smooth by nudging the render scale. It listens to the graphics
 * card's own stopwatch where there is one, so it cuts resolution only when
 * drawing really is the slow part: not when the screen or another program sets
 * the pace, and not when a cool-running card has merely slowed its clock.
 */
export class Governor {
  constructor(apply, gl = null) {
    this.apply = apply; this.gl = gl; this.timer = gl?.getExtension('EXT_disjoint_timer_query_webgl2') ?? null;
    this.free = []; this.waiting = []; this.budget = 7.6; this.least = 0.6; this.reset();
  }
  reset() { this.scale = 1; this.trial = null; this.rest = 2; this.good = 0; this.ms = this.gpu = 0; this.#clear(); }
  #clear() { this.time = this.frames = this.sum = this.count = 0; }
  #set(scale) { this.scale = scale; this.good = 0; this.rest = 2; this.apply(); }

  /** Bracket the drawing of one frame. One in four is timed: enough to know, too few to cost anything. */
  begin() {
    if (!this.timer || (this.tick = ((this.tick ?? 0) + 1) & 3) || this.waiting.length > 6) return;
    const q = this.free.pop() ?? this.gl.createQuery(); this.gl.beginQuery(this.timer.TIME_ELAPSED_EXT, q); this.open = q;
  }
  end() {
    if (!this.timer) return; const { gl } = this;
    if (this.open) { gl.endQuery(this.timer.TIME_ELAPSED_EXT); this.waiting.push(this.open); this.open = null; }
    while (this.waiting.length && gl.getQueryParameter(this.waiting[0], gl.QUERY_RESULT_AVAILABLE)) {
      const q = this.waiting.shift(), ns = gl.getQueryParameter(q, gl.QUERY_RESULT); this.free.push(q);
      if (!gl.getParameter(this.timer.GPU_DISJOINT_EXT) && ns < 2e8) { this.sum += ns / 1e6; this.count++; }
    }
  }
  forget() { this.waiting.length = this.free.length = 0; this.open = null; } // the context was lost and its queries with it

  frame(seconds) {
    if (seconds > 0.12) return this.#clear(); // hidden tab or a stall, not a trend
    this.time += seconds; this.frames++;
    if (this.time < 0.8) return;
    const ms = (this.time / this.frames) * 1000, gpu = this.count ? this.sum / this.count : 0; this.#clear(); this.ms = ms; this.gpu = gpu;
    if (this.rest-- > 0) return;
    if (gpu) {
      if (gpu > this.budget * 1.08 && ms > this.budget * 1.12 && this.scale > this.least) this.#set(Math.max(this.least, this.scale * Math.max(0.78, Math.sqrt((this.budget * 0.92) / gpu))));
      else if (gpu < this.budget * 0.72 && this.scale < 1 && ++this.good > 5) this.#set(Math.min(1, this.scale * 1.08));
      else if (gpu >= this.budget * 0.72) this.good = 0;
      return;
    }
    // No stopwatch: judge by the pace of frames, and undo a cut that did not help.
    if (this.trial) { const { from, was } = this.trial; this.trial = null; if (ms > was * 0.94) { this.#set(from); this.rest = 60; return; } }
    if (ms > this.budget * 1.6 && this.scale > this.least) { this.trial = { from: this.scale, was: ms }; this.#set(Math.max(this.least, this.scale * 0.8)); }
    else if (ms < this.budget * 1.2 && this.scale < 1 && ++this.good > 8) this.#set(Math.min(1, this.scale * 1.1));
  }
}
