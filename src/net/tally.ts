/**
 * 遊玩時間與個人累計。全部放在 stats 之下（只增加欄位，不影響既有資料）：
 * - stats/time/<分頁>/<小時序號>＝那一小時結束的局合計玩了幾秒；一週內、本日由此加總，資料量固定。
 * - stats/mine/<pid>＝本人的累計（各分頁總計、近一週的小時桶、地方傳奇）。第一次建立時由逐局明細補算單機部分。
 */
import { MIN_RUN } from '../config/balance';
import type { DifficultyId } from '../config/difficulty';
import { ADMIN, get, profile, put, transact } from './cloud';
import type { RunUpload } from './board';

export type StatTab = DifficultyId | 'pvpAll' | 'coopAll' | 'aiAll';
export const STAT_TABS: readonly StatTab[] = ['normal', 'hell', 'ultra', 'pvpAll', 'coopAll', 'aiAll'];
const EXTRA = new Set<StatTab>(['pvpAll', 'coopAll', 'aiAll']);
/** 每天幾點（UTC）重新計算「本日」：台灣時間早上 7 點 */
const DAY_AT = 23;
export const HOUR = 3_600_000, WEEK = 168;
/** 這個版本起才寫小時桶；更早的局由逐局明細補算，過了一週就不必再讀 */
export const TIME_FROM = { build: '261228-0000', at: 1798387200000 };
export interface Totals { g: number; t: number; k: number; b: number; l: number; e: number }
export type LegendOwn = Record<string, { b: number; o: number; s: number; n: number }>;
export interface Mine { v: number; /** 暱稱 */ n?: string; tab: Partial<Record<StatTab, Totals>>; h?: Partial<Record<StatTab, Record<string, number>>>; lg?: LegendOwn }
type RunLike = Pick<RunUpload, 'pid' | 'name' | 'time' | 'kills' | 'bosses' | 'level' | 'early' | 'build'> & { diff: DifficultyId; ts?: number; lg?: RunUpload['lg']; lf?: RunUpload['lf'] };

export const hourOf = (ms: number): number => Math.floor(ms / HOUR);
/** 最近 n 小時的桶合計 */
export function lastHours(h: Record<string, number> | null | undefined, now: number, n: number): number { const from = hourOf(now) - n; let s = 0; for (const [k, v] of Object.entries(h ?? {})) if (Number(k) > from) s += v; return s; }
/** 今天從哪個小時算起 */
export const dayFrom = (now: number): number => { const h = hourOf(now); return Math.floor((h - DAY_AT) / 24) * 24 + DAY_AT; };
/** 本日（早上 7 點起）的桶合計 */
export function sinceDay(h: Record<string, number> | null | undefined, now: number): number { const from = dayFrom(now); let s = 0; for (const [k, v] of Object.entries(h ?? {})) if (Number(k) >= from) s += v; return s; }
/** 把一局併入本人累計（純函式） */
export function addMine(cur: Mine | null, tab: StatTab, r: Pick<RunLike, 'time' | 'kills' | 'bosses' | 'level' | 'early' | 'lg' | 'lf'>, at: number, now = at): Mine {
  const m: Mine = cur ?? { v: 1, tab: {} }; m.tab ??= {}; m.h ??= {}; m.lg ??= {};
  const t = (m.tab[tab] ??= { g: 0, t: 0, k: 0, b: 0, l: 0, e: 0 }), h = (m.h[tab] ??= {}), k = hourOf(at), old = hourOf(now) - WEEK;
  t.g++; t.t += r.time; t.k += r.kills; t.b += r.bosses; t.l += r.level; if (r.early) t.e++;
  h[k] = Math.round((h[k] ?? 0) + r.time); for (const q of Object.keys(h)) if (Number(q) <= old) delete h[q];
  for (const [id, [b, o]] of Object.entries(r.lg ?? {})) { const q = (m.lg[id] ??= { b: 0, o: 0, s: 0, n: 0 }); q.b += b; q.o += o; }
  for (const [id, [s, n]] of Object.entries(r.lf ?? {})) { const q = (m.lg[id] ??= { b: 0, o: 0, s: 0, n: 0 }); q.s = Math.round(q.s + s); q.n += n; }
  return m;
}
const MIN = MIN_RUN;
let allRuns: Promise<RunLike[] | null> | null = null;
/** 舊版的逐局明細；同一次開啟只讀一次 */
function oldRuns(): Promise<RunLike[] | null> { return (allRuns ??= get<Record<string, RunLike>>('runs').then((d) => { if (!d) { allRuns = null; return null; } return Object.values(d).filter((r) => r && r.time >= MIN && r.name !== ADMIN); })); }
/** 本人累計；雲端還沒有就由逐局明細補算並存回 */
export async function fetchMine(): Promise<Mine | null> {
  const pid = profile().pid, path = `stats/mine/${pid}`, cur = await get<Mine>(path); if (cur?.tab) return cur;
  const l = await oldRuns(); if (!l) return null; let m: Mine | null = null; const now = Date.now();
  for (const r of l) if (r.pid === pid) m = addMine(m, r.diff, r, r.ts ?? 0, now);
  if (m) await put(path, m); return m ?? { v: 1, tab: {} };
}
/** 一局結束：全體小時桶與本人累計。要在逐局明細寫入「之前」先呼叫 fetchMine，補算才不會重複計入這一局 */
export async function addPlay(tab: StatTab, r: Pick<RunLike, 'time' | 'kills' | 'bosses' | 'level' | 'early' | 'lg' | 'lf'>, at = Date.now()): Promise<void> {
  await transact<number>(`stats/time/${tab}/${hourOf(at)}`, (v) => Math.round((v ?? 0) + r.time));
  await transact<Mine>(`stats/mine/${profile().pid}`, (cur) => ({ ...addMine(cur, tab, r, at), n: profile().name || '無名騎士' }));
}
/** 全體最近一週與本日的遊玩秒數 */
export async function fetchRecent(tab: StatTab): Promise<{ week: number; day: number }> {
  const now = Date.now(), from = hourOf(now) - WEEK, h = await get<Record<string, number>>(`stats/time/${tab}`, `?orderBy=%22$key%22&startAt=%22${from + 1}%22`);
  let week = lastHours(h, now, WEEK), day = sinceDay(h, now);
  if (!EXTRA.has(tab) && now < TIME_FROM.at + 9 * 24 * HOUR) for (const r of (await oldRuns()) ?? []) { if (r.diff !== tab || r.build >= TIME_FROM.build || !r.ts) continue; const d = hourOf(now) - hourOf(r.ts); if (d < WEEK) week += r.time; if (hourOf(r.ts) >= dayFrom(now)) day += r.time; }
  return { week, day };
}
