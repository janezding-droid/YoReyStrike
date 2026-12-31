/** 枯藤老樹的樹根領域：盤根錯節的地面，範圍邊界清楚可辨。 */
import { LEGEND_FX } from '../config/legends';
import { arcLine, circ, line, TAU, type Ctx } from './draw';
import { blit, type SpriteCache } from './spriteCache';

const R = LEGEND_FX.root.r;
/** 一條由中心向外蜿蜒、越來越細的樹根，途中分岔 */
function root(c: Ctx, a: number, len: number, w: number, k: number): void {
  let x = Math.cos(a) * 26, y = Math.sin(a) * 26, b = a; const n = 11, s = len / n;
  for (let i = 0; i < n; i++) {
    b = a + Math.sin(i * 1.15 + k * 2.1) * 0.55; const nx = x + Math.cos(b) * s, ny = y + Math.sin(b) * s, q = w * (1 - (i / n) * 0.8);
    line(c, [x, y, nx, ny], '#140d08', q + 5); line(c, [x, y, nx, ny], i & 1 ? '#6a4a2a' : '#7a5733', q); line(c, [x, y - q * 0.25, nx, ny - q * 0.25], 'rgba(222,178,112,0.35)', Math.max(1, q * 0.22));
    if (i === 4 || i === 7) { const f = b + (k & 1 ? 0.8 : -0.8); line(c, [nx, ny, nx + Math.cos(f) * s * 1.5, ny + Math.sin(f) * s * 1.5], '#140d08', q * 0.6 + 4); line(c, [nx, ny, nx + Math.cos(f) * s * 1.5, ny + Math.sin(f) * s * 1.5], '#6a4a2a', q * 0.6); }
    x = nx; y = ny;
  }
}
export function ROOTS(c: Ctx, sp: SpriteCache, x: number, y: number, t: number, k = 1): void {
  const s = sp.get('roots', R * 2 + 24, R * 2 + 24, 0.5, 0.5, (g) => {
    circ(g, 0, 0, R, 'rgba(38,22,10,0.5)', null); g.lineCap = 'round'; for (let k = 0; k < 11; k++) root(g, (k / 11) * TAU + 0.2, R * (k & 1 ? 0.92 : 0.78), k & 1 ? 13 : 17, k);
    g.setLineDash([16, 9]); arcLine(g, 0, 0, R - 2, 0, TAU, '#c08a4a', 4); g.setLineDash([]);
  }, 1);
  c.globalAlpha = 0.85; blit(c, s, x, y, k); c.globalAlpha = 0.25 + 0.2 * Math.sin(t * 5); arcLine(c, x, y, R * k - 2, 0, TAU, '#ffb45a', 5); c.globalAlpha = 1;
}
