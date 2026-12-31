/** 圓 vs AABB 分離與滑動、玩家移動。 */
import { fxMul } from '../config/multiFx';
import { BLINK, KNOCKBACK, PLAYER } from '../config/balance';
import { LEGEND, LEGEND_FX } from '../config/legends';
import type { SimInput } from './contracts';
import { circleHitsBox, type Box, type WorldMap } from './mapGen';
import { blinkThroughBlue } from './enemyAttacks';
import { sweepPath } from './pickupsSystem';
import { blinkMax, emit, popBuf, pushBuf, type World } from './world';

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

/** 目前移動速度（不含緩速） */
/** 閃現冷卻秒數（受多人增益影響） */
export const blinkCd = (w: World): number => BLINK.cd * fxMul(w.fx, 'pblink') * fxMul(w.fx, 'cblink');
export const moveSpeed = (w: World): number => w.player.stats.moveSpeed * (w.player.fastT > 0 ? BLINK.fast : 1) * (w.player.mireT > 0 ? LEGEND.near.slow : 1);
/** 空間行者的結界：不能離開鎖定的畫面 */
export function confine(w: World): void {
  const L = w.field.lock, p = w.player, m = LEGEND_FX.walker.pad; if (!L) return;
  p.x = Math.max(L.x - L.hw + m, Math.min(L.x + L.hw - m, p.x)); p.y = Math.max(L.y - L.hh + m, Math.min(L.y + L.hh - m, p.y));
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
  const sp = moveSpeed(w) * (p.slowT > 0 ? p.slowMul : 1);
  const decay = Math.exp(-PLAYER.pushDecay * dt);
  p.x += (mx * sp + p.pushX) * dt; p.y += (my * sp + p.pushY) * dt;
  p.pushX *= decay; p.pushY *= decay;
  if (resolveMap(w.map, p.x, p.y, PLAYER.radius)) { p.x = sep.x; p.y = sep.y; }
  confine(w);
  const cap = blinkMax(w); if (p.blinkN > cap) p.blinkN = cap; else if (p.blinkN < cap && (p.blinkCd += dt) >= blinkCd(w)) { p.blinkCd = 0; p.blinkN++; }
  p.blinkT = Math.max(0, p.blinkT - dt); p.fastT = Math.max(0, p.fastT - dt); p.blueT = Math.max(0, p.blueT - dt); p.mireT = Math.max(0, p.mireT - dt);
  if (input.blink) { input.blink = false; blink(w, mx, my); }
  p.iframe = Math.max(0, p.iframe - dt); p.shotT = Math.max(0, p.shotT - dt); p.hurtFlash = Math.max(0, p.hurtFlash - dt);
  p.slowT = Math.max(0, p.slowT - dt); p.stunT = Math.max(0, p.stunT - dt); p.ccImmuneT = Math.max(0, p.ccImmuneT - dt); p.leechCd = Math.max(0, p.leechCd - dt);
}
/** 閃現：往移動方向（沒有移動就往面向）瞬移，途中可越過障礙；起點與落點震開附近敵人，期間無敵 */
export function blink(w: World, mx: number, my: number): boolean {
  const p = w.player; if ((p.blinkN <= 0 && !w.cheats.blink) || w.field.lock) return false; // 空間行者的結界內禁用
  const reach = BLINK.dist * Math.max(0.5, moveSpeed(w) / PLAYER.speed);
  const l = Math.hypot(mx, my), ux = l > 0.05 ? mx / l : p.fx, uy = l > 0.05 ? my / l : p.fy, x0 = p.x, y0 = p.y;
  // 由遠到近找一個站得下的位置；都不行就留在原地（仍有震開與無敵）
  for (let d = reach; d > 0; d -= 19) if (!w.map.hitsObstacle(x0 + ux * d, y0 + uy * d, PLAYER.radius + 1)) { p.x = x0 + ux * d; p.y = y0 + uy * d; break; }
  if (p.blinkN >= blinkMax(w)) p.blinkCd = 0;
  if (!w.cheats.blink) p.blinkN--; p.blinkT = BLINK.iframe; p.fastT += BLINK.fastT; p.px = p.x; p.py = p.y; p.stunT = 0;
  shove(w, x0, y0); shove(w, p.x, p.y);
  emit(w, 'blink', x0, y0, p.x, p.y, BLINK.pushR);
  blinkThroughBlue(w, x0, y0); sweepPath(w, x0, y0, p.x, p.y);
  return true;
}
function shove(w: World, x: number, y: number): void {
  const buf = pushBuf(w), n = w.grid.query(x, y, BLINK.pushR, buf);
  for (let i = 0; i < n; i++) {
    const e = w.enemies.items[buf[i]]; if (!e.alive || e.phantom) continue;
    const dx = e.x - x, dy = e.y - y, d = Math.hypot(dx, dy) || 1, k = BLINK.push * (1 - e.kbResist);
    e.kbx += (dx / d) * k; e.kby += (dy / d) * k; const s = Math.hypot(e.kbx, e.kby); if (s > KNOCKBACK.maxSpeed) { e.kbx *= KNOCKBACK.maxSpeed / s; e.kby *= KNOCKBACK.maxSpeed / s; }
    if (e.role === 'normal' && e.stunT < BLINK.stun) e.stunT = BLINK.stun;
  }
  popBuf(w);
}
export const kbDecay = (dt: number): number => Math.exp(-KNOCKBACK.decay * dt);
