import { describe, expect, it } from 'vitest';
import { ELO, PVP } from '../src/config/pvp';
import { applyDelta } from '../src/net/pvp';
import { hurtPlayer } from '../src/sim/combat';
import { createWorld, step } from '../src/sim/engine';
import { collect } from '../src/sim/pickupsSystem';
import { arenaAt, newPvp, standAt } from '../src/sim/pvp';
import { clashPoints, clashTimes, eloDeltas, finalOrder, pvpState, tierText, type PvpRoom } from '../src/sim/pvpRules';
import { bossList } from '../src/ui/debugPanel';
import { match, practice } from './pvpHarness';

const room = (n: number): PvpRoom => ({ kind: 'pvp', state: 'ready', n, created: 0, readyAt: 0, seed: 5, build: '', u: {}, s: {}, r: {} });
const still = { mx: 0, my: 0, aim: false, ax: 1, ay: 0 };
describe('金幣', () => {
  it('一般模式：移速 +50% 持續 30 秒；對戰模式改給戰意', () => {
    const go = (coin: boolean): number => { const w = createWorld(3, 'knight_sword', 'normal'); w.cheats.noSpawn = w.cheats.god = true; if (coin) collect(w, 'coin', 0); const x = w.player.x; for (let i = 0; i < 30; i++) step(w, { ...still, mx: 0, my: 1 }); void x; return w.player.y; };
    expect(go(true) / go(false)).toBeCloseTo(1.5, 2); const w = createWorld(3, 'knight_sword', 'normal'); collect(w, 'coin', 0); expect(w.coinT).toBeCloseTo(30, 5);
    w.pvp = newPvp(0, 2); w.coinT = 0; collect(w, 'coin', 0); expect(w.coinT).toBe(0); expect(w.pvp.will).toBe(PVP.will.start + PVP.will.coin);
  });
});
describe('對戰規則', () => {
  it('時程：約戰只能提前，且保留最短獵場時間', () => {
    const d = room(2), a = clashTimes(d, 0); expect(a[0]).toBe(PVP.firstHunt); expect(a[1] - a[0]).toBe(PVP.clash + PVP.hunt);
    d.ch = { 1: a[1] - 20_000 }; expect(clashTimes(d, 0)[1]).toBe(a[1] - 20_000); d.ch = { 1: a[0] }; expect(clashTimes(d, 0)[1]).toBe(a[0] + PVP.clash + PVP.minHunt); d.ch = { 1: a[1] + 9e5 }; expect(clashTimes(d, 0)[1]).toBe(a[1]);
  });
  it('計分：贏過一人一分、同分不算；獵場倒下扣分；達標提前結束；離線墊底', () => {
    const d = room(3); d.r = { 0: { 0: 1050, 1: 12, 2: 1050 } }; expect(clashPoints(d, 0)).toEqual([1, 0, 1]);
    // RTDB 會把連號鍵存成陣列，缺項為 null
    d.r = [[1080, 5, null]] as unknown as PvpRoom['r']; const t = clashTimes(d, 0)[0]; expect(pvpState(d, 0, t + 1000).phase).toBe('clash'); expect(pvpState(d, 0, t + 1000).resolved).toBe(0); expect(pvpState(d, 0, t + PVP.clash + PVP.settle + 1).pts).toEqual([2, 1, 0]);
    const e = room(2); e.r = { 0: { 0: 1001, 1: 3 }, 1: { 0: 1001, 1: 3 }, 2: { 0: 1001, 1: 3 } }; const s = pvpState(e, 0, 9e8); expect(s.phase).toBe('over'); expect(s.pts[0]).toBe(3); expect(finalOrder(e, s.pts)).toEqual([0, 1]);
    e.q = { 0: true }; expect(finalOrder(e, s.pts)).toEqual([1, 0]); const f = room(4); f.q = { 1: true, 2: true, 3: true }; expect(pvpState(f, 0, 1).phase).toBe('over');
  });
  it('Elo：同分對手一勝一負對稱；爆冷加更多；多人依名次', () => {
    const u = (elo: number, g = 50): { elo: number; g: number } => ({ elo, g }); expect(eloDeltas([u(1000), u(1000)], [0, 1])).toEqual([16, -16]); expect(eloDeltas([u(1000), u(1400)], [0, 1])[0]).toBeGreaterThan(28); expect(eloDeltas([u(1400), u(1000)], [0, 1])[0]).toBeLessThan(4);
    const m = eloDeltas([u(1000), u(1000), u(1000), u(1000)], [2, 0, 3, 1]); expect(m[2]).toBe(16); expect(m[1]).toBe(-16); expect(m[0]).toBeGreaterThan(0); expect(m[3]).toBeLessThan(0); expect(eloDeltas([u(1000, 0), u(1000, 0)], [0, 1])[0]).toBe(ELO.kNew / 2);
    expect(eloDeltas([u(110), u(110)], [0, 1])[1]).toBe(-10); expect(tierText(1000)).toBe('侍從 I'); expect(tierText(2000)).toBe('王者');
  });
  it('決鬥場只看種子：各端相同、站位不卡牆、彼此有距離', () => {
    for (let seed = 1; seed < 12; seed++) { const a = createWorld(seed), b = createWorld(seed); b.map.scan(9000, 9000); for (const k of [0, 4]) { expect(arenaAt(a.map, k)).toEqual(arenaAt(b.map, k)); const p = [0, 1, 2, 3].map((i) => standAt(a.map, k, i, 4)); for (const q of p) expect(a.map.hitsObstacle(q.x, q.y, 12)).toBeNull(); expect(Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y)).toBeGreaterThan(200); } }
  });
  it('串流局部更新', () => { let d: Record<string, unknown> = {}; d = applyDelta(d, '/', { a: 1, s: [{ x: 1 }, { x: 2 }] }, false); d = applyDelta(d, '/s/1', { x: 9 }, false); d = applyDelta(d, '/r/0/1', 5, false); d = applyDelta(d, '/', { b: 2 }, true); d = applyDelta(d, '/a', null, false); expect(d).toEqual({ b: 2, s: [{ x: 1 }, { x: 9 }], r: { 0: { 1: 5 } } }); });
});
describe('整場對戰', () => {
  it('兩人：進出決鬥場、獵場凍結、各端結果一致', () => {
    let far = 0, frozen = true, keep: { x: number; y: number }[] | null = null;
    const m = match(['knight_sword', 'ballista_bolt'], 101, ([s]) => { const w = s.w, P = w.pvp!; if (P.on) { far = Math.max(far, Math.hypot(w.player.x - P.cx, w.player.y - P.cy)); const e = w.enemies.live.filter((x) => x.alive && x.rival < 0).slice(0, 20).map((x) => ({ x: x.x, y: x.y })); if (!keep) keep = e; else if (JSON.stringify(e) !== JSON.stringify(keep)) frozen = false; } else keep = null; });
    expect(m.seats[0].order).not.toBeNull(); expect(m.seats[1].order).toEqual(m.seats[0].order); expect(m.seats[1].st!.pts).toEqual(m.seats[0].st!.pts); expect(far).toBeLessThanOrEqual(PVP.arenaR + 20); expect(frozen).toBe(true); expect(m.seats[0].clashSec.length).toBeGreaterThanOrEqual(3); expect(m.seats.every((s) => s.w.pvp!.on === false && !s.w.enemies.live.some((e) => e.alive && e.rival >= 0))).toBe(true);
  }, 60000);
  it('四人：名次一致；有人中途消失會判離線並墊底', () => {
    const m = match(['knight_sword', 'fire_pot', 'moon_glaive', 'frost_wolves'], 207, (s, h) => { if (h.t > 1_000_000 + 120_000) s[2].dead = true; }), o = m.seats[0].order!; expect(o.length).toBe(4); expect(o[3]).toBe(2); for (const i of [1, 3]) expect(m.seats[i].order).toEqual(o);
  }, 90000);
  it('練習場可以打完一場', () => { const p = practice(3, 'throwing_dagger', 9); expect(p.s.order!.length).toBe(3); expect(p.secs).toBeGreaterThan(200); expect(p.secs).toBeLessThan(520); }, 60000);
  it('獵場倒下不會結束遊戲，只扣分重生', () => { const w = createWorld(4, 'knight_sword', 'normal'); w.pvp = newPvp(0, 2); w.player.hp = 1; w.cheats.noSpawn = true; hurtPlayer(w, 999, 0, 0); expect(w.phase).toBe('playing'); expect(w.pvp.deaths).toBe(1); expect(w.player.hp).toBeGreaterThan(50); expect(hurtPlayer(w, 999, 0, 0)).toBe(false); });
});
describe('除錯面板', () => { it('首領清單：傳奇 → 特殊 → 一般', () => { const k = bossList().map((x) => x.kind); expect(k.length).toBe(37); expect(k.slice(0, 7).every((x) => x === 'legend')).toBe(true); expect(k.lastIndexOf('special')).toBeLessThan(k.indexOf('normal')); expect(k.filter((x) => x === 'special').length).toBe(9); }); });
