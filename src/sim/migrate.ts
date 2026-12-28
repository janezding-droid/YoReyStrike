/** 舊存檔的首領名單重排：BOSSES 或 TAIL 的順序改變後，把存檔裡的序號換成新名單的序號。 */
import { bossDefAt, BOSSES, ROSTER, ROSTER_VER } from '../config/bosses';
import { LEGEND_BASE } from '../config/legends';
import type { World } from './world';

/** 第 1 版名單：哨虞、哨騎排在第 18、19 位，也還沒有輪替傳奇 */
const OLD: readonly string[] = ((): string[] => { const l = BOSSES.map((b) => b.id).filter((id) => id !== 'shaoyu' && id !== 'shaoqi'); l.splice(17, 0, 'shaoyu', 'shaoqi'); return l; })();
/** 舊名單第 k 位在新名單的索引 */
export const oldIndex = (k: number): number => BOSSES.findIndex((b) => b.id === OLD[k]);
export function oldOrder(o: number): number { return o < 0 || o >= LEGEND_BASE ? o : Math.floor(o / OLD.length) * ROSTER + oldIndex(o % OLD.length); }
/** 存檔裡的設定路徑：bosses.BOSSES.<舊索引>… → 新索引 */
export const oldPath = (p: string): string => p.replace(/^(bosses\.BOSSES\.)(\d+)/, (_, a: string, k: string) => a + oldIndex(Number(k)));

export function migrateRoster(w: World): void {
  const v = w.wave; if (v.rv === ROSTER_VER) return; v.rv = ROSTER_VER;
  // 接下來輪到的若正是搬走的哨虞哨騎，改接舊名單的下一位
  const next = OLD[v.bossOrder % OLD.length] === 'shaoyu' ? v.bossOrder + 2 : v.bossOrder, times: number[] = [];
  w.stats.bossTimes.forEach((t, k) => { times[oldOrder(k)] = t; });
  for (let k = 0, last = 0; k < times.length; k++) last = times[k] ??= last;
  w.stats.bossTimes = times; v.bossOrder = oldOrder(next); v.defeated = v.defeated.map(oldOrder);
  v.announced = new Set([...v.announced].map((k) => oldOrder(k >> 1) * 2 + (k & 1)));
  for (const e of w.enemies.live) if (e.boss >= 0) {
    e.boss = oldOrder(e.boss); const rt = e.bossRt; if (!rt) continue;
    rt.order = oldOrder(rt.order); if (!rt.lg) rt.def = bossDefAt(rt.order);
  }
  for (const t of w.twins) { t.a = oldOrder(t.a); t.b = oldOrder(t.b); if (t.soul) t.soul.order = oldOrder(t.soul.order); }
}
