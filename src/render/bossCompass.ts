/** 畫面外首領與寶箱的方向指示：貼齊畫面邊緣的箭頭。 */
import { ROSTER } from '../config/bosses';
import { isLegend, LEGEND_BASE } from '../config/legends';
import { legendSprite } from './legendRenderer';
import { SIDE_COLORS } from '../config/pvp';
import { PAL } from '../config/palette';
import { inArena } from '../sim/pvpLegends';
import type { World } from '../sim/world';
import type { Camera } from './camera';
import { INK, poly, type Ctx } from './draw';
import { blit, type SpriteCache } from './spriteCache';

const PAD = 34;
/** 把世界座標夾到畫面邊緣，畫出底盤與箭頭；回傳底盤中心 */
export const at = { x: 0, y: 0 };
export function badge(c: Ctx, cam: Camera, tx: number, ty: number, topInset: number, col: string, bg: string): void {
  const dx = tx - cam.x, dy = ty - cam.y, hw = cam.hw - PAD, up = cam.hh - PAD - topInset, dn = cam.hh - PAD;
  const k = Math.min(hw / Math.max(1, Math.abs(dx)), (dy < 0 ? up : dn) / Math.max(1, Math.abs(dy)), 1), x = cam.x + dx * k, y = cam.y + dy * k, a = Math.atan2(dy, dx), u = Math.cos(a), v = Math.sin(a);
  c.fillStyle = bg; c.beginPath(); c.arc(x, y, 17, 0, 7); c.fill(); c.strokeStyle = col; c.lineWidth = 2.5; c.stroke();
  poly(c, [x + u * 29, y + v * 29, x + u * 18 - v * 8, y + v * 18 + u * 8, x + u * 18 + v * 8, y + v * 18 - u * 8], col, INK, 2);
  at.x = x; at.y = y;
}
export function drawBossCompass(c: Ctx, w: World, cam: Camera, sp: SpriteCache, topInset: number): void {
  for (const m of w.mates) if (!cam.visible(m.x, m.y, 0)) { badge(c, cam, m.x, m.y, topInset, SIDE_COLORS[m.side], 'rgba(10,20,14,0.85)'); c.globalAlpha = m.down ? 0.5 : 1; blit(c, sp.player(1, m.x < cam.x), at.x, at.y + 12, 0.42); c.globalAlpha = 1; }
  for (const e of w.enemies.live) {
    if (e.rival >= 0 && !cam.visible(e.x, e.y, 0)) { badge(c, cam, e.x, e.y, topInset, SIDE_COLORS[e.rival], 'rgba(10,12,20,0.85)'); blit(c, sp.player(1, e.x < cam.x), at.x, at.y + 12, 0.42); continue; }
    if (e.role !== 'boss' || e.rival >= 0 || e.tide || (w.pvp?.on && !inArena(w, e)) || (e.bossRt?.lg?.site ?? -1) >= 0 || e.phantom || // 封印的地方傳奇不標示方位
       cam.visible(e.x, e.y - e.r, 0)) continue;
    badge(c, cam, e.x, e.y, topInset, PAL.danger, 'rgba(14,8,10,0.82)');
    if (isLegend(e.boss)) blit(c, legendSprite(sp, e.boss - LEGEND_BASE), at.x, at.y + 13, 0.24); else blit(c, sp.boss(e.boss % ROSTER, 1, e.x > cam.x), at.x, at.y + 13, 0.42);
  }
}
/** 錯位棱鏡分裂期間：玩家腳邊固定四支箭頭指向三個虛影與本體（外觀相同，不透露哪個是真的），附上距離遠近 */
export function drawPrismRing(c: Ctx, w: World, x: number, y: number): void {
  if (!w.enemies.live.some((e) => e.alive && (e.bossRt?.lg?.split ?? 0) > 0)) return;
  c.globalAlpha = 0.35; c.strokeStyle = '#7ae8ff'; c.lineWidth = 2; c.beginPath(); c.arc(x, y, 72, 0, 7); c.stroke();
  for (const e of w.enemies.live) {
    if (!e.alive || !isLegend(e.boss) || !(e.phantom || (e.bossRt?.lg?.split ?? 0) > 0)) continue;
    const dx = e.x - w.player.x, dy = e.y - w.player.y, d = Math.hypot(dx, dy) || 1, u = dx / d, v = dy / d, k = Math.max(0.7, Math.min(1.35, 420 / d)), a = 72, b = a + 27 * k, q = 15 * k;
    c.globalAlpha = 0.95; poly(c, [x + u * b, y + v * b, x + u * a - v * q, y + v * a + u * q, x + u * (a + 8 * k), y + v * (a + 8 * k), x + u * a + v * q, y + v * a - u * q], '#d8faff', INK, 3);
  }
  c.globalAlpha = 1;
}
export function drawChestCompass(c: Ctx, w: World, cam: Camera, sp: SpriteCache, topInset: number): void {
  for (const p of w.pickups.live) {
    if (p.kind !== 'chest' || cam.visible(p.x, p.y, 0)) continue;
    badge(c, cam, p.x, p.y, topInset, PAL.gold, 'rgba(30,20,6,0.85)');
    blit(c, sp.glyph('chest', '#fff'), at.x, at.y, 0.4);
  }
}
