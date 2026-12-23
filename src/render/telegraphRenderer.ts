/** 敵方警示層：紅圈／紅線／扇形／甜甜圈 + 敵彈 + 危險區。永遠繪製於我方特效之上。 */
import { PAL } from '../config/palette';
import type { Hazard, Telegraph } from '../sim/contracts';
import type { World } from '../sim/world';
import type { Camera } from './camera';
import { poly, rgba, TAU, type Ctx } from './draw';
import { blitRot, type SpriteCache } from './spriteCache';

function path(c: Ctx, t: Telegraph, k: number): void {
  c.beginPath();
  if (t.shape === 'circle') c.arc(t.x, t.y, Math.max(0.5, t.r * k), 0, TAU);
  else if (t.shape === 'donut') { const r = t.w + (t.r - t.w) * k; c.arc(t.x, t.y, Math.max(t.w + 0.5, r), 0, TAU); c.arc(t.x, t.y, t.w, 0, TAU, true); }
  else if (t.shape === 'sector') { c.moveTo(t.x, t.y); c.arc(t.x, t.y, Math.max(0.5, t.r * k), t.ang - t.w / 2, t.ang + t.w / 2); c.closePath(); }
  else {
    const x = Math.cos(t.ang), y = Math.sin(t.ang), L = t.r * k, h = t.w / 2;
    c.moveTo(t.x - y * h, t.y + x * h); c.lineTo(t.x + x * L - y * h, t.y + y * L + x * h); c.lineTo(t.x + x * L + y * h, t.y + y * L - x * h); c.lineTo(t.x + y * h, t.y - x * h); c.closePath();
  }
}
const seen = (cam: Camera, t: Telegraph): boolean => cam.visible(t.x, t.y, t.r + 40);
export class TelegraphRenderer {
  /** 底層填色（在單位之下） */
  drawFill(c: Ctx, w: World, cam: Camera): void {
    for (const h of w.hazards.live) if (h.kind === 'pool') this.pool(c, h);
    for (const t of w.telegraphs.live) {
      if (!seen(cam, t)) continue;
      const k = Math.min(1, t.t / t.dur), hot = t.dmg > 0 || t.arrow;
      path(c, t, 1); c.fillStyle = rgba(hot ? PAL.danger : PAL.fire, hot ? 0.17 : 0.08); c.fill();
      path(c, t, k); c.fillStyle = rgba(hot ? PAL.dangerFill : PAL.fire, hot ? 0.3 : 0.1); c.fill();
    }
  }
  private pool(c: Ctx, h: Hazard): void {
    const a = Math.min(1, h.t * 4, (h.dur - h.t) * 3), p = 0.5 + 0.5 * Math.sin(h.t * 8);
    c.beginPath(); c.arc(h.x, h.y, h.r, 0, TAU); c.fillStyle = rgba(PAL.dangerDark, 0.5 * a); c.fill();
    c.beginPath(); c.arc(h.x, h.y, h.r * (0.6 + 0.3 * p), 0, TAU); c.fillStyle = rgba(PAL.dangerFill, 0.26 * a); c.fill();
  }
  /** 頂層外框：雙層描邊 + 讀條邊緣，任何特效都蓋不住 */
  drawEdge(c: Ctx, w: World, cam: Camera, sprites: SpriteCache, alpha: number): void {
    c.lineJoin = 'round';
    for (const t of w.telegraphs.live) {
      if (!seen(cam, t)) continue;
      const k = Math.min(1, t.t / t.dur), hot = t.dmg > 0 || t.arrow, flash = k > 0.78 && Math.floor(t.t * 24) % 2 === 0;
      path(c, t, 1);
      if (hot) { c.strokeStyle = 'rgba(20,0,0,0.75)'; c.lineWidth = 6; c.stroke(); }
      c.strokeStyle = flash ? PAL.dangerEdge : hot ? PAL.danger : rgba(PAL.fire, 0.7); c.lineWidth = hot ? 3 : 1.8; c.stroke();
      if (hot && k < 1) { path(c, t, k); c.strokeStyle = rgba(PAL.dangerEdge, 0.75); c.lineWidth = 2; c.stroke(); }
      if (t.arrow) this.arrows(c, t, k);
    }
    for (const h of w.hazards.live) {
      if (h.kind === 'pool') { c.beginPath(); c.arc(h.x, h.y, h.r, 0, TAU); c.strokeStyle = 'rgba(20,0,0,0.7)'; c.lineWidth = 5; c.stroke(); c.strokeStyle = PAL.dangerFill; c.lineWidth = 2.5; c.setLineDash([10, 7]); c.stroke(); c.setLineDash([]); }
      else {
        const x = Math.cos(h.ang), y = Math.sin(h.ang), ex = h.x + x * h.len, ey = h.y + y * h.len;
        c.lineCap = 'round';
        for (const [col, lw] of [['rgba(20,0,0,0.8)', h.r * 2 + 6], [PAL.danger, h.r * 2], ['#ffd9b0', h.r * 0.8]] as const) { c.beginPath(); c.moveTo(h.x, h.y); c.lineTo(ex, ey); c.strokeStyle = col; c.lineWidth = lw; c.stroke(); }
      }
    }
    for (const s of w.shots.live) {
      const x = s.px + (s.x - s.px) * alpha, y = s.py + (s.y - s.py) * alpha;
      if (!cam.visible(x, y, 30)) continue;
      blitRot(c, sprites.enemyShot(s.vis, s.r), x, y, 1, s.orbitR > 0 ? s.orbitA : Math.atan2(s.vy, s.vx));
      // 首領重彈加上警示外框，和雜兵箭矢區分
      if (s.heavy) { c.strokeStyle = PAL.dangerEdge; c.lineWidth = 2; c.beginPath(); c.arc(x, y, s.r + 3, 0, Math.PI * 2); c.stroke(); }
    }
  }
  private arrows(c: Ctx, t: Telegraph, k: number): void {
    const n = Math.max(1, Math.floor(t.r / 90)), s = Math.min(16, t.w * 0.32), x = Math.cos(t.ang), y = Math.sin(t.ang), dir = t.pull > 0 ? -1 : 1;
    for (let i = 0; i < n; i++) {
      const d = ((i + 0.5 + (dir > 0 ? k : 1 - k) * 0.9) / (n + 0.5)) * t.r, px = t.x + x * d, py = t.y + y * d, u = x * dir, v = y * dir;
      poly(c, [px + u * s, py + v * s, px - u * s * 0.6 - v * s, py - v * s * 0.6 + u * s, px - u * s * 0.1, py - v * s * 0.1, px - u * s * 0.6 + v * s, py - v * s * 0.6 - u * s], PAL.dangerEdge, 'rgba(30,0,0,0.8)', 1.5);
    }
  }
}
