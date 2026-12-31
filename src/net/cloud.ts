/**
 * 雲端：Firebase Realtime Database 的 REST 介面（不打包 SDK，單檔更小）。
 * 路徑皆在 /yoreystrike 之下，安全性由資料庫規則把關。
 * 失敗一律不丟例外到遊戲流程：上傳失敗進離線佇列，讀取失敗回傳 null。
 */
import type { DifficultyId } from '../config/difficulty';

/** 網址可用 ?db= 覆寫（測試用本機模擬伺服器） */
const DB = ((): string => {
  try { const q = new URLSearchParams(location.search).get('db'); if (q && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(q)) return q; } catch { /* 非瀏覽器 */ }
  return 'https://coin-6c184-default-rtdb.firebaseio.com';
})();
const ROOT = 'yoreystrike';
export const SERVER_TIME = { '.sv': 'timestamp' } as const;
const url = (path: string, q = ''): string => (path.startsWith('../') ? `${DB}/${path.slice(3)}.json${q}` : `${DB}/${ROOT}/${path}.json${q}`);

async function req<T>(method: string, path: string, body?: unknown, q = '', headers: Record<string, string> = {}): Promise<{ ok: boolean; status: number; data: T | null; etag: string | null }> {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 8000);
  try {
    const r = await fetch(url(path, q), { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body), signal: ctl.signal, cache: 'no-store' });
    const text = await r.text();
    let data: T | null = null; try { data = JSON.parse(text) as T; } catch { /* 非 JSON */ }
    return { ok: r.ok, status: r.status, data, etag: r.headers.get('ETag') };
  } catch { return { ok: false, status: 0, data: null, etag: null }; } finally { clearTimeout(timer); }
}
/** 即時串流網址（EventSource） */
export const streamUrl = (path: string): string => url(path);
export const get = <T>(path: string, q = ''): Promise<T | null> => req<T>('GET', path, undefined, q).then((r) => (r.ok ? r.data : null));
export const put = (path: string, v: unknown): Promise<boolean> => req('PUT', path, v).then((r) => r.ok);
export const patch = (path: string, v: unknown): Promise<boolean> => req('PATCH', path, v).then((r) => r.ok);
export const putGet = <T>(path: string, v: unknown): Promise<T | null> => req<T>('PUT', path, v).then((r) => (r.ok ? r.data : null));
export const del = (path: string): Promise<boolean> => req('DELETE', path).then((r) => r.ok);
export const post = (path: string, v: unknown): Promise<string | null> => req<{ name: string }>('POST', path, v).then((r) => (r.ok && r.data ? r.data.name : null));

/** 玩家反饋：獨立根節點，只能寫入、不公開讀取；與時間戳一起原子寫入，規則據此限制頻率 */
export async function writeFeedback(pid: string, id: string, item: unknown, last: unknown): Promise<boolean> {
  return (await req('PATCH', `../yoreystrikeFeedback/${pid}`, { last, [`items/${id}`]: item }, '?print=silent')).ok;
}

/** 樂觀鎖交易：讀 ETag → 改 → if-match 寫回，衝突時重試 */
export async function transact<T>(path: string, fn: (cur: T | null) => T | null, tries = 6): Promise<T | null> {
  let r = await req<T>('GET', path, undefined, '', { 'X-Firebase-ETag': 'true' });
  for (let i = 0; i < tries; i++) {
    if (!r.etag || (!r.ok && r.status !== 412)) return null;
    const next = fn(r.data);
    if (next === null) return r.data;
    const w = await req<T>('PUT', path, next, '', { 'if-match': r.etag, 'X-Firebase-ETag': 'true' });
    if (w.ok) return w.data;
    if (w.status !== 412) return null;
    r = w; // 412 回應附帶最新值與 ETag
  }
  return null;
}

/** 以伺服器時間校正本機時鐘：回傳 server - local（毫秒） */
export async function serverOffset(path: string): Promise<number> {
  const t0 = Date.now(), v = await putGet<number>(path, SERVER_TIME), t1 = Date.now();
  return typeof v === 'number' ? v - (t0 + t1) / 2 : 0;
}

// ── 玩家身分（暱稱、隨機 id，無需登入） ─────────────────────
const PROFILE = 'yourui-tegong-profile';
export interface Profile { pid: string; name: string; /** 對戰模式的暱稱，與單機分開；沒設定過就先沿用單機暱稱 */ pvp?: string }
export function randomId(n: number, abc = 'abcdefghijkmnpqrstuvwxyz23456789'): string {
  const a = new Uint32Array(n); crypto.getRandomValues(a);
  let s = ''; for (const x of a) s += abc[x % abc.length]; return s;
}
export function profile(): Profile {
  try { const p = JSON.parse(localStorage.getItem(PROFILE) ?? 'null') as Profile | null; if (p && p.pid) return p; } catch { /* 無 */ }
  const p = { pid: randomId(12), name: '' }; try { localStorage.setItem(PROFILE, JSON.stringify(p)); } catch { /* 無 */ }
  return p;
}
/** 名字輸入成這個時，暫停選單會出現除錯面板；同時名字鎖定到本局結束。以字碼組成，不出現在遊戲檔案的文字裡 */
export const ADMIN = [31649, 29702, 21729].map((c) => String.fromCharCode(c)).join('');
/** 種子碼輸入這個：可以查看在線玩家與觀看，但不能發送戰報；當成名字沒有作用 */
export const PLANNER = [31574, 21123].map((c) => String.fromCharCode(c)).join('');
/** 給其他玩家看的名字 */
export const shownName = (n: string): string => (!n || n === ADMIN ? '無名騎士' : n);
export const isAdmin = (): boolean => profile().name === ADMIN;
let running = (): boolean => false;
/** 由主程式告知是否有尚未結束的一局（含已存檔、暫時離開的；合作不算） */
export const setRunning = (f: () => boolean): void => { running = f; };
export const nameLocked = (): boolean => isAdmin() && running();
/** free：合作大廳的暱稱不受鎖定影響 */
export function setName(name: string, free = false): Profile {
  if (!free && nameLocked()) return profile();
  const old = profile(), p = { ...old, name: cleanName(name) }; if (old.pvp === undefined && old.name) p.pvp = old.name; // 之前用過的名字留給對戰
  try { localStorage.setItem(PROFILE, JSON.stringify(p)); } catch { /* 無 */ }
  return p;
}
/** 對戰暱稱：獨立儲存；改名時同步段位排行上的名字 */
export const pvpName = (): string => { const p = profile(); return p.pvp ?? p.name; };
export function setPvpName(name: string): string {
  const was = pvpName(), n = cleanName(name), p = { ...profile(), pvp: n }; try { localStorage.setItem(PROFILE, JSON.stringify(p)); } catch { /* 無 */ }
  if (n && n !== was) void get<{ name: string }>(`stats/pvp/${p.pid}`).then((r) => { if (r && pvpName() === n) void put(`stats/pvp/${p.pid}/name`, n); });
  return n;
}
export const cleanName = (s: string): string => s.replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 16);

export type { DifficultyId };
