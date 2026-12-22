import { describe, expect, it } from 'vitest';
import { mergeStats, type RunUpload } from '../src/net/board';
import { Duel } from '../src/net/duel';

const run = (t: number): RunUpload => ({ pid: 'p', name: 'n', diff: 'normal', time: t, level: 5, kills: 100, bosses: 1, early: false, seed: 1, build: 'x', dmg: { knight_sword: 1000 }, evo: [], pas: ['might_crest'], ld: [], pl: [], dps: 1, bdps: 1, offers: { throwing_knives: 2, might_crest: 1 }, picks: { might_crest: 1 } });
describe('雲端統計', () => {
  it('合併多局：次數、平均、選取率資料正確分到武器與被動', () => {
    const s = mergeStats(mergeStats(null, run(60)), run(120));
    expect(s.games).toBe(2); expect(s.timeSum).toBe(180);
    expect(s.w.knight_sword.own).toBe(2); expect(s.w.knight_sword.dmg).toBe(2000);
    expect(s.w.throwing_knives.offer).toBe(4); expect(s.p.might_crest.pick).toBe(2); expect(s.p.might_crest.own).toBe(2);
  });
});
describe('對決勝負', () => {
  const mk = (opp: object | undefined, now = 1000): Duel => { const d = new Duel('AB', 0); d.data = { state: 'ready', created: 0, seed: 1, diff: 'normal', starter: 'knight_sword', build: 'x', h: { pid: 'a', name: 'a' }, readyAt: 0, p1: opp as never }; d.offset = now - Date.now(); return d; };
  it('存活久者勝、同秒比擊殺、對手未結束則等待、對手已超過我則直接判負', () => {
    expect(mk({ t: 50, k: 1, dead: true, at: 900, paused: false }).result(60, 0, true)).toBe('win');
    expect(mk({ t: 60, k: 9, dead: true, at: 900, paused: false }).result(60, 3, true)).toBe('lose');
    expect(mk({ t: 40, k: 9, dead: false, at: 900, paused: false }).result(60, 3, true)).toBe(null);
    expect(mk({ t: 70, k: 9, dead: false, at: 900, paused: false }).result(60, 3, true)).toBe('lose');
    expect(mk({ t: 40, k: 9, dead: false, at: 0, paused: false }, 60000).result(60, 3, true)).toBe('win');
    expect(mk({ t: 40, dead: true, at: 0 }).result(60, 3, false)).toBe(null);
  });
});
