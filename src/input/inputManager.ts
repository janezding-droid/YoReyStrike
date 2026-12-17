/** 跨平台輸入：鍵盤、橫屏虛擬搖桿、直屏單手拖曳、滑鼠導向。輸出正規化向量。 */
import type { SimInput } from '../sim/contracts';
import type { Camera } from '../render/camera';

export type ControlMode = 'auto' | 'landscape' | 'portrait';
export type AimMode = 'auto' | 'mouse';
const MAX_R = 56, DEAD = 0.14;
const KEYS: Record<string, [number, number]> = { KeyW: [0, -1], ArrowUp: [0, -1], KeyS: [0, 1], ArrowDown: [0, 1], KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0] };

export class InputManager {
  mode: ControlMode = 'auto'; aimMode: AimMode = 'auto'; enabled = false;
  private down = new Set<string>(); private pid = -1; private ox = 0; private oy = 0; private sx = 0; private sy = 0;
  private mouseX = 0; private mouseY = 0; private hasMouse = false;
  private base: HTMLElement; private knob: HTMLElement;
  private out: SimInput = { mx: 0, my: 0, aim: false, ax: 1, ay: 0 };
  constructor(el: HTMLElement, host: HTMLElement) {
    this.base = document.createElement('div'); this.base.className = 'stick'; this.knob = document.createElement('div'); this.knob.className = 'stick-knob'; this.base.append(this.knob); host.append(this.base);
    addEventListener('keydown', (e) => { if (KEYS[e.code] && !(e.target instanceof HTMLInputElement)) { this.down.add(e.code); if (this.enabled) e.preventDefault(); } });
    addEventListener('keyup', (e) => this.down.delete(e.code));
    addEventListener('blur', () => this.clear());
    el.addEventListener('pointerdown', (e) => this.start(e));
    addEventListener('pointermove', (e) => this.move(e));
    addEventListener('pointerup', (e) => this.end(e)); addEventListener('pointercancel', (e) => this.end(e));
    // 阻止瀏覽器捲動／下拉刷新／長按選單
    el.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false }); el.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  get layout(): 'landscape' | 'portrait' { return this.mode === 'auto' ? (innerWidth >= innerHeight ? 'landscape' : 'portrait') : this.mode; }
  private start(e: PointerEvent): void {
    if (!this.enabled || this.pid >= 0) return;
    const port = this.layout === 'portrait';
    if (e.pointerType === 'mouse' && !port) return;
    // 橫屏：僅左半邊作為搖桿區；直屏：任意空白處
    if (!port && e.clientX > innerWidth * 0.55) return;
    this.pid = e.pointerId; this.ox = e.clientX; this.oy = e.clientY; this.sx = this.sy = 0; this.paint(true);
  }
  private move(e: PointerEvent): void {
    if (e.pointerType === 'mouse') { this.mouseX = e.clientX; this.mouseY = e.clientY; this.hasMouse = true; }
    if (e.pointerId !== this.pid) return;
    let dx = e.clientX - this.ox, dy = e.clientY - this.oy; const d = Math.hypot(dx, dy);
    if (d > MAX_R) {
      // 直屏：圓心跟隨手指，反向時立即變向；橫屏：鉗制在最大半徑
      if (this.layout === 'portrait') { this.ox += dx - (dx / d) * MAX_R; this.oy += dy - (dy / d) * MAX_R; }
      dx = (dx / d) * MAX_R; dy = (dy / d) * MAX_R;
    }
    this.sx = dx / MAX_R; this.sy = dy / MAX_R; this.paint(true);
  }
  private end(e: PointerEvent): void { if (e.pointerId === this.pid) { this.pid = -1; this.sx = this.sy = 0; this.paint(false); } }
  private paint(on: boolean): void { this.base.style.opacity = on ? '1' : '0'; if (on) { this.base.style.transform = `translate(${this.ox}px,${this.oy}px)`; this.knob.style.transform = `translate(${this.sx * MAX_R}px,${this.sy * MAX_R}px)`; } }
  clear(): void { this.down.clear(); this.pid = -1; this.sx = this.sy = 0; this.paint(false); }
  read(cam: Camera, px: number, py: number): SimInput {
    const o = this.out; let x = 0, y = 0;
    for (const k of this.down) { const v = KEYS[k]; if (v) { x += v[0]; y += v[1]; } }
    x = Math.sign(x); y = Math.sign(y);
    if (x === 0 && y === 0 && this.pid >= 0) { const d = Math.hypot(this.sx, this.sy); if (d > DEAD) { const k = Math.min(1, (d - DEAD) / (0.75 - DEAD)) / d; x = this.sx * k; y = this.sy * k; } }
    const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; }
    o.mx = x; o.my = y; o.aim = false;
    if (this.aimMode === 'mouse' && this.hasMouse) { const w = cam.toWorld(this.mouseX, this.mouseY), dx = w.x - px, dy = w.y - py, d = Math.hypot(dx, dy); if (d > 6) { o.aim = true; o.ax = dx / d; o.ay = dy / d; } }
    return o;
  }
}
