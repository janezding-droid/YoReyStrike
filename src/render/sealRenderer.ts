/** 空間禁制的外觀：近黑的方塊堆，稜線燒著紅光，大方塊刻環眼符印，四周飄著餘燼。相貼的幾塊共用一張圖，看起來是一整塊大的；佔地不變。 */
import type { Obstacle } from '../sim/contracts';
import { hash2 } from '../sim/rng';
import { joined } from '../sim/voidWalls';
import { line, makeCanvas, type Ctx } from './draw';

/** 基本高度、方塊最多再疊高、邊距、解析度、最小方塊邊長 */
const LIFT = 24, RISE = 26, PAD = 10, RES = 2, CELL = 19, TAU = Math.PI * 2;
const TOPS = ['#380d16', '#2c0a12', '#421018', '#260810'], EDGE = '#ff3626', HOT = '#ffb79a';
interface Cube { x: number; y: number; w: number; h: number; n: number; up: number; k: number; base?: number }
/** glow 只含發光的線條，疊在上面明滅 */
interface Group { cv: HTMLCanvasElement; glow: HTMLCanvasElement; x: number; y: number }

/** 把一塊的佔地切成大小不一的方塊（3×3、2×2、1×1 格） */
function split(o: Obstacle, out: Cube[]): void {
  const nx = Math.max(1, Math.round(o.hw * 2 / CELL)), ny = Math.max(1, Math.round(o.hh * 2 / CELL)), cw = o.hw * 2 / nx, ch = o.hh * 2 / ny, used = new Uint8Array(nx * ny);
  const free = (i: number, j: number, n: number): boolean => { if (i + n > nx || j + n > ny) return false; for (let b = 0; b < n; b++) for (let a = 0; a < n; a++) if (used[(j + b) * nx + i + a]) return false; return true; };
  const put = (i: number, j: number, n: number, h: number): void => {
    for (let b = 0; b < n; b++) for (let a = 0; a < n; a++) used[(j + b) * nx + i + a] = 1;
    out.push({ x: o.x - o.hw + i * cw, y: o.y - o.hh + j * ch, w: cw * n, h: ch * n, n, up: n === 1 ? h % 11 : n === 2 ? 5 + h % 9 : 10 + h % 7, k: h >>> 6 });
  };
  const seed = hash2(Math.round(o.x), Math.round(o.y), 0x51a1) >>> 0;
  if (nx > 3 && ny > 3) put(seed % (nx - 2), (seed >>> 8) % (ny - 2), 3, seed >>> 4);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { if (used[j * nx + i]) continue; const h = hash2(i + seed % 997, j, 0x77b3) >>> 0; put(i, j, h % 5 < 3 && free(i, j, 2) ? 2 : 1, h >>> 3); }
}
/** 發光線：底圖畫寬暈加亮芯，明滅層只畫亮的部分 */
type Pen = (path: (g: Ctx) => void, w: number, hot?: boolean) => void;
/** 環眼符印：同心橢圓、中央亮點、兩側展開的翼紋 */
function sigil(pen: Pen, x: number, y: number, w: number, h: number): void {
  const s = Math.min(w, h * 1.7), a = s * 0.27, b = a * 0.62;
  pen((g) => { g.ellipse(x, y, a, b, 0, 0, TAU); }, 1.5); pen((g) => { g.ellipse(x, y, a * 0.5, b * 0.52, 0, 0, TAU); }, 1.3, true); pen((g) => { g.arc(x, y, s * 0.02 + 0.4, 0, TAU); }, 1.8, true);
  for (const d of [-1, 1]) for (let k = 0; k < 3; k++) pen((g) => { const y0 = y + (k - 1) * b * 0.55, r = a * (1.62 - k * 0.2); g.moveTo(x + d * a * (k === 1 ? 1.02 : 0.9), y0); g.quadraticCurveTo(x + d * a * 1.3, y0 - b * 0.1, x + d * r, y0 - b * (0.75 - k * 0.3)); }, 1.1);
}
function cube(g: Ctx, pen: Pen, q: Cube, stacked = false): void {
  const t = q.y - LIFT - q.up, f = t + q.h, b = q.base ?? q.y + q.h, cx = q.x + q.w / 2;
  const side = g.createLinearGradient(0, f, 0, b); side.addColorStop(0, '#1d050a'); side.addColorStop(1, '#070103'); g.fillStyle = side; g.fillRect(q.x, f, q.w, b - f);
  g.fillStyle = TOPS[q.k % TOPS.length]; g.fillRect(q.x, t, q.w, q.h); g.fillStyle = 'rgba(255,80,60,.13)'; g.fillRect(q.x, t, q.w, q.h * 0.3); g.fillRect(q.x, t, q.w * 0.18, q.h);
  pen((c) => { c.rect(q.x + 0.7, t + 0.7, q.w - 1.4, q.h - 1.4); }, q.n > 1 ? 1.8 : 1.3); pen((c) => { c.moveTo(q.x + 0.7, f); c.lineTo(q.x + 0.7, b); c.moveTo(q.x + q.w - 0.7, f); c.lineTo(q.x + q.w - 0.7, b); c.moveTo(q.x, b - 0.8); c.lineTo(q.x + q.w, b - 0.8); }, 1.2);
  // 前緣最亮，像從縫裡透出來
  pen((c) => { c.moveTo(q.x + q.w * 0.12, f); c.lineTo(q.x + q.w * 0.88, f); }, q.n > 1 ? 1.4 : 1, true);
  if (q.n > 1) sigil(pen, cx, t + q.h / 2, q.w, q.h);
  else if (q.k % 3 === 0) pen((c) => { c.rect(cx - q.w * 0.17, t + q.h / 2 - q.h * 0.17, q.w * 0.34, q.h * 0.34); }, 1);
  else if (q.k % 3 === 1) { const y = t + q.h * (0.35 + (q.k % 4) * 0.1); pen((c) => { c.moveTo(q.x + 3, y); c.lineTo(q.x + q.w - 3, y); }, 0.9); }
  // 側面：大方塊裂成幾塊疊著的，接縫透光
  if (q.n > 1 && b - f > 14) {
    const my = f + (b - f) * (0.42 + (q.k % 3) * 0.08), mx = q.x + q.w * (0.3 + (q.k % 5) * 0.1), nx = q.x + q.w * (0.7 - (q.k % 4) * 0.12);
    pen((c) => { c.moveTo(q.x, my); c.lineTo(q.x + q.w, my); c.moveTo(mx, f); c.lineTo(mx, my); c.moveTo(nx, my); c.lineTo(nx, b); }, 1);
    g.fillStyle = 'rgba(120,16,24,.35)'; g.fillRect(mx + 1, f + 1, q.x + q.w - mx - 2, my - f - 2); g.fillRect(q.x + 1, my + 1, nx - q.x - 2, b - my - 2);
  }
  // 頂角疊一顆小方塊
  if (q.n > 1 && q.k % 3 && !stacked) { const s = 9 + (q.k >>> 4) % 4, left = (q.k >>> 2) & 1; cube(g, pen, { x: left ? q.x + 1 : q.x + q.w - s - 1, y: t + LIFT + ((q.k >>> 3) & 1 ? 2 : q.h - s - 2), w: s, h: s, n: 1, up: 7 + q.k % 3, k: 2, base: t + ((q.k >>> 3) & 1 ? 2 : q.h - s - 2) + s }, true); }
  // 側面的細橫線
  for (let k = 1, y = f + 8; y < b - 4; y += 9, k++) { const l = 0.15 + ((q.k >>> k) % 4) * 0.1; line(g, [q.x + q.w * l, y, q.x + q.w * (0.95 - l * 0.6), y], 'rgba(255,60,40,.5)', 1); }
}
function build(l: readonly Obstacle[]): Group {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const o of l) { x0 = Math.min(x0, o.x - o.hw); y0 = Math.min(y0, o.y - o.hh); x1 = Math.max(x1, o.x + o.hw); y1 = Math.max(y1, o.y + o.hh); }
  const top = LIFT + RISE + PAD, W = Math.ceil((x1 - x0 + PAD * 2) * RES), H = Math.ceil((y1 - y0 + PAD + top) * RES), A = makeCanvas(W, H), B = makeCanvas(W, H), g = A.c, e = B.c;
  for (const c of [g, e]) { c.scale(RES, RES); c.translate(PAD - x0, top - y0); c.lineJoin = c.lineCap = 'round'; }
  const pen: Pen = (path, w, hot) => {
    g.beginPath(); path(g); g.strokeStyle = 'rgba(255,38,24,.13)'; g.lineWidth = w + 5; g.stroke(); g.strokeStyle = 'rgba(255,44,28,.26)'; g.lineWidth = w + 2.2; g.stroke(); g.strokeStyle = hot ? HOT : EDGE; g.lineWidth = w; g.stroke();
    e.beginPath(); path(e); e.strokeStyle = 'rgba(255,60,36,.4)'; e.lineWidth = w + 4; e.stroke(); e.strokeStyle = hot ? '#fff0e0' : '#ff7a58'; e.lineWidth = w; e.stroke();
  };
  // 地面上的紅暈：先描整體外框，內部接縫會被方塊蓋掉
  for (const [w, a] of [[16, 0.12], [10, 0.2], [5, 0.5]]) { g.strokeStyle = `rgba(200,16,20,${a})`; g.lineWidth = w; for (const o of l) g.strokeRect(o.x - o.hw, o.y - o.hh - LIFT, o.hw * 2, o.hh * 2 + LIFT); }
  const cubes: Cube[] = []; for (const o of l) split(o, cubes); cubes.sort((a, b) => a.y + a.h - b.y - b.h || a.x - b.x);
  // 明滅層要扣掉被前面方塊擋住的線
  for (const q of cubes) { e.clearRect(q.x, q.y - LIFT - q.up, q.w, q.h + LIFT + q.up); cube(g, pen, q); }
  return { cv: A.cv, glow: B.cv, x: x0 - PAD, y: y0 - top };
}
export class SealRenderer {
  private src: readonly Obstacle[] | null = null; private of = new Map<Obstacle, Group>();
  private sync(all: readonly Obstacle[]): void {
    this.src = all; this.of.clear(); const left = new Set(all); for (const s of all) { if (!left.delete(s)) continue; const l = [s]; for (let k = 0; k < l.length; k++) for (const q of left) if (joined(l[k], q)) { l.push(q); left.delete(q); } const g = build(l); for (const o of l) this.of.set(o, g); }
  }
  /** 只畫這一塊所屬的部分，前後遮擋才會正確 */
  draw(c: Ctx, o: Obstacle, all: readonly Obstacle[], t: number): void {
    if (all !== this.src) this.sync(all); const g = this.of.get(o); if (!g) return;
    const m = 7, x = o.x - o.hw - m, y = o.y - o.hh - LIFT - RISE - m, w = o.hw * 2 + m * 2, h = o.hh * 2 + LIFT + RISE + m * 2, sx = (x - g.x) * RES, sy = (y - g.y) * RES;
    c.drawImage(g.cv, sx, sy, w * RES, h * RES, x, y, w, h);
    c.globalAlpha = 0.34 + 0.3 * Math.sin(t * 2.2 + o.x * 0.02 + o.y * 0.02); c.drawImage(g.glow, sx, sy, w * RES, h * RES, x, y, w, h);
    // 餘燼：小方粒往上飄，偶爾夾一顆小方塊
    const n = Math.min(12, 4 + Math.round(o.hw * o.hh / 260));
    for (let k = 0; k < n; k++) {
      const r = hash2(k, Math.round(o.x + o.y * 3), 0x3e1d) >>> 0, life = 1.8 + (r % 100) / 60, u = (t / life + (r >>> 7) % 97 / 97) % 1, big = k % 5 === 4, s = big ? 6 : 1.6 + (r >>> 3) % 3 * 0.8;
      const px = o.x + (((r >>> 12) % 1000) / 500 - 1) * (o.hw + 6) + Math.sin(u * 5 + k) * 5, py = o.y + (((r >>> 20) % 100) / 50 - 1) * o.hh - LIFT - u * 46;
      c.globalAlpha = Math.min(1, u * 6, (1 - u) * 2.2); if (big) { c.fillStyle = '#1d050a'; c.fillRect(px - s / 2, py - s / 2, s, s); c.strokeStyle = EDGE; c.lineWidth = 1.2; c.strokeRect(px - s / 2, py - s / 2, s, s); } else { c.fillStyle = k % 3 ? '#ff4a30' : HOT; c.fillRect(px - s / 2, py - s / 2, s, s); }
    }
    c.globalAlpha = 1;
  }
}
