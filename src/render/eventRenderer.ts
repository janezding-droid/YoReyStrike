/** 場地事件的繪製：隨身法陣、雙生首領的殘魂倒數。 */
import { PVP } from '../config/pvp';
import { CIRCLE, RUNES } from '../config/biomes';
import { BOSSES } from '../config/bosses';
import { PAL } from '../config/palette';
import type { World } from '../sim/world';
import type { Camera } from './camera';
import { arcLine, TAU, type Ctx } from './draw';
import { blit, blitRot, type SpriteCache } from './spriteCache';

/** 對戰模式的決鬥場邊界 */
export function drawArena(c: Ctx, w: World, t: number): void {
  const P = w.pvp; if (!P?.on) return; const hot = P.left < PVP.rampAt, col = hot ? '#ff6a4a' : '#c8bcff', R = PVP.arenaR + 13;
  c.globalAlpha = 0.5; c.beginPath(); c.arc(P.cx, P.cy, R + 800, 0, TAU); c.arc(P.cx, P.cy, R, 0, TAU, true); c.fillStyle = '#07060a'; c.fill();
  c.globalAlpha = 0.9; arcLine(c, P.cx, P.cy, R, 0, TAU, '#0c0a0c', 10); arcLine(c, P.cx, P.cy, R, 0, TAU, col, 4); c.globalAlpha = 0.6;
  for (let i = 0; i < 12; i++) arcLine(c, P.cx, P.cy, R + 12, t * 0.25 + (i / 12) * TAU, t * 0.25 + (i / 12) * TAU + 0.22, col, 5); c.globalAlpha = 1;
}
/** 紫色符文的隨身法陣：畫在單位腳下，跟著玩家 */
export function drawCircles(c: Ctx, w: World, cam: Camera, sp: SpriteCache, t: number, alpha: number): void {
  const p = w.player, x = p.px + (p.x - p.px) * alpha, y = p.py + (p.y - p.py) * alpha, col = RUNES.circle.color;
  for (const q of w.circles) {
    if (!cam.visible(x, y, q.r)) continue;
    const a = Math.min(1, q.t * 4, (CIRCLE.dur - q.t) * 2), beat = 1 - (q.tickT / CIRCLE.tick);
    c.globalAlpha = 0.34 * a; blit(c, sp.disc('rcircle', col, 0.8, 0.45), x, y, (q.r * 2) / 128);
    c.globalAlpha = 0.45 * a; blitRot(c, sp.runeRing(col), x, y, (q.r * 2) / 128, t * 0.35); blitRot(c, sp.runeRing(col), x, y, (q.r * 1.15) / 128, -t * 0.6);
    c.globalAlpha = 0.5 * a * (1 - beat); arcLine(c, x, y, q.r * beat, 0, TAU, '#f0e0ff', 4);
    c.globalAlpha = 0.9 * a; arcLine(c, x, y, q.r, -TAU / 4, -TAU / 4 + TAU * (1 - q.t / CIRCLE.dur), col, 4); c.globalAlpha = 1;
  }
}
/** 殘魂：半透明首領與復活倒數環 */
export function drawSouls(c: Ctx, w: World, cam: Camera, sp: SpriteCache, t: number): void {
  for (const p of w.twins) {
    const s = p.soul;
    if (!s || !cam.visible(s.x, s.y, 120)) continue;
    const bi = s.order % BOSSES.length, k = s.left / s.total, hot = s.left < 2.5, col = hot ? PAL.danger : '#7ad0ff';
    c.globalAlpha = 0.5 + 0.15 * Math.sin(t * (hot ? 12 : 4)); blit(c, sp.disc('tsoul', '#5ab0ff', 0.7, 0), s.x, s.y - 20, 1.5);
    c.globalAlpha = 0.45; blit(c, sp.boss(bi, 1, false), s.x, s.y + s.r * 0.75 + Math.sin(t * 2) * 5, 1.75);
    c.globalAlpha = 0.6; arcLine(c, s.x, s.y, s.r * 1.7, 0, TAU, '#0c0a0c', 9); c.globalAlpha = 1; arcLine(c, s.x, s.y, s.r * 1.7, -TAU / 4, -TAU / 4 + TAU * k, col, 6);
    c.font = '900 26px "Noto Serif TC", "Songti TC", "PMingLiU", serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round';
    const txt = String(Math.ceil(s.left)); c.strokeStyle = '#0c0a0c'; c.lineWidth = 6; c.strokeText(txt, s.x, s.y - s.r * 1.7 - 20); c.fillStyle = col; c.fillText(txt, s.x, s.y - s.r * 1.7 - 20);
  }
}
