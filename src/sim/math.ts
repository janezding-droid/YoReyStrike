/** 純公式模組：所有輸入皆先消毒，保證不產生 NaN / Infinity / 負冷卻。 */
import { AREA, ARMOR, CHEST, COOLDOWN, CRIT, EARLY_EASE, GROWTH, KNOCKBACK, MOVE, OVERLEVEL, SCALING as S, XP } from '../config/balance';

const BIG = 1e15;
export const fin = (v: number, d = 0): number => (Number.isFinite(v) ? v : v === Infinity ? BIG : d);
export const clamp = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v);
const cap = (v: number): number => Math.min(BIG, fin(v));
const pos = (v: number): number => Math.min(BIG, Math.max(0, fin(v)));
export const TAU = Math.PI * 2;
export function angDiff(a: number, b: number): number {
  let d = (a - b) % TAU;
  if (d > Math.PI) d -= TAU; else if (d < -Math.PI) d += TAU;
  return d;
}

export function xpToNextLevel(level: number): number {
  const L = Math.max(1, Math.floor(pos(level)));
  const { early: e, mid: m, late: l } = XP;
  if (L <= 5) return e.base + e.step * (L - 1);
  if (L <= 20) return Math.floor(m.base + m.lin * (L - 5) + m.quad * (L - 5) ** 2);
  return Math.floor(cap(l.base + l.lin * (L - 20) + l.mul * Math.pow(L - 20, l.pow)));
}
export const xpValueMult = (min: number): number => { const m = pos(min); return cap(1 + XP.valuePerMin * m + XP.valueQuad * m * m); };
/** 前期緩和倍率：from → 1 */
export const earlyEase = (min: number, from: number): number => from + (1 - from) * Math.min(1, pos(min) / EARLY_EASE.minutes);
export function hpMult(min: number): number {
  const m = Math.min(5000, pos(min));
  return cap(earlyEase(m, EARLY_EASE.hp) * (1 + S.hpLin * m + S.hpQuad * m * m) * Math.pow(S.hpExp, Math.max(0, m - S.hpExpFrom)) * Math.pow(S.hpLate, Math.max(0, m - S.hpLateFrom)));
}
export const dmgMult = (min: number): number => { const m = pos(min); return cap(earlyEase(m, EARLY_EASE.dmg) * (1 + S.dmgLin * m + S.dmgPow * Math.pow(m, S.dmgExp))); };
export const spdMult = (min: number): number => 1 + S.spdMax * (1 - Math.exp(-pos(min) / S.spdTau));
export const spawnRate = (min: number): number => {
  const m = pos(min);
  return Math.min(S.spawnMax, earlyEase(m, EARLY_EASE.spawn) * (S.spawnBase + S.spawnLin * m + S.spawnPow * Math.pow(m, S.spawnExp)));
};
/** k：第幾位首領（1-based） */
export function bossHp(k: number, min: number): number {
  const n = Math.min(5000, Math.max(1, pos(k)));
  const ease = n <= 1 ? S.firstBossEase : 1;
  return cap((S.bossBase + S.bossPer * n) * Math.pow(hpMult(min), S.bossTimePow) * Math.pow(S.bossGrow, Math.max(0, n - S.bossGrowFrom)) * ease);
}
export function mitigate(raw: number, armor: number): number {
  const d = Math.max(ARMOR.minDenom, ARMOR.k + fin(armor));
  return Math.max(1, pos(raw) * (ARMOR.k / d));
}
export function calcCooldown(baseCd: number, haste: number): number {
  const b = pos(baseCd);
  return Math.max(COOLDOWN.floorAbs, b * COOLDOWN.floorPct, b / (1 + pos(haste)));
}
export const critRateOf = (raw: number): number => clamp(fin(raw), 0, 1);
/** 高疊層遞減：knee 以內線性，之後對數成長（在 knee 處連續且斜率相同） */
export const diminish = (raw: number, knee: number): number => { const v = pos(raw); return v <= knee ? v : knee * (1 + Math.log(v / knee)); };
export const critMultOf = (raw: number, base: number): number => cap(Math.max(1, fin(base, 1)) + diminish(Math.max(0, pos(raw) - 1), GROWTH.critKnee) * CRIT.overflowToMult);
export const critTierOf = (raw: number): 1 | 2 | 3 => (raw >= CRIT.tier3 ? 3 : raw >= CRIT.tier2 ? 2 : 1);
export function calcCrit(raw: number, base = 1.6): { rate: number; mult: number; tier: number } {
  return { rate: critRateOf(raw), mult: critMultOf(raw, base), tier: critTierOf(fin(raw)) };
}
/** 漸近上限：raw 越大越接近 max，但永不超過 */
export const softCap = (raw: number, max: number, tau: number): number => max * (1 - Math.exp(-pos(raw) / Math.max(1e-9, tau)));
export const overlevelDmgMult = (over: number): number => cap(1 + OVERLEVEL.dmgPer * diminish(over, GROWTH.weaponKnee));
export const moveSpeed = (base: number, bonus: number): number => pos(base) * (1 + MOVE.gain * (1 - Math.exp(-pos(bonus) / MOVE.tau)));
/** 範圍漸近上限；溢出部分轉為傷害乘數 */
export const areaMult = (bonus: number): number => 1 + AREA.softMax * (1 - Math.exp(-pos(bonus) / AREA.tau));
export const areaOverflowDmg = (bonus: number, mult = areaMult(bonus)): number => 1 + AREA.overflowToDmg * diminish(Math.max(0, pos(bonus) - (mult - 1)), GROWTH.areaDmgKnee);
export const knockbackImpulse = (kb: number, resist: number, mass: number): number =>
  (pos(kb) * (1 - clamp(fin(resist), 0, KNOCKBACK.maxResist))) / Math.sqrt(Math.max(KNOCKBACK.minMass, fin(mass, 1)));
export function chestWeights(luck: number): { one: number; three: number; five: number } {
  const l = pos(luck);
  return {
    one: Math.max(CHEST.one[2], CHEST.one[0] + l * CHEST.one[1]),
    three: CHEST.three[0] + l * CHEST.three[1], five: CHEST.five[0] + l * CHEST.five[1],
  };
}
