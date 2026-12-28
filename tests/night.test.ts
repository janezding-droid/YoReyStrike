import { describe, expect, it } from 'vitest';
import { REST, resting, restSoon } from '../src/config/rest';
import { legendFights, rankKills, runUpload } from '../src/net/board';
import { legendKills } from '../src/net/online';
import { addMine, hourOf, lastHours } from '../src/net/tally';
import { createWorld, Engine, step } from '../src/sim/engine';
import { Bot } from '../src/sim/bot';
import { InputLog, InputTape, MARK_EVERY, markOf, packInput, readInput } from '../src/sim/replay';
import { loadWorld, saveWorld } from '../src/sim/saveState';
import { dropPickup } from '../src/sim/loot';

const tw = (h: number, m: number): number => Date.UTC(2026, 11, 28, h - REST.zone, m);
describe('休息時段（台灣時間）', () => {
  it('01:00–07:00 休息，00:55 起提醒', () => {
    expect([tw(0, 59), tw(1, 0), tw(6, 59), tw(7, 0), tw(13, 0)].map(resting)).toEqual([false, true, true, false, false]);
    expect([tw(0, 54), tw(0, 55), tw(0, 59), tw(1, 0)].map(restSoon)).toEqual([false, true, true, false]);
  });
});
describe('擊殺總榜與時間統計', () => {
  it('擊殺數優先；同分時傳奇 ＞ 越晚登場的首領 ＞ 精英與雜兵，傳奇之間比召喚總數', () => {
    const r = rankKills([['雜兵', 9], ['右鋭', 9], ['勁樺', 9], ['枯藤老樹', 9], ['空間行者', 9], ['鑫鎧', 12], ['瘟疫醫生', 1]], { tree: { b: 90, o: 40 }, walker: { b: 80, o: 61 } }).map((x) => x[0]);
    expect(r).toEqual(['鑫鎧', '空間行者', '枯藤老樹', '勁樺', '右鋭', '雜兵', '瘟疫醫生']);
  });
  it('小時桶：一週與 24 小時分開加總，超過一週的清掉；個人累計含傳奇', () => {
    const now = 1e12, H = hourOf(now), run = { time: 600, kills: 10, bosses: 2, level: 5, early: true, lg: { tree: [2, 1] as [number, number] }, lf: { tree: [80, 2] as [number, number] } };
    let m = addMine(null, 'normal', run, now - 200 * 3_600_000, now); expect(m.h!.normal).toEqual({}); m = addMine(m, 'normal', run, now - 30 * 3_600_000, now); m = addMine(m, 'normal', run, now, now);
    expect(m.tab.normal).toEqual({ g: 3, t: 1800, k: 30, b: 6, l: 15, e: 3 }); expect([lastHours(m.h!.normal, now, 168), lastHours(m.h!.normal, now, 24)]).toEqual([1200, 600]); expect(m.lg!.tree).toEqual({ b: 6, o: 3, s: 240, n: 6 }); expect(H).toBeGreaterThan(0);
  });
  it('未滿一分鐘不上傳；上傳資料帶有交戰時間；擊殺清單只列封印傳奇', () => {
    const w = createWorld(1); w.time = 59; expect(runUpload(w)).toBeNull(); w.time = 61; w.stats.fights = { tree: [30.4, 2] }; expect(runUpload(w)!.lf).toEqual({ tree: [30, 2] }); expect(legendFights(w)).toEqual({ tree: [30, 2] });
    w.stats.defeated = ['右鋭', '枯竭沙漏', '枯竭沙漏', '空間行者']; w.wave.defeated = [0, 30]; expect(legendKills(w)).toEqual({ 枯竭沙漏: 1, 空間行者: 1 });
  });
  it('測試身分不掉任何物資', () => { const w = createWorld(1); w.cheats.noXp = true; for (const k of ['meat', 'bomb', 'chest'] as const) dropPickup(w, k, 0, 0); expect(w.pickups.count).toBe(0); });
});
describe('觀看：以世界＋操作重播', () => {
  it('操作編碼來回一致', () => { for (const [mx, my, blink] of [[0, 0, false], [1, -1, true], [-0.37, 0.92, false]] as const) { const o = readInput(packInput({ mx, my, aim: false, ax: 1, ay: 0, blink }), { mx: 9, my: 9, aim: true, ax: 0, ay: 0, blink: false }); expect([o.mx, o.my, o.blink, o.aim]).toEqual([mx, my, blink, false]); } });
  it('從中途的世界接上，重播 60 秒後核對值與每一位敵人都完全相同', () => {
    const w = createWorld(5, 'fire_pot', 'normal'), bot = new Bot(), E = new Engine(w), log = new InputLog(9999), marks = new Map<number, number>(); w.cheats.god = true;
    E.onStep = (i) => { if (w.tick % MARK_EVERY === 0) marks.set(w.tick, markOf(w)); log.push(w.tick, i); }; const go = (n: number): void => { for (let k = 0; k < n; k++) { w.evN = 0; const i = bot.think(w), q = { ...i, mx: Math.round(i.mx * 100) / 100, my: Math.round(i.my * 100) / 100, aim: false, ax: 1, ay: 0 }; if (k % 200 === 7) q.blink = true; E.advance(1 / 60, q); w.pendingLevels = 0; w.xpNext = 1e12; } };
    go(1500); const s = saveWorld(w), t0 = w.tick; go(3600); const v = loadWorld(s), tape = new InputTape(), p = log.since(t0); expect(p.a).toBeLessThanOrEqual(w.tick); expect(log.end).toBe(w.tick); expect(p.r.length).toBeLessThan(4000);
    tape.add(p.a, p.r, t0); const o = { mx: 0, my: 0, aim: false, ax: 1, ay: 0, blink: false };
    while (v.tick < w.tick) { const q = tape.take(v.tick)!; const m = marks.get(v.tick); if (m !== undefined && v.tick % MARK_EVERY === 0) expect(markOf(v)).toBe(m); v.evN = 0; step(v, readInput(q, o)); }
    expect(markOf(v)).toBe(markOf(w)); expect(v.enemies.live.map((e) => e.x)).toEqual(w.enemies.live.map((e) => e.x));
  });
});

