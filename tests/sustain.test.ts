import { describe, expect, it } from 'vitest';
import { SUSTAIN } from '../src/config/balance';
import { createWorld, step } from '../src/sim/engine';
import { evolve, findWeapon, grantPassive, grantWeapon } from '../src/sim/progression';

const still = { mx: 0, my: 0, aim: false, ax: 1, ay: 0 };
describe('續航上限', () => {
  it('吸血、回復、護甲無限疊層仍有上限，且依難度打折', () => {
    for (const d of ['normal', 'ultra'] as const) {
      const w = createWorld(1, undefined, d);
      for (let k = 0; k < 400; k++) { grantPassive(w, 'herb_poultice'); grantPassive(w, 'steel_cuirass'); grantPassive(w, 'leech_fang'); }
      const s = w.player.stats;
      expect(s.regenFlat).toBeLessThanOrEqual(SUSTAIN.regenFlat[0] * w.diff.heal + 1e-9);
      expect(s.regenPct).toBeLessThanOrEqual(SUSTAIN.regenPct[0] * w.diff.heal + 1e-9);
      expect(s.armor).toBeLessThanOrEqual(SUSTAIN.armor[0]);
      for (const v of Object.values({ ...s, ...s.ex, ex: 0 })) expect(Number.isFinite(v)).toBe(true);
    }
  });
});
describe('不屈王旗', () => {
  it('進化後只有一面跟隨玩家的常駐旗，超限越多範圍越大', () => {
    const w = createWorld(2, 'cursed_banner'); w.cheats.noSpawn = true; w.cheats.god = true;
    for (let k = 1; k < 5; k++) grantWeapon(w, 'cursed_banner');
    grantPassive(w, 'vital_chalice');
    const i = findWeapon(w, 'cursed_banner')!;
    expect(evolve(w, i)).toBe(true);
    const zone = () => w.zones.live.filter((z) => z.alive && z.kind === 'banner');
    for (let t = 0; t < 150; t++) step(w, { ...still, mx: 1 });
    expect(zone().length).toBe(1);
    expect(zone()[0].x).toBeCloseTo(w.player.x, 5); expect(zone()[0].y).toBeCloseTo(w.player.y, 5);
    const r0 = zone()[0].r;
    for (let k = 0; k < 20; k++) grantWeapon(w, 'cursed_banner');
    for (let t = 0; t < 30; t++) step(w, still);
    expect(zone().length).toBe(1); expect(zone()[0].r).toBeGreaterThan(r0 * 1.5);
    expect(w.buffHaste).toBeGreaterThan(i.p.haste);
  });
});
