import { describe, expect, it } from 'vitest';
import type { RunUpload } from '../src/net/board';
import { mergePlayers } from '../src/net/players';
import { addMine, dayFrom, HOUR, hourOf, sinceDay } from '../src/net/tally';
import { killLines, legendLines, statLines } from '../src/ui/playerDetail';

const tw = (d: number, h: number, m = 0): number => Date.UTC(2026, 11, d, h - 8, m), run = (pid: string, name: string, o: Partial<RunUpload> & { ts: number }): RunUpload & { ts: number } => ({ pid, name, diff: 'normal', time: 600, level: 5, kills: 10, bosses: 2, early: false, seed: 1, build: 'x', dmg: {}, evo: [], pas: [], offers: {}, picks: {}, ...o });
describe('本日遊玩時間', () => {
  it('台灣時間早上 7 點重新計算', () => {
    expect(dayFrom(tw(29, 21))).toBe(hourOf(tw(29, 7))); expect(dayFrom(tw(29, 6, 59))).toBe(hourOf(tw(28, 7))); expect(dayFrom(tw(29, 7))).toBe(hourOf(tw(29, 7)));
    const h = { [hourOf(tw(29, 6))]: 100, [hourOf(tw(29, 7))]: 20, [hourOf(tw(29, 20))]: 3 }; expect(sinceDay(h, tw(29, 21))).toBe(23); expect(sinceDay(h, tw(29, 6, 30))).toBe(100 + 23); expect(sinceDay(h, tw(30, 7))).toBe(0); expect(HOUR).toBe(3600000);
  });
});
describe('各玩家細項', () => {
  it('有個人累計的用累計，沒有的由逐局明細補算；名字取最新', () => {
    const now = Date.now(), mine = { a: { ...addMine(null, 'coopAll', { time: 900, kills: 1, bosses: 1, level: 3, early: false, lg: { archer: [4, 2] }, lf: { archer: [60, 2] } }, now), n: '甲' } };
    const l = mergePlayers(mine, [run('a', '甲舊', { ts: now - 9e6 }), run('b', '乙舊', { ts: now - 9e6, kb: '右鋭' }), run('b', '乙', { ts: now - 5e6, kb: '右鋭・貳階' }), run('c', '丙', { ts: now, ai: true })], { a: { t: { 雜兵: 3 } } }, {}, now, () => false);
    expect(l.map((p) => p.name).sort()).toEqual(['丙', '乙', '甲'].sort()); expect(statLines['總遊戲次數']('normal', l)).toEqual([{ name: '乙', v: 2, cells: ['2 場'] }]); expect(statLines['總遊戲次數']('coopAll', l)[0].name).toBe('甲'); expect(statLines['總遊戲次數']('aiAll', l)[0].name).toBe('丙'); expect(statLines['平均存活']('normal', l)[0].v).toBe(600);
    expect(killLines('右鋭', l)).toEqual([{ name: '乙', v: 2, cells: ['2 次'] }]); expect(killLines('雜兵', l)[0].cells).toEqual(['3 次']); expect(legendLines('archer', '黑夜射手', l)[0].cells.slice(0, 4)).toEqual(['4', '2', '50%', '0']);
  });
});
