/** 跨平台輸入：鍵盤、橫屏虛擬搖桿、直屏單手拖曳、滑鼠導向。輸出正規化向量。 */
import type { SimInput } from '../sim/contracts';
import type { Camera } from '../render/camera';

export type ControlMode = 'auto' | 'landscape' | 'portrait';
export type AimMode = 'auto' | 'mouse';
const MAX_R = 56, DEAD = 0.14;
/** 面板關閉後，手指還沒放回搖桿時沿原方向再走多久 */
const GHOST_MS = 1200;
const HAS_TOUCH = typeof window !== 'undefined' && 'ontouchstart' in window;
const KEYS: Record<string, [number, number]> = { KeyW: [0, -1], ArrowUp: [0, -1], KeyS: [0, 1], ArrowDown: [0, 1], KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0] };
/** 輸入法攔截時 e.code 可能是空字串，改用 e.key 對照（含注音符號：W=ㄊ A=ㄇ S=ㄋ D=ㄎ、全形字母） */
const KEY_ALIAS: Record<string, string> = {
  w: 'KeyW', a: 'KeyA', s: 'KeyS', d: 'KeyD', ㄊ: 'KeyW', ㄇ: 'KeyA', ㄋ: 'KeyS', ㄎ: 'KeyD', ｗ: 'KeyW', ａ: 'KeyA', ｓ: 'KeyS', ｄ: 'KeyD',
  ArrowUp: 'ArrowUp', ArrowDown: 'ArrowDown', ArrowLeft: 'ArrowLeft', ArrowRight: 'ArrowRight', Up: 'ArrowUp', Down: 'ArrowDown', Left: 'ArrowLeft', Right: 'ArrowRight',
};
/** keyCode 後備（極舊或特殊鍵盤驅動） */
const KEYCODE: Record<number, string> = { 87: 'KeyW', 65: 'KeyA', 83: 'KeyS', 68: 'KeyD', 38: 'ArrowUp', 40: 'ArrowDown', 37: 'ArrowLeft', 39: 'ArrowRight' };
export function keyOf(e: KeyboardEvent): string | null {
  if (KEYS[e.code]) return e.code;
  const k = KEY_ALIAS[e.key] ?? KEY_ALIAS[(e.key ?? '').toLowerCase()];
  if (k) return k;
  return KEYCODE[e.keyCode] ?? null;
}

export class InputManager {
  mode: ControlMode = 'auto'; aimMode: AimMode = 'auto'; enabled = false;
  private down = new Set<string>(); private seen = new Map<string, number>(); private ox = 0; private oy = 0; private sx = 0; private sy = 0;
  /** 目前拖動來源：touch（手指）、ptr（滑鼠／觸控筆）；pid 為滑鼠的 pointerId、tid 為手指的 identifier */
  private active: '' | 'touch' | 'ptr' = ''; private pid = -1; private tid = -1;
  private mouseX = 0; private mouseY = 0; private hasMouse = false;
  private base: HTMLElement; private knob: HTMLElement;
  private out: SimInput = { mx: 0, my: 0, aim: false, ax: 1, ay: 0, blink: false };
  /** 觸控診斷：各類事件的累計次數與最後一筆 */
  readonly diag = { n: {} as Record<string, number>, last: '', hasTouch: HAS_TOUCH };
  private log(k: string, extra = ''): void { this.diag.n[k] = (this.diag.n[k] ?? 0) + 1; this.diag.last = k + extra; }
  private blinkQ = false;
  /** 升級、轉盤面板開著：保留放開手指前的方向，關掉後可以立刻繼續走 */
  private held = false; private gx = 0; private gy = 0; private gUntil = 0;
  hold(): void {
    if (!this.held) { if (this.active) { this.gx = this.sx; this.gy = this.sy; } else if (this.gUntil <= performance.now()) this.gx = this.gy = 0; } // 連續升級時沿用同一個方向
    this.held = true; this.blinkQ = this.out.blink = false; this.gUntil = 0; this.paint(false);
  }
  release(): void { if (!this.held) return; this.held = false; this.gUntil = this.active ? 0 : performance.now() + GHOST_MS; if (this.active) this.paint(true); }
  /** 要求閃現：下一次 read() 交給模擬 */
  blink(): void { if (this.enabled) this.blinkQ = true; }
  constructor(el: HTMLElement, host: HTMLElement) {
    this.base = document.createElement('div'); this.base.className = 'stick'; this.knob = document.createElement('div'); this.knob.className = 'stick-knob'; this.base.append(this.knob); host.append(this.base);
    // 鍵盤：擷取階段監聽，面板不會吞掉事件；中文輸入法（注音）攔截時以 e.code 與注音符號對照還原方向鍵
    const typing = (e: Event): boolean => e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;
    addEventListener('keydown', (e) => {
      if (typing(e)) return;
      const k = keyOf(e);
      if (!k) return;
      this.down.add(k); this.seen.set(k, performance.now());
      if (this.enabled) e.preventDefault();
    }, { capture: true });
    addEventListener('keyup', (e) => { const k = keyOf(e); if (k) { this.down.delete(k); this.seen.delete(k); } }, { capture: true });
    // 任何可能吞掉 keyup 的情況都清空按鍵：失焦、切分頁、右鍵選單、滑鼠離開視窗後放開
    addEventListener('blur', () => { this.log('blur'); this.clear(); });
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.clear(); });
    addEventListener('contextmenu', () => this.clear());
    addEventListener('focus', () => this.down.clear());
    // 手指：Touch Events 與 Pointer(touch) 兩條路都能推動同一支搖桿，哪一種訊號先到都可以；
    // 只有手指真的離開（touchend／touchcancel，或裝置不支援 Touch Events 時的 pointerup）才放開。
    el.addEventListener('pointerdown', (e) => {
      this.log('p↓', ':' + e.pointerType);
      // 點遊戲畫面時把焦點從按鈕或輸入框移開，鍵盤才會回到遊戲
      if (document.activeElement instanceof HTMLElement && document.activeElement !== document.body) document.activeElement.blur();
      if (e.pointerType === 'touch') this.start('touch', -1, e.clientX, e.clientY);
      else this.start('ptr', e.pointerId, e.clientX, e.clientY, e.pointerType === 'mouse');
    });
    addEventListener('pointermove', (e) => {
      if (e.pointerType === 'mouse') { this.mouseX = e.clientX; this.mouseY = e.clientY; this.hasMouse = true; }
      if (e.pointerType === 'touch') { this.log('p→'); if (this.active === 'touch') this.move(e.clientX, e.clientY); }
      else if (this.active === 'ptr' && e.pointerId === this.pid) this.move(e.clientX, e.clientY);
    });
    const pend = (e: PointerEvent): void => {
      this.log(e.type === 'pointerup' ? 'p↑' : 'p✕');
      if (e.pointerType === 'touch') { if (!HAS_TOUCH && this.active === 'touch') this.end(); }
      else if (this.active === 'ptr' && e.pointerId === this.pid) this.end();
    };
    addEventListener('pointerup', pend); addEventListener('pointercancel', pend);
    el.addEventListener('touchstart', (e) => {
      e.preventDefault(); // 阻止捲動、縮放、長按選單
      this.log('t↓', ':' + e.touches.length);
      const t = e.changedTouches[0];
      if (!t) return;
      if (this.active === 'touch' && this.tid < 0) this.tid = t.identifier; // 已由 pointerdown 開始，補記手指 id
      else this.start('touch', -1, t.clientX, t.clientY, false, t.identifier);
    }, { passive: false });
    addEventListener('touchmove', (e) => {
      this.log('t→');
      if (this.active !== 'touch') return;
      if (!this.held) e.preventDefault(); // 面板開著時保留捲動
      let f: Touch | null = null;
      for (const t of Array.from(e.touches)) if (t.identifier === this.tid) f = t;
      f ??= e.touches[0] ?? null;
      if (f) this.move(f.clientX, f.clientY);
    }, { passive: false });
    const tend = (e: TouchEvent): void => {
      this.log(e.type === 'touchend' ? 't↑' : 't✕');
      if (this.active !== 'touch') return;
      let still = false;
      for (const t of Array.from(e.touches)) if (t.identifier === this.tid) still = true;
      if (!still) this.end();
    };
    addEventListener('touchend', tend); addEventListener('touchcancel', tend);
    // 面板開著時，按在面板上並拖動的手指也算搖桿：選牌當下若手指還在，方向直接接續
    addEventListener('touchstart', (e) => { const t = e.changedTouches[0]; if (this.held && !this.active && t && e.target !== el) this.start('touch', -1, t.clientX, t.clientY, false, t.identifier); }, { capture: true, passive: true });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  get layout(): 'landscape' | 'portrait' { return this.mode === 'auto' ? (innerWidth >= innerHeight ? 'landscape' : 'portrait') : this.mode; }
  private start(kind: 'touch' | 'ptr', id: number, cx: number, cy: number, mouse = false, tid = -1): void {
    if (!this.enabled || this.active) return;
    const port = this.layout === 'portrait';
    if (mouse && !port) return;
    // 橫屏：僅左半邊作為搖桿區；直屏：任意空白處
    if (!port && cx > innerWidth * 0.55) return;
    this.active = kind; this.pid = id; this.tid = tid; this.ox = cx; this.oy = cy; this.sx = this.sy = 0; this.paint(true);
  }
  private move(cx: number, cy: number): void {
    let dx = cx - this.ox, dy = cy - this.oy; const d = Math.hypot(dx, dy);
    if (d > MAX_R) {
      // 直屏：圓心跟隨手指，反向時立即變向；橫屏：鉗制在最大半徑
      if (this.layout === 'portrait') { this.ox += dx - (dx / d) * MAX_R; this.oy += dy - (dy / d) * MAX_R; }
      dx = (dx / d) * MAX_R; dy = (dy / d) * MAX_R;
    }
    this.sx = dx / MAX_R; this.sy = dy / MAX_R; if (Math.hypot(this.sx, this.sy) > DEAD) this.gUntil = 0; this.paint(true);
  }
  private end(): void { this.active = ''; this.pid = this.tid = -1; this.sx = this.sy = 0; this.paint(false); }
  private paint(on: boolean): void { on &&= !this.held; this.base.style.opacity = on ? '1' : '0'; if (on) { this.base.style.transform = `translate(${this.ox}px,${this.oy}px)`; this.knob.style.transform = `translate(${this.sx * MAX_R}px,${this.sy * MAX_R}px)`; } }
  clear(): void { this.held = false; this.gUntil = 0; this.blinkQ = this.out.blink = false; this.down.clear(); this.seen.clear(); this.end(); }
  /** 診斷用：搖桿狀態 */
  get stick(): string { return `${this.active || '無'} ${this.sx.toFixed(2)},${this.sy.toFixed(2)}`; }
  read(cam: Camera, px: number, py: number): SimInput {
    const o = this.out; let x = 0, y = 0;
    for (const k of this.down) { const v = KEYS[k]; if (v) { x += v[0]; y += v[1]; } }
    x = Math.sign(x); y = Math.sign(y);
    if (x === 0 && y === 0 && this.active) { const d = Math.hypot(this.sx, this.sy); if (d > DEAD) { const k = Math.min(1, (d - DEAD) / (0.75 - DEAD)) / d; x = this.sx * k; y = this.sy * k; } }
    if (x === 0 && y === 0 && this.gUntil > performance.now()) { x = this.gx; y = this.gy; }
    const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; }
    o.mx = x; o.my = y; o.aim = false; if (this.blinkQ) { this.blinkQ = false; o.blink = true; }
    if (this.aimMode === 'mouse' && this.hasMouse) { const w = cam.toWorld(this.mouseX, this.mouseY), dx = w.x - px, dy = w.y - py, d = Math.hypot(dx, dy); if (d > 6) { o.aim = true; o.ax = dx / d; o.ay = dy / d; } }
    return o;
  }
}
