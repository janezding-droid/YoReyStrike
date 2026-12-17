/** 畫面外首領方向指示：貼齊畫面邊緣的王冠箭頭。 */
import { BOSSES } from '../config/bosses';
import { PAL } from '../config/palette';
import type { World } from '../sim/world';
import type { Camera } from './camera';
import { INK, poly, type Ctx } from './draw';
import { blit, type SpriteCache } from './spriteCache';

const PAD = 34;
export function drawBossCompass(c: Ctx, w: World, cam: Camera, sp: SpriteCache, topInset: number): void {
  for (const e of w.enemies.live) {
    if (e.role !== 'boss' || cam.visible(e.x, e.y - e.r, 0)) continue;
    const dx = e.x - cam.x, dy = e.y - cam.y, hw = cam.hw - PAD, up = cam.hh - PAD - topInset, dn = cam.hh - PAD;
    const k = Math.min(hw / Math.max(1, Math.abs(dx)), (dy < 0 ? up : dn) / Math.max(1, Math.abs(dy)), 1), x = cam.x + dx * k, y = cam.y + dy * k, a = Math.atan2(dy, dx), u = Math.cos(a), v = Math.sin(a);
    c.fillStyle = 'rgba(14,8,10,0.82)'; c.beginPath(); c.arc(x, y, 17, 0, 7); c.fill(); c.strokeStyle = PAL.danger; c.lineWidth = 2.5; c.stroke();
    poly(c, [x + u * 29, y + v * 29, x + u * 18 - v * 8, y + v * 18 + u * 8, x + u * 18 + v * 8, y + v * 18 - u * 8], PAL.danger, INK, 2);
    blit(c, sp.boss(e.boss % BOSSES.length, 1, dx > 0), x, y + 13, 0.42);
  }
}
