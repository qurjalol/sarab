/** Keyboard and mouse. Uses pointer lock where allowed and falls back to drag-to-look. */
export class Input {
  constructor(element) {
    this.element = element; this.keys = new Set(); this.look = { x: 0, y: 0 }; this.wheel = 0;
    this.handlers = {}; this.active = false; this.locked = false; this.dragging = false;
    addEventListener('keydown', (e) => {
      if (!this.active || e.ctrlKey || e.metaKey || e.altKey) return;
      if (['Space', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
      if (!e.repeat) { this.keys.add(e.code); this.handlers.key?.(e.code); }
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
    document.addEventListener('pointerlockchange', () => {
      const held = this.locked ? performance.now() - this.lockedAt : 0;
      this.locked = document.pointerLockElement === element;
      if (this.locked) this.lockedAt = performance.now(); else this.keys.clear();
      this.handlers.lock?.(this.locked, held > 250); // a capture lost at once was never the player letting go
    });
    element.addEventListener('contextmenu', (e) => e.preventDefault());
    element.addEventListener('pointerdown', (e) => {
      if (!this.active) return;
      this.press = { x: e.clientX, y: e.clientY, moved: 0 }; this.dragging = true;
      this.press.force = e.button === 2 ? 1 : 0.55; this.press.at = performance.now();
      if (!this.locked && this.wantLock) this.lock();
    });
    addEventListener('pointerup', (e) => {
      if (this.active && this.press && (this.locked || this.press.moved < 6) && performance.now() - this.press.at < 220) this.handlers.strike?.(this.press.force);
      this.dragging = false; this.press = null;
    });
    addEventListener('pointermove', (e) => {
      if (!this.active || !(this.locked || this.dragging)) return;
      const dx = Math.max(-200, Math.min(200, e.movementX)), dy = Math.max(-200, Math.min(200, e.movementY));
      if (this.press) this.press.moved += Math.abs(dx) + Math.abs(dy);
      this.look.x += dx; this.look.y += dy;
    });
    element.addEventListener('wheel', (e) => { e.preventDefault(); if (this.active) this.wheel += Math.sign(e.deltaY); }, { passive: false });
  }
  on(name, fn) { this.handlers[name] = fn; }
  lock() {
    if (!this.wantLock) return;
    // Browsers refuse for a moment after Esc; dragging still looks around, and the next click asks again.
    try { this.element.requestPointerLock()?.catch?.(() => {}); } catch { /* not available here */ }
  }
  unlock() { if (this.locked) document.exitPointerLock(); }
  /** How hard the ground is being struck: 0 when it is not. Without pointer capture a press that moves is looking around. */
  get striking() {
    if (!this.active) return 0; if (this.keys.has('KeyE')) return this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') ? 1 : 0.55;
    const p = this.press; return p && (this.locked || p.moved < 6) && performance.now() - p.at > 130 ? p.force : 0;
  }
  axis(neg, pos) { const any = (l) => l.some((k) => this.keys.has(k)); return (any(pos) ? 1 : 0) - (any(neg) ? 1 : 0); }
  takeLook() { const l = { ...this.look }; this.look.x = this.look.y = 0; return l; }
  takeWheel() { const w = this.wheel; this.wheel = 0; return w; }
}
