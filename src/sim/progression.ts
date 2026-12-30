/** 經驗、升級三選一、重抽／排除／跳過、進化／合體／超限、寶箱開獎。 */
import { SHRINE } from '../config/biomes';
import { COLLECT, COOLDOWN, EX_CAP, EX_RULE, GROWTH, LEVELUP, SUSTAIN, TRAITS, OVERLEVEL, PLAYER, type Cap } from '../config/balance';
import { BLESSINGS, BLESSING_MAP, PASSIVES, PASSIVE_MAP, PASSIVE_MAX, OATH_FULL, passiveCap, EX_KEYS, type ExKey, type PassiveId, type RawBonus } from '../config/passives';
import { OVER_CD_MUL, OVER_CD_STEPS, WEAPONS, WEAPON_MAP, WEAPON_MAX, type StatDelta, type WeaponDef, type WeaponId } from '../config/weapons';
import { PICKUPS } from '../config/pickups';
import { PVP } from '../config/pvp';
import type { Choice, DamageRow, PassiveInst, PlayerStats, WeaponInst, WStat } from './contracts';
import { boss60, heal } from './combat';
import { areaMult, calcCooldown, chestWeights, diminish, moveSpeed, overlevelDmgMult, capCurve, xpToNextLevel } from './math';
import { SET, schoolOf, type Mods } from '../config/schools';
import { allSets, ampBoost, guardCut, guardHp, modsFor, noMods, setPowerOf } from './schools';
import { returnPassive, returnWeapon } from './boons';
import { fxMul } from '../config/multiFx';
import { poolOf, putEvolved, putShared } from './team';
import { say } from './coop';
import { emit, emptyRaw, type AutoPlan, type World } from './world';

// ── 屬性彙算 ──────────────────────────────────────────────
function addRaw(to: RawBonus, from: Partial<RawBonus>, mul: number): void {
  for (const k in from) { const key = k as keyof RawBonus; to[key] += (from[key] ?? 0) * mul; }
}
/** 第二批被動：原始累積值 → 生效值 */
export function exStats(raw: RawBonus): Record<ExKey, number> {
  const out = {} as Record<ExKey, number>, cap = EX_CAP as unknown as Record<string, Cap>, knee = GROWTH.ex as unknown as Record<string, number>;
  for (const k of EX_KEYS) out[k] = cap[k] ? capCurve(raw[k], cap[k]) : knee[k] ? diminish(raw[k], knee[k]) : raw[k];
  return out;
}
/** 持有種類數；合體後的英靈軍團算兩種 */
export const kindsOf = (w: World): { w: number; p: number } => ({ w: w.weapons.length + (w.weapons.some((i) => i.evolved && i.def.evo.partner) ? 1 : 0), p: w.passives.length });
/** 目前有效的被動（扣掉被逆編輯者封印的） */
export const activePassives = (w: World): PassiveInst[] => (w.offT > w.time ? w.passives.filter((p) => (p.offUntil ?? 0) <= w.time) : w.passives);
export function refreshStats(w: World): void {
  const raw = emptyRaw();
  const own = activePassives(w);
  for (const p of w.passives) p.level = Math.min(p.level, passiveCap(p.id));
  for (const p of own) {
    const d = PASSIVE_MAP[p.id];
    addRaw(raw, d.per, p.level);
    if (d.at) for (const lv in d.at) if (p.level >= Number(lv)) addRaw(raw, d.at[lv as unknown as number], 1);
    if (d.overEvery && p.level > PASSIVE_MAX) addRaw(raw, d.overEvery.give, Math.floor((p.level - PASSIVE_MAX) / d.overEvery.n));
  }
  for (const [id, n] of w.blessings) addRaw(raw, BLESSING_MAP[id].give, n);
  // 收藏加成：種類越多越強
  const kinds = kindsOf(w); raw.dmg += COLLECT.dmg * Math.max(0, kinds.w - COLLECT.from) + raw.collect * (kinds.w + kinds.p); raw.hp += COLLECT.hp * Math.max(0, kinds.p - COLLECT.from);
  w.raw = raw;
  w.sets = allSets(poolOf(w), setPowerOf(own));
  const s = w.player.stats, oldMax = s.maxHp, G = GROWTH.raw;
  s.ex = exStats(raw);
  const am = areaMult(raw.area);
  // 綠色符文與其他範圍加成相乘，不受其上限稀釋
  s.areaMult = am * (w.time < w.wideT ? SHRINE.range : 1) * fxMul(w.fx, 'reach');
  s.dmgMult = 1 + diminish(raw.dmg, G.dmg);
  s.critRate = PLAYER.critRate + raw.crit; s.critMult = PLAYER.critMult;
  s.projSpeed = 1 + Math.min(1, raw.projSpeed); s.amount = raw.amount; s.pierce = raw.pierce; s.armor = capCurve(raw.armor, SUSTAIN.armor);
  s.durMult = 1 + Math.min(2, raw.dur); s.moveSpeed = moveSpeed(PLAYER.speed, raw.move) * fxMul(w.fx, 'cmove') * fxMul(w.fx, 'pmove'); s.maxHp = PLAYER.hp * (1 + diminish(raw.hp, G.hp)) * (1 + guardHp(w.sets));
  s.haste = (1 + diminish(raw.haste, G.haste)) * fxMul(w.fx, 'reach') - 1; s.kbMult = 1 + Math.min(2, raw.kb); s.leech = raw.leech;
  s.luck = diminish(raw.luck, G.luck); s.xpMult = 1 + diminish(raw.xp, G.xp); s.regenFlat = capCurve(raw.regen, SUSTAIN.regenFlat) * w.diff.heal; s.regenPct = capCurve(raw.regenPct, SUSTAIN.regenPct) * w.diff.heal; s.pickupRadius = PLAYER.pickup;
  s.bossDmg = diminish(raw.bossDmg, G.bossDmg); s.execDmg = diminish(raw.exec, G.exec); s.rage = diminish(raw.rage, G.rage);
  s.dodge = capCurve(raw.dodge, TRAITS.dodge); s.ccRes = capCurve(raw.tough, TRAITS.tough); s.iframe = PLAYER.iframe * (1 + s.ccRes * TRAITS.toughIframe);
  s.cut = 1 - (1 - guardCut(w.sets)) * (1 - capCurve(raw.share * w.weapons.filter((i) => schoolOf(i.id) === 'summon').length, EX_CAP.share));
  if (s.maxHp !== oldMax) w.player.hp = Math.min(s.maxHp, w.player.hp * (s.maxHp / oldMax));
  for (const i of w.weapons) computeWeapon(w, i);
}
function applyDelta(s: WStat, d: StatDelta): void {
  for (const k in d) {
    const key = k as keyof WStat, v = d[key] as number;
    if (key === 'count' || key === 'pierce') s[key] += v; else s[key] *= v;
  }
}
/** 由 config 複製出執行期數值，永不回寫 config */
export function computeWeapon(w: World, i: WeaponInst): void {
  const m = modsFor(w.weapons, activePassives(w), i.id, w.player.stats.armor, w.sets), r = weaponStatsFor(i.def, i.level, i.evolved, w.player.stats, m, ampBoost(w.sets));
  i.s = r.s; i.p = r.p; i.mCrit = m.crit; i.mBoss = m.boss;
}
const NO_MODS = noMods();
/** 增幅流派會放大的參數 */
const BOOSTED = ['haste', 'crit', 'vuln', 'auraHaste', 'auraCrit', 'mark', 'brittle', 'shockVuln', 'songHaste', 'songCrit'];
/** 依等級、是否進化與玩家屬性算出武器數值（純函式，圖鑑與升級詳情也用它） */
export function weaponStatsFor(d: WeaponDef, level: number, evolved: boolean, st: PlayerStats, m: Mods = NO_MODS, boost = 1): { s: WStat; p: Record<string, number> } {
  const s: WStat = { ...d.base }, minion = schoolOf(d.id) === 'summon', X = st.ex;
  for (let l = 0; l < Math.min(level, WEAPON_MAX) - 1; l++) applyDelta(s, d.levels[l]);
  const p = { ...d.p };
  if (evolved) { applyDelta(s, d.evo.mul); Object.assign(p, d.evo.p); }
  if (boost !== 1) for (const k of BOOSTED) if (p[k]) p[k] *= boost;
  const over = Math.max(0, level - WEAPON_MAX), ms = Math.floor(over / OVERLEVEL.milestone);
  s.dmg *= overlevelDmgMult(over) * st.dmgMult * (1 + m.dmg + (minion ? X.minion : 0)) * (1 + X.heft * Math.min(1, d.base.cd / EX_RULE.heftFull));
  const ar = (1 + OVERLEVEL.areaPerMilestone * Math.min(ms, OVERLEVEL.areaMilestones)) * st.areaMult * (1 + m.area);
  s.radius *= ar;
  if (d.id === 'holy_shield' || d.id === 'flail_chain' || d.id === 'blood_whip' || d.id === 'twin_scythes' || d.id === 'dawn_beam') s.range *= Math.sqrt(ar);
  let count = s.count + m.count + (minion ? X.minionCount : 0);
  if (d.maxCount > 1) count += st.amount + Math.min(ms, OVERLEVEL.countMilestones) * OVERLEVEL.countPerMilestone;
  else s.dmg *= 1 + 0.12 * st.amount;
  if (count > d.maxCount) { s.dmg *= count / d.maxCount; count = d.maxCount; }
  s.count = Math.round(count);
  s.pierce += st.pierce + m.pierce; if (s.speed >= 20) s.speed *= st.projSpeed * (1 + m.speed); else s.speed *= st.projSpeed; s.dur *= st.durMult * (1 + m.dur);
  const cd = s.cd * Math.pow(OVER_CD_MUL, Math.min(over, OVER_CD_STEPS));
  const hs = st.haste + m.haste + (minion ? X.minionHaste : 0);
  s.cd = calcCooldown(cd, hs);
  s.tick = Math.max(COOLDOWN.floorAbs, calcCooldown(s.tick, hs * 0.5));
  return { s, p };
}

// ── 取得與升級 ────────────────────────────────────────────
/** 正式持有的裝備（不含符文石借來的） */
export const findWeapon = (w: World, id: string): WeaponInst | undefined => w.weapons.find((x) => x.id === id && !x.temp);
export const findPassive = (w: World, id: string): PassiveInst | undefined => w.passives.find((x) => x.id === id && !x.temp);
export function grantWeapon(w: World, id: WeaponId): WeaponInst {
  let i = findWeapon(w, id);
  if (i) { i.level++; putShared(w, id); }
  else {
    i = newWeapon(w, id); if (w.pvp || w.host?.pvp) i.level = PVP.newLv; returnWeapon2(w, id); w.weapons.push(i); putShared(w, id, i.level);
  }
  refreshStats(w);
  return i;
}
/** 借用中的同一件被正式取得：收回借用品，正式品從 Lv.1 開始 */
function returnWeapon2(w: World, id: string): void { if (w.weapons.some((x) => x.temp && x.id === id)) returnWeapon(w); }
export function newWeapon(w: World, id: WeaponId): WeaponInst {
  const def = WEAPON_MAP[id];
  return { def, id, level: 1, evolved: false, cdT: 0.25, t: 0, seq: 0, n: 0, s: { ...def.base }, p: { ...def.p }, dmgDone: 0, kills: 0, gotAt: w.time, bossDmg: 0, bossAt: w.stats.bossTime, bossRing: new Array<number>(60).fill(0), bossStamp: new Array<number>(60).fill(-1) };
}
export function grantPassive(w: World, id: PassiveId): void {
  const p = findPassive(w, id);
  if (!p || p.level < passiveCap(id)) putShared(w, id);
  if (p) p.level = Math.min(p.level + 1, passiveCap(id)); else { if (w.passives.some((x) => x.temp && x.id === id)) returnPassive(w); w.passives.push({ id, level: 1 }); }
  refreshStats(w);
}
export function grantBlessing(w: World, id: string): void { w.blessings.set(id, (w.blessings.get(id) ?? 0) + 1); refreshStats(w); }

// ── 進化 ──────────────────────────────────────────────────
export function canEvolve(w: World, i: WeaponInst): boolean {
  if (i.temp || i.evolved || i.level < WEAPON_MAX || i.def.fusesInto) return false;
  const e = i.def.evo;
  if (e.partner) { const o = findWeapon(w, e.partner); return !!o && o.level >= WEAPON_MAX; }
  return !!e.passive && !!findPassive(w, e.passive);
}
export function evolve(w: World, i: WeaponInst): boolean {
  if (!canEvolve(w, i)) return false;
  const e = i.def.evo;
  if (e.partner) {
    const o = findWeapon(w, e.partner) as WeaponInst;
    // 合體：移除素材；超出 Lv.5 的投資轉移給合體武器
    i.level += o.level - WEAPON_MAX;
    w.retired.push({ ...rowOf(w, o), ring: { bossRing: o.bossRing.slice(), bossStamp: o.bossStamp.slice() } });
    w.weapons.splice(w.weapons.indexOf(o), 1);
    w.consumed.add(o.id);
    for (const p of w.projectiles.live) if (p.src === o) p.alive = false;
    for (const z of w.zones.live) if (z.src === o) z.alive = false;
  }
  i.evolved = true; i.cdT = 0; i.t = 0; i.n = 0; putEvolved(w, i.id);
  for (const p of w.projectiles.live) if (p.src === i) p.alive = false;
  w.companions = w.companions.filter((c) => w.weapons.includes(c.src) && c.src !== i);
  w.stats.evolutions++;
  refreshStats(w);
  emit(w, 'evolve', w.player.x, w.player.y, 0, 0, 0, 0, e.name);
  return true;
}
export const weaponName = (i: WeaponInst): string => (i.evolved ? i.def.evo.name : i.def.name);
const rowOf = (w: World, i: WeaponInst): DamageRow => ({ id: i.id, name: weaponName(i), evolved: i.evolved, level: i.level, dmg: i.dmgDone, dps: 0, kills: i.kills, bossDmg: i.bossDmg, bossDps: 0, boss60: boss60(w, i), ownDps: i.dmgDone / Math.max(1, w.time - i.gotAt), ownBossDps: i.bossDmg / Math.max(1, w.stats.bossTime - i.bossAt) });
/** 傷害帳本。黃色符文石借來的武器不列入（舊存檔裡的借用紀錄也略過）。dps／bossDps 的分母一律是整局時間／整局首領在場時間，因此各列相加必等於總 DPS */
export function damageRows(w: World): DamageRow[] {
  const T = Math.max(1, w.time), B = Math.max(1, w.stats.bossTime);
  const rows = [...w.weapons.filter((i) => !i.temp).map((i) => rowOf(w, i)), ...w.retired.filter((r) => !r.loan).map((r) => ({ ...r, boss60: r.ring ? boss60(w, r.ring) : 0 }))];
  for (const r of rows) { r.dps = r.dmg / T; r.bossDps = r.bossDmg / B; }
  return rows.sort((a, b) => b.dmg - a.dmg);
}

// ── 選項產生 ──────────────────────────────────────────────
const PCT: Record<string, string> = { dmg: '傷害', radius: '範圍', range: '距離', dur: '持續', speed: '速度', kb: '擊退' };
export function describeDelta(d: StatDelta): string {
  const out: string[] = [];
  for (const k in d) {
    const v = d[k as keyof WStat] as number;
    if (k === 'count') out.push(`數量 +${v}`);
    else if (k === 'pierce') out.push(`穿透 +${v}`);
    else if (k === 'cd') out.push(`冷卻 −${Math.round((1 - v) * 100)}%`);
    else if (k === 'tick') out.push(`打擊頻率 +${Math.round((1 / v - 1) * 100)}%`);
    else out.push(`${PCT[k]} +${Math.round((v - 1) * 100)}%`);
  }
  return out.join('、');
}

export function weaponChoice(w: World, id: WeaponId): Choice {
  const d = WEAPON_MAP[id], o = findWeapon(w, id), to = o ? o.level + 1 : w.pvp || w.host?.pvp ? PVP.newLv : 1;
  let desc: string;
  if (!o) desc = d.desc;
  else if (to <= WEAPON_MAX) desc = describeDelta(d.levels[to - 2]);
  else {
    const over = to - WEAPON_MAX;
    desc = `傷害 +${Math.round(OVERLEVEL.dmgPer * 100)}%、冷卻微降` + (over % OVERLEVEL.milestone === 0 ? '；里程碑：範圍與數量提升' : '');
  }
  const partner = d.evo.partner ? findWeapon(w, d.evo.partner) : undefined;
  const pair = d.evo.partner ? !!partner && partner.level >= WEAPON_MAX : !!findPassive(w, d.evo.passive as string);
  return {
    kind: 'weapon', id, name: o ? weaponName(o) : d.name, desc, isNew: !o, toLevel: to,
    tag: !o ? (to > 1 ? `新武器 Lv.${to}` : '新武器') : to > WEAPON_MAX ? `超限 +${to - WEAPON_MAX}` : `Lv.${to}`,
    enablesEvo: to === WEAPON_MAX && pair && !o?.evolved ? d.evo.name : null,
  };
}
export function passiveChoice(w: World, id: PassiveId): Choice {
  const d = PASSIVE_MAP[id], o = findPassive(w, id), to = (o?.level ?? 0) + 1;
  const ready = !o ? w.weapons.find((i) => !i.temp && !i.evolved && i.level >= WEAPON_MAX && i.def.evo.passive === id) : undefined;
  return {
    kind: 'passive', id, name: d.name, desc: d.desc, isNew: !o, toLevel: to,
    tag: !o ? '新被動' : id === 'undying_oath' && to >= OATH_FULL ? '5+1 圓滿' : to > PASSIVE_MAX ? `超限 +${to - PASSIVE_MAX}${to >= passiveCap(id) ? '（MAX）' : ''}` : `Lv.${to}`, enablesEvo: ready ? ready.def.evo.name : null,
  };
}
export function blessingChoice(w: World, id: string): Choice {
  const d = BLESSING_MAP[id], n = (w.blessings.get(id) ?? 0) + 1;
  return { kind: 'blessing', id, name: d.name, desc: d.desc, tag: `第 ${n} 層`, isNew: false, toLevel: n, enablesEvo: null };
}
interface Cand { c: Choice; w: number }
export function candidates(w: World, ownedOnly = false): Cand[] {
  const W = LEVELUP.weight, out: Cand[] = [], newW: Cand[] = [], newP: Cand[] = [];
  const openW = !ownedOnly, openP = !ownedOnly;
  for (const d of WEAPONS) {
    if (w.consumed.has(d.id) || w.banished.has(d.id)) continue;
    const o = findWeapon(w, d.id);
    if (o) {
      const wt = o.level < WEAPON_MAX ? W.ownedWeapon : o.evolved ? W.overEvolved : W.unevolvedOver;
      out.push({ c: weaponChoice(w, d.id), w: wt });
    } else if (openW && !w.team?.taken.has(d.id)) {
      const partner = d.evo.partner ? findWeapon(w, d.evo.partner) : undefined;
      if (partner) out.push({ c: weaponChoice(w, d.id), w: W.evoMissing * (0.4 + 0.12 * Math.min(5, partner.level)) });
      else newW.push({ c: weaponChoice(w, d.id), w: (d.evo.passive && findPassive(w, d.evo.passive) ? W.pairedWeapon : 1) * lean(w, d.id) });
    }
  }
  for (const d of PASSIVES) {
    if (w.banished.has(d.id) || ((w.pvp || w.host?.pvp) && d.id === 'undying_oath')) continue; // 對戰不會抽到不滅誓約
    const o = findPassive(w, d.id);
    const need = w.weapons.filter((i) => !i.temp && !i.evolved && i.def.evo.passive === d.id).reduce((m, i) => Math.max(m, i.level), 0);
    if (o) { if (o.level < passiveCap(d.id)) out.push({ c: passiveChoice(w, d.id), w: o.level < PASSIVE_MAX ? W.ownedPassive * (need ? W.evoPassiveBoost : 1) : d.id === 'undying_oath' ? W.ownedPassive : W.overPassive }); }
    else if (openP) {
      if (need) out.push({ c: passiveChoice(w, d.id), w: W.evoMissing * (0.3 + 0.14 * Math.min(5, need)) });
      else newP.push({ c: passiveChoice(w, d.id), w: lean(w, d.id) });
    }
  }
  spread(newW, W.newWeaponGroup, out); spread(newP, W.newPassiveGroup, out);
  if (w.level >= LEVELUP.blessLevel) for (const b of BLESSINGS) out.push({ c: blessingChoice(w, b.id), w: W.blessing });
  return out;
}
/** 已有 2 件以上的流派：同流派新裝備較容易出現 */
const lean = (w: World, id: string): number => { const s = schoolOf(id); return s && w.sets[s].n >= 2 ? SET.weight : 1; };
function spread(src: Cand[], total: number, out: Cand[]): void {
  const sum = src.reduce((a, c) => a + c.w, 0) || 1;
  for (const c of src) { c.w = (c.w / sum) * total; out.push(c); }
}
function pick(w: World, pool: Cand[]): Choice | null {
  let sum = 0;
  for (const c of pool) sum += c.w;
  if (sum <= 0) return null;
  let r = w.rng.next() * sum;
  for (let i = 0; i < pool.length; i++) if ((r -= pool[i].w) < 0 || i === pool.length - 1) return pool.splice(i, 1)[0].c;
  return null;
}
export function rollChoices(w: World, n = LEVELUP.choices): Choice[] {
  const pool = candidates(w), out: Choice[] = [];
  while (out.length < n) {
    const c = pick(w, pool);
    if (!c) break;
    out.push(c);
  }
  // 全數被排除等極端情況：以祝福補滿
  if (!out.length || w.level >= LEVELUP.blessLevel) for (const b of BLESSINGS) if (out.length < n && !out.some((o) => o.id === b.id)) out.push(blessingChoice(w, b.id));
  return out;
}

// ── 升級流程 ──────────────────────────────────────────────
export function addXp(w: World, v: number): void {
  if (!Number.isFinite(v) || v <= 0) return;
  if (w.pvp) v *= PVP.xp;
  w.xp += v; w.stats.xpGained += v;
  while (w.xp >= w.xpNext) {
    w.xp -= w.xpNext; w.level++; w.pendingLevels++;
    w.xpNext = xpToNextLevel(w.level);
    if (w.level % LEVELUP.rerollEveryLevels === 0) { w.rerolls++; w.banishes++; }
  }
}
/** tick 結尾呼叫：依序處理寶箱與升級，切換 phase 以凍結模擬 */
export function settlePhase(w: World): void {
  if (w.phase !== 'playing' || w.pvp?.on) return; // 決鬥中不跳選牌，離場後再補
  if (w.chestQueue > 0) { w.chestQueue--; openChest(w); return; }
  // 達門檻且玩家開啟志願：不彈窗，直接依志願處理
  while (w.pendingLevels > 0 && autoActive(w)) { w.pendingLevels--; w.choices = rollChoices(w, LEVELUP.autoChoices); trackOffers(w, w.choices); autoResolve(w); w.choices = []; }
  if (w.pendingLevels > 0) {
    w.pendingLevels--; w.choices = rollChoices(w); trackOffers(w, w.choices); w.phase = 'levelup';
    emit(w, 'levelup', w.player.x, w.player.y, w.level);
  }
}
/** 跳過回血目前能回復的比例：短時間連續使用會越回越少 */
export const skipFatigue = (w: World): number => Math.max(0, w.healFat - (w.time - w.healFatT) / LEVELUP.skipRecover);
export const skipPct = (w: World): number => LEVELUP.skipHealPct * Math.pow(LEVELUP.skipDecay, skipFatigue(w));
function skipHeal(w: World): number { const k = skipPct(w), n = skipFatigue(w); w.healFat = n + 1; w.healFatT = w.time; heal(w, w.player.stats.maxHp * k); if (w.coop) say(w, { k: 'heal', v: k }); return k; }
// ── 依比例自動升級 ──
export const itemLevel = (w: World, id: string): number => findWeapon(w, id)?.level ?? findPassive(w, id)?.level ?? w.blessings.get(id) ?? 0;
export const ratioOf = (A: AutoPlan, id: string): number => Math.max(0.01, A.ratio?.[id] ?? 1);
/** 還能繼續升、會參與比例計算的志願 */
export const ratioItems = (w: World, A: AutoPlan): string[] => A.list.filter((id) => { const o = findPassive(w, id); return !w.consumed.has(id as WeaponId) && !(o && o.level >= passiveCap(id as PassiveId)) && (itemLevel(w, id) > 0 || (A.takeNew && !w.banished.has(id))); });
/** 越小越該升：升完之後的等級 ÷ 比例；同分時志願順序在前者優先 */
const ratioDebt = (w: World, A: AutoPlan, id: string, order: number): number => (itemLevel(w, id) + 1) / ratioOf(A, id) + order * 1e-6;
/** 依目前總等級換算出這一項的目標等級 */
export function ratioGoal(w: World, A: AutoPlan, id: string, extra = 0): number { let lv = extra, sum = 0; for (const x of ratioItems(w, A)) { lv += itemLevel(w, x); sum += ratioOf(A, x); } return sum > 0 ? (lv * ratioOf(A, id)) / sum : 0; }
/** 某一項落後到快要超出容許誤差、又沒被抽到時，把它換進最後一個選項 */
function fillLag(w: World, A: AutoPlan): void {
  let id = '', v = Infinity;
  ratioItems(w, A).forEach((x, k) => { const d = ratioDebt(w, A, x, k); if (d < v) { v = d; id = x; } });
  if (!id || w.choices.some((c) => c.id === id) || itemLevel(w, id) >= ratioGoal(w, A, id) * (1 - LEVELUP.ratioErr) - LEVELUP.ratioPad * 0.4) return;
  const c = candidates(w).find((x) => x.c.id === id); if (c && w.choices.length) w.choices[w.choices.length - 1] = c.c;
}
/** 再升一級是否會超出容許誤差（目標的 20% 再加 5 級） */
const ratioOver = (w: World, A: AutoPlan, id: string): boolean => itemLevel(w, id) + 1 > ratioGoal(w, A, id, 1) * (1 + LEVELUP.ratioErr) + LEVELUP.ratioPad;
/** 是否正在使用志願自動升級 */
export const autoActive = (w: World): boolean => !!w.auto?.on && w.level >= LEVELUP.autoLevel;
/**
 * 依志願處理一次升級（先抽出 autoChoices 個選項再挑）：
 * 低血量先回血 → 選項中志願最高者（依比例模式則是離目標比例最遠者）→ 排除不要的新裝備／重抽再試 → 已持有的其他項目 → 直接強化任一已持有項目 → 回血。
 */
export function autoResolve(w: World): void {
  const A = w.auto!, p = w.player, done = (c: Choice, why = ''): void => {
    if (c.isNew && (c.kind === 'weapon' || c.kind === 'passive')) w.stats.picks[c.id] = (w.stats.picks[c.id] ?? 0) + 1;
    applyChoice(w, c); emit(w, 'autoUp', p.x, p.y, 0, 0, 0, 0, `${c.id}|${c.name}|${c.tag}${why}`);
  };
  const rest = (): void => { const k = skipHeal(w); emit(w, 'autoUp', p.x, p.y, 0, 0, 0, 0, `heal|回復 ${Math.round(k * 100)}% 生命|`); };
  if (A.healAt > 0 && p.hp <= p.stats.maxHp * A.healAt) { rest(); return; }
  const rank = new Map(A.list.map((id, k) => [id, k]));
  if (A.byRatio) fillLag(w, A);
  for (let t = 0; t < 40; t++) {
    let best: Choice | null = null, br = Infinity;
    for (const c of w.choices) { const r = rank.get(c.id); if (r === undefined || (c.isNew && !A.takeNew)) continue; const v = A.byRatio ? ratioDebt(w, A, c.id, r) : r; if (v < br) { br = v; best = c; } }
    // 依比例：眼前最好的選擇也會超出誤差時，先用重抽找落後的項目，抽完才勉強接受
    if (best && !(A.byRatio && A.reroll && w.rerolls > 0 && ratioOver(w, A, best.id))) { done(best); return; }
    const junk = A.banish ? w.choices.findIndex((c) => c.isNew && !rank.has(c.id)) : -1;
    if (junk >= 0 && w.banishes > 0 && banish(w, junk)) continue;
    if (!A.reroll || w.rerolls <= 0 || !rank.size) break;
    w.rerolls--; w.choices = rollChoices(w, LEVELUP.autoChoices); trackOffers(w, w.choices);
  }
  if (A.others) {
    const own = w.choices.find((c) => c.enablesEvo && !c.isNew) ?? w.choices.find((c) => !c.isNew && c.kind !== 'blessing') ?? w.choices.find((c) => !c.isNew);
    // 三個選項都是不要的新裝備時，改抽一個已持有項目，不浪費這次升級
    const pool = candidates(w, true), gear = pool.filter((x) => x.c.kind !== 'blessing');
    const c = own ?? pick(w, gear.length ? gear : pool);
    if (c) { done(c, '（備案）'); return; }
  }
  rest();
}
export function applyChoice(w: World, c: Choice): void {
  if (c.kind === 'weapon') grantWeapon(w, c.id as WeaponId);
  else if (c.kind === 'passive') grantPassive(w, c.id as PassiveId);
  else if (c.kind === 'blessing') grantBlessing(w, c.id);
  else { const i = findWeapon(w, c.id); if (i) evolve(w, i); }
}
function resume(w: World): void { w.choices = []; w.chest = null; w.phase = 'playing'; settlePhase(w); }
export function chooseLevelUp(w: World, idx: number): boolean {
  const c = w.choices[idx];
  if (w.phase !== 'levelup' || !c) return false;
  if (c.isNew && (c.kind === 'weapon' || c.kind === 'passive')) w.stats.picks[c.id] = (w.stats.picks[c.id] ?? 0) + 1;
  applyChoice(w, c); resume(w);
  return true;
}
export function rerollChoices(w: World): boolean {
  if (w.phase !== 'levelup' || !(w.cheats.freeRoll || w.rerolls > 0)) return false;
  if (!w.cheats.freeRoll) w.rerolls--; w.choices = rollChoices(w); trackOffers(w, w.choices);
  return true;
}
/** 排除：該項本局不再出現（已持有者不可排除，避免鎖死成長） */
export function banishChoice(w: World, idx: number): boolean {
  return w.phase === 'levelup' && banish(w, idx);
}
function banish(w: World, idx: number): boolean {
  const c = w.choices[idx];
  if (!(w.cheats.freeRoll || w.banishes > 0) || !c || !c.isNew) return false;
  if (!w.cheats.freeRoll) w.banishes--; w.banished.add(c.id);
  const keep = w.choices.filter((_, i) => i !== idx);
  const pool = candidates(w).filter((x) => !keep.some((k) => k.id === x.c.id));
  const n = pick(w, pool);
  w.choices = w.choices.map((o, i) => (i === idx ? n ?? blessingChoice(w, BLESSINGS[0].id) : o));
  trackOffers(w, [w.choices[idx]]);
  return true;
}
function trackOffers(w: World, cs: Choice[]): void {
  for (const c of cs) if (c.isNew && (c.kind === 'weapon' || c.kind === 'passive')) w.stats.offers[c.id] = (w.stats.offers[c.id] ?? 0) + 1;
}
export function skipLevelUp(w: World): boolean {
  if (w.phase !== 'levelup') return false;
  skipHeal(w);
  resume(w);
  return true;
}

// ── 寶箱 ──────────────────────────────────────────────────
export function rollChestTier(w: World): 1 | 3 | 5 {
  // 對戰：獎數只看種子與第幾個寶箱（不看幸運），所有人相同
  const P = w.pvp, c = chestWeights(P ? 0 : Math.max(w.player.stats.luck, (w.coop ?? w.host?.coop)?.luck ?? 0)), r = (P ? ((Math.imul(w.seed ^ (++P.chests * 0x5bd1e995), 0x9e3779b1) >>> 8) % 10007) / 10007 : w.rng.next()) * (c.one + c.three + c.five);
  return r < c.five ? 5 : r < c.five + c.three ? 3 : 1;
}
export function openChest(w: World, force?: 1 | 3 | 5): void {
  const tier = force ?? w.coop?.tiers.shift() ?? rollChestTier(w), prizes: { choice: Choice }[] = [];
  for (let k = 0; k < tier; k++) {
    const ready = w.weapons.find((i) => canEvolve(w, i));
    let c: Choice | null;
    if (ready) c = { kind: 'evolve', id: ready.id, name: ready.def.evo.name, desc: ready.def.evo.desc, tag: ready.def.evo.partner ? '合體超武' : '超武進化', isNew: true, toLevel: ready.level, enablesEvo: null };
    else c = pick(w, candidates(w, true)) ?? blessingChoice(w, BLESSINGS[w.rng.int(BLESSINGS.length)].id);
    applyChoice(w, c); prizes.push({ choice: c });
  }
  heal(w, w.player.stats.maxHp * PICKUPS.chestHeal);
  w.stats.chests++; w.chest = { tier, prizes }; w.phase = 'chest';
  emit(w, 'chestOpen', w.player.x, w.player.y, tier);
}
export function closeChest(w: World): void { if (w.phase === 'chest') resume(w); }
