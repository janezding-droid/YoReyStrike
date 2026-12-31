import { describe, expect, it } from 'vitest';
import { COOP } from '../src/config/coop';
import { LEGENDS } from '../src/config/legends';
import { newAsks } from '../src/net/party';
import { botSides, botWorld } from '../src/sim/bots';
import { gather } from '../src/sim/coopHost';
import { hurtEnemy } from '../src/sim/combat';
import { step } from '../src/sim/engine';
import { createWorld } from '../src/sim/engine';
import { findPassive, findWeapon, grantPassive, grantWeapon } from '../src/sim/progression';
import { spawnBoss, spawnEnemy, spawnLegend } from '../src/sim/spawn';
import { party, still } from './coopHarness';

describe('合作：集合、補發共用裝備', () => {
  it('首領登場只會傳到真人身邊；離集合點不到 80 步的人不動', () => {
    const { ps: [a, b], run } = party(2, { bots: 2 }); run(1); for (const p of [a, b]) p.w.cheats.god = true; const put = (p: typeof a, x: number, y: number): void => { p.w.player.x = p.w.player.px = x; p.w.player.y = p.w.player.py = y; };
    for (let k = 0; k < 6; k++) { put(a, 0, 0); put(b, 5000, 0); for (const s of botSides(a.w)) { const g = botWorld(a.w, s)!.player; g.x = 2500; g.y = 2500; } run(0.3); gather(a.w); run(0.4); const m = [a.w.player, b.w.player]; expect(Math.hypot(m[0].x - m[1].x, m[0].y - m[1].y)).toBeLessThan(COOP.gatherR * 2); expect(Math.min(Math.hypot(m[0].x, m[0].y), Math.hypot(m[0].x - 5000, m[0].y))).toBeLessThan(200); }
    put(a, 0, 0); put(b, 700, 0); for (const s of botSides(a.w)) { const g = botWorld(a.w, s)!.player; g.x = 100; g.y = 0; } run(0.3); const x = [a.w.player.x, b.w.player.x]; gather(a.w); run(0.4); expect(Math.abs(a.w.player.x - x[0])).toBeLessThan(5); expect(Math.abs(b.w.player.x - x[1])).toBeLessThan(5);
  }, 60000);
  for (const p2p of [true, false]) it(`半路加入的人拿到應有的守護武器與共用被動（${p2p ? '直連' : '雲端'}）`, () => {
    const P = party(2, { bots: 1, p2p }), [a, b] = P.ps; P.run(2); for (const p of [a, b]) p.w.cheats.god = true; const g = botWorld(a.w, 2)!; for (let k = 0; k < 5; k++) grantWeapon(a.w, 'holy_shield'); grantWeapon(b.w, 'holy_shield'); grantWeapon(g, 'holy_shield'); grantPassive(a.w, 'vital_chalice'); grantPassive(b.w, 'steel_cuirass'); grantPassive(b.w, 'swift_boots'); P.run(4);
    const c = P.join(3); c.w.cheats.god = true; P.run(6); expect(findWeapon(c.w, 'holy_shield')!.level).toBe(2 + 1 + 1); for (const id of ['vital_chalice', 'steel_cuirass', 'swift_boots']) expect(findPassive(c.w, id)!.level, id).toBe(findPassive(a.w, id)!.level); expect(findPassive(c.w, 'swift_boots')!.level).toBeGreaterThan(0);
    // 人機的裝備也看得到（計件與不重複靠它）
    expect(c.w.mates.find((m) => m.side === 2)!.load.length).toBeGreaterThan(3);
  }, 60000);
  it('傳奇生命＝人數倍（含人機）', () => {
    const solo = createWorld(5, 'knight_sword', 'normal'), { ps: [a], run } = party(1, { bots: 2 }); run(0.5); const i = LEGENDS.findIndex((l) => l.id === 'doctor'); a.w.time = solo.time; const h = (w: typeof solo): number => spawnLegend(w, i, 0, 400, 0)!.maxHp; expect(h(a.w) / h(solo)).toBeCloseTo(3, 3); expect(spawnBoss(a.w, 0, 0, 400)!.maxHp / spawnBoss(solo, 0, 0, 400)!.maxHp).toBeCloseTo(3, 3);
  });
  it('申請每張只通知一次，過期與已同意的略過', () => { const seen = new Map<string, number>(), a = { x: { n: '甲', at: 1000 }, y: { n: '乙', at: 1000, ok: true }, z: { n: '丙', at: 1 } }; expect(newAsks(a, 9500, seen)).toEqual([['x', '甲']]); expect(newAsks(a, 9600, seen)).toEqual([]); a.x.at = 9000; expect(newAsks(a, 9700, seen).length).toBe(1); });
});
describe('流星錘', () => {
  it('精英順著切線飛出去；首領的力道是雜兵的 20%', () => {
    const push = (k: 'serf' | 'elite' | 'boss'): { r: number; t: number } => {
      const w = createWorld(7, 'flail_chain', 'normal'); w.cheats.noSpawn = w.cheats.god = true; w.kbScale = 1; for (let i = 0; i < 60; i++) step(w, still); const p = w.projectiles.live.find((q) => q.vis === 'flail_chain')!; let best = { r: 0, t: 0 };
      const e = k === 'boss' ? spawnBoss(w, 0, p.x, p.y)! : spawnEnemy(w, 'serf', p.x, p.y, k === 'elite' ? 'elite' : 'normal')!; e.hp = e.maxHp = 1e9; e.speed = 0; if (e.bossRt) e.bossRt.gapT = 1e9;
      for (let i = 0; i < 200 && !best.t; i++) { e.x = e.px = p.x; e.y = e.py = p.y; e.kbx = e.kby = e.kbFat = 0; w.grid.update(e.idx, e.x, e.y, e.r); step(w, still); if (e.kbx || e.kby) { const a = Math.atan2(p.y - w.player.y, p.x - w.player.x); best = { r: e.kbx * Math.cos(a) + e.kby * Math.sin(a), t: -e.kbx * Math.sin(a) + e.kby * Math.cos(a) }; } } return best; };
    const s = push('serf'), e = push('elite'), b = push('boss'); expect(s.t).toBeGreaterThan(50); expect(Math.abs(e.r)).toBeLessThan(e.t * 0.25); expect(e.t / s.t).toBeCloseTo(1, 1); expect(b.t / s.t).toBeCloseTo(0.2, 1); void hurtEnemy;
  });
});
