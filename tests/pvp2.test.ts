import { describe, expect, it } from 'vitest';
import { TIER1 } from '../src/config/bosses';
import { LEGEND } from '../src/config/legends';
import { modeName, PVP } from '../src/config/pvp';
import { WEAPONS, WEAPON_MAP } from '../src/config/weapons';
import { runUpload } from '../src/net/board';
import { keyName, modeKey } from '../src/net/pvp';
import { hurtEnemy } from '../src/sim/combat';
import { createWorld, step } from '../src/sim/engine';
import { candidates, findPassive, findWeapon, grantWeapon, weaponChoice } from '../src/sim/progression';
import { enterClash, newPvp, openPvp, setPool } from '../src/sim/pvp';
import { spawnLegend } from '../src/sim/spawn';
import { foeBossHp } from '../src/sim/threat';
import type { World } from '../src/sim/world';
import { match } from './pvpHarness';
const still = { mx: 0, my: 0, aim: false, ax: 1, ay: 0 };
const open = (id = 'knight_sword', pool: string[] = []): World => { const w = createWorld(31, id as never, PVP.diff); w.pvp = newPvp(0, 2); openPvp(w, pool); return w; };
describe('對戰開局', () => {
  it('每一把起始武器都直接是進化＋超限 1，進化條件齊全，從第一位首領登場的時刻開始', () => {
    for (const d of WEAPONS) { const w = open(d.id), i = findWeapon(w, d.fusesInto ?? d.id)!; expect(i.evolved, d.name).toBe(true); expect(i.level).toBe(6); expect(w.weapons.length).toBe(1); if (i.def.evo.passive) expect(findPassive(w, i.def.evo.passive)).toBeTruthy(); expect(w.time).toBe(PVP.startTime); expect(w.player.hp).toBe(w.player.stats.maxHp); }
  });
  it('第一位首領半分鐘內登場', () => { const w = open(); w.cheats.god = true; let t = 0; for (; t < 60 * 40 && !w.wave.bossesAlive; t++) { w.xpNext = 1e9; w.chestQueue = 0; step(w, still); if (w.phase !== 'playing') w.phase = 'playing'; } expect(t / 60).toBeLessThan(30); });
  it('之後拿到的新武器從 Lv.3 開始，單機仍是 Lv.1', () => { const w = open(); expect(weaponChoice(w, 'fire_pot').toLevel).toBe(3); expect(grantWeapon(w, 'fire_pot').level).toBe(3); expect(weaponChoice(w, 'fire_pot').toLevel).toBe(4); expect(grantWeapon(createWorld(1), 'fire_pot').level).toBe(1); });
  it('剔除池：不會被抽到、已持有的不受影響、移出後恢復；單機不套用', () => {
    const w = open('knight_sword', ['fire_pot', 'swift_boots', 'knight_sword', 'gone_id']), has = (id: string): boolean => candidates(w).some((c) => c.c.id === id); expect([has('fire_pot'), has('swift_boots'), has('knight_sword'), has('war_axe')]).toEqual([false, false, true, true]); setPool(w, ['war_axe']); expect([has('fire_pot'), has('war_axe')]).toEqual([true, false]);
  });
});
describe('對戰數值', () => {
  it('每秒回復 1 點；決鬥中換算成百分比', () => {
    const w = open(); w.cheats.noSpawn = true; w.player.stats.regenFlat = w.player.stats.regenPct = 0; w.player.hp = 50; for (let i = 0; i < 600; i++) step(w, still); expect(w.player.hp).toBeGreaterThanOrEqual(59.9); expect(w.player.hp).toBeLessThan(80);
    enterClash(w, 0, 40, [{ side: 1, name: 'a', pw: 40, sc: 'free', bl: 0 }]); w.pvp!.hp = 50; for (let i = 0; i < 60; i++) { w.pvp!.left = 39; w.pvp!.doc = 99; step(w, still); } expect(w.pvp!.hp).toBeCloseTo(50 + 100 / w.player.stats.maxHp, 1);
  });
  it('地方傳奇：2 倍一般首領生命、沒有死前鎖血', () => {
    const w = open(), e = spawnLegend(w, 0, -1, 300, 0)!; expect(e.maxHp).toBeCloseTo(foeBossHp(w, 0) * 2 * PVP.bossHp * TIER1.hp, 3); e.bossRt!.grey = 0; hurtEnemy(w, e, 1e12, null, 0, 0, 0, 4); expect(e.bossRt!.lg!.lockT).toBeUndefined(); expect(e.alive).toBe(false);
    const s = createWorld(31, 'knight_sword', 'normal'), q = spawnLegend(s, 0, -1, 300, 0)!; hurtEnemy(s, q, 1e12, null, 0, 0, 0, 4); expect(q.bossRt!.lg!.lockT).toBe(LEGEND.deathLock);
  });
});
describe('3v3', () => {
  it('名稱與戰績鍵', () => { expect([modeName('team', 4), modeName('team', 6), modeName('duel', 2)]).toEqual(['2v2', '3v3', '1v1']); expect([modeKey('team', 4), modeKey('team', 6), modeKey('ffa', 6)]).toEqual(['t4', 't6', '6']); expect([keyName('t4'), keyName('t6'), keyName('2'), keyName('6')]).toEqual(['2v2', '3v3', '1v1', '6 人大亂鬥']); });
  it('六人兩隊：各端名次一致，同隊並列', () => { const m = match(['knight_sword', 'fire_pot', 'moon_glaive', 'ballista_bolt', 'holy_shield', 'throwing_dagger'], 77, undefined, 700, 'team'), o = m.seats[0].order!; for (const s of m.seats) expect(s.order).toEqual(o); expect(new Set(o.slice(0, 3).map((i) => i % 2)).size).toBe(1); }, 120000);
});
describe('進化與紀錄', () => {
  it('環繞聖盾改用鏡面臂甲', () => expect(WEAPON_MAP.holy_shield.evo.passive).toBe('mirror_plate'));
  it('局中紀錄沿用正式上傳的條件：未滿一分鐘、除錯局都不更新', () => { const w = createWorld(1); w.time = 59; expect(runUpload(w)).toBeNull(); w.time = 90; expect(runUpload(w)?.time).toBe(90); w.stats.tainted = true; expect(runUpload(w)).toBeNull(); });
});
