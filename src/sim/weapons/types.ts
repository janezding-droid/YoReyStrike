import type { Enemy, WeaponInst } from '../contracts';
import { nearestEnemy } from '../targeting';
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
      if (e.alive && d < bd) { const a = Math.atan2(dy, dx); if (Math.abs(angDiff(a, face)) < CONE) { bd = d; ba = a; } }
    }
    popBuf(w);
    if (bd < Infinity) return ba;
  }
  const e: Enemy | null = nearestEnemy(w, p.x, p.y, range);
  return e ? Math.atan2(e.y - p.y, e.x - p.x) : face;
}
