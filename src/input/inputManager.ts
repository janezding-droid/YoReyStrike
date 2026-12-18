/** 跨平台輸入：鍵盤、橫屏虛擬搖桿、直屏單手拖曳、滑鼠導向。輸出正規化向量。 */
import type { SimInput } from '../sim/contracts';
import type { Camera } from '../render/camera';

export type ControlMode = 'auto' | 'landscape' | 'portrait';
export type AimMode = 'auto' | 'mouse';
const MAX_R = 56, DEAD = 0.14;
/** 觸控手指的 id 加上此偏移，與 pointerId 分開 */
const TOUCH = 1e6;
const HAS_TOUCH = typeof window !== 'undefined' && 'ontouchstart' in window;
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
    // 觸控一律走 Touch Events（iPad／Android 平板最穩定）；滑鼠與觸控筆走 Pointer Events。兩條路共用同一組搖桿狀態。
    el.addEventListener('pointerdown', (e) => { if (!(e.pointerType === 'touch' && HAS_TOUCH)) this.start(e.pointerId, e.clientX, e.clientY, e.pointerType === 'mouse'); });
    addEventListener('pointermove', (e) => {
      if (e.pointerType === 'mouse') { this.mouseX = e.clientX; this.mouseY = e.clientY; this.hasMouse = true; }
      if (!(e.pointerType === 'touch' && HAS_TOUCH)) this.move(e.pointerId, e.clientX, e.clientY);
    });
    const pend = (e: PointerEvent): void => { if (!(e.pointerType === 'touch' && HAS_TOUCH)) this.end(e.pointerId); };
    addEventListener('pointerup', pend); addEventListener('pointercancel', pend);
    el.addEventListener('touchstart', (e) => {
      e.preventDefault(); // 阻止捲動、縮放、長按選單
      for (const t of Array.from(e.changedTouches)) this.start(TOUCH + t.identifier, t.clientX, t.clientY, false);
    }, { passive: false });
    addEventListener('touchmove', (e) => {
      if (this.pid < TOUCH) return;
      for (const t of Array.from(e.changedTouches)) if (TOUCH + t.identifier === this.pid) { e.preventDefault(); this.move(this.pid, t.clientX, t.clientY); }
    }, { passive: false });
    const tend = (e: TouchEvent): void => { for (const t of Array.from(e.changedTouches)) this.end(TOUCH + t.identifier); };
    addEventListener('touchend', tend); addEventListener('touchcancel', tend);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  get layout(): 'landscape' | 'portrait' { return this.mode === 'auto' ? (innerWidth >= innerHeight ? 'landscape' : 'portrait') : this.mode; }
  private start(id: number, cx: number, cy: number, mouse: boolean): void {
    if (!this.enabled || this.pid >= 0) return;
    const port = this.layout === 'portrait';
    if (mouse && !port) return;
    // 橫屏：僅左半邊作為搖桿區；直屏：任意空白處
    if (!port && cx > innerWidth * 0.55) return;
    this.pid = id; this.ox = cx; this.oy = cy; this.sx = this.sy = 0; this.paint(true);
  }
  private move(id: number, cx: number, cy: number): void {
    if (id !== this.pid) return;
    let dx = cx - this.ox, dy = cy - this.oy; const d = Math.hypot(dx, dy);
    if (d > MAX_R) {
      // 直屏：圓心跟隨手指，反向時立即變向；橫屏：鉗制在最大半徑
      if (this.layout === 'portrait') { this.ox += dx - (dx / d) * MAX_R; this.oy += dy - (dy / d) * MAX_R; }
      dx = (dx / d) * MAX_R; dy = (dy / d) * MAX_R;
    }
    this.sx = dx / MAX_R; this.sy = dy / MAX_R; this.paint(true);
  }
  private end(id: number): void { if (id === this.pid) { this.pid = -1; this.sx = this.sy = 0; this.paint(false); } }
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
