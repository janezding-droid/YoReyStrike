/** 合作控制器的小零件：位置封包、半路加入的補給、頂替人機。 */
import { restoreRec, type BotRec } from '../sim/bots';
import { moveSelf, type CoopEvent } from '../sim/coop';
import { moveSpeed } from '../sim/movement';
import { addXp, rollChestTier } from '../sim/progression';
import { claimGear, syncTeam } from '../sim/team';
import type { World } from '../sim/world';

/** 隊友的即時狀態。xg：累計經驗；rs：倒下時被救的進度 */
export interface Pose { x: number; y: number; vx: number; vy: number; f: number; hp: number; mh: number; lv: number; d: boolean; h: boolean; bg: boolean; dn: number; vw: number; vh: number; ms: number; lk: number; xg: number; rs: number; cd?: number[]; at: number }
export function poseOf(w: World, at: number, s: { d: boolean; h: boolean; bg: boolean; dn: number; rs: number; /** 全隊倍速 */ sp: number }): Pose {
  const p = w.player, r = Math.round, k = s.h || s.d || s.bg || !p.moving ? 0 : (p.slowT > 0 ? p.slowMul : 1) * moveSpeed(w) * s.sp;
  return { x: r(p.x * 10) / 10, y: r(p.y * 10) / 10, vx: r(w.input.mx * k), vy: r(w.input.my * k), f: r(Math.atan2(p.fy, p.fx) * 100) / 100, hp: r((1000 * p.hp) / p.stats.maxHp) / 1000, mh: r(p.stats.maxHp), lv: w.level, d: s.d, h: s.h, bg: s.bg, dn: s.dn, vw: r(w.view.hw), vh: r(w.view.hh), ms: r(p.stats.moveSpeed), lk: r(p.stats.luck), xg: r(w.stats.xpGained * 10) / 10, rs: r(s.rs * 100) / 100, cd: w.weapons.filter((i) => !i.temp).map((i) => r(i.cdT * 100) / 100), at };
}
/** old：回到自己原本的座位 */
export const coopHello = (old = false): CoopEvent => ({ k: 'hello', ...(old ? { o: 1 } : {}) });
/** 帶隊者回覆半路加入的人：頂替人機就交出整份進度，否則給場上最低等級與先前人人都有的寶箱數 */
export function coopWelcome(w: World, side: number, r?: BotRec): CoopEvent {
  const p = w.player; let lv = w.level; for (const m of w.mates) if (m.side !== side) lv = Math.min(lv, m.lv);
  return { k: 'welcome', x: Math.round(p.x), y: Math.round(p.y), lv, a: w.log.all, by: w.team!.by, ...(r ? { r, n: '人機' } : {}) };
}
/** 收到補給 */
export function takeBots(w: World, d: CoopEvent): void {
  const c = w.coop!, r = d.r as BotRec | undefined; c.fresh = false; for (const [k, o] of Object.entries((d.by ?? {}) as Record<string, Record<string, number>>)) if (Number(k) !== c.side) w.team!.by[Number(k)] = o;
  if (r) { restoreRec(w, r); w.team!.by[c.side] = { ...r.own }; w.player.hp = w.player.stats.maxHp; if (w.log.born < 0) w.log.born = w.time; }
  else { claimGear(w); w.log.born = w.time; while (w.level < Number(d.lv)) addXp(w, w.xpNext - w.xp + 0.01); const n = Math.max(0, Number(d.a) - w.log.all); for (let i = 0; i < n; i++) c.tiers.push(rollChestTier(w)); w.chestQueue += n; }
  w.log.all = Number(d.a) || 0; syncTeam(w); moveSelf(w, Number(d.x), Number(d.y), 90, c.side * 2.4);
}
