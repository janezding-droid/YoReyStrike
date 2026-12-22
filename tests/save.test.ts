import { describe, expect, it } from 'vitest';
import { Bot } from '../src/sim/bot';
import { createWorld, step } from '../src/sim/engine';
import { loadWorld, saveWorld } from '../src/sim/saveState';
import type { World } from '../src/sim/world';

const run = (w: World, bot: Bot, ticks: number): void => {
  for (let i = 0; i < ticks; i++) { w.evN = 0; while (w.phase === 'levelup' || w.phase === 'chest') bot.resolve(w); if (w.phase === 'gameover') return; step(w, bot.think(w)); }
};
const sig = (w: World): string => JSON.stringify([w.tick, w.player.x.toFixed(6), w.player.y.toFixed(6), w.player.hp.toFixed(6), w.stats.kills, w.enemies.count, w.projectiles.count, w.level, w.xp.toFixed(6), w.rng.next(), w.weapons.map((i) => i.def.id + i.level)]);

describe('局內存檔', () => {
  it('存檔後還原，接著跑的結果與原局逐 tick 一致', () => {
    for (const diff of ['normal', 'ultra'] as const) {
      const w = createWorld(77, undefined, diff); w.cheats.god = true;
      run(w, new Bot(), 60 * 60 * 6);
      const text = saveWorld(w);
      expect(text.length).toBeLessThan(2_500_000);
      const r = loadWorld(text);
      expect(r.diff).toBe(w.diff); expect(r.weapons[0].def).toBe(w.weapons[0].def);
      const b1 = new Bot(), b2 = new Bot();
      run(w, b1, 60 * 30); run(r, b2, 60 * 30);
      expect(sig(r)).toBe(sig(w));
    }
  }, 60000);
});

describe('首領出傷統計', () => {
  it('對首領傷害、最近 60 秒與首領在場時間一致', async () => {
    const { damageRows } = await import('../src/sim/progression');
    const w = createWorld(9, undefined, 'normal'); w.cheats.god = true;
    run(w, new Bot(), 60 * 60 * 5);
    const rows = damageRows(w), b = rows.reduce((a, r) => a + r.bossDmg, 0), b60 = rows.reduce((a, r) => a + r.boss60, 0);
    expect(w.stats.bossTime).toBeGreaterThan(5); expect(b).toBeGreaterThan(0);
    expect(b60).toBeLessThanOrEqual(b + 1e-6);
    for (const r of rows) { expect(r.bossDmg).toBeLessThanOrEqual(r.dmg + 1e-6); expect(Number.isFinite(r.bossDps)).toBe(true); }
  }, 60000);
});
