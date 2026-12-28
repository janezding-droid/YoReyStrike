/** 局內存檔：寫入 localStorage；失敗（容量、無痕模式）時靜默略過，不影響其他存檔。單機兩格、合作一格；對戰不存。 */
import { DIFFICULTY_MAP, type DifficultyId } from '../config/difficulty';
import { loadWorld, saveWorld } from '../sim/saveState';
import type { World } from '../sim/world';

export type Slot = 'a' | 'b' | 'coop';
/** 某一格玩滿這麼久，就會多出另一格 */
export const LONG_RUN = 3600;
const KEY: Record<Slot, string> = { a: 'yourui-tegong-run', b: 'yourui-tegong-run-b', coop: 'yourui-tegong-run-coop' };
const meta = (s: Slot): string => (s === 'a' ? 'yourui-tegong-run-meta' : KEY[s] + '-meta');
export interface RunMeta { diff: DifficultyId; time: number; level: number; kills: number; ts: number; build: string; /** 合作：房間、座位與隊友名字 */ ai?: boolean; cid?: string; side?: number; who?: string }
export const SOLO: readonly Slot[] = ['a', 'b'];

export function saveRun(w: World, slot: Slot = 'a', extra: Partial<RunMeta> = {}): boolean {
  if (w.phase === 'gameover' || w.duel || (w.coop !== null) !== (slot === 'coop')) return false;
  try {
    const m: RunMeta = { diff: w.diff.id, time: w.time, level: w.level, kills: w.stats.kills, ts: Date.now(), build: __BUILD__, ...(w.stats.ai ? { ai: true } : {}), ...extra };
    localStorage.setItem(KEY[slot], saveWorld(w)); localStorage.setItem(meta(slot), JSON.stringify(m)); return true;
  } catch (e) { console.warn('存檔失敗', e); return false; }
}
export function runMeta(slot: Slot = 'a'): RunMeta | null {
  try { const m = JSON.parse(localStorage.getItem(meta(slot)) ?? 'null') as RunMeta | null; return m && DIFFICULTY_MAP[m.diff] && localStorage.getItem(KEY[slot]) ? m : null; } catch { return null; }
}
export function loadRun(slot: Slot = 'a'): World | null {
  try { const s = localStorage.getItem(KEY[slot]); return s ? loadWorld(s) : null; } catch (e) { console.warn('存檔無法讀取', e); return null; /* 不刪除：修好讀檔的版本還能救回 */ }
}
export function clearRun(slot: Slot = 'a'): void { try { localStorage.removeItem(KEY[slot]); localStorage.removeItem(meta(slot)); } catch { /* 無儲存權限 */ } }
/** 目前有的單機存檔 */
export const soloRuns = (): { slot: Slot; m: RunMeta }[] => SOLO.flatMap((slot) => { const m = runMeta(slot); return m ? [{ slot, m }] : []; });
/** 開新局要用哪一格：玩滿一小時的存檔保留不動，改用另一格；兩格都滿一小時則用較短的那格。over＝會被覆蓋的存檔 */
export function newSlot(runs: { slot: Slot; m: { time: number } }[] = soloRuns()): { slot: Slot; over: boolean } {
  const short = runs.filter((r) => r.m.time < LONG_RUN).sort((a, b) => a.m.time - b.m.time)[0]; if (short) return { slot: short.slot, over: true };
  const free = SOLO.find((s) => !runs.some((r) => r.slot === s)); if (free) return { slot: free, over: false };
  return { slot: [...runs].sort((a, b) => a.m.time - b.m.time)[0].slot, over: true };
}
