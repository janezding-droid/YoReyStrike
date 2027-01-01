/** 暱稱只有一個：改名後立刻同步到封神榜、榮譽榜與對戰段位；名冊（stats/names）讓規則不允許改寫的舊紀錄也顯示目前的名字。 */
import { ADMIN, get, profile, put, synced } from './cloud';

const PATH = 'stats/names', BOARDS = ['normal', 'hell', 'ultra', 'honor'];
let memo: { at: number; p: Promise<Record<string, string>> } | null = null, busy = false, again = false;
/** 每位玩家目前的暱稱；20 秒內重複使用 */
export function liveNames(): Promise<Record<string, string>> { const now = Date.now(); if (!memo || now - memo.at > 20_000) memo = { at: now, p: get<Record<string, string>>(PATH).then((d) => d ?? {}) }; return memo.p; }
/** 把名單上的名字換成目前的暱稱（純函式） */
export const withNames = <T extends { pid: string; name: string }>(l: readonly T[], n: Record<string, string>): T[] => l.map((r) => (n[r.pid] ? { ...r, name: n[r.pid] } : r));
/** 名字和上次同步的不同就送出；送到一半又改名會再送一次 */
export async function pushName(): Promise<void> {
  const { pid, name, sy } = profile(); if (!name || name === ADMIN || sy === name) return; if (busy) { again = true; return; } busy = true;
  const to = async (at: string): Promise<void> => { const was = await get<string>(`${at}/name`); if (was !== null && was !== name) await put(`${at}/name`, name); };
  const ok = await put(`${PATH}/${pid}`, name); await Promise.all([...BOARDS.map((d) => to(`board/${d}/${pid}`)), to(`stats/pvp/${pid}`)]); memo = null; if (ok) synced(name);
  busy = false; if (again) { again = false; void pushName(); }
}
