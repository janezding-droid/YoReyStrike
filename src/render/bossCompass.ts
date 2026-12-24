/** 畫面外首領與寶箱的方向指示：貼齊畫面邊緣的箭頭。 */
import { BOSSES } from '../config/bosses';
import { isLegend, LEGEND_BASE } from '../config/legends';
import { legendSprite } from './legendRenderer';
import { PAL } from '../config/palette';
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
  for (const e of w.enemies.live) {
    if (e.role !== 'boss' || e.phantom || e.tide || (e.bossRt?.lg?.split ?? 0) > 0 || cam.visible(e.x, e.y - e.r, 0)) continue;
    badge(c, cam, e.x, e.y, topInset, PAL.danger, 'rgba(14,8,10,0.82)');
    if (isLegend(e.boss)) blit(c, legendSprite(sp, e.boss - LEGEND_BASE), at.x, at.y + 13, 0.19); else blit(c, sp.boss(e.boss % BOSSES.length, 1, e.x > cam.x), at.x, at.y + 13, 0.42);
  }
}
export function drawChestCompass(c: Ctx, w: World, cam: Camera, sp: SpriteCache, topInset: number): void {
  for (const p of w.pickups.live) {
    if (p.kind !== 'chest' || cam.visible(p.x, p.y, 0)) continue;
    badge(c, cam, p.x, p.y, topInset, PAL.gold, 'rgba(30,20,6,0.85)');
    blit(c, sp.glyph('chest', '#fff'), at.x, at.y, 0.4);
  }
}
