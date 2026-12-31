/** 全隊共用的東西：守護類裝備與指定被動的等級、流派件數，以及「新武器」不重複。每人只記自己投入的等級，總和就是全隊的等級。 */
import { COOP } from '../config/coop';
import { passiveCap, type PassiveId } from '../config/passives';
import { schoolOf } from '../config/schools';
import { WEAPON_MAP, type WeaponId } from '../config/weapons';
import { clearWeapon } from './boons';
import type { GearLine } from './pvpRules';
import { findPassive, findWeapon, newWeapon, refreshStats } from './progression';
import type { World } from './world';

/** 合作時共用等級的其他被動：赤血聖杯、禦守胸甲、疾行皮靴、幸運四葉徽 */
const SHARE = new Set(['vital_chalice', 'steel_cuirass', 'swift_boots', 'clover_relic']);
type Own = Record<string, number>;
export interface Team { me: number; /** 各座位投入的等級；鍵後加 * 代表他自己進化了（進化不共享） */ by: Record<number, Own>; /** 對戰的整隊發育：只共用守護類 */ lite: boolean; /** 全隊的武器（計件用）、不能再選的新武器 */ pool: GearLine[]; taken: Set<string> }
export const newTeam = (me: number, lite = false): Team => ({ me, by: { [me]: {} }, lite, pool: [], taken: new Set() });
export const sharedIn = (T: Team | null, id: string): boolean => T !== null && id !== 'undying_oath' && (schoolOf(id) === 'guard' || (!T.lite && SHARE.has(id)));
/** 全隊給我的等級：被動直接相加；武器是自己的全算、隊友每 shareEvery 級分到 1 級，向上取整 */
export const teamLevel = (T: Team, id: string): number => { const part = id in WEAPON_MAP; let n = 0; for (const k in T.by) { const v = T.by[k][id] ?? 0; n += part && Number(k) !== T.me ? Math.ceil(v / COOP.shareEvery) : v; } return n; };
const mine = (T: Team): Own => (T.by[T.me] ??= {});
/** 開局時把手上的共用裝備記到自己名下 */
export function claimGear(w: World): void { const T = w.team!, o = mine(T); for (const i of w.weapons) if (!i.temp && sharedIn(T, i.id)) { o[i.id] = i.level; if (i.evolved) o[i.id + '*'] = 1; } for (const p of w.passives) if (!p.temp && sharedIn(T, p.id)) o[p.id] = p.level; }
/** 我替全隊升了 n 級 */
export function putShared(w: World, id: string, n = 1): void { if (sharedIn(w.team, id)) { const o = mine(w.team!); o[id] = (o[id] ?? 0) + n; } }
export const putEvolved = (w: World, id: string): void => { if (sharedIn(w.team, id)) mine(w.team!)[id + '*'] = 1; };
/** 依全隊投入的總和更新自己手上的共用裝備；回傳是否有變 */
export function syncTeam(w: World): boolean {
  const T = w.team; if (!T) return false; const ids = new Set<string>(); let n = false; for (const k in T.by) for (const id in T.by[k]) if (id.slice(-1) !== '*') ids.add(id);
  for (const id of ids) {
    const lv = teamLevel(T, id); if (lv <= 0 || !sharedIn(T, id)) continue;
    if (id in WEAPON_MAP) {
      let i = findWeapon(w, id); if (!i) { i = newWeapon(w, id as WeaponId); w.weapons.push(i); n = true; } if (i.level !== lv) { i.level = lv; n = true; }
      if (!i.evolved && T.by[T.me]?.[id + '*']) { clearWeapon(w, i); i.evolved = true; i.cdT = i.t = i.n = 0; n = true; }
    } else { const c = Math.min(lv, passiveCap(id as PassiveId)), p = findPassive(w, id); if (!p) { w.passives.push({ id: id as PassiveId, level: c }); n = true; } else if (p.level !== c) { p.level = c; n = true; } }
  }
  if (n) refreshStats(w); return n;
}
/** 計件用的武器清單：同一件取全隊最高等級 */
export function poolOf(w: World): readonly { id: string; level: number; evolved?: boolean }[] {
  const T = w.team; if (!T || T.lite || !T.pool.length) return w.weapons;
  const m = new Map<string, { id: string; level: number; evolved?: boolean }>(); for (const i of w.weapons) m.set(i.id, i); for (const q of T.pool) { const o = m.get(q.id); if (!o || o.level < q.lv) m.set(q.id, { id: q.id, level: q.lv, evolved: q.evo || o?.evolved }); } return [...m.values()];
}
/** 隊友換了裝備：重算計件與不能再選的武器。others：其他隊友；block：會擋住我選新武器的隊友 */
export function setPool(w: World, others: readonly GearLine[][], block: readonly GearLine[][]): void { const T = w.team; if (!T) return; T.pool = others.flat(); T.taken = new Set(block.flat().map((x) => x.id).filter((id) => !sharedIn(T, id))); refreshStats(w); }
/** 失去一把武器（人機讓位）：回傳返還的等級數 */
export function yieldWeapon(w: World, id: string): number { const k = w.weapons.findIndex((i) => i.id === id && !i.temp); if (k < 0) return 0; const i = w.weapons[k], n = i.level; clearWeapon(w, i); w.weapons.splice(k, 1); refreshStats(w); return n; }
