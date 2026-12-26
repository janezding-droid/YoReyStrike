/** 空間禁制的外觀：紅色、有紋理的方塊堆。相貼的幾塊共用一張圖，看起來是一整塊大的；佔地不變。 */
import type { Obstacle } from '../sim/contracts';
import { hash2 } from '../sim/rng';
import { joined } from '../sim/voidWalls';
import { INK, line, makeCanvas, shade, type Ctx } from './draw';

const LIFT = 24, PAD = 8, RES = 2, CELL = 17;
interface Group { cv: HTMLCanvasElement; x: number; y: number }
const REDS = ['#a81c2c', '#c42838', '#8c1426', '#b8202c', '#d43a40'];
/** 一塊方磚：斜角受光、內框刻紋、中央亮芯 */
function brick(g: Ctx, x: number, y: number, s: number, h: number): void {
  const col = REDS[h % REDS.length]; g.fillStyle = col; g.fillRect(x, y, s, s); g.fillStyle = shade(col, 0.24); g.fillRect(x, y, s, 2); g.fillRect(x, y, 2, s); g.fillStyle = shade(col, -0.4); g.fillRect(x, y + s - 2, s, 2); g.fillRect(x + s - 2, y, 2, s);
  const k = (h >>> 5) % 4, m = s * 0.24, w = s - m * 2, d = shade(col, -0.34); g.strokeStyle = d; g.lineWidth = s > CELL ? 2.4 : 1.6;
  if (k < 2) { g.strokeRect(x + m, y + m, w, w); g.fillStyle = k ? '#ff7a5a' : d; g.fillRect(x + s / 2 - s * 0.09, y + s / 2 - s * 0.09, s * 0.18, s * 0.18); }
  else if (k === 2) { line(g, [x + m, y + m, x + s - m, y + m, x + s - m, y + s - m, x + s * 0.5, y + s - m, x + s * 0.5, y + s * 0.5], d, g.lineWidth); }
  else { line(g, [x + 3, y + s * 0.62, x + s * 0.4, y + s * 0.4, x + s * 0.62, y + s * 0.66, x + s - 3, y + s * 0.34], '#ff6a4a', g.lineWidth * 0.8); }
}
function build(l: readonly Obstacle[]): Group {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const o of l) { x0 = Math.min(x0, o.x - o.hw); y0 = Math.min(y0, o.y - o.hh); x1 = Math.max(x1, o.x + o.hw); y1 = Math.max(y1, o.y + o.hh); }
  const W = x1 - x0 + PAD * 2, H = y1 - y0 + PAD * 2 + LIFT, { cv, c: g } = makeCanvas(Math.ceil(W * RES), Math.ceil(H * RES)); g.scale(RES, RES); g.translate(PAD - x0, PAD + LIFT - y0); g.lineJoin = 'round';
  // 外框：先以粗筆描整體，再蓋上顏色，內部接縫不會出現
  g.strokeStyle = INK; g.lineWidth = 7; for (const o of l) g.strokeRect(o.x - o.hw, o.y - o.hh - LIFT, o.hw * 2, o.hh * 2 + LIFT);
  for (const o of [...l].sort((a, b) => a.y + a.hh - b.y - b.hh)) { const X = o.x - o.hw, Y = o.y + o.hh - LIFT; g.fillStyle = '#5a0c1a'; g.fillRect(X - 1.5, Y - 2, o.hw * 2 + 3, LIFT + 2); for (let x = Math.ceil((X + 2) / CELL) * CELL; x < X + o.hw * 2 - 1; x += CELL) line(g, [x, Y, x, Y + LIFT], '#34060f', 2); line(g, [X, Y + LIFT * 0.52, X + o.hw * 2, Y + LIFT * 0.52], '#34060f', 1.8); line(g, [X, Y + LIFT - 1.5, X + o.hw * 2, Y + LIFT - 1.5], '#8a1a2a', 1.6); }
  g.save(); g.beginPath(); for (const o of l) g.rect(o.x - o.hw - 1.5, o.y - o.hh - LIFT - 1.5, o.hw * 2 + 3, o.hh * 2 + 3); g.clip();
  // 合體的大塊混入兩格寬的大方磚
  const big = l.length > 1; for (let j = Math.floor((y0 - LIFT) / (CELL * 2)) - 1; j * CELL * 2 < y1; j++) for (let i = Math.floor(x0 / (CELL * 2)) - 1; i * CELL * 2 < x1; i++) { const h = hash2(i, j, 0x51a1) >>> 0, x = i * CELL * 2, y = j * CELL * 2; if (big && h % 5 < 3) brick(g, x, y, CELL * 2, h >>> 3); else for (let q = 0; q < 4; q++) brick(g, x + (q & 1) * CELL, y + (q >> 1) * CELL, CELL, hash2(i * 2 + (q & 1), j * 2 + (q >> 1), 0x77b3) >>> 0); }
  g.restore(); return { cv, x: x0 - PAD, y: y0 - PAD - LIFT };
}
export class SealRenderer {
  private src: readonly Obstacle[] | null = null; private of = new Map<Obstacle, Group>();
  private sync(all: readonly Obstacle[]): void {
    this.src = all; this.of.clear(); const left = new Set(all); for (const s of all) { if (!left.delete(s)) continue; const l = [s]; for (let k = 0; k < l.length; k++) for (const q of left) if (joined(l[k], q)) { l.push(q); left.delete(q); } const g = build(l); for (const o of l) this.of.set(o, g); }
  }
  /** 只畫這一塊所屬的部分，前後遮擋才會正確 */
  draw(c: Ctx, o: Obstacle, all: readonly Obstacle[], t: number): void {
    if (all !== this.src) this.sync(all); const g = this.of.get(o); if (!g) return;
    const x = o.x - o.hw - 5, y = o.y - o.hh - LIFT - 5, w = o.hw * 2 + 10, h = o.hh * 2 + LIFT + 10; c.drawImage(g.cv, (x - g.x) * RES, (y - g.y) * RES, w * RES, h * RES, x, y, w, h);
    c.globalAlpha = 0.1 + 0.08 * Math.sin(t * 2.2 + o.x * 0.02 + o.y * 0.02); c.fillStyle = '#ff5a4a'; c.fillRect(o.x - o.hw, o.y - o.hh - LIFT, o.hw * 2, o.hh * 2); c.globalAlpha = 1;
  }
}
