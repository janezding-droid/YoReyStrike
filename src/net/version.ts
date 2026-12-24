/**
 * 版本控管：網站上的 version.json 列出歷次發布（b＝版本號、t＝發布時間）。
 * - 有比目前更新的版本 → 要求更新。
 * - 被新版取代超過 2 天的版本打出的成績不列入排行榜（舊紀錄保留）。
 */
import { GAME_URL } from '../config/site';

export interface Release { b: string; t: number }
export const GRACE_MS = 2 * 86_400_000;
const EVERY = 60_000;
declare const __RELEASES__: Release[];
const known = (): Release[] => (typeof __RELEASES__ === 'undefined' ? [] : __RELEASES__);

/** 某版本被取代的時間；仍是最新版則為 null。沒有版本號的舊紀錄視為最舊 */
export function supersededAt(build: string, list: readonly Release[]): number | null {
  let t: number | null = null; for (const r of list) if (r.b > build && (t === null || r.t < t)) t = r.t;
  return t;
}
export const expired = (build: string, at: number, list: readonly Release[]): boolean => { const t = supersededAt(build, list); return t !== null && at - t > GRACE_MS; };
export const newest = (list: readonly Release[]): string => list.reduce((m, r) => (r.b > m ? r.b : m), '');

let cache: Release[] | null = null, asked = 0;
/** 取得發布清單；離線或被擋時沿用上次結果或內建清單 */
export async function releases(force = false): Promise<Release[]> {
  if (cache && !force && Date.now() - asked < EVERY) return cache;
  try {
    const local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname), base = local ? './' : GAME_URL, r = await fetch(`${base}version.json?t=${Date.now()}`, { cache: 'no-store', signal: AbortSignal.timeout(6000) });
    const d = (await r.json()) as { list?: Release[] }; if (r.ok && Array.isArray(d.list)) { cache = d.list.filter((x) => typeof x?.b === 'string' && typeof x.t === 'number'); asked = Date.now(); }
  } catch { /* 離線：略過 */ }
  return cache ?? known();
}
/** 有新版時回傳版本號，否則 null */
export async function checkUpdate(): Promise<string | null> { const v = newest(await releases(true)); return v > __BUILD__ ? v : null; }
