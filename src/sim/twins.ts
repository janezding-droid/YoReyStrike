/** 雙生首領：兩位同場，先倒下的留下殘魂；限時內沒擊殺另一位就會復活。 */
import { bossName, rosterId, TWIN, TWIN_PAIRS } from '../config/bosses';
import { PASSIVE_MAX } from '../config/passives';
import type { Enemy } from './contracts';
import { cancelTelegraphs } from './enemyAttacks';
import { dying } from './legendAI2';
import { spawnBoss } from './spawn';
import { emit, type World } from './world';

/** 倒下者的殘魂；xp 為雙方都倒下時才結算的經驗 */
export interface TwinSoul { order: number; x: number; y: number; r: number; left: number; total: number; hold: number; maxHp: number; xp: number }
export interface TwinPair { a: number; b: number; revives: number; soul: TwinSoul | null }

/** 這個序號若是雙生組的第一位，回傳搭檔序號；否則 -1 */
export function twinPartner(order: number): number {
  const id = rosterId(order), next = rosterId(order + 1);
  return TWIN_PAIRS.some((p) => p[0] === id && p[1] === next) ? order + 1 : -1;
}
/** 登場：兩位分站兩側，各自生命較低 */
export function spawnTwins(w: World, a: number, x: number, y: number, x2: number, y2: number): boolean {
  const p = spawnBoss(w, a, x, y), q = p && spawnBoss(w, a + 1, x2, y2);
  if (!p) return false;
  if (q) { for (const e of [p, q]) e.hp = e.maxHp = e.maxHp * TWIN.hpMul; w.twins.push({ a, b: a + 1, revives: 0, soul: null }); }
  return true;
}
const pairOf = (w: World, order: number): TwinPair | undefined => w.twins.find((t) => t.a === order || t.b === order);
const living = (w: World, order: number): Enemy | null => { for (const e of w.enemies.live) if (e.alive && !e.tide && e.role === 'boss' && !e.phantom && e.bossRt?.order === order) return e; return null; };

/** 靈魂系裝備合計能多囚住殘魂幾秒 */
export function soulHold(w: World): number {
  let s = 0;
  for (const i of w.weapons) s += i.p.soulHold ?? 0;
  const e = w.passives.find((p) => p.id === 'soul_ember' && (p.offUntil ?? 0) <= w.time);
  if (e) s += TWIN.emberHold * Math.min(1, e.level / PASSIVE_MAX);
  return Math.min(TWIN.holdMax, s);
}
/** 雙生首領倒下。回傳 true＝只是化為殘魂，尚未真正擊敗 */
export function twinFell(w: World, e: Enemy, xp: number): boolean {
  const k = e.bossRt!.order, t = pairOf(w, k);
  if (!t || t.soul || t.revives >= TWIN.revive.length || !living(w, t.a === k ? t.b : t.a)) return false;
  const hold = soulHold(w), total = TWIN.window + hold;
  t.soul = { order: k, x: e.x, y: e.y, r: e.r, left: total, total, hold, maxHp: e.maxHp, xp };
  emit(w, 'twinFall', e.x, e.y, k, total, hold, TWIN.revive[t.revives], bossName(k));
  return true;
}
/** 真正擊敗一位後：若搭檔正是殘魂就一併消散，回傳該殘魂供結算獎勵 */
export function twinSettle(w: World, order: number): TwinSoul | null {
  const t = pairOf(w, order);
  if (!t) return null;
  const s = t.soul; t.soul = null;
  if (s || !living(w, t.a === order ? t.b : t.a)) w.twins.splice(w.twins.indexOf(t), 1);
  return s;
}
export function updateTwins(w: World, dt: number): void {
  for (const t of w.twins) {
    const s = t.soul;
    if (!s) continue;
    // 另一位正在灰血、死前鎖血或撲擊自爆：倒數暫停，否則根本不可能趕上
    const o = living(w, t.a === s.order ? t.b : t.a); if (o && ((o.bossRt?.grey ?? 0) > 0 || (o.bossRt?.lg?.lockT ?? 0) > 0 || dying(o))) continue;
    if ((s.left -= dt) > 0) continue;
    const e = spawnBoss(w, s.order, s.x, s.y);
    if (!e) { s.left = 0.5; continue; }
    // 復活時收回同一位的黑潮型態
    for (const q of w.enemies.live) if (q.tide && q.alive && q.bossRt?.order === s.order) { q.alive = false; cancelTelegraphs(w, q.uid); }
    e.bossRt!.grey = 0; if (e.bossRt!.lg) e.bossRt!.lg.lockT = 0; // 灰血與死前鎖血每場只有一次，復活後不再有
    e.maxHp = s.maxHp; e.hp = s.maxHp * TWIN.revive[t.revives++]; t.soul = null;
    emit(w, 'twinRise', s.x, s.y, s.order, t.revives, TWIN.revive.length, 0, bossName(s.order));
  }
}
