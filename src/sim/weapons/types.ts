import type { Enemy, WeaponInst } from '../contracts';
import { hidden, nearestEnemy } from '../targeting';
import { angDiff } from '../math';
import { popBuf, pushBuf, type World } from '../world';

export interface WeaponBehavior {
  /** 冷卻完成時呼叫；回傳 false 表示沒有目標，稍後重試 */
  fire?(w: World, i: WeaponInst): boolean | void;
  /** 每 tick 更新（常駐型武器、連發佇列） */
  update?(w: World, i: WeaponInst, dt: number): void;
}
const CONE = 1.3;
/**
 * 攻擊方向：滑鼠導向 > 最近敵人（preferNearest）> 面向錐形內最近敵人 > 最近敵人 > 面向。
 * 面向錐形輔助讓「朝移動方向」的武器保有方向感，又不會在後撤時完全打空。
 */
export function aimAngle(w: World, preferNearest: boolean, range = 520): number {
  const p = w.player, face = Math.atan2(p.fy, p.fx);
  if (w.input.aim) return face;
  if (!preferNearest) {
    const buf = pushBuf(w), n = w.grid.query(p.x, p.y, range * 0.7, buf);
    let bd = Infinity, ba = 0;
    for (let k = 0; k < n; k++) {
      const e = w.enemies.items[buf[k]], dx = e.x - p.x, dy = e.y - p.y, d = dx * dx + dy * dy;
      if (e.alive && d < bd && !hidden(w, e)) { const a = Math.atan2(dy, dx); if (Math.abs(angDiff(a, face)) < CONE) { bd = d; ba = a; } }
    }
    popBuf(w);
    if (bd < Infinity) return ba;
  }
  const e: Enemy | null = nearestEnemy(w, p.x, p.y, range);
  return e ? Math.atan2(e.y - p.y, e.x - p.x) : face;
}
/** 貫穿型武器瞄準：取樣數個敵人方向，挑能貫穿最多敵人（首領權重最高）的一條線 */
export function lineAim(w: World, len: number, hw: number): number {
  const p = w.player;
  if (w.input.aim) return Math.atan2(p.fy, p.fx);
  const buf = pushBuf(w), n = w.grid.query(p.x, p.y, Math.min(len, 700), buf);
  let best = -1, ba = Math.atan2(p.fy, p.fx);
  for (let t = 0; t < 7 && n > 0; t++) {
    let c = w.enemies.items[buf[w.rng.int(n)]];
    // 前兩次取樣固定留給首領與菁英
    if (t < 2) for (let k = 0; k < n; k++) { const e = w.enemies.items[buf[k]]; if (e.alive && !hidden(w, e) && (t === 0 ? e.role === 'boss' : e.role === 'elite' || e.role === 'exElite')) { c = e; break; } }
    if (!c.alive || hidden(w, c)) continue;
    const a = Math.atan2(c.y - p.y, c.x - p.x), ca = Math.cos(a), sa = Math.sin(a);
    let s = 0;
    for (let k = 0; k < n; k++) {
      const e = w.enemies.items[buf[k]], dx = e.x - p.x, dy = e.y - p.y;
      if (!e.alive || hidden(w, e) || dx * ca + dy * sa < 0 || Math.abs(-dx * sa + dy * ca) > hw + e.r) continue;
      s += e.role === 'boss' ? 25 : e.role === 'normal' ? 1 : 5;
    }
    if (s > best) { best = s; ba = a; }
  }
  popBuf(w);
  return ba;
}
