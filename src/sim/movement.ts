/** 圓 vs AABB 分離與滑動、玩家移動。 */
import { KNOCKBACK, PLAYER } from '../config/balance';
import type { SimInput } from './contracts';
import { circleHitsBox, type Box, type WorldMap } from './mapGen';
import type { World } from './world';

/** 模組級輸出暫存（避免每幀配置物件） */
export const sep = { x: 0, y: 0, nx: 0, ny: 0, hit: false };

/** 將圓自 AABB 推出；結果寫入 sep（含法線） */
export function separateCircleBox(x: number, y: number, r: number, o: Box): boolean {
  sep.x = x; sep.y = y; sep.nx = 0; sep.ny = 0; sep.hit = false;
  if (!circleHitsBox(x, y, r, o)) return false;
  sep.hit = true;
  const cx = Math.max(o.x - o.hw, Math.min(x, o.x + o.hw)), cy = Math.max(o.y - o.hh, Math.min(y, o.y + o.hh));
  const dx = x - cx, dy = y - cy, d2 = dx * dx + dy * dy;
  if (d2 > 1e-9) {
    const d = Math.sqrt(d2);
    sep.nx = dx / d; sep.ny = dy / d;
    sep.x = cx + sep.nx * r; sep.y = cy + sep.ny * r;
    return true;
  }
  // 圓心在盒內：沿最淺軸推出
  const px = o.hw - Math.abs(x - o.x), py = o.hh - Math.abs(y - o.y);
  if (px < py) { sep.nx = x >= o.x ? 1 : -1; sep.x = o.x + sep.nx * (o.hw + r); }
  else { sep.ny = y >= o.y ? 1 : -1; sep.y = o.y + sep.ny * (o.hh + r); }
  return true;
}

/** 對所有鄰近障礙做最多兩輪解算；sep 最終為合法位置，nx/ny 為最後一次接觸法線 */
export function resolveMap(map: WorldMap, x: number, y: number, r: number): boolean {
  let hit = false, nx = 0, ny = 0;
  for (let k = 0; k < 2; k++) {
    const o = map.hitsObstacle(x, y, r);
    if (!o) break;
    separateCircleBox(x, y, r, o);
    x = sep.x; y = sep.y; nx = sep.nx; ny = sep.ny; hit = true;
  }
  sep.x = x; sep.y = y; sep.nx = nx; sep.ny = ny; sep.hit = hit;
  return hit;
}

export function updatePlayer(w: World, input: SimInput, dt: number): void {
  const p = w.player;
  p.px = p.x; p.py = p.y;
  let mx = Number.isFinite(input.mx) ? input.mx : 0, my = Number.isFinite(input.my) ? input.my : 0;
  if (p.stunT > 0) { mx = 0; my = 0; }
  const len = Math.hypot(mx, my);
  if (len > 1) { mx /= len; my /= len; }
  p.moving = len > 0.05;
  if (p.moving && !input.aim) { const l = Math.hypot(mx, my); p.fx = mx / l; p.fy = my / l; }
  else if (input.aim) { const l = Math.hypot(input.ax, input.ay); if (l > 0.01) { p.fx = input.ax / l; p.fy = input.ay / l; } }
  const slow = p.slowT > 0 ? p.slowMul : 1;
  const sp = p.stats.moveSpeed * slow;
  const decay = Math.exp(-PLAYER.pushDecay * dt);
  p.x += (mx * sp + p.pushX) * dt; p.y += (my * sp + p.pushY) * dt;
  p.pushX *= decay; p.pushY *= decay;
  if (resolveMap(w.map, p.x, p.y, PLAYER.radius)) { p.x = sep.x; p.y = sep.y; }
  p.iframe = Math.max(0, p.iframe - dt); p.shotT = Math.max(0, p.shotT - dt); p.hurtFlash = Math.max(0, p.hurtFlash - dt);
  p.slowT = Math.max(0, p.slowT - dt); p.stunT = Math.max(0, p.stunT - dt); p.ccImmuneT = Math.max(0, p.ccImmuneT - dt); p.leechCd = Math.max(0, p.leechCd - dt);
}
export const kbDecay = (dt: number): number => Math.exp(-KNOCKBACK.decay * dt);
