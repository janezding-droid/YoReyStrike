import { describe, expect, it } from 'vitest';
import { killerKey, mergeStats, type RunUpload } from '../src/net/board';

const run = (t: number): RunUpload => ({ pid: 'p', name: 'n', diff: 'normal', time: t, level: 5, kills: 100, bosses: 1, early: false, seed: 1, build: 'x', dmg: { knight_sword: 1000 }, evo: [], pas: ['might_crest'], ld: [], pl: [], dps: 1, bdps: 1, offers: { throwing_knives: 2, might_crest: 1 }, picks: { might_crest: 1 } });
describe('雲端統計', () => {
  it('合併多局：次數、平均、選取率資料正確分到武器與被動', () => {
    const s = mergeStats(mergeStats(null, run(60)), run(120));
    expect(s.games).toBe(2); expect(s.timeSum).toBe(180);
    expect(s.w.knight_sword.own).toBe(2); expect(s.w.knight_sword.dmg).toBe(2000);
    expect(s.w.throwing_knives.offer).toBe(4); expect(s.p.might_crest.pick).toBe(2); expect(s.p.might_crest.own).toBe(2);
  });
});
describe('擊殺總榜', () => { it('階數合併、舊稱與提早結算', () => { for (const k of ['炳漢', '炳漢・二階', '炳漢 3階', '炳漢（二階）', '炳漢第2階']) expect(killerKey(k)).toBe('炳漢'); expect(killerKey('小怪')).toBe('雜兵'); expect(killerKey('提早結算')).toBeNull(); expect(killerKey('')).toBeNull(); }); });
