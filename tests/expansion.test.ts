import { describe, expect, it } from 'vitest';
import { BOSSES } from '../src/config/bosses';
import { BOSS_SIGS } from '../src/config/bossSigs';
import { BIOMES } from '../src/config/biomes';
import { EX_KEYS, PASSIVES } from '../src/config/passives';
import { WEAPONS } from '../src/config/weapons';
import { WEAPONS2 } from '../src/config/weapons2';
import { Bot } from '../src/sim/bot';
import { hurtEnemy, hurtPlayer } from '../src/sim/combat';
import { createWorld, step } from '../src/sim/engine';
import { WorldMap } from '../src/sim/mapGen';
import { candidates, evolve, findWeapon, grantPassive, grantWeapon, passiveChoice, refreshStats } from '../src/sim/progression';
import { loadWorld, saveWorld } from '../src/sim/saveState';
import { spawnBoss, spawnEnemy } from '../src/sim/spawn';
import { jumpToMinute } from '../src/sim/waveDirector';
import type { World } from '../src/sim/world';

const still = { mx: 0, my: 0, aim: false, ax: 1, ay: 0 };
const quiet = (): World => { const w = createWorld(7, 'knight_sword', 'normal'); w.cheats.noSpawn = true; return w; };
describe('第二批武器', () => {
  it('二十把進化前後都有輸出，實體不無限累積，超武可存讀檔', () => {
    expect(WEAPONS2.length).toBe(20); expect(WEAPONS.slice(-20)).toEqual([...WEAPONS2]);
    for (const d of WEAPONS2) for (const evo of [false, true]) {
      const w = createWorld(33, d.id), bot = new Bot(); w.cheats.god = true; jumpToMinute(w, 4); const i = findWeapon(w, d.id)!;
      if (evo) { while (i.level < 5) grantWeapon(w, d.id); grantPassive(w, d.evo.passive!); expect(evolve(w, i), d.id).toBe(true); }
      for (let k = 0; k < 900; k++) { w.evN = 0; while (w.phase !== 'playing') { w.pendingLevels = 0; w.chestQueue = 0; w.phase = 'playing'; } step(w, bot.think(w)); }
      expect(i.dmgDone, d.id).toBeGreaterThan(0); expect(Number.isFinite(i.dmgDone)).toBe(true); expect(w.zones.count, d.id).toBeLessThan(90); expect(w.projectiles.count, d.id).toBeLessThan(500); expect(w.companions.length).toBeLessThan(20);
      const r = loadWorld(saveWorld(w)); for (let k = 0; k < 30; k++) { r.evN = 0; r.phase = 'playing'; step(r, still); } expect(Number.isFinite(r.player.x)).toBe(true);
    }
  }, 120000);
});
describe('第二批被動', () => {
  const hit = (w: World, prep: (e: NonNullable<ReturnType<typeof spawnEnemy>>) => void, x = 100, flags = 4): number => { const e = spawnEnemy(w, 'heavy', x, 0)!; e.hp = e.maxHp = 1e6; prep(e); const h = e.hp; hurtEnemy(w, e, 1000, null, 0, 0, 0, flags); return h - e.hp; };
  it('每種屬性都有被動提供；條件增傷只在條件成立時生效', () => {
    for (const k of EX_KEYS) expect(PASSIVES.some((p) => p.per[k] || p.at?.[1]?.[k]), k).toBe(true);
    const low = (e: { hp: number }): void => { e.hp = 5e5; }, base = hit(quiet(), low), one = (id: (typeof PASSIVES)[number]['id']): World => { const w = quiet(); grantPassive(w, id); return w; };
    expect(hit(one('wind_feather'), low) / base).toBeCloseTo(1, 4); expect(hit(one('wind_feather'), low, 600) / base).toBeCloseTo(1.1, 4);
    expect(hit(one('dawn_paint'), low) / base).toBeCloseTo(1, 4); expect(hit(one('dawn_paint'), () => {}) / base).toBeCloseTo(1.13, 4);
    expect(hit(one('astral_lens'), (e) => { e.hp = 5e5; e.slowT = 1; e.slowMul = 0.9; }) / base).toBeCloseTo(1.08, 4);
    expect(hit(one('venom_vial'), low, 100, 12) / base).toBeCloseTo(1.13, 4); expect(hit(one('sunder_gauntlet'), low) / base).toBeGreaterThan(1.02);
  });
  it('不滅誓約：5 級以下不復活；5+1 復活後退回 1 級並回到升級池', () => {
    const w = quiet(); for (let k = 0; k < 5; k++) grantPassive(w, 'undying_oath'); expect(passiveChoice(w, 'undying_oath').tag).toBe('5+1 圓滿');
    const low = quiet(); for (let k = 0; k < 5; k++) grantPassive(low, 'undying_oath'); low.player.hp = 1; hurtPlayer(low, 50, 0, 0); expect(low.phase).toBe('gameover');
    grantPassive(w, 'undying_oath'); expect(candidates(w, true).some((c) => c.c.id === 'undying_oath')).toBe(false);
    w.player.hp = 1; hurtPlayer(w, 50, 0, 0); expect(w.phase).toBe('playing'); expect(w.passives[0].level).toBe(1); expect(w.player.hp).toBeCloseTo(w.player.stats.maxHp * 0.3, 4);
    expect(candidates(w, true).some((c) => c.c.id === 'undying_oath')).toBe(true); w.player.iframe = 0; w.player.hp = 1; hurtPlayer(w, 50, 0, 0); expect(w.phase).toBe('gameover');
  });
  it('庇護圖騰的護壁、收藏加成、召喚數量', () => {
    const w = quiet(); for (let k = 0; k < 5; k++) grantPassive(w, 'ward_totem'); step(w, still); expect(w.ward).toBeGreaterThan(5);
    const a = quiet(); for (const d of WEAPONS.slice(1, 6)) grantWeapon(a, d.id); const six = a.player.stats.dmgMult; for (const d of WEAPONS.slice(10, 14)) grantWeapon(a, d.id); expect(a.player.stats.dmgMult).toBeCloseTo(six + 0.1, 6);
    const s = createWorld(1, 'frost_wolves'), n = s.weapons[0].s.count; grantPassive(s, 'gear_core'); expect(s.weapons[0].s.count).toBe(n + 1); refreshStats(s);
  });
});
describe('首領絕技', () => {
  it('三十位各有名稱不重複的絕技，兩階段都會施放且預警足夠', () => {
    expect(new Set(BOSSES.map((b) => BOSS_SIGS[b.id]?.name)).size).toBe(30);
    for (let k = 0; k < BOSSES.length; k++) {
      const w = quiet(); w.cheats.god = true; w.time = 1500; const b = spawnBoss(w, k, 240, 0)!; let sig = 0, tele = 9;
      const run = (s: number): void => { for (let i = 0; i < s * 60; i++) { w.evN = 0; b.hp = Math.max(b.hp, b.maxHp * (b.bossRt!.phase === 1 ? 0.9 : 0.4)); w.weapons.length = 0; step(w, { ...still, mx: Math.cos(i / 60), my: Math.sin(i / 60) }); w.phase = 'playing'; w.pendingLevels = 0; for (let n = 0; n < w.evN; n++) if (w.events[n].type === 'sig') sig++; for (const t of w.telegraphs.live) if (t.dmg > 0) tele = Math.min(tele, t.dur); } };
      run(14); expect(sig, BOSSES[k].id).toBeGreaterThan(0); sig = 0; b.hp = b.maxHp * 0.45; b.bossRt!.phase = 1; b.hp = b.maxHp * 0.4; w.evN = 0; for (let i = 0; i < 720 && b.bossRt!.phase === 1; i++) { w.evN = 0; b.hp = Math.min(b.hp, b.maxHp * 0.4); step(w, still); w.phase = 'playing'; w.pendingLevels = 0; } expect(b.bossRt!.phase).toBe(2); run(8); expect(sig, BOSSES[k].id).toBeGreaterThan(0); expect(tele).toBeGreaterThanOrEqual(0.4); expect(w.telegraphs.dropped).toBe(0);
    }
  }, 120000);
});
describe('地圖', () => {
  it('六種生態區都會出現；地標有符文石', () => {
    const m = new WorldMap(5), seen = new Set<number>(); let shrine = 0; for (let x = -24; x < 24; x++) for (let y = -24; y < 24; y++) { const c = m.chunk(x, y); seen.add(c.biome); if (c.crates.some((k) => k.kind === 'shrine')) shrine++; }
    expect(seen.size).toBe(BIOMES.length); expect(shrine).toBeGreaterThan(150); expect(shrine).toBeLessThan(420);
  });
});
