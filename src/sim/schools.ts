/** 流派計件與加成計算（純函式）、五件效果的觸發。 */
import { WEAPON_MAP, type WeaponId } from '../config/weapons';
import { AMP_FIT, MOD_LABEL, PASSIVE_AFFINITY, SCHOOLS, SCHOOL_MAP, SET, schoolOf, type ModKey, type Mods, type SchoolId } from '../config/schools';
import type { Enemy, WeaponInst } from './contracts';
import { Motion } from './contracts';
import { F_NOCRIT, F_NOFLASH, F_PROC, F_PROJ, hurtEnemy, strikeCircle } from './combat';
import { spawnProjectile, spawnZone } from './spawn';
import { randomEnemy } from './targeting';
import { emit, popBuf, pushBuf, type World } from './world';

export const noMods = (): Mods => ({ dmg: 0, crit: 0, boss: 0, haste: 0, area: 0, dur: 0, speed: 0, pierce: 0, count: 0 });
/** 等級係數：Lv.5＝1，超限後漸近 2 */
export const setScale = (lv: number): number => (lv <= 0 ? 0 : lv < 5 ? SET.base + SET.per * lv : 1 + SET.overMax * (1 - Math.exp(-(lv - 5) / SET.overTau)));
export interface SetState { n: number; tier: 0 | 1 | 2; lv3: number; lv5: number }
type Owned = readonly { id: string; level: number }[];
/** 某流派目前件數與各階層的計算等級（湊件中等級最低者；件數多於門檻時取等級較高的幾件） */
export function setState(weapons: Owned, id: SchoolId): SetState {
  const lv = weapons.filter((x) => schoolOf(x.id) === id).map((x) => x.level).sort((a, b) => b - a), [a, b] = SET.tiers;
  return { n: lv.length, tier: lv.length >= b ? 2 : lv.length >= a ? 1 : 0, lv3: lv[a - 1] ?? 0, lv5: lv[b - 1] ?? 0 };
}
export const allSets = (weapons: Owned): Record<SchoolId, SetState> => Object.fromEntries(SCHOOLS.map((s) => [s.id, setState(weapons, s.id)])) as Record<SchoolId, SetState>;
/** 五件效果強度（0＝未啟動） */
export const fxPower = (s: SetState): number => (s.tier >= 2 ? setScale(s.lv5) : 0);
const FLAT = new Set<ModKey>(['pierce', 'count']);
/** 湊件提供的武器增益 */
export function setMods(id: SchoolId, s: SetState): Mods {
  const m = noMods(), d = SCHOOL_MAP[id];
  const add = (g: Partial<Mods>, k: number): void => { for (const x in g) { const key = x as ModKey; m[key] += (g[key] ?? 0) * (FLAT.has(key) ? 1 : k); } };
  if (s.tier >= 1) add(d.t3, setScale(s.lv3));
  if (s.tier >= 2) add(d.t5, setScale(s.lv5));
  return m;
}
/** 目前三件以上、傷害增益最高的流派 */
export function mainSchool(sets: Record<SchoolId, SetState>): SchoolId | null {
  let best: SchoolId | null = null, v = 0;
  for (const s of SCHOOLS) { const x = setMods(s.id, sets[s.id]).dmg; if (x > v) { v = x; best = s.id; } }
  return best;
}
/** 某被動是否為某武器的進化配方 */
const paired = (pid: string, wid: WeaponId): boolean => { const d = WEAPON_MAP[wid]; return d.evo.passive === pid; };
/** 被動等級 → 對某武器的專屬加成 */
export function affinityFor(pid: string, lv: number, wid: WeaponId): { stat: ModKey; v: number } | null {
  const a = PASSIVE_AFFINITY[pid as keyof typeof PASSIVE_AFFINITY], s = schoolOf(wid);
  const v = paired(pid, wid) ? a.pair : s && s === schoolOf(pid) ? a.ally : 0;
  return v ? { stat: a.stat, v: v * setScale(lv) } : null;
}
/** 增幅武器對適合流派的支援值 */
export function fitFor(aid: string, lv: number, wid: WeaponId): { stat: ModKey; v: number } | null {
  const f = AMP_FIT[aid as WeaponId];
  return f && aid !== wid && (f.to === 'free' ? schoolOf(wid) === null : schoolOf(wid) === f.to) ? { stat: f.stat, v: f.v * setScale(lv) } : null;
}
/** 一把武器得到的全部流派加成；護甲供守護流派換算傷害 */
export function modsFor(weapons: Owned, passives: Owned, wid: WeaponId, armor = 0): Mods {
  const sets = allSets(weapons), own = schoolOf(wid), src = own ?? mainSchool(sets), m = src ? setMods(src, sets[src]) : noMods();
  if (!own) { for (const k in m) m[k as ModKey] *= src === 'amp' ? SET.freeShareAmp : SET.freeShare; m.pierce = Math.floor(m.pierce); m.count = Math.floor(m.count); }
  for (const p of passives) { const a = affinityFor(p.id, p.level, wid); if (a) m[a.stat] += a.v; }
  for (const o of weapons) { const a = fitFor(o.id, o.level, wid); if (a) m[a.stat] += a.v; }
  if (own === 'guard') m.dmg += armor * SCHOOL_MAP.guard.p.perArmor * fxPower(sets.guard);
  return m;
}
/** 增幅流派三件以上：增幅類參數（攻速、暴擊、易傷）的放大倍率 */
export const ampBoost = (sets: Record<SchoolId, SetState>): number => 1 + (sets.amp.tier ? SCHOOL_MAP.amp.p.boost * setScale(sets.amp.lv3) * sets.amp.tier : 0);
/** 守護流派三件以上：承受傷害降低 */
export const guardCut = (sets: Record<SchoolId, SetState>): number => (sets.guard.tier ? SCHOOL_MAP.guard.p.cut * setScale(sets.guard.lv3) : 0);

// ── 文字說明 ──────────────────────────────────────────────
const pc = (v: number): string => `${(v * 100).toFixed(v < 0.1 ? 1 : 0).replace(/\.0$/, '')}%`;
export const modText = (k: ModKey, v: number): string => `${MOD_LABEL[k]} +${FLAT.has(k) ? v : pc(v)}`;
export const modList = (m: Partial<Mods>): string => (Object.keys(m) as ModKey[]).filter((k) => (m[k] ?? 0) > 1e-6).map((k) => modText(k, m[k]!)).join('、');
/** 三件與五件的說明；lv 為計算等級 */
export function tierText(id: SchoolId, tier: 1 | 2, lv: number): string {
  const d = SCHOOL_MAP[id], k = setScale(lv), p = d.p, g: Partial<Mods> = {};
  const src = tier === 1 ? d.t3 : d.t5; for (const x in src) { const key = x as ModKey; g[key] = src[key]! * (FLAT.has(key) ? 1 : k); }
  const base = `本流派武器 ${modList(g)}`;
  if (tier === 1) return id === 'guard' ? `${base}；承受傷害 −${pc(p.cut * k)}` : id === 'amp' ? `${base}；攻速、暴擊、易傷類增幅效果 ×${(1 + p.boost * k).toFixed(2)}；通用武器分享 ${pc(SET.freeShareAmp)} 增益` : base;
  const fx: Record<SchoolId, string> = {
    throw: `命中時 ${pc(p.chance * k)} 機率追加一枚飛刃，造成該武器 ${pc(p.dmg)} 傷害`,
    heavy: `暴擊時震裂半徑 ${p.r} 內的敵人，造成該擊 ${pc(p.splash * k)} 傷害`,
    guard: `每點護甲使本流派傷害 +${pc(p.perArmor * k)}；受傷時震出半徑 ${p.r} 的衝擊，傷害為本流派武器平均的 ${(p.shock * k).toFixed(1)} 倍`,
    blight: `擊殺時 ${pc(p.chance * k)} 機率留下持續 ${p.dur} 秒的災域，每跳造成該武器 ${pc(p.dmg)} 傷害`,
    amp: `增幅效果提升至 ×${(1 + d.p.boost * 2 * k).toFixed(2)}；每 ${SET.icd.amp} 秒引爆所有易傷、緩速或凍結的敵人，傷害為本流派武器平均的 ${(p.burst * k).toFixed(1)} 倍`,
  };
  return `${base}。【${d.fxName}】${fx[id]}`;
}

// ── 五件效果 ──────────────────────────────────────────────
const ready = (w: World, id: SchoolId): number => (w.time >= w.setCd[id] ? fxPower(w.sets[id]) : 0);
const avgDmg = (w: World, id: SchoolId): { d: number; src: WeaponInst | null } => { let d = 0, n = 0, src: WeaponInst | null = null; for (const i of w.weapons) if (schoolOf(i.id) === id) { d += i.s.dmg; n++; if (!src || i.level > src.level) src = i; } return { d: n ? d / n : 0, src }; };
export function onWeaponHit(w: World, e: Enemy, src: WeaponInst, dmg: number, crit: boolean): void {
  const id = schoolOf(src.id);
  if (id === 'throw') {
    const k = ready(w, id), P = SCHOOL_MAP.throw.p;
    if (!k || w.rng.next() >= P.chance * k) return;
    w.setCd.throw = w.time + SET.icd.throw;
    const t = randomEnemy(w, e.x, e.y, 320), a = t && t !== e ? Math.atan2(t.y - e.y, t.x - e.x) : w.rng.angle();
    const q = spawnProjectile(w, 'throwing_dagger', Motion.Linear, e.x, e.y, Math.cos(a) * 620, Math.sin(a) * 620, src);
    if (q) { q.r = 9; q.dmg = src.s.dmg * P.dmg; q.life = 0.6; q.pierce = 1; q.kb = 10; q.flags = F_PROJ | F_PROC; }
  } else if (id === 'heavy' && crit) {
    const k = ready(w, id), P = SCHOOL_MAP.heavy.p; if (!k) return;
    w.setCd.heavy = w.time + SET.icd.heavy;
    emit(w, 'burst', e.x, e.y, P.r, 0, 0, 0, 'rock');
    strikeCircle(w, e.x, e.y, P.r, dmg * P.splash * k, src, 0, F_NOCRIT | F_NOFLASH | F_PROC);
  }
}
export function onWeaponKill(w: World, x: number, y: number, src: WeaponInst): void {
  if (schoolOf(src.id) !== 'blight') return;
  const k = ready(w, 'blight'), P = SCHOOL_MAP.blight.p; if (!k || w.rng.next() >= P.chance * k) return;
  w.setCd.blight = w.time + SET.icd.blight;
  const z = spawnZone(w, 'ember', x, y, P.r * w.player.stats.areaMult, P.dur, src.s.dmg * P.dmg, src); if (z) z.tick = 0.4;
}
export function onPlayerHurt(w: World): void {
  const k = ready(w, 'guard'); if (!k) return;
  const P = SCHOOL_MAP.guard.p, { d, src } = avgDmg(w, 'guard'), p = w.player, r = P.r * p.stats.areaMult; if (!src) return;
  w.setCd.guard = w.time + SET.icd.guard;
  emit(w, 'burst', p.x, p.y, r, 0, 0, 0, 'thorns');
  strikeCircle(w, p.x, p.y, r, d * P.shock * k, src, 160, F_PROC);
}
export function updateSchools(w: World): void {
  const k = ready(w, 'amp'); if (!k) return;
  w.setCd.amp = w.time + SET.icd.amp;
  const { d, src } = avgDmg(w, 'amp'); if (!src) return;
  const p = w.player, buf = pushBuf(w), n = w.grid.query(p.x, p.y, Math.hypot(w.view.hw, w.view.hh), buf);
  let seen = 0;
  for (let i = 0; i < n; i++) {
    const e = w.enemies.items[buf[i]];
    if (!e.alive || (e.vulnT <= 0 && e.slowT <= 0 && !e.frozen && e.markT <= 0)) continue;
    if (seen++ < 24) emit(w, 'burst', e.x, e.y, 26, 0, 0, 0, 'chrono');
    hurtAmp(w, e, d * SCHOOL_MAP.amp.p.burst * k, src);
  }
  popBuf(w);
}
const hurtAmp = (w: World, e: Enemy, dmg: number, src: WeaponInst): void => { hurtEnemy(w, e, dmg, src, 0, 0, 0, F_NOFLASH | F_PROC); };
export const schoolName = (id: string): string => { const s = schoolOf(id); return s ? SCHOOL_MAP[s].name : '通用'; };
/** 被動專屬加成說明 */
export function affinityText(pid: string, lv: number): { pair: string; ally: string } {
  const a = PASSIVE_AFFINITY[pid as keyof typeof PASSIVE_AFFINITY], k = setScale(lv);
  const names = Object.values(WEAPON_MAP).filter((d) => d.evo.passive === pid).map((d) => d.name).join('、');
  return { pair: `${names}：${modText(a.stat, a.pair * k)}`, ally: `其他${schoolName(pid)}武器：${modText(a.stat, a.ally * k)}` };
}
