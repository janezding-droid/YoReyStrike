import { describe, expect, it } from 'vitest';
import { DIFFICULTIES, type DifficultyId } from '../src/config/difficulty';
import { createWorld, step } from '../src/sim/engine';
import { spawnBoss, spawnEnemy } from '../src/sim/spawn';
import { foeSpawnRate } from '../src/sim/threat';
import { Bot } from '../src/sim/bot';

const ids: DifficultyId[] = ['normal', 'hell', 'ultra'];
describe('三段難度', () => {
  it('名稱與順序；同一時間點敵人血量、傷害、數量皆依序遞增', () => {
    expect(DIFFICULTIES.map((d) => d.name)).toEqual(['正常', '地獄', '超地獄']);
    for (const t of [0, 300, 900, 1800]) {
      const v = ids.map((d) => { const w = createWorld(1, undefined, d); w.time = t; const e = spawnEnemy(w, 'serf', 300, 0)!, b = spawnBoss(w, 5, 400, 0)!; return [e.maxHp, e.dmg, b.maxHp, b.dmg, foeSpawnRate(w)]; });
      for (let k = 0; k < 5; k++) { expect(v[1][k]).toBeGreaterThan(v[0][k]); expect(v[2][k]).toBeGreaterThan(v[1][k]); }
    }
  });
  it('首領間隔皆在 60–120 秒；正常難度 32 分鐘內 30 位全數登場', () => {
    for (const d of DIFFICULTIES) { expect(d.bossEvery).toBeGreaterThanOrEqual(60); expect(d.bossEvery).toBeLessThanOrEqual(120); }
    const w = createWorld(31, undefined, 'normal'), bot = new Bot(); w.cheats.god = true;
    while (w.time < 32 * 60) { w.evN = 0; while (w.phase === 'levelup' || w.phase === 'chest') bot.resolve(w); step(w, bot.think(w)); }
    expect(w.wave.bossOrder).toBeGreaterThanOrEqual(30);
    const T = [...new Set(w.stats.bossTimes)]; // 雙生首領同時登場
    const g = T.slice(1).map((t, i) => t - T[i]);
    expect(Math.min(...g)).toBeGreaterThanOrEqual(59.9); expect(Math.max(...g)).toBeLessThanOrEqual(120.1);
  }, 60000);
  it('玩家全速逃跑時，首領仍多數時間在畫面內', () => {
    const w = createWorld(3); w.cheats.god = true; w.cheats.noSpawn = true; w.weapons.length = 0;
    const b = spawnBoss(w, 2, 700, 0)!; let seen = 0;
    for (let i = 0; i < 3600; i++) { w.evN = 0; const a = Math.floor(i / 540) * 0.9; step(w, { mx: Math.cos(a), my: Math.sin(a), aim: false, ax: 1, ay: 0 }); if (Math.abs(b.x - w.player.x) < w.view.hw && Math.abs(b.y - w.player.y) < w.view.hh) seen++; }
    expect(seen / 3600).toBeGreaterThan(0.5);
  });
});
