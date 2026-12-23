import { describe, expect, it } from 'vitest';
import * as M from '../src/sim/math';

const EX = [0, -1, -1e9, 0.001, 1, 5, 20, 60, 1000, 1e6, 1e12, NaN, Infinity, -Infinity];
const ok = (v: number): void => { expect(Number.isFinite(v)).toBe(true); };

describe('公式防護', () => {
  it('單參數公式在極端輸入下皆有限且非負', () => {
    for (const f of [M.xpToNextLevel, M.xpValueMult, M.hpMult, M.dmgMult, M.spdMult, M.spawnRate, M.overlevelDmgMult, M.areaMult, M.areaOverflowDmg, M.critRateOf])
      for (const v of EX) { ok(f(v)); expect(f(v)).toBeGreaterThanOrEqual(0); }
  });
  it('雙參數公式在極端輸入下皆有限', () => {
    for (const a of EX) for (const b of EX) {
      ok(M.bossHp(a, b)); ok(M.mitigate(a, b)); ok(M.calcCooldown(a, b)); ok(M.moveSpeed(a, b)); ok(M.critMultOf(a, b));
      ok(M.knockbackImpulse(a, b, 0)); ok(M.knockbackImpulse(a, b, -5));
    }
  });
  it('前期緩和：開局較弱，緩和期結束後回到原曲線且全程遞增', () => {
    expect(M.earlyEase(0, 0.7)).toBeCloseTo(0.7); expect(M.earlyEase(7, 0.7)).toBe(1); expect(M.earlyEase(1e9, 0.7)).toBe(1);
    for (const f of [M.hpMult, M.dmgMult, M.spawnRate]) for (let m = 0; m < 15; m += 0.25) expect(f(m + 0.25)).toBeGreaterThan(f(m));
  });
  it('經驗曲線嚴格遞增', () => { for (let l = 1; l < 400; l++) expect(M.xpToNextLevel(l + 1)).toBeGreaterThan(M.xpToNextLevel(l)); });
  it('護甲：負護甲有上限、正護甲遞減、最低 1 傷', () => {
    expect(M.mitigate(100, -1e9)).toBeCloseTo(250); expect(M.mitigate(100, 0)).toBeCloseTo(100);
    expect(M.mitigate(100, 100)).toBeCloseTo(50); expect(M.mitigate(0.1, 1e9)).toBe(1);
  });
  it('冷卻：高 CDR 仍不低於地板', () => {
    expect(M.calcCooldown(1, 1e9)).toBeCloseTo(0.25); expect(M.calcCooldown(0.1, 1e9)).toBeCloseTo(0.08);
    expect(M.calcCooldown(1, -5)).toBe(1);
  });
  it('暴擊：溢出轉暴傷並分級', () => {
    expect(M.calcCrit(0.5)).toEqual({ rate: 0.5, mult: 1.6, tier: 1 });
    const c = M.calcCrit(2.4); expect(c.rate).toBe(1); expect(c.mult).toBeCloseTo(1.6 + 1.5 * M.diminish(1.4, 0.8), 5); expect(M.diminish(0.8, 0.8)).toBe(0.8); expect(c.tier).toBe(3);
    expect(M.calcCrit(1.2).tier).toBe(2);
  });
  it('移速與範圍有漸近上限', () => { expect(M.moveSpeed(100, 1e6)).toBeCloseTo(195); expect(M.areaMult(1e6)).toBeLessThanOrEqual(2.5); });
  it('轉盤權重：幸運提高大獎機率', () => {
    for (const v of EX) { const c = M.chestWeights(v); ok(c.one); ok(c.three); ok(c.five); expect(c.one).toBeGreaterThan(0); }
    const p5 = (l: number): number => { const c = M.chestWeights(l); return c.five / (c.one + c.three + c.five); };
    expect(p5(20)).toBeGreaterThan(p5(0) * 3);
  });
});
