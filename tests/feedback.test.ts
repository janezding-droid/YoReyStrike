import { describe, expect, it } from 'vitest';
import { cleanText, FB, waitMs, type FbItem } from '../src/net/feedback';
const at = (...t: number[]): FbItem[] => t.map((x, i) => ({ id: String(i), at: x, type: '建議', text: 'x', info: '', sent: true }));
describe('反饋頻率限制', () => {
  const T = 1e12, G = FB.gapMs, D = 86_400_000;
  it('兩則至少間隔 10 分鐘', () => { expect(waitMs([], T)).toBe(0); expect(waitMs(at(T), T + 1000)).toBe(G - 1000); expect(waitMs(at(T), T + G)).toBe(0); });
  it('一天最多五則，最舊一則滿 24 小時後恢復', () => { const l = at(T, T + G, T + 2 * G, T + 3 * G, T + 4 * G), n = T + 6 * G; expect(waitMs(l, n)).toBe(T + D - n); expect(waitMs(l, T + D)).toBe(0); expect(waitMs(l.slice(1), n)).toBe(0); });
  it('時鐘往回調不會卡超過一個間隔', () => expect(waitMs(at(T + D * 30), T)).toBe(G));
  it('內容去控制字元、保留換行並截長', () => { expect(cleanText('  a\u0007b\nc ')).toBe('ab\nc'); expect(cleanText('字'.repeat(900)).length).toBe(FB.max); });
});
