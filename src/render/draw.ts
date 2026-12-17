/** Canvas 路徑小工具：所有程序化圖形共用，維持一致的粗黑描邊風格。 */
import { PAL } from '../config/palette';
export type Ctx = CanvasRenderingContext2D;
export const TAU = Math.PI * 2;
export const INK = PAL.outline;

export function poly(c: Ctx, pts: number[], fill: string | null, stroke: string | null = INK, lw = 3): void {
  c.beginPath(); c.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]);
  c.closePath(); paint(c, fill, stroke, lw);
}
export function circ(c: Ctx, x: number, y: number, r: number, fill: string | null, stroke: string | null = INK, lw = 3): void { c.beginPath(); c.arc(x, y, r, 0, TAU); paint(c, fill, stroke, lw); }
export function oval(c: Ctx, x: number, y: number, rx: number, ry: number, fill: string | null, stroke: string | null = INK, lw = 3, rot = 0): void { c.beginPath(); c.ellipse(x, y, rx, ry, rot, 0, TAU); paint(c, fill, stroke, lw); }
export function rrect(c: Ctx, x: number, y: number, w: number, h: number, r: number, fill: string | null, stroke: string | null = INK, lw = 3): void { c.beginPath(); c.roundRect(x, y, w, h, r); paint(c, fill, stroke, lw); }
export function line(c: Ctx, pts: number[], stroke: string, lw = 3): void { c.beginPath(); c.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]); c.strokeStyle = stroke; c.lineWidth = lw; c.stroke(); }
/** 具描邊的粗線（先黑後彩） */
export function rod(c: Ctx, pts: number[], col: string, lw: number, out = 3): void { line(c, pts, INK, lw + out * 2); line(c, pts, col, lw); }
export function arcLine(c: Ctx, x: number, y: number, r: number, a0: number, a1: number, stroke: string, lw: number): void { c.beginPath(); c.arc(x, y, r, a0, a1); c.strokeStyle = stroke; c.lineWidth = lw; c.stroke(); }
function paint(c: Ctx, fill: string | null, stroke: string | null, lw: number): void {
  if (fill) { c.fillStyle = fill; c.fill(); }
  if (stroke) { c.strokeStyle = stroke; c.lineWidth = lw; c.stroke(); }
}
/** 明暗調整：k>0 變亮、k<0 變暗 */
export function shade(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16), t = k > 0 ? 255 : 0, a = Math.abs(k);
  const f = (v: number): number => Math.round(v + (t - v) * a);
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
}
export function rgba(hex: string, a: number): string { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; }
export function makeCanvas(w: number, h: number): { cv: HTMLCanvasElement; c: Ctx } {
  const cv = document.createElement('canvas'); cv.width = Math.max(1, Math.ceil(w)); cv.height = Math.max(1, Math.ceil(h));
  const c = cv.getContext('2d') as Ctx; c.lineJoin = 'round'; c.lineCap = 'round';
  return { cv, c };
}
