import { describe, expect, it } from 'vitest';
import { PLAYER } from '../src/config/balance';
import { LAW } from '../src/config/laws';
import { LEGEND } from '../src/config/legends';
import { schoolOf } from '../src/config/schools';
import { botSides, botWorld } from '../src/sim/bots';
import { coopWarp } from '../src/sim/coop';
import { lawsIn } from '../src/sim/laws';
import { plate, platePos } from '../src/sim/legends';
import { grantPassive, grantWeapon } from '../src/sim/progression';
import { party } from './coopHarness';

describe('五大法則壓力板', () => {
  it('位置只看種子，數量約為符文石的二十分之一', () => {
    const { ps: [a, b] } = party(2), R = 40000, l = lawsIn(a.w.map, -R, -R, R, R), n = a.w.map.runesIn(-R, -R, R, R).length; expect(l.length / n).toBeGreaterThan(0.035); expect(l.length / n).toBeLessThan(0.065); expect(lawsIn(b.w.map, -R, -R, R, R)).toEqual(l);
    for (const q of l.slice(0, 30)) expect(a.w.map.hitsObstacle(q.x, q.y, 20)).toBeNull();
  });
  it('跟隨者踩滿五秒就對全隊與人機生效，三十秒後恢復並各得兩個寶箱；人機踩了沒用', () => {
    const { ps: [a, b], run } = party(2, { bots: 1 }); run(1); for (const p of [a, b]) { p.w.cheats.god = true; for (const id of ['fire_pot', 'moon_glaive', 'war_axe', 'needle_fan', 'war_harp'] as const) grantWeapon(p.w, id); for (const id of ['might_crest', 'eagle_eye', 'steel_cuirass'] as const) grantPassive(p.w, id); }
    const q = lawsIn(a.w.map, -40000, -40000, 40000, 40000)[0], put = (p: typeof a, x: number, y: number): void => { p.w.player.x = p.w.player.px = x; p.w.player.y = p.w.player.py = y; }, bw = (): typeof a.w => botWorld(a.w, botSides(a.w)[0])!;
    // 人機站上去
    for (let k = 0; k < 7; k++) run(1, () => { bw().player.x = q.x; bw().player.y = q.y; }); expect(a.w.field.laws.length).toBe(0);
    put(a, q.x + 500, q.y); run(LAW.hold - 1.5, () => put(b, q.x, q.y)); expect(a.w.field.laws.length).toBe(0); const born = a.w.time; run(3, () => put(b, q.x, q.y)); for (const p of [a, b]) { expect(p.w.field.laws).toEqual([q.k]); expect(p.w.field.lawEnd.length).toBe(1); expect(p.w.player.blinkN).toBe(0); expect(p.w.player.plagueT).toBeGreaterThan(20); expect(coopWarp(p.w, p === a ? 1 : 0)).toContain('法則'); expect(p.w.weapons.filter((i) => (i.offUntil ?? 0) > p.w.time).length).toBe(Math.ceil(p.w.weapons.length / 5)); for (const x of p.w.passives) if (schoolOf(x.id) === 'guard') expect(x.offUntil ?? 0).toBe(0); }
    expect(b.w.log.seals).toBe(1); expect(a.w.log.seals).toBe(0); expect(bw().player.plagueT).toBeGreaterThan(0); const foes = a.w.enemies.live.filter((e) => e.alive && e.dieAt > 0); expect(foes.length).toBe(3 * LAW.tide); expect(foes.every((e) => e.tide)).toBe(true); expect(foes[0].speed).toBeCloseTo(PLAYER.speed * 1.2);
    const sp = new Set<number>(), box = [0, 0]; run(6, () => { sp.add(Math.round(b.w.field.speed * 10)); }); expect(Math.min(...sp)).toBeLessThanOrEqual(6); expect(Math.max(...sp)).toBeGreaterThanOrEqual(29);
    for (const p of [a, b]) p.w.player.blinkN = 1; run(0.5); expect([a, b].map((p) => p.w.player.blinkN >= 1)).toEqual([true, true]); run(30, () => { [a, b].forEach((p, i) => { for (let k = 0; k < p.w.evN; k++) if (p.w.events[k].type === 'toast' && p.w.events[k].s.includes('法則恢復')) box[i]++; }); }); expect(a.w.time - born).toBeGreaterThan(30); expect(box).toEqual([1, 1]); for (const p of [a, b]) { expect(p.w.field.lawEnd.length).toBe(0); expect(p.w.field.speed).toBe(0); } expect(a.w.enemies.live.some((e) => e.alive && e.dieAt > 0)).toBe(false);
  }, 60000);
});
describe('合作：傳奇壓力板各自判定', () => {
  it('兩人分頭踩，任一方認為踩滿就全隊解封；人機踩了不算', () => {
    const { ps: [a, b], run } = party(2, { bots: 1 }); run(2.5); for (const p of [a, b]) p.w.cheats.god = true; const s = a.w.map.sites[0]; s.i = 0; for (const p of [a, b]) { p.w.player.x = s.x; p.w.player.y = s.y; } run(2.5); const t = b.w.map.sites.find((q) => q.cx === s.cx && q.cy === s.cy)!, g = botWorld(a.w, 2)!;
    const go = (w: typeof a.w, k: number): void => { platePos(s, k); w.player.x = w.player.px = plate.x; w.player.y = w.player.py = plate.y; }; for (let k = 0; k < 6; k++) run(0.2, () => go(g, k)); expect([s.mask, t.mask]).toEqual([0, 0]);
    for (const k of [0, 1, 2]) { run(0.05, () => { go(a.w, k); go(b.w, k + 3); }); a.w.player.x = b.w.player.x = s.x; a.w.player.y = b.w.player.y = s.y; run(0.02); } run(0.4); expect([s.state, t.state]).toEqual([3, 3]); expect(t.mask).toBe((1 << LEGEND.plates) - 1); expect(s.half).toBeFalsy(); run(LEGEND.wake + 0.6); expect([a, b].map((p) => p.w.enemies.live.some((e) => e.alive && e.bossRt?.lg))).toEqual([true, true]);
  });
});
