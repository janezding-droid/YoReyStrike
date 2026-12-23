import { describe, expect, it } from 'vitest';
import { LEVELUP, PLAYER, POOL, TRAITS } from '../src/config/balance';
import { Bot } from '../src/sim/bot';
import { hurtEnemy, hurtPlayer } from '../src/sim/combat';
import { createWorld, step } from '../src/sim/engine';
import { dropPickup } from '../src/sim/loot';
import { evolve, findWeapon, grantPassive, grantWeapon } from '../src/sim/progression';
import { loadWorld, saveWorld } from '../src/sim/saveState';
import { spawnEnemy } from '../src/sim/spawn';
import { jumpToMinute } from '../src/sim/waveDirector';
import type { World } from '../src/sim/world';

const still = { mx: 0, my: 0, aim: false, ax: 1, ay: 0 };
const quiet = (id: Parameters<typeof createWorld>[1] = 'knight_sword'): World => { const w = createWorld(7, id, 'normal'); w.cheats.noSpawn = true; return w; };
const NEW = ['shadow_fang', 'splinter_star', 'siege_turret', 'martyr_sigil', 'dawn_beam', 'abyss_vortex'] as const;

describe('寶箱一定看得到', () => {
  it('場上道具全滿時，寶箱汰換最遠的一般道具並留在場上', () => {
    const w = quiet();
    for (let i = 0; i < POOL.pickups; i++) dropPickup(w, 'coin', 1000 + i * 50, 0, 1);
    expect(w.pickups.full).toBe(true);
    dropPickup(w, 'chest', 400, 400);
    const c = w.pickups.live.filter((p) => p.alive && p.kind === 'chest');
    expect(c.length).toBe(1); expect(c[0].x).toBe(400); expect(w.chestQueue).toBe(0);
    expect(w.pickups.live.some((p) => p.x === 1000 + (POOL.pickups - 1) * 50)).toBe(false);
    dropPickup(w, 'meat', 300, 0); // 一般道具也能替換，但不會擠掉寶箱
    expect(w.pickups.live.filter((p) => p.kind === 'chest').length).toBe(1);
    expect(new Set(w.pickups.live.map((p) => p.idx)).size).toBe(w.pickups.count);
  });
});
describe('新被動', () => {
  const hit = (w: World, prep: (e: NonNullable<ReturnType<typeof spawnEnemy>>) => void): number => { const e = spawnEnemy(w, 'heavy', 200, 0, 'elite')!; e.hp = e.maxHp = 1e6; prep(e); const h = e.hp; hurtEnemy(w, e, 1000, null, 0, 0, 0, 4); return h - e.hp; };
  it('弒王、終焉、狂戰依條件增傷', () => {
    const w = quiet(), base = hit(w, () => {});
    grantPassive(w, 'giant_slayer'); expect(hit(w, () => {}) / base).toBeCloseTo(1.09, 4);
    const w2 = quiet(); grantPassive(w2, 'doom_brand');
    expect(hit(w2, () => {}) / base).toBeCloseTo(1, 4); expect(hit(w2, (e) => { e.hp = e.maxHp * 0.3; }) / base).toBeCloseTo(1.1, 4);
    const w3 = quiet(); grantPassive(w3, 'berserk_heart'); w3.player.hp = w3.player.stats.maxHp / 2; expect(hit(w3, () => {}) / base).toBeCloseTo(1.07, 4);
  });
  it('荊棘符文反傷、閃避有上限、不屈縮短受控並延長無敵', () => {
    const w = quiet(); w.shrine = 'thorn'; w.shrineT = 99; const e = spawnEnemy(w, 'serf', 40, 0)!; e.hp = e.maxHp = 1e6;
    hurtPlayer(w, 10, 0, 0); expect(e.hp).toBeLessThan(1e6 - 20);
    const d = quiet(); for (let i = 0; i < 80; i++) grantPassive(d, 'phantom_cloak');
    expect(d.player.stats.dodge).toBeLessThanOrEqual(TRAITS.dodge[0]);
    let dodged = 0; for (let i = 0; i < 1000; i++) { d.player.hp = 100; d.player.iframe = 0; if (!hurtPlayer(d, 1, 0, 0)) dodged++; }
    expect(dodged).toBeGreaterThan(245); expect(dodged).toBeLessThan(355);
    const s = quiet(); grantPassive(s, 'stoic_seal'); expect(s.player.stats.iframe).toBeGreaterThan(PLAYER.iframe); expect(s.player.stats.ccRes).toBeGreaterThan(0.06);
  });
  it('升級跳過回復 50% 生命', () => expect(LEVELUP.skipHealPct).toBe(0.5));
});
describe('新武器', () => {
  it('六把新武器進化前後都能造成傷害，且實體不殘留累積', () => {
    for (const id of NEW) for (const evo of [false, true]) {
      const w = createWorld(33, id), bot = new Bot(); w.cheats.god = true; jumpToMinute(w, 4);
      const i = findWeapon(w, id)!;
      if (evo) { while (i.level < 5) grantWeapon(w, id); grantPassive(w, i.def.evo.passive!); expect(evolve(w, i)).toBe(true); }
      for (let k = 0; k < 1500; k++) { w.evN = 0; while (w.phase !== 'playing') { w.pendingLevels = 0; w.chestQueue = 0; w.phase = 'playing'; } step(w, bot.think(w)); }
      expect(i.dmgDone, id).toBeGreaterThan(0); expect(Number.isFinite(i.dmgDone)).toBe(true);
      expect(w.zones.live.filter((z) => z.kind === 'beam').length).toBeLessThanOrEqual(1);
      expect(w.zones.count, id).toBeLessThan(60); expect(w.projectiles.count, id).toBeLessThan(500);
    }
  }, 60000);
  it('舊存檔缺少新屬性欄位時補預設值，不產生 NaN', () => {
    const w = createWorld(5, 'dawn_beam'); for (let k = 0; k < 120; k++) step(w, still);
    const txt = saveWorld(w).replace(/"(bossDmg|execDmg|exec|thorns|rage|dodge|tough|ccRes|iframe)":[-\d.e]+,?/g, '').replace(/,}/g, '}');
    const r = loadWorld(txt); expect(r.player.stats.iframe).toBe(PLAYER.iframe); expect(r.raw.tough).toBe(0);
    for (const i of r.weapons) { i.bossDmg ??= 0; } r.player.iframe = 0;
    for (let k = 0; k < 120; k++) step(r, still); expect(Number.isFinite(r.player.hp)).toBe(true);
  });
});
