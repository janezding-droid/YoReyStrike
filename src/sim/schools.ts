/** 流派計件與加成計算（純函式）、五件效果的觸發。 */
import { WEAPON_MAP, type WeaponId } from '../config/weapons';
import { AMP_FIT, AMP_OTHER, MOD_LABEL, PASSIVE_AFFINITY, SCHOOLS, SCHOOL_MAP, SET, schoolOf, type ModKey, type Mods, type SchoolId } from '../config/schools';
import type { Enemy, WeaponInst } from './contracts';
import { Motion } from './contracts';
import { F_NOCRIT, F_NOFLASH, F_PROC, F_PROJ, burn, hurtEnemy, poison, strikeCircle } from './combat';
import { spawnProjectile, spawnZone } from './spawn';
import { nearestEnemy, randomEnemy, valuableEnemy } from './targeting';
import { capCurve } from './math';
import { EX_CAP, EX_RULE } from '../config/balance';
import { PASSIVE_MAP } from '../config/passives';
import { emit, popBuf, pushBuf, type World } from './world';

export const noMods = (): Mods => ({ dmg: 0, crit: 0, boss: 0, haste: 0, area: 0, dur: 0, speed: 0, pierce: 0, count: 0 });
/** 等級係數：Lv.5＝1，超限後漸近 2 */
export const setScale = (lv: number): number => (lv <= 0 ? 0 : lv < 5 ? SET.base + SET.per * lv : 1 + SET.overMax * (1 - Math.exp(-(lv - 5) / SET.overTau)));
export interface SetState { n: number; tier: 0 | 1 | 2 | 3; lv3: number; lv5: number; lv7: number;
  /** 回音石對湊件效果的倍率 */ pw: number }
type Owned = readonly { id: string; level: number; evolved?: boolean }[];
/** 回音石：湊件效果倍率 */
export const setPowerOf = (passives: Owned): number => { const p = passives.find((x) => x.id === 'echo_stone'); return p ? 1 + capCurve(PASSIVE_MAP.echo_stone.per.setPower! * p.level, EX_CAP.setPower) : 1; };
/** 某流派目前件數與各階層的計算等級（湊件中等級最低者；件數多於門檻時取等級較高的幾件） */
export function setState(weapons: Owned, id: SchoolId, pw = 1): SetState {
  const lv = weapons.filter((x) => schoolOf(x.id) === id).map((x) => x.level), [a, b, c] = SET.tiers;
  // 合體後的英靈軍團佔兩件
  for (const x of weapons) if (x.evolved && schoolOf(x.id) === id && WEAPON_MAP[x.id as WeaponId]?.evo.partner) lv.push(x.level);
  // 增幅武器替其他流派補位：該流派自己至少要有一把
  if (id !== 'amp' && lv.length) lv.push(...weapons.filter((x) => schoolOf(x.id) === 'amp').map((x) => x.level).sort((p, q) => q - p).slice(0, SET.ampFill));
  lv.sort((p, q) => q - p);
  return { n: lv.length, tier: lv.length >= c ? 3 : lv.length >= b ? 2 : lv.length >= a ? 1 : 0, lv3: lv[a - 1] ?? 0, lv5: lv[b - 1] ?? 0, lv7: lv[c - 1] ?? 0, pw };
}
export const allSets = (weapons: Owned, pw = 1): Record<SchoolId, SetState> => Object.fromEntries(SCHOOLS.map((s) => [s.id, setState(weapons, s.id, pw)])) as Record<SchoolId, SetState>;
/** 湊齊五件的強度（0＝未湊齊） */
export const fullPower = (s: SetState): number => (s.tier >= 2 ? setScale(s.lv5) * s.pw : 0);
/** 湊齊七件的強度 */
export const ultPower = (s: SetState): number => (s.tier >= 3 ? setScale(s.lv7) * s.pw : 0);
type FxState = { sets: Record<SchoolId, SetState>; fxPick: SchoolId | null; resonance?: Resonance };
/** 需要選擇才會啟用的流派：恰好五、六件者；七件的額外效果常駐，不佔選擇 */
const pickable = (w: FxState): SchoolId[] => { const five = SCHOOLS.filter((s) => w.sets[s.id].tier === 2); return (five.length ? five : SCHOOLS.filter((s) => w.sets[s.id].tier === 3)).map((s) => s.id); };
/** 目前啟用的額外效果：玩家指定者優先，否則取湊齊流派中等級最高的 */
export function activeFx(w: FxState): SchoolId | null {
  const list = pickable(w); if (w.fxPick && list.includes(w.fxPick)) return w.fxPick;
  let best: SchoolId | null = null; for (const id of list) if (!best || w.sets[id].lv5 > w.sets[best].lv5) best = id;
  return best;
}
/** 某流派的額外效果是否正在作用 */
export const fxOn = (w: FxState, id: SchoolId): boolean => w.sets[id].tier === 3 || w.resonance?.id === id || (w.sets[id].tier === 2 && activeFx(w) === id);
/** 切換額外效果；不給 id 時輪到下一個已湊齊的流派 */
export function pickFx(w: World, id?: SchoolId): SchoolId | null {
  const full = pickable(w), cur = activeFx(w); if (!full.length) return null;
  const next = id ?? full[(full.indexOf(cur!) + 1) % full.length]; if (!full.includes(next) || next === cur) { if (next === cur) w.fxPick = next; return cur; }
  w.fxPick = next; w.ward = 0; w.setCd[next] = Math.max(w.setCd[next], w.time + SET.switchCd); w.wardAt = w.time + SET.switchCd;
  return next;
}
/** 全部已湊齊流派的額外增幅總和（給全部武器） */
export function auraMods(sets: Record<SchoolId, SetState>): Mods {
  const m = noMods(); for (const s of SCHOOLS) { const k = fullPower(sets[s.id]); if (k) for (const x in s.aura) m[x as ModKey] += s.aura[x as ModKey]! * k; }
  return m;
}
const FLAT = new Set<ModKey>(['pierce', 'count']);
/** 湊件提供的武器增益 */
export function setMods(id: SchoolId, s: SetState): Mods {
  const m = noMods(), d = SCHOOL_MAP[id];
  const add = (g: Partial<Mods>, k: number): void => { for (const x in g) { const key = x as ModKey; m[key] += (g[key] ?? 0) * (FLAT.has(key) ? 1 : k); } };
  if (s.tier >= 1) add(d.t3, setScale(s.lv3) * s.pw);
  if (s.tier >= 2) add(d.t5, setScale(s.lv5) * s.pw);
  if (s.tier >= 3) add(d.t7, ultPower(s));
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
  if (!f || aid === wid) return null;
  const best = f.to === 'free' ? schoolOf(wid) === null : schoolOf(wid) === f.to;
  return { stat: f.stat, v: f.v * (best ? 1 : AMP_OTHER) * setScale(lv) };
}
/** 一把武器得到的全部流派加成；護甲供守護流派換算傷害 */
/** 體系共鳴：指定流派視為湊齊五件 */
export type Resonance = { id: SchoolId; lv: number } | null;
export function withResonance(sets: Record<SchoolId, SetState>, r: Resonance): Record<SchoolId, SetState> {
  if (r) { const s = sets[r.id]; sets[r.id] = { ...s, tier: s.tier > 2 ? s.tier : 2, lv3: Math.max(s.lv3, r.lv), lv5: Math.max(s.lv5, r.lv) }; }
  return sets;
}
export function modsFor(weapons: Owned, passives: Owned, wid: WeaponId, armor = 0, res: Resonance = null): Mods {
  const sets = withResonance(allSets(weapons, setPowerOf(passives)), res), own = schoolOf(wid), src = own ?? mainSchool(sets), m = src ? setMods(src, sets[src]) : noMods();
  if (!own) { for (const k in m) m[k as ModKey] *= src === 'amp' ? SET.freeShareAmp : SET.freeShare; m.pierce = Math.floor(m.pierce); m.count = Math.floor(m.count); }
  // 共鳴的三件、五件增益對所有武器足額生效
  if (res && own !== res.id) { const g = setMods(res.id, { ...sets[res.id], tier: 2 }); if (src === res.id) for (const k in m) m[k as ModKey] = 0; for (const k in g) m[k as ModKey] += g[k as ModKey]; }
  for (const p of passives) { const a = affinityFor(p.id, p.level, wid); if (a) m[a.stat] += a.v; }
  for (const o of weapons) { const a = fitFor(o.id, o.level, wid); if (a) m[a.stat] += a.v; }
  const au = auraMods(sets); for (const k in m) m[k as ModKey] += au[k as ModKey];
  if (own === 'guard') m.dmg += armor * SCHOOL_MAP.guard.p.perArmor * fullPower(sets.guard);
  return m;
}
/** 增幅流派三件以上：增幅類參數（攻速、暴擊、易傷）的放大倍率 */
export const ampBoost = (sets: Record<SchoolId, SetState>): number => 1 + (sets.amp.tier ? SCHOOL_MAP.amp.p.boost * setScale(sets.amp.lv3) * sets.amp.pw * Math.min(2, sets.amp.tier) : 0);
/** 守護流派三件以上：承受傷害降低 */
export const guardCut = (sets: Record<SchoolId, SetState>): number => Math.min(SET.cutMax, (sets.guard.tier ? SCHOOL_MAP.guard.p.cut * setScale(sets.guard.lv3) * sets.guard.pw : 0) + SCHOOL_MAP.guard.p.auraCut * fullPower(sets.guard));
/** 守護流派湊齊：最大生命加成 */
export const guardHp = (sets: Record<SchoolId, SetState>): number => SCHOOL_MAP.guard.p.auraHp * fullPower(sets.guard);

// ── 文字說明 ──────────────────────────────────────────────
const pc = (v: number): string => `${(v * 100).toFixed(v < 0.1 ? 1 : 0).replace(/\.0$/, '')}%`;
export const modText = (k: ModKey, v: number): string => `${MOD_LABEL[k]} +${FLAT.has(k) ? v : pc(v)}`;
export const modList = (m: Partial<Mods>): string => (Object.keys(m) as ModKey[]).filter((k) => (m[k] ?? 0) > 1e-6).map((k) => modText(k, m[k]!)).join('、');
/** 三件與五件的說明；lv 為計算等級 */
export function tierText(id: SchoolId, tier: 1 | 2 | 3, lv: number, pw = 1): string {
  const d = SCHOOL_MAP[id], k = setScale(lv) * pw, p = d.p, g: Partial<Mods> = {};
  const src = tier === 1 ? d.t3 : tier === 2 ? d.t5 : d.t7; for (const x in src) { const key = x as ModKey; g[key] = src[key]! * (FLAT.has(key) ? 1 : k); }
  const base = `本流派武器 ${modList(g)}`;
  if (tier === 3) return `${base}；額外效果【${d.fxName}】常駐，不佔選擇；${ultText(id, lv, pw)}`;
  if (tier === 1) return id === 'guard' ? `${base}；承受傷害 −${pc(p.cut * k)}` : id === 'amp' ? `${base}；攻速、暴擊、易傷類增幅效果 ×${(1 + p.boost * k).toFixed(2)}；通用武器分享 ${pc(SET.freeShareAmp)} 增益` : base;
  return id === 'guard' ? `${base}；每點護甲使本流派傷害再 +${pc(p.perArmor * k)}` : id === 'amp' ? `${base}；增幅效果提升至 ×${(1 + p.boost * 2 * k).toFixed(2)}` : base;
}
/** 額外增幅（全部武器或自身，可疊加） */
export function auraText(id: SchoolId, lv: number, pw = 1): string {
  const d = SCHOOL_MAP[id], k = setScale(lv) * pw, g: Partial<Mods> = {}; for (const x in d.aura) g[x as ModKey] = d.aura[x as ModKey]! * k;
  return id === 'guard' ? `承受傷害 −${pc(d.p.auraCut * k)}、最大生命 +${pc(d.p.auraHp * k)}` : `全部武器 ${modList(g)}`;
}
/** 額外效果（同時只能啟用一個） */
export function fxText(id: SchoolId, lv: number, pw = 1): string {
  const d = SCHOOL_MAP[id], k = setScale(lv) * pw, p = d.p;
  const fx: Record<SchoolId, string> = {
    throw: `投擲武器命中時 ${pc(Math.min(1, p.chance * k))} 機率追加一枚飛刃，造成該武器 ${pc(p.dmg)} 傷害`,
    heavy: `重擊武器暴擊時震裂半徑 ${p.r} 內的敵人，造成該擊 ${pc(p.splash * k)} 傷害`,
    guard: `每 ${SET.wardCd} 秒補滿一層護壁，吸收最大生命 ${pc(p.ward * k)} 的傷害；受傷或護壁被打時震出半徑 ${p.r} 的衝擊，傷害為守護武器平均的 ${(p.shock * k).toFixed(0)} 倍`,
    blight: `災厄武器擊殺時 ${pc(Math.min(1, p.chance * k))} 機率留下持續 ${p.dur} 秒的災域，每跳造成該武器 ${pc(p.dmg)} 傷害`,
    amp: `每 ${SET.icd.amp} 秒引爆所有易傷、緩速或凍結的敵人，傷害為增幅武器平均的 ${(p.burst * k).toFixed(0)} 倍`,
    summon: `每 ${SET.icd.summon} 秒放出 ${p.spirits} 道英魂追擊敵人，傷害為召喚武器平均的 ${pc(p.spiritDmg * k)}`,
  };
  return `【${d.fxName}】${fx[id]}`;
}

// ── 五件效果 ──────────────────────────────────────────────
const ready = (w: World, id: SchoolId): number => (w.time >= w.setCd[id] && fxOn(w, id) ? fullPower(w.sets[id]) : 0);
/** 屬於某流派；體系共鳴期間所有武器都算 */
const inSchool = (w: World, wid: string, id: SchoolId): boolean => schoolOf(wid) === id || w.resonance?.id === id;
const avgDmg = (w: World, id: SchoolId): { d: number; src: WeaponInst | null } => { let d = 0, n = 0, src: WeaponInst | null = null; for (const i of w.weapons) if (inSchool(w, i.id, id)) { d += i.s.dmg; n++; if (!src || i.level > src.level) src = i; } return { d: n ? d / n : 0, src }; };
export function onWeaponHit(w: World, e: Enemy, src: WeaponInst, dmg: number, crit: boolean): void {
  if (inSchool(w, src.id, 'throw')) {
    const k = ready(w, 'throw'), P = SCHOOL_MAP.throw.p;
    if (!k || w.rng.next() >= P.chance * k) return;
    w.setCd.throw = w.time + SET.icd.throw;
    const t = randomEnemy(w, e.x, e.y, 320), a = t && t !== e ? Math.atan2(t.y - e.y, t.x - e.x) : w.rng.angle();
    const q = spawnProjectile(w, 'throwing_dagger', Motion.Linear, e.x, e.y, Math.cos(a) * 620, Math.sin(a) * 620, src);
    if (q) { q.r = 9; q.dmg = src.s.dmg * P.dmg; q.life = 0.6; q.pierce = 1; q.kb = 10; q.flags = F_PROJ | F_PROC; }
  } else if (crit && inSchool(w, src.id, 'heavy')) {
    const k = ready(w, 'heavy'), P = SCHOOL_MAP.heavy.p; if (!k) return;
    w.setCd.heavy = w.time + SET.icd.heavy;
    emit(w, 'burst', e.x, e.y, P.r, 0, 0, 0, 'rock');
    strikeCircle(w, e.x, e.y, P.r, dmg * P.splash * k, src, 0, F_NOCRIT | F_NOFLASH | F_PROC);
  }
}
export function onWeaponKill(w: World, x: number, y: number, src: WeaponInst): void {
  if (!inSchool(w, src.id, 'blight')) return;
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
/** 餘燼骨灰罈與殘魂燈芯：任何武器擊殺都可能觸發，皆有共用最短間隔 */
export function onKillEx(w: World, x: number, y: number, src: WeaponInst): void {
  const X = w.player.stats.ex, R = EX_RULE;
  if (X.blast > 0 && w.time >= w.blastAt && w.rng.next() < X.blast) {
    w.blastAt = w.time + R.icd; const r = R.blastR * w.player.stats.areaMult;
    emit(w, 'burst', x, y, r, 0, 0, 0, 'fire'); strikeCircle(w, x, y, r, src.s.dmg * R.blastDmg, src, 40, F_NOFLASH | F_PROC);
  }
  if (X.soul > 0 && w.time >= w.soulAt && w.rng.next() < X.soul) { w.soulAt = w.time + R.icd; ghost(w, x, y, src, src.s.dmg * R.soulDmg); }
}
function ghost(w: World, x: number, y: number, src: WeaponInst, dmg: number): void {
  const a = w.rng.angle(), q = spawnProjectile(w, 'ghost_bolt', Motion.Homing, x, y, Math.cos(a) * 420, Math.sin(a) * 420, src);
  if (q) { q.r = 10; q.dmg = dmg; q.life = 1.8; q.pierce = 1; q.a = 8; q.kb = 15; q.flags = F_PROJ | F_PROC; }
}
/** 召喚流派額外效果：定時放出英魂 */
function spirits(w: World): void {
  const k = ready(w, 'summon'); if (!k) return;
  const p = w.player, P = SCHOOL_MAP.summon.p, { d, src } = avgDmg(w, 'summon');
  if (!src || !nearestEnemy(w, p.x, p.y, 520)) return;
  w.setCd.summon = w.time + SET.icd.summon;
  for (let n = 0; n < P.spirits; n++) ghost(w, p.x, p.y - 10, src, d * P.spiritDmg * k);
}
/** 七件奧義：各流派各自計時 */
function ultimates(w: World): void {
  const pl = w.player;
  for (let n = 0; n < SCHOOLS.length; n++) {
    const id = SCHOOLS[n].id, k = ultPower(w.sets[id]); if (!k || w.time < w.ultAt[id]) continue;
    const { d, src } = avgDmg(w, id), t = nearestEnemy(w, pl.x, pl.y, 560), P = SCHOOL_MAP[id].p; if (!src || !t) continue;
    w.ultAt[id] = w.time + SET.ultCd; const dmg = d * (P.ultDmg ?? 1) * k; let ex = pl.x, ey = pl.y;
    if (id === 'throw') { const a0 = w.rng.angle(); for (let i = 0; i < P.ultN; i++) { const a = a0 + (i / P.ultN) * Math.PI * 2, q = spawnProjectile(w, 'throwing_dagger', Motion.Linear, pl.x, pl.y, Math.cos(a) * 680, Math.sin(a) * 680, src); if (q) { q.r = 14; q.dmg = dmg; q.life = 0.95; q.pierce = 40; q.kb = 40; q.flags = F_PROJ | F_PROC; } } }
    else if (id === 'heavy') { const e = valuableEnemy(w, pl.x, pl.y, 560, 0.1) ?? t; ex = e.x; ey = e.y; emit(w, 'burst', ex, ey, P.ultR, 1, 0, 0, 'rock'); strikeCircle(w, ex, ey, P.ultR, dmg, src, 260, F_PROC); }
    else if (id === 'guard') { strikeCircle(w, pl.x, pl.y, P.ultR, dmg, src, 420, F_PROC); for (const s of w.shots.live) if (s.alive && Math.hypot(s.x - pl.x, s.y - pl.y) < P.ultR) s.alive = false; w.ward = wardMax(w); pl.iframe = Math.max(pl.iframe, 0.8); pl.shotT = Math.max(pl.shotT, 0.8); }
    else if (id === 'blight') { const buf = pushBuf(w), m = w.grid.query(pl.x, pl.y, Math.hypot(w.view.hw, w.view.hh), buf); for (let i = 0; i < m; i++) { const e = w.enemies.items[buf[i]]; if (!e.alive) continue; for (let z = 0; z < P.ultStacks; z++) poison(w, e, dmg * 0.25, 14, 5, src); burn(w, e, dmg * 0.5, 4, src); } popBuf(w); }
    else if (id === 'amp') { for (const i of w.weapons) if (i.cdT > 0) i.cdT *= 1 - P.ultCdr; }
    else { for (let i = 0; i < P.ultN; i++) { const a = (i / P.ultN) * Math.PI * 2; ghost(w, pl.x + Math.cos(a) * 60, pl.y + Math.sin(a) * 60, src, dmg); } }
    emit(w, 'ult', ex, ey, n, 0, 0, 0, SCHOOLS[n].ultName);
  }
}
/** 護壁：先於生命承受傷害，回傳剩餘傷害 */
export function absorb(w: World, d: number): number { if (w.ward <= 0) return d; const u = Math.min(w.ward, d); w.ward -= u; return d - u; }
/** 護壁上限：守護流派額外效果＋庇護圖騰 */
export const wardMax = (w: World): number => w.player.stats.maxHp * ((fxOn(w, 'guard') ? SCHOOL_MAP.guard.p.ward * fullPower(w.sets.guard) : 0) + w.player.stats.ex.barrier);
export function updateSchools(w: World): void {
  const wm = wardMax(w);
  if (wm > 0 && w.time >= w.wardAt) { w.wardAt = w.time + SET.wardCd; w.ward = Math.max(w.ward, wm); emit(w, 'burst', w.player.x, w.player.y, 44, 0, 0, 0, 'holy'); }
  spirits(w); ultimates(w);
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
/** 七件奧義 */
export function ultText(id: SchoolId, lv: number, pw = 1): string {
  const d = SCHOOL_MAP[id], k = setScale(lv) * pw, p = d.p, x = (v: number): string => (v * k).toFixed(1);
  const t: Record<SchoolId, string> = {
    throw: `向四面射出 ${p.ultN} 枚貫穿飛刃，每枚為投擲武器平均的 ${x(p.ultDmg)} 倍`,
    heavy: `重砸最強的敵人與半徑 ${p.ultR} 內的敵人，傷害為重擊武器平均的 ${x(p.ultDmg)} 倍`,
    guard: `震飛半徑 ${p.ultR} 內的敵人並清除敵彈，補滿護壁、短暫無敵，傷害為守護武器平均的 ${x(p.ultDmg)} 倍`,
    blight: `畫面內所有敵人立刻疊上 ${p.ultStacks} 層瘟疫並起火，每層每秒為災厄武器平均的 ${pc(p.ultDmg * k * 0.25)}`,
    amp: `所有武器剩餘冷卻縮短 ${pc(p.ultCdr)}`,
    summon: `召來 ${p.ultN} 隻厲鬼追殺敵人，每隻為召喚武器平均的 ${x(p.ultDmg)} 倍`,
  };
  return `奧義【${d.ultName}】每 ${SET.ultCd} 秒${t[id]}`;
}
