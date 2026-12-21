/** 局內存檔：寫入 localStorage；失敗（容量、無痕模式）時靜默略過。對決局不存。 */
import { DIFFICULTY_MAP, type DifficultyId } from '../config/difficulty';
import { loadWorld, saveWorld } from '../sim/saveState';
import type { World } from '../sim/world';

const KEY = 'yourui-tegong-run', META = 'yourui-tegong-run-meta';
export interface RunMeta { diff: DifficultyId; time: number; level: number; kills: number; ts: number; build: string }

export function saveRun(w: World): boolean {
  if (w.phase === 'gameover' || w.duel) return false;
  try {
    const meta: RunMeta = { diff: w.diff.id, time: w.time, level: w.level, kills: w.stats.kills, ts: Date.now(), build: __BUILD__ };
    localStorage.setItem(KEY, saveWorld(w)); localStorage.setItem(META, JSON.stringify(meta));
    return true;
  } catch (e) { console.warn('存檔失敗', e); clearRun(); return false; }
}
export function runMeta(): RunMeta | null {
  try { const m = JSON.parse(localStorage.getItem(META) ?? 'null') as RunMeta | null; return m && DIFFICULTY_MAP[m.diff] && localStorage.getItem(KEY) ? m : null; } catch { return null; }
}
export function loadRun(): World | null {
  try { const s = localStorage.getItem(KEY); return s ? loadWorld(s) : null; } catch (e) { console.warn('存檔無法讀取', e); clearRun(); return null; }
}
export function clearRun(): void { try { localStorage.removeItem(KEY); localStorage.removeItem(META); } catch { /* 無儲存權限 */ } }
