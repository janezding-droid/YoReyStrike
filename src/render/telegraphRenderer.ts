/** 敵方警示層：紅圈／紅線／扇形／甜甜圈 + 敵彈 + 危險區。永遠繪製於我方特效之上。 */
import { bossColorAt } from '../config/bossSigs';
import { SIDE_COLORS } from '../config/pvp';
import { PAL } from '../config/palette';
import type { Hazard, Telegraph } from '../sim/contracts';
import type { World } from '../sim/world';
import type { Camera } from './camera';
import { poly, rgba, TAU, type Ctx } from './draw';
import { blit, blitRot, type SpriteCache } from './spriteCache';

/** 毒霧：綠色火焰狀 */
function gas(c: Ctx, h: Hazard, sp: SpriteCache): void {
  const a = Math.min(1, h.t * 4, h.dur - h.t); c.globalAlpha = 0.62 * a; blit(c, sp.disc('gas', '#5ac83a', 0.75, 0.25), h.x, h.y, (h.r * 2.3) / 128);
  for (let i = 0; i < 3; i++) { const q = (h.t * 0.8 + i / 3 + h.x * 0.013) % 1, x = h.x + Math.sin(i * 2.1 + h.y) * h.r * 0.55; c.globalAlpha = 0.75 * a * (1 - q); poly(c, [x - 7, h.y + 8 - q * 26, x, h.y - 14 - q * 34, x + 7, h.y + 8 - q * 26, x, h.y + 14 - q * 22], i & 1 ? '#c8ff7a' : '#7ae04a', null); }
  c.globalAlpha = 1;
}
let lock: World['field']['lock'] = null;
function path(c: Ctx, t: Telegraph, k: number): void {
  c.beginPath();
  // 反轉範圍：整個結界挖掉扇形（外框逆向繞行，填色時自然鏤空）
  if (t.inv && lock) { const L = lock; c.moveTo(L.x - L.hw, L.y - L.hh); c.lineTo(L.x - L.hw, L.y + L.hh); c.lineTo(L.x + L.hw, L.y + L.hh); c.lineTo(L.x + L.hw, L.y - L.hh); c.closePath(); k = 1; }
  if (t.shape === 'circle') c.arc(t.x, t.y, Math.max(0.5, t.r * k), 0, TAU);
  else if (t.shape === 'donut') { const r = t.w + (t.r - t.w) * k; c.arc(t.x, t.y, Math.max(t.w + 0.5, r), 0, TAU); c.arc(t.x, t.y, t.w, 0, TAU, true); }
  else if (t.shape === 'sector') { c.moveTo(t.x, t.y); c.arc(t.x, t.y, Math.max(0.5, t.r * k), t.ang - t.w / 2, t.ang + t.w / 2); c.closePath(); }
  else {
    const x = Math.cos(t.ang), y = Math.sin(t.ang), L = t.r * k, h = t.w / 2;
    c.moveTo(t.x - y * h, t.y + x * h); c.lineTo(t.x + x * L - y * h, t.y + y * L + x * h); c.lineTo(t.x + x * L + y * h, t.y + y * L - x * h); c.lineTo(t.x + y * h, t.y - x * h); c.closePath();
  }
}
/** 藍技能專用色：與紅色預警明確區隔 */
const BLUE = '#3a9cff', BLUE_HI = '#c8ecff', BLUE_INK = 'rgba(0,8,30,0.8)';
const seen = (cam: Camera, t: Telegraph): boolean => cam.visible(t.x, t.y, t.r + 40);
/** 首領代表色：只用在紋樣與外圈，危險範圍本身一律維持紅色 */
export function themeOf(w: World, owner: number, uid: number): string | null { const e = owner >= 0 ? w.enemies.items[owner] : null; return e && e.uid === uid && e.role === 'boss' ? bossColorAt(e.boss) : null; }
export class TelegraphRenderer {
  /** 底層填色（在單位之下） */
  drawFill(c: Ctx, w: World, cam: Camera, sprites: SpriteCache): void {
    lock = w.field.lock;
    for (const h of w.hazards.live) if (h.kind === 'pool') this.pool(c, h); else if (h.kind === 'gas' && cam.visible(h.x, h.y, h.r + 30)) gas(c, h, sprites);
    for (const t of w.telegraphs.live) {
      if (!seen(cam, t)) continue;
      const k = Math.min(1, t.t / t.dur), hot = t.dmg > 0 || t.arrow;
      if (t.side >= 0) { const col = SIDE_COLORS[t.side]; path(c, t, 1); c.fillStyle = rgba(col, 0.13); c.fill(); path(c, t, k); c.fillStyle = rgba(col, 0.2); c.fill(); continue; }
      path(c, t, 1); c.fillStyle = rgba(t.blue ? BLUE : hot ? PAL.danger : PAL.fire, t.blue ? 0.2 : hot ? 0.17 : 0.08); c.fill();
      path(c, t, k); c.fillStyle = rgba(t.blue ? BLUE : hot ? PAL.dangerFill : PAL.fire, hot ? 0.3 : 0.1); c.fill();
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
      if (t.side >= 0) { this.rival(c, w, t, k, flash, sprites); continue; }
      path(c, t, 1);
      if (hot) { c.strokeStyle = t.blue ? BLUE_INK : 'rgba(20,0,0,0.75)'; c.lineWidth = 6; c.stroke(); }
      c.strokeStyle = t.blue ? (flash ? BLUE_HI : BLUE) : flash ? PAL.dangerEdge : hot ? PAL.danger : rgba(PAL.fire, 0.7); c.lineWidth = hot ? 3 : 1.8; c.stroke();
      if (hot && k < 1) { path(c, t, k); c.strokeStyle = rgba(t.blue ? BLUE_HI : PAL.dangerEdge, 0.75); c.lineWidth = 2; c.stroke(); }
      const th = t.blue ? BLUE_HI : themeOf(w, t.owner, t.ownerUid); if (th && !t.inv) this.motif(c, t, k, th, sprites);
      if (t.arrow) this.arrows(c, t, k);
    }
    for (const h of w.hazards.live) {
      if (h.kind === 'gas') continue;
      if (h.kind === 'pool') { c.beginPath(); c.arc(h.x, h.y, h.r, 0, TAU); c.strokeStyle = 'rgba(20,0,0,0.7)'; c.lineWidth = 5; c.stroke(); c.strokeStyle = PAL.dangerFill; c.lineWidth = 2.5; c.setLineDash([10, 7]); c.stroke(); c.setLineDash([]); }
      else if (h.kind === 'bar' || h.kind === 'wave') this.blueBody(c, h);
      else {
        const x = Math.cos(h.ang), y = Math.sin(h.ang), L = Math.min(h.len, h.cut), ex = h.x + x * L, ey = h.y + y * L;
        c.lineCap = 'round'; const arm = h.t < h.arm; if (arm) c.globalAlpha = 0.3 + 0.3 * (h.t / h.arm); else if (h.blue) c.globalAlpha = 0.72;
        for (const [col, lw] of h.blue ? ([[BLUE_INK, h.r * 2 + 6], [BLUE, h.r * 2], [BLUE_HI, h.r * 0.5]] as const) : ([['rgba(20,0,0,0.8)', h.r * 2 + 6], [PAL.danger, h.r * 2], ['#ffd9b0', h.r * 0.8]] as const)) { c.beginPath(); c.moveTo(h.x, h.y); c.lineTo(ex, ey); c.strokeStyle = col; c.lineWidth = lw; c.stroke(); }
        c.globalAlpha = 1;
      }
    }
    for (const s of w.shots.live) {
      const x = s.px + (s.x - s.px) * alpha, y = s.py + (s.y - s.py) * alpha;
      if (!cam.visible(x, y, 30)) continue;
      // 對手的攻擊：以他的武器外觀與座位顏色呈現
      if (s.side >= 0) { const col = SIDE_COLORS[s.side]; c.globalAlpha = 0.45; blit(c, sprites.disc('rv' + s.side, col, 0.9, 0), x, y, (s.r * 6) / 128); c.globalAlpha = 1; blitRot(c, sprites.glyph(s.gid, col), x, y, 0.62, Math.atan2(s.vy, s.vx)); continue; }
      blitRot(c, sprites.enemyShot(s.vis, s.r), x, y, 1, s.orbitR > 0 ? s.orbitA : Math.atan2(s.vy, s.vx));
      // 首領重彈加上警示外框，和雜兵箭矢區分
      if (s.heavy) { const th = themeOf(w, s.owner, s.ownerUid) ?? PAL.dangerEdge; if (s.orbitR <= 0) { const v = Math.hypot(s.vx, s.vy) || 1, L = s.r * 2.6; c.globalAlpha = 0.5; c.strokeStyle = th; c.lineWidth = s.r; c.lineCap = 'round'; c.beginPath(); c.moveTo(x - (s.vx / v) * s.r, y - (s.vy / v) * s.r); c.lineTo(x - (s.vx / v) * L, y - (s.vy / v) * L); c.stroke(); c.globalAlpha = 1; blitRot(c, sprites.enemyShot(s.vis, s.r), x, y, 1, Math.atan2(s.vy, s.vx)); } c.strokeStyle = th; c.lineWidth = 2; c.beginPath(); c.arc(x, y, s.r + 3, 0, Math.PI * 2); c.stroke(); }
    }
  }
  /** 對手的範圍攻擊：座位顏色的外框、武器圖案與名字，不使用首領的紅圈 */
  private rival(c: Ctx, w: World, t: Telegraph, k: number, flash: boolean, sp: SpriteCache): void {
    const col = SIDE_COLORS[t.side]; path(c, t, 1); c.strokeStyle = 'rgba(8,8,14,0.75)'; c.lineWidth = 6; c.stroke(); c.strokeStyle = flash ? '#ffffff' : col; c.lineWidth = 3; c.stroke();
    const line = t.shape === 'line', x = line ? t.x + Math.cos(t.ang) * t.r * k : t.x, y = line ? t.y + Math.sin(t.ang) * t.r * k : t.y; c.globalAlpha = 0.95; blitRot(c, sp.glyph(t.gid, col), x, y - (line ? 0 : (1 - k) * 60), line ? 0.9 : 0.8 + 0.5 * k, line ? t.ang : 0);
    const nm = w.pvp?.rivals.find((r) => r.side === t.side)?.name; if (nm && !line) { c.font = '700 13px "Noto Sans TC", "PingFang TC", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.strokeStyle = '#0c0a0c'; c.lineWidth = 4; c.strokeText(nm, t.x, t.y + 34); c.fillStyle = col; c.fillText(nm, t.x, t.y + 34); } c.globalAlpha = 1;
  }
  /** 移動長條與擴散環：蓄勢時半透明，啟動後變實 */
  private blueBody(c: Ctx, h: Hazard): void {
    const on = h.t >= h.arm, a = on ? 0.62 : 0.2 + 0.25 * Math.min(1, h.t / h.arm);
    if (h.kind === 'wave') { if (!on && h.len > 0) { c.globalAlpha = a; c.beginPath(); c.arc(h.x, h.y, h.len + h.r, 0, TAU); c.strokeStyle = BLUE; c.lineWidth = 6; c.stroke(); c.globalAlpha = 1; return; } for (const [col, lw, k] of [[BLUE_INK, h.r * 2 + 6, 0.7], [BLUE, h.r * 2, 1], [BLUE_HI, 5, 1.4]] as const) { c.globalAlpha = Math.min(1, a * k); c.beginPath(); c.arc(h.x, h.y, Math.max(1, h.len), 0, TAU); c.strokeStyle = col; c.lineWidth = lw; c.stroke(); } c.globalAlpha = 1; return; }
    c.save(); c.translate(h.x, h.y); c.rotate(h.ang); c.globalAlpha = a; c.fillStyle = BLUE; c.fillRect(-h.len / 2, -h.r, h.len, h.r * 2); c.globalAlpha = on ? 1 : 0.55;
    c.strokeStyle = BLUE_INK; c.lineWidth = 6; c.strokeRect(-h.len / 2, -h.r, h.len, h.r * 2); c.strokeStyle = BLUE_HI; c.lineWidth = 3; c.strokeRect(-h.len / 2, -h.r, h.len, h.r * 2);
    // 箭頭標出行進方向
    const dir = Math.sin(Math.atan2(h.vy, h.vx) - h.ang) > 0 ? 1 : -1; c.fillStyle = BLUE_HI; for (let x = -h.len / 2 + 60; x < h.len / 2; x += 120) { c.beginPath(); c.moveTo(x - 12, -8 * dir); c.lineTo(x + 12, -8 * dir); c.lineTo(x, 10 * dir); c.closePath(); c.fill(); }
    c.restore();
  }
  /** 預警上的首領紋樣：圓形為旋轉符環，直線與扇形為流動光線 */
  private motif(c: Ctx, t: Telegraph, k: number, col: string, sprites: SpriteCache): void {
    c.globalAlpha = 0.5 + 0.4 * k;
    if (t.shape === 'circle') { if (t.r > 34) blitRot(c, sprites.runeRing(col), t.x, t.y, (t.r * 1.86) / 128, t.t * (1 + k * 3)); }
    else if (t.shape === 'donut') { c.setLineDash([18, 12]); c.lineDashOffset = -t.t * 90; c.strokeStyle = col; c.lineWidth = 2.5; c.beginPath(); c.arc(t.x, t.y, (t.r + t.w) / 2, 0, TAU); c.stroke(); c.setLineDash([]); }
    else if (t.shape === 'sector') { for (let i = 1; i <= 3; i++) { const r = t.r * ((i / 3 + k * 0.33) % 1); c.strokeStyle = col; c.lineWidth = 2; c.beginPath(); c.arc(t.x, t.y, Math.max(4, r), t.ang - t.w / 2, t.ang + t.w / 2); c.stroke(); } }
    else if (t.r < t.w * 1.4) { const x = t.x + (Math.cos(t.ang) * t.r) / 2, y = t.y + (Math.sin(t.ang) * t.r) / 2; blitRot(c, sprites.runeRing(col), x, y, (t.w * (0.5 + 0.35 * k)) / 128, t.t * 2); }
    else { const x = Math.cos(t.ang), y = Math.sin(t.ang); c.setLineDash([26, 14]); c.lineDashOffset = -t.t * 260; c.strokeStyle = col; c.lineWidth = Math.max(1.5, t.w * 0.07); for (const o of [-0.3, 0.3]) { c.beginPath(); c.moveTo(t.x - y * t.w * o, t.y + x * t.w * o); c.lineTo(t.x + x * t.r - y * t.w * o, t.y + y * t.r + x * t.w * o); c.stroke(); } c.setLineDash([]); }
    c.globalAlpha = 1;
  }
  private arrows(c: Ctx, t: Telegraph, k: number): void {
    const n = Math.max(1, Math.floor(t.r / 90)), s = Math.min(16, t.w * 0.32), x = Math.cos(t.ang), y = Math.sin(t.ang), dir = t.pull > 0 ? -1 : 1;
    for (let i = 0; i < n; i++) {
      const d = ((i + 0.5 + (dir > 0 ? k : 1 - k) * 0.9) / (n + 0.5)) * t.r, px = t.x + x * d, py = t.y + y * d, u = x * dir, v = y * dir;
      poly(c, [px + u * s, py + v * s, px - u * s * 0.6 - v * s, py - v * s * 0.6 + u * s, px - u * s * 0.1, py - v * s * 0.1, px - u * s * 0.6 + v * s, py - v * s * 0.6 - u * s], PAL.dangerEdge, 'rgba(30,0,0,0.8)', 1.5);
    }
  }
}
