/** 地方傳奇的繪製：封印陣、壓力板、本體、黑暗、黑潮、沙粒與方向提示。 */
import { LEGEND, LEGEND_BASE, LEGENDS } from '../config/legends';
import type { Enemy } from '../sim/contracts';
import { platePos, plate, platesDone } from '../sim/legends';
import type { SealSite } from '../sim/mapGen';
import type { World } from '../sim/world';
import { at, badge } from './bossCompass';
import type { Camera } from './camera';
import { arcLine, circ, INK, line, oval, rgba, shade, TAU, type Ctx } from './draw';
import { legendFigure } from './legendFigures';
import { blit, blitRot, type Sprite, type SpriteCache } from './spriteCache';

const SERIF = '"Noto Serif TC", "Songti TC", "PMingLiU", serif';
export function legendSprite(sp: SpriteCache, i: number, mirror = false, stone = false): Sprite {
  const D = LEGENDS[i];
  return sp.get(`legend:${i}:${mirror ? 'm' : ''}${stone ? 's' : ''}`, 190, 200, 0.5, 0.88, (c) => {
    oval(c, 0, 2, 44, 12, 'rgba(0,0,0,0.45)', null); if (mirror) c.scale(-1, 1); legendFigure(c, D.id, D.color);
    if (stone) { c.globalCompositeOperation = 'source-atop'; c.fillStyle = 'rgba(132,134,164,0.6)'; c.fillRect(-100, -180, 200, 210); }
  }, 2);
}
function label(c: Ctx, txt: string, x: number, y: number, px: number, col: string): void {
  c.font = `900 ${px}px ${SERIF}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round'; c.strokeStyle = '#0a080c'; c.lineWidth = px * 0.26; c.strokeText(txt, x, y); c.fillStyle = col; c.fillText(txt, x, y);
}
const plateSprite = (sp: SpriteCache, col: string, on: boolean): Sprite => sp.get(`plate:${col}:${on ? 1 : 0}`, 84, 72, 0.5, 0.5, (c) => {
  const y = on ? 4 : -3; oval(c, 0, 7, 33, 21, 'rgba(0,0,0,0.5)', null); if (!on) oval(c, 0, 4, 30, 19, '#2e2c36');
  oval(c, 0, y, 30, 19, on ? shade(col, -0.35) : '#6c6878'); oval(c, 0, y, 21, 12, on ? col : '#4c4958', on ? '#ffffff' : INK, 2);
  line(c, on ? [-7, y, -1, y + 5, 9, y - 6] : [-7, y, 7, y], on ? '#ffffff' : '#a8a4b8', 3); if (!on) line(c, [0, y - 5, 0, y + 5], '#a8a4b8', 3);
});
/** 封印陣之間的地面刻線：沿線走就能找到下一座。先裁到畫面內再畫，長線也不耗效能 */
function drawLinks(c: Ctx, w: World, cam: Camera, t: number): void {
  const x0 = cam.x - cam.hw - 40, x1 = cam.x + cam.hw + 40, y0 = cam.y - cam.hh - 40, y1 = cam.y + cam.hh + 40; c.lineCap = 'butt';
  for (const l of w.map.links) {
    const dx = l.bx - l.ax, dy = l.by - l.ay, len = Math.hypot(dx, dy), gap = LEGEND.plateR + 34; let lo = gap / len, hi = 1 - lo;
    for (const [p, d, a, b] of [[l.ax, dx, x0, x1], [l.ay, dy, y0, y1]] as const) {
      if (Math.abs(d) < 1e-6) { if (p < a || p > b) hi = -1; continue; }
      const u = (a - p) / d, v = (b - p) / d; lo = Math.max(lo, Math.min(u, v)); hi = Math.min(hi, Math.max(u, v));
    }
    if (hi <= lo) continue;
    const ax = l.ax + dx * lo, ay = l.ay + dy * lo, bx = l.ax + dx * hi, by = l.ay + dy * hi, s = lo * len, nx = (-dy / len) * 9, ny = (dx / len) * 9;
    c.globalAlpha = 0.5; line(c, [ax, ay, bx, by], '#0b0912', 26); c.globalAlpha = 0.42;
    line(c, [ax + nx, ay + ny, bx + nx, by + ny], '#8a7cc0', 2.5); line(c, [ax - nx, ay - ny, bx - nx, by - ny], '#8a7cc0', 2.5);
    c.globalAlpha = 0.6; c.setLineDash([26, 38]); c.lineDashOffset = s; line(c, [ax, ay, bx, by], '#b8a8ff', 4);
    c.globalAlpha = 0.5 + 0.2 * Math.sin(t * 2); c.setLineDash([10, 246]); c.lineDashOffset = s + 8; line(c, [ax, ay, bx, by], '#efe8ff', 8);
    c.setLineDash([]); c.lineDashOffset = 0; c.globalAlpha = 1;
  }
}
/** 封印陣（單位腳下） */
export function drawSites(c: Ctx, w: World, cam: Camera, sp: SpriteCache, t: number): void {
  drawLinks(c, w, cam, t);
  for (const s of w.map.sites) {
    if (!cam.visible(s.x, s.y, LEGEND.plateR + 120)) continue;
    const D = LEGENDS[s.i], n = platesDone(s), R = LEGEND.plateR;
    if (s.state === 1 || s.state === 2) { c.globalAlpha = s.state === 1 ? 0.22 : 0.4; blitRot(c, sp.runeRing(s.state === 1 ? D.color : '#8fe8ff'), s.x, s.y, (R * 2) / 128, t * 0.05); c.globalAlpha = 1; continue; }
    c.globalAlpha = 0.5; blit(c, sp.disc('seal' + s.i, D.color, 0.42, 0), s.x, s.y, (R * 2.7) / 128);
    c.globalAlpha = 0.85; blitRot(c, sp.runeRing(D.color), s.x, s.y, (R * 2.35) / 128, t * 0.08); blitRot(c, sp.runeRing(D.color), s.x, s.y, (R * 1.15) / 128, -t * (0.12 + n * 0.12)); c.globalAlpha = 1;
    for (let k = 0; k < LEGEND.plates; k++) {
      platePos(s, k); const on = (s.mask & (1 << k)) !== 0, x = plate.x, y = plate.y;
      // 踩過的板子把光灌進中央
      c.globalAlpha = on ? 0.75 : 0.22; line(c, [x, y, s.x + (x - s.x) * 0.3, s.y + (y - s.y) * 0.3], on ? D.color : '#8a8698', on ? 4 : 2); c.globalAlpha = 1;
      if (!on) { c.globalAlpha = 0.45 + 0.35 * Math.sin(t * 4 + k); arcLine(c, x, y, 38, 0, TAU, D.color, 2.5); c.globalAlpha = 1; }
      blit(c, plateSprite(sp, D.color, on), x, y);
    }
  }
}
/** 被封印的石像、鎖鏈與名字（單位之上） */
export function drawSealed(c: Ctx, w: World, cam: Camera, sp: SpriteCache, t: number): void {
  for (const s of w.map.sites) {
    if (s.state !== 0 && s.state !== 3) continue;
    if (!cam.visible(s.x, s.y, 220)) continue;
    const D = LEGENDS[s.i], n = platesDone(s), wake = s.state === 3, j = wake ? Math.sin(t * 60) * 3 : 0, g = c.createLinearGradient(0, s.y - cam.hh * 1.2, 0, s.y);
    g.addColorStop(0, rgba(D.color, 0)); g.addColorStop(1, rgba(D.color, wake ? 0.6 : 0.26)); c.fillStyle = g; c.fillRect(s.x - 26, s.y - cam.hh * 1.2, 52, cam.hh * 1.2);
    blit(c, legendSprite(sp, s.i, false, !wake), s.x + j, s.y + 22, 1.15);
    // 鎖鏈隨踩過的板子一條條斷開
    for (let k = 0; k < 4; k++) if (n < (k + 1) * 2) { const a = -0.55 + k * 0.36, y = s.y - 18 - k * 24, u = Math.cos(a) * 46, v = Math.sin(a) * 14; for (let i = 0; i <= 8; i++) { const q = i / 8 - 0.5; circ(c, s.x + u * 2 * q, y + v * 2 * q + Math.cos(q * 3) * 8, 5, i & 1 ? '#9a96a8' : '#6a6678', INK, 2.5); } }
    label(c, '地方傳奇', s.x, s.y + 40, 15, '#d8d0e4'); label(c, D.name, s.x, s.y + 62, 28, D.color);
    if (!wake) D.hint.split(/(?<=[；：，。])/).reduce<string[]>((o, x) => { const k = o.length - 1; if (k >= 0 && o[k].length + x.length <= 17) o[k] += x; else o.push(x); return o; }, []).forEach((x, k) => label(c, x.replace(/[，；]$/, ''), s.x, s.y + 118 + k * 18, 14, '#d8d0e4')); label(c, wake ? '封印崩解' : `踩下壓力板解封　${n}／${LEGEND.plates}`, s.x, s.y + 92, 17, wake ? '#ff8a72' : '#f0e8d8');
  }
}
/** 傳奇本體（含虛影，外觀完全相同） */
export function drawLegend(c: Ctx, sp: SpriteCache, e: Enemy, x: number, y: number, t: number): void {
  const i = e.boss - LEGEND_BASE, D = LEGENDS[i], mirror = Math.cos(e.face) < 0 && !D.still, s = legendSprite(sp, i, mirror), feet = y + e.r * 0.75, k = (e.r / 32) * (D.still ? 0.95 : 0.88), rage = e.phantom || e.bossRt?.phase === 2, blue = (e.bossRt?.lg?.blueT ?? 0) > 0;
  c.globalAlpha = 0.7; blitRot(c, sp.runeRing(blue ? '#4aa8ff' : D.color), x, feet - 4, (e.r * (rage ? 4 : 3.4)) / 128, t * (rage ? 1.4 : 0.5));
  c.globalAlpha = rage ? 0.5 : 0.32; blit(c, sp.disc('aura' + D.color, D.color, 0.75, 0), x, y - e.r * 0.6, (e.r * (rage ? 5.4 : 4.2)) / 128); c.globalAlpha = 1;
  const bob = D.still ? 0 : Math.sin(t * 2.6) * 3;
  blit(c, e.flash > 0 ? sp.white(`legend:${i}:${mirror ? 'm' : ''}`, s) : s, x, feet + bob, k);
}
/** 黑潮型態：腳下黑水、身後黑霧（畫在本體之前） */
export function drawTideBack(c: Ctx, sp: SpriteCache, e: Enemy, x: number, y: number, t: number): void {
  const R = e.r; c.globalAlpha = 0.85; oval(c, x, y + R * 0.7, R * 2.1 + Math.sin(t * 3) * 4, R * 0.95, '#04080e', null);
  c.globalAlpha = 0.75; blit(c, sp.disc('tide', '#02050a', 0.95, 0), x, y - R * 0.5, (R * 5.4) / 128);
  c.globalAlpha = 0.7; for (let i = 0; i < 2; i++) { const q = (t * 0.7 + i * 0.5) % 1; c.globalAlpha = 0.6 * (1 - q); arcLine(c, x, y + R * 0.7, R * (1.2 + q * 1.6), 0, TAU, '#2a8aa8', 2.5); } c.globalAlpha = 1;
}
/** 黑霧觸手（畫在本體之後） */
export function drawTideFront(c: Ctx, e: Enemy, x: number, y: number, t: number): void {
  for (let i = 0; i < 7; i++) { const q = (t * 0.55 + i * 0.37) % 1, a = i * 2.4 + t * 0.6, px = x + Math.cos(a) * e.r * 1.25, py = y + e.r * 0.7 - q * e.r * 3.2; c.globalAlpha = 0.8 * (1 - q); circ(c, px + Math.sin(t * 3 + i) * 5, py, e.r * 0.34 * (1 - q * 0.6), '#03060c', null); }
  c.globalAlpha = 1; circ(c, x - 5, y - e.r * 1.35, 2.6, '#5ae0ff', null); circ(c, x + 6, y - e.r * 1.35, 2.6, '#5ae0ff', null);
}
/** 黑夜射手的黑暗（單位之上、預警之下） */
export function drawDark(c: Ctx, w: World, cam: Camera, t: number): void {
  const k = w.field.dark; if (!k || !cam.visible(k.x, k.y, k.r)) return;
  const r = k.r * (1 + Math.sin(t * 2) * 0.02), g = c.createRadialGradient(k.x, k.y, r * 0.2, k.x, k.y, r); g.addColorStop(0, 'rgba(4,2,12,0.9)'); g.addColorStop(0.8, 'rgba(6,4,18,0.82)'); g.addColorStop(1, 'rgba(6,4,18,0.35)');
  c.fillStyle = g; c.beginPath(); c.arc(k.x, k.y, r, 0, TAU); c.fill(); c.globalAlpha = 0.7; arcLine(c, k.x, k.y, r, t * 0.3, t * 0.3 + TAU * 0.92, '#8a7aff', 3); c.globalAlpha = 1;
  // 黑暗中仍看得到一雙眼睛，手動走位可以追
  for (const e of w.enemies.live) if (e.bossRt?.lg) { circ(c, e.x - 5, e.y - e.r * 1.6, 3, '#b8a8ff', null); circ(c, e.x + 6, e.y - e.r * 1.6, 3, '#b8a8ff', null); }
}
/** 靠近封印地時，畫面邊緣提示方向 */
export function drawSealHint(c: Ctx, w: World, cam: Camera, sp: SpriteCache, topInset: number): void {
  let best: SealSite | null = null, bd = LEGEND.hintR ** 2;
  for (const s of w.map.sites) { if (s.state !== 0) continue; const d = (s.x - w.player.x) ** 2 + (s.y - w.player.y) ** 2; if (d < bd) { bd = d; best = s; } }
  if (!best || cam.visible(best.x, best.y, 0)) return;
  const D = LEGENDS[best.i]; c.globalAlpha = 0.85; badge(c, cam, best.x, best.y, topInset, D.color, 'rgba(12,10,20,0.82)'); blit(c, legendSprite(sp, best.i, false, true), at.x, at.y + 13, 0.19); c.globalAlpha = 1;
}
