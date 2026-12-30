import { describe, expect, it } from 'vitest';
import { cleanFx, fxMul, fxOk } from '../src/config/multiFx';
import { bountyBad, leftOf, running } from '../src/net/boost';
import { botRoom, openRoom, type CoopRoom } from '../src/net/coop';
import { revived } from '../src/net/teamLog';
import { botSides, botWorld } from '../src/sim/bots';
import { hurtPlayer } from '../src/sim/combat';
import { reviveR, reviveSec } from '../src/sim/coop';
import { blinkCd } from '../src/sim/movement';
import { findWeapon, grantWeapon, refreshStats } from '../src/sim/progression';
import { createWorld } from '../src/sim/engine';
import { eloDeltas, type PvpRoom } from '../src/sim/pvpRules';
import { COOP } from '../src/config/coop';
import { party } from './coopHarness';

const settle = async (): Promise<void> => { for (let i = 0; i < 5; i++) await Promise.resolve(); };
describe('合作：離線由人機代打、回來接手', () => {
  for (const how of ['退出', '斷線'] as const) it(`${how}後變成「人機xx」並保留進度，回來接手人機打到的進度`, async () => {
    const { ps, d, run, join } = party(2), [a, b] = ps; run(1); for (const p of ps) p.w.cheats.god = true; b.w.level = 12; b.w.stats.kills = 77; grantWeapon(b.w, 'needle_fan'); grantWeapon(b.w, 'needle_fan'); run(4);
    if (how === '退出') b.g.quit(b.w); b.off = true; run(how === '退出' ? 0.5 : COOP.stale / 1000 + 1); await settle(); run(1);
    expect(d.u[1]).toMatchObject({ bot: 1, name: '人機玩家1', was: 'p1', wn: '玩家1' }); expect(botSides(a.w)).toEqual([1]); const g = botWorld(a.w, 1)!; expect(g.level).toBeGreaterThanOrEqual(12); expect(findWeapon(g, 'needle_fan')!.level).toBe(2); expect(g.stats.kills).toBe(77); expect(a.w.mates[0].name).toBe('人機玩家1');
    grantWeapon(g, 'needle_fan'); const c = join(1, true); run(4); expect(botSides(a.w)).toEqual([]); expect(findWeapon(c.w, 'needle_fan')!.level).toBe(3); expect(c.w.level).toBeGreaterThanOrEqual(12); expect(c.w.stats.kills).toBeGreaterThanOrEqual(77);
  });
  it('斷線不久就回來：直接接回原本的裝備', () => { const { ps, run, join } = party(2), [, b] = ps; run(1); for (const p of ps) p.w.cheats.god = true; grantWeapon(b.w, 'needle_fan'); run(3); b.off = true; run(5); const c = join(1, true); run(3); expect(findWeapon(c.w, 'needle_fan')?.level).toBe(1); });
  it('開局人機數不超過真人數，最多五位；真人離開時跟著減少', () => {
    const room = (men: number, bots: number): CoopRoom => ({ kind: 'coop', state: 'coopwait', cid: 'x', code: '1', seed: 1, diff: 'ultra', build: '', created: 0, u: Object.fromEntries(Array.from({ length: men + bots }, (_, i) => [i, { pid: String(i), name: String(i), starter: 'war_axe', ...(i >= men ? { bot: 1 as const } : {}) }])) });
    expect([botRoom(room(1, 0)), botRoom(room(3, 0)), botRoom(room(7, 0))]).toEqual([1, 3, 5]); expect(Object.keys(openRoom(room(2, 4)).u).length).toBe(4);
  });
});
describe('多人增益與懸賞', () => {
  it('超出 ±90 的項目不算', () => { expect([fxOk(90), fxOk(-90), fxOk(91), fxOk(NaN), fxOk('5')]).toEqual([true, true, false, false, false]); expect(cleanFx({ reach: 50, boss: 200, cup: 10 }, 'coop')).toEqual({ reach: 50 }); expect(fxMul({ reach: -90 }, 'reach')).toBeCloseTo(0.1); });
  it('合作效果改變範圍、攻速、移速、閃現冷卻、救援與首領傷害；雜兵傷害不變', () => {
    const w = createWorld(3), s = w.player.stats, was = { a: s.areaMult, h: 1 + s.haste, m: s.moveSpeed, b: blinkCd(w) }; w.fx = { reach: 50, cmove: 20, cblink: -50, boss: 90, rtime: 100, rrange: -50 }; refreshStats(w); expect(s.areaMult / was.a).toBeCloseTo(1.5); expect((1 + s.haste) / was.h).toBeCloseTo(1.5); expect(s.moveSpeed / was.m).toBeCloseTo(1.2); expect(blinkCd(w) / was.b).toBeCloseTo(0.5); expect(reviveSec(w)).toBeCloseTo(COOP.reviveSec * 2); expect(reviveR(w)).toBeCloseTo(COOP.reviveR / 2);
    const hit = (by: string): number => { const p = w.player; p.hp = p.stats.maxHp = 1e4; p.iframe = 0; hurtPlayer(w, 100, 0, 0, false, by); return 1e4 - p.hp; }; expect(hit('右鋭') / hit('雜兵')).toBeCloseTo(1.9);
  });
  it('杯數效果同時放大輸贏，總和不變', () => { const r = (cup?: number): PvpRoom => ({ kind: 'pvp', state: 'ready', mode: 'duel', n: 2, created: 0, seed: 1, build: '', ...(cup ? { fx: { cup } } : {}), u: { 0: { pid: 'a', name: 'a', elo: 1000, g: 50, starter: 'x' }, 1: { pid: 'b', name: 'b', elo: 1000, g: 50, starter: 'x' } } }), a = eloDeltas(r(), [0, 1]), b = eloDeltas(r(50), [0, 1]); expect(b[0] / a[0]).toBeCloseTo(1.5); expect(b[0] + b[1]).toBe(0); });
  it('懸賞輸入檢查、剩餘份數與進行狀態', () => { expect(bountyBad({ x: 3, z: 10, w: 1 }, 83)).toBe(''); for (const q of [{ x: 0, z: 10, w: 1 }, { x: 3, z: 31, w: 1 }, { x: 3, z: 10, w: 4 }]) expect(bountyBad(q, 0)).not.toBe(''); const b = { x: 3, y: '右鋭', z: 10, w: 2, at: 100, got: { a: { n: 'a', at: 1 } } }; expect(leftOf(b)).toBe(1); expect([running(b, 99), running(b, 100), running({ ...b, off: true }, 100)]).toEqual([false, true, false]); });
  it('被復活次數', () => { expect([revived({ lives: 0 }), revived({ lives: 1 }), revived({ lives: 4 })]).toEqual([0, 0, 3]); });
});
