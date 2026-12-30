/** 左上角的小地圖：範圍是畫面的五倍，自己與隊友藍點、陣亡隊友紅叉，對手、首領與地方傳奇紅點，符文石依顏色，傳奇之間以紫線相連。決鬥時改成涵蓋整座決鬥場。 */
import { RUNES, runeKindOf } from '../config/biomes';
import { PVP } from '../config/pvp';
import { LAW } from '../config/laws';
import { lawsIn } from '../sim/laws';
import { inArena } from '../sim/pvpLegends';
import type { World } from '../sim/world';
import { el } from './dom';

/** 範圍是畫面長邊的幾倍、每秒重畫幾次、邊緣留白 */
const SPAN = 5, EVERY = 0.12, PAD = 5;
const COL = { bg: 'rgba(12,10,16,.72)', view: 'rgba(233,224,205,.28)', me: '#4aa8ff', foe: '#ff4a3a', link: '#b48cff' };
export class Minimap {
  readonly root = el('canvas', 'minimap'); private t = 0; private W = 0; private H = 0; private k = 1;
  reset(): void { this.t = 0; }
  update(w: World, dt: number): void {
    if ((this.t -= dt) > 0) return; this.t = EVERY;
    const W = this.root.clientWidth, H = this.root.clientHeight; if (!W || !H) return;
    const k = Math.min(2, devicePixelRatio || 1); if (W !== this.W || H !== this.H || k !== this.k) { this.W = W; this.H = H; this.k = k; this.root.width = W * k; this.root.height = H * k; }
    const c = this.root.getContext('2d'); if (!c) return;
    const p = w.player, P = w.pvp?.on ? w.pvp : null, ox = P ? P.cx : p.x, oy = P ? P.cy : p.y, s = P ? (Math.min(W, H) / 2 - 3) / PVP.arenaR : W / (2 * SPAN * Math.max(w.view.hw, w.view.hh)), X = (x: number): number => W / 2 + (x - ox) * s, Y = (y: number): number => H / 2 + (y - oy) * s;
    c.setTransform(k, 0, 0, k, 0, 0); c.clearRect(0, 0, W, H); c.fillStyle = COL.bg; c.fillRect(0, 0, W, H);
    if (w.field.lawEnd.length && !P) { c.fillStyle = '#000'; c.fillRect(0, 0, W, H); return; } // 五大法則異常：小地圖全黑
    c.lineWidth = 1; if (P) { c.strokeStyle = COL.view; c.beginPath(); c.arc(W / 2, H / 2, PVP.arenaR * s, 0, 7); c.stroke(); } c.strokeStyle = COL.link;
    const down = (x: number, y: number): boolean => w.map.sites.some((q) => q.state === 2 && q.x === x && q.y === y);
    if (!P) for (const l of w.map.links) {
      const a = down(l.ax, l.ay), b = down(l.bx, l.by); if (a && b) continue;
      const [x0, y0, x1, y1] = b ? [X(l.bx), Y(l.by), X(l.ax), Y(l.ay)] : [X(l.ax), Y(l.ay), X(l.bx), Y(l.by)];
      if (Math.max(x0, x1) < 0 || Math.min(x0, x1) > W || Math.max(y0, y1) < 0 || Math.min(y0, y1) > H) continue;
      c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke(); if (!a && !b) continue;
      // 一端已倒下：箭頭指向還在的那一端；終點在圖外時改畫在看得見的線段中央
      let q0 = 0, q1 = 1; for (const [o, d, m] of [[x0, x1 - x0, W], [y0, y1 - y0, H]]) { if (Math.abs(d) < 1e-6) continue; const u = (PAD - o) / d, v = (m - PAD - o) / d; q0 = Math.max(q0, Math.min(u, v)); q1 = Math.min(q1, Math.max(u, v)); }
      if (q1 <= q0) continue; const q = q0 + (q1 - q0) * 0.6, ax = x0 + (x1 - x0) * q, ay = y0 + (y1 - y0) * q, g = Math.atan2(y1 - y0, x1 - x0);
      c.fillStyle = COL.link; c.beginPath(); c.moveTo(ax + Math.cos(g) * 6, ay + Math.sin(g) * 6); c.lineTo(ax + Math.cos(g + 2.5) * 5, ay + Math.sin(g + 2.5) * 5); c.lineTo(ax + Math.cos(g - 2.5) * 5, ay + Math.sin(g - 2.5) * 5); c.fill();
    }
    const dot = (x: number, y: number, r: number, col: string, clamp = false, cross = false): void => {
      let a = X(x), b = Y(y); const out = a < PAD || b < PAD || a > W - PAD || b > H - PAD; if (out) { if (!clamp) return; a = Math.max(PAD, Math.min(W - PAD, a)); b = Math.max(PAD, Math.min(H - PAD, b)); }
      c.beginPath(); if (cross) { c.moveTo(a - r, b - r); c.lineTo(a + r, b + r); c.moveTo(a + r, b - r); c.lineTo(a - r, b + r); c.strokeStyle = col; c.lineWidth = 1.8; c.stroke(); } else { c.arc(a, b, r, 0, 7); c.fillStyle = col; c.fill(); }
    };
    c.strokeStyle = COL.view; c.lineWidth = 1; c.strokeRect(X(p.x) - w.view.hw * s, Y(p.y) - w.view.hh * s, w.view.hw * 2 * s, w.view.hh * 2 * s);
    if (!P) {
      const rx = W / 2 / s, ry = H / 2 / s; for (const q of w.map.runesIn(p.x - rx, p.y - ry, p.x + rx, p.y + ry)) dot(q.x, q.y, 2.1, RUNES[runeKindOf(q.v)].color);
      if (w.coop && !w.pvp) for (const q of lawsIn(w.map, p.x - rx, p.y - ry, p.x + rx, p.y + ry)) if (!w.field.laws.includes(q.k)) { c.beginPath(); c.arc(X(q.x), Y(q.y), 3.4, 0, 7); c.strokeStyle = LAW.color; c.lineWidth = 1.6; c.stroke(); }
      for (const q of w.map.sites) if (q.state === 0 || q.state === 3) dot(q.x, q.y, 2.8, COL.foe);
    }
    for (const e of w.enemies.live) if (e.alive && e.role === 'boss' && !e.phantom && !e.tide && (e.rival >= 0 || !P || inArena(w, e))) dot(e.x, e.y, 2.8, COL.foe, true);
    for (const m of w.mates) dot(m.x, m.y, 2.8, m.down ? COL.foe : COL.me, true, m.down);
    dot(p.x, p.y, 2.8, COL.me);
  }
}
