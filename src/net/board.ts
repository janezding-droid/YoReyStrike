/** 跨裝置封神榜與全體數據總覽。上傳失敗的成績留在離線佇列，下次開啟時補傳。 */
import type { DifficultyId } from '../config/difficulty';
import { LEGACY_PASSIVES, PASSIVES } from '../config/passives';
import { LEGENDS } from '../config/legends';
import { damageRows } from '../sim/progression';
import type { World } from '../sim/world';
import { expired, releases } from './version';
import { ADMIN, get, post, profile, put, SERVER_TIME, transact, isAdmin } from './cloud';

/** 封神榜上的武器組合（舊紀錄沒有這些欄位） */
export interface LoadoutItem { id: string; lv: number; evo: boolean; dmg: number; dps: number; bdps: number }
export interface BoardRow { pid: string; name: string; time: number; level: number; kills: number; bosses: number; ts: number; dps?: number; bdps?: number; build?: string; /** 擊殺玩家的敵人 */ kb?: string; ld?: LoadoutItem[]; pas?: { id: string; lv: number }[] }
export interface ItemStat { offer: number; pick: number; own: number; dmg: number; evo: number }
export interface DiffStats { games: number; timeSum: number; killSum: number; bossSum: number; levelSum: number; early: number; w: Record<string, ItemStat>; p: Record<string, ItemStat> }
export interface RunUpload {
  pid: string; name: string; diff: DifficultyId; time: number; level: number; kills: number; bosses: number; early: boolean; seed: number; build: string; kb?: string;
  /** 結束時間（本機時鐘）：判斷是否為過期舊版 */ at?: number;
  /** 本局各武器：傷害、是否進化 */ dmg: Record<string, number>; evo: string[];
  /** 本局持有的被動 */ pas: string[];
  /** 武器組合與 DPS（封神榜詳情用） */ ld?: LoadoutItem[]; pl?: { id: string; lv: number }[]; dps?: number; bdps?: number;
  offers: Record<string, number>; picks: Record<string, number>;
  /** 地方傳奇：[生成次數, 被解除封印次數] */ lg?: Record<string, [number, number]>;
}
const OUTBOX = 'yourui-tegong-outbox';
const PASSIVE_IDS = new Set<string>([...PASSIVES.map((p) => p.id), ...Object.keys(LEGACY_PASSIVES)]);

/** 開局這麼多秒內就結束的局，不以任何形式計入 */
export const MIN_RUN = 60;
/** 由結束的世界整理出上傳資料；用過除錯功能的局回傳 null */
export function runUpload(w: World): RunUpload | null {
  if (w.stats.tainted || w.time < MIN_RUN || isAdmin()) return null;
  const me = profile(), dmg: Record<string, number> = {}, evo: string[] = [];
  const rows = damageRows(w), ld: LoadoutItem[] = [];
  let tot = 0, btot = 0;
  for (const r of rows) {
    dmg[r.id] = Math.round((dmg[r.id] ?? 0) + r.dmg); if (r.evolved && !evo.includes(r.id)) evo.push(r.id);
    tot += r.dmg; btot += r.bossDmg;
    ld.push({ id: r.id, lv: r.level, evo: r.evolved, dmg: Math.round(r.dmg), dps: Math.round(r.dps * 10) / 10, bdps: Math.round(r.bossDps * 10) / 10 });
  }
  const r1 = (v: number): number => Math.round(v * 10) / 10;
  return {
    pid: me.pid, name: me.name || '無名騎士', diff: w.diff.id, time: Math.round(w.time * 10) / 10, level: w.level, kills: w.stats.kills, bosses: w.stats.bossKills,
    early: w.stats.endedEarly, seed: w.seed, build: __BUILD__, kb: w.stats.endedEarly ? '提早結算' : w.stats.killer, at: Date.now(), dmg, evo, pas: w.passives.filter((p) => !p.temp).map((p) => p.id),
    offers: { ...w.stats.offers }, picks: { ...w.stats.picks },
    lg: legendCount(w), ld, pl: w.passives.filter((p) => !p.temp).map((p) => ({ id: p.id, lv: p.level })), dps: r1(tot / Math.max(1, w.time)), bdps: r1(btot / Math.max(1, w.stats.bossTime)),
  };
}
// ── 地方傳奇：全體玩家累計的生成與挑戰次數 ──
export type LegendTally = Record<string, { b: number; o: number }>;
/** 本局各傳奇的生成次數（玩家走近、身分確定）與解除封印次數；都是 0 的不列 */
export function legendCount(w: World): Record<string, [number, number]> { const t: Record<string, [number, number]> = {}; LEGENDS.forEach((L, i) => { const o = w.map.sites.filter((s) => s.i === i && s.state !== 0).length, b = Math.max(o, w.born[i] ?? 0); if (b) t[L.id] = [b, o]; }); return t; }
export function addLegends(cur: LegendTally | null, l: Record<string, [number, number]>): LegendTally { const t: LegendTally = { ...(cur ?? {}) }; for (const [id, [b, o]] of Object.entries(l)) t[id] = { b: (t[id]?.b ?? 0) + b, o: (t[id]?.o ?? 0) + o }; return t; }
export const fetchLegends = (): Promise<LegendTally | null> => get<LegendTally>('stats/legends');
/** 合作局不上封神榜，只由帶隊者補記傳奇次數 */
export async function submitCoopLegends(w: World): Promise<void> { if (isAdmin() || !w.coop?.lead || w.time < MIN_RUN) return; const l = legendCount(w); if (Object.keys(l).length) await transact<LegendTally>('stats/legends', (cur) => addLegends(cur, l)); }
const blank = (): ItemStat => ({ offer: 0, pick: 0, own: 0, dmg: 0, evo: 0 });
/** 把一局併入總表（純函式，方便測試） */
export function mergeStats(cur: DiffStats | null, r: RunUpload): DiffStats {
  const s: DiffStats = cur ?? { games: 0, timeSum: 0, killSum: 0, bossSum: 0, levelSum: 0, early: 0, w: {}, p: {} };
  s.w ??= {}; s.p ??= {};
  s.games++; s.timeSum += r.time; s.killSum += r.kills; s.bossSum += r.bosses; s.levelSum += r.level; if (r.early) s.early++;
  const box = (id: string): ItemStat => { const t = PASSIVE_IDS.has(id) ? s.p : s.w; return (t[id] ??= blank()); };
  for (const [id, n] of Object.entries(r.offers)) box(id).offer += n;
  for (const [id, n] of Object.entries(r.picks)) box(id).pick += n;
  for (const [id, d] of Object.entries(r.dmg)) { const b = box(id); b.own++; b.dmg += d; }
  for (const id of r.evo) box(id).evo++;
  for (const id of r.pas) box(id).own++;
  return s;
}
/** 對戰結束：併入數據總覽的對戰分頁（不進存活封神榜） */
export async function submitPvpRun(w: World): Promise<void> {
  if (isAdmin() || w.time < MIN_RUN) return; const was = w.stats.tainted; w.stats.tainted = false; const r = runUpload(w); w.stats.tainted = was; if (r) await transact<DiffStats>('stats/pvpAll', (cur) => mergeStats(cur, r));
}
async function send(r: RunUpload): Promise<boolean> {
  if (r.name === ADMIN || r.time < MIN_RUN) return true;
  const me: BoardRow = { pid: r.pid, name: r.name, time: r.time, level: r.level, kills: r.kills, bosses: r.bosses, ts: 0, dps: r.dps, bdps: r.bdps, build: r.build, kb: r.kb ?? '', ld: r.ld, pas: r.pl };
  const id = await post('runs', { ...r, ts: SERVER_TIME });
  if (!id) return false;
  // 新版推出超過 2 天仍用舊版打的局：只留明細，不列入封神榜與總覽
  if (expired(r.build, r.at ?? Date.now(), await releases())) return true;
  // 排行只保留個人最佳：規則會拒絕較差成績，這裡先比對省一次寫入
  const prev = await get<BoardRow>(`board/${r.diff}/${r.pid}`);
  if (!prev || prev.time <= r.time) await put(`board/${r.diff}/${r.pid}`, { ...me, ts: SERVER_TIME });
  await transact<DiffStats>(`stats/${r.diff}`, (cur) => mergeStats(cur, r));
  if (killerKey(r.kb) && r.build !== EARLY_KB.build) await transact<KillTally>('stats/killers', (cur) => addKill(cur, r.kb));
  if (r.lg && Object.keys(r.lg).length) await transact<LegendTally>('stats/legends', (cur) => addLegends(cur, r.lg!));
  if (killerKey(r.kb)) await addOwn(r);
  return true;
}
// ── 擊殺總榜：各首領、傳奇、精英與雜兵累計擊殺玩家的次數（三個難度合計） ──
/** 這一版已記錄擊殺者，但還沒有總榜：改由逐局明細補算，避免漏掉 */
const EARLY_KB = { build: '261224-2203', from: 1798121002458, days: 4 };
/** 統一名稱：去掉階數、舊稱改為雜兵；提早結算與空白不算 */
export function killerKey(kb: string | undefined): string | null {
  const k = (kb ?? '').split('・')[0].replace(/\s*[（(]?第?[0-9一二三四五六七八九十]+階[）)]?$/, '').replace(/[.#$[\]/]/g, '').trim(); return !k || k === '提早結算' || k === '—' ? null : k === '小怪' ? '雜兵' : k;
}
export type KillTally = Record<string, number>;
export function addKill(cur: KillTally | null, kb: string | undefined): KillTally { const t = { ...(cur ?? {}) }, k = killerKey(kb); if (k) t[k] = (t[k] ?? 0) + 1; return t; }
export async function fetchKills(): Promise<[string, number][] | null> {
  const [now, runs] = await Promise.all([get<KillTally>('stats/killers'), get<Record<string, RunUpload>>('runs', `?orderBy=%22ts%22&startAt=${EARLY_KB.from}&endAt=${EARLY_KB.from + EARLY_KB.days * 86_400_000}`)]);
  if (now === null && runs === null) return null;
  let t: KillTally = {}; for (const [k, n] of Object.entries(now ?? {})) { const q = killerKey(k); if (q) t[q] = (t[q] ?? 0) + n; } for (const r of Object.values(runs ?? {})) if (r?.build === EARLY_KB.build && r.name !== ADMIN) t = addKill(t, r.kb);
  return Object.entries(t).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-Hant'));
}
/** 本人被各敵人擊殺的次數。第一次由逐局明細補算（只取能計入總榜的局），之後每局累加 */
interface OwnTally { t: KillTally; at: number }
async function scanOwn(pid: string): Promise<KillTally | null> {
  const [runs, list] = await Promise.all([get<Record<string, RunUpload & { ts?: number }>>('runs', `?orderBy=%22ts%22&startAt=${EARLY_KB.from}`), releases()]); if (!runs) return null;
  let t: KillTally = {}; for (const r of Object.values(runs)) if (r?.pid === pid && r.name !== ADMIN && !expired(r.build, r.ts ?? 0, list)) t = addKill(t, r.kb);
  return t;
}
/** 上傳一局之後呼叫：這局的明細已寫入，所以首次補算已包含它 */
async function addOwn(r: RunUpload): Promise<void> {
  const path = `stats/ownKills/${r.pid}`, cur = await get<OwnTally>(path);
  const t = cur?.t ? addKill(cur.t, r.kb) : await scanOwn(r.pid); if (t) await put(path, { t, at: SERVER_TIME });
}
export async function fetchOwnKills(): Promise<KillTally> {
  const pid = profile().pid, path = `stats/ownKills/${pid}`, cur = await get<OwnTally>(path); if (cur) return cur.t ?? {};
  const t = await scanOwn(pid); if (!t) return {}; if (Object.keys(t).length) void put(path, { t, at: SERVER_TIME }); return t;
}
const readBox = (): RunUpload[] => { try { const a = JSON.parse(localStorage.getItem(OUTBOX) ?? '[]') as RunUpload[]; return Array.isArray(a) ? a : []; } catch { return []; } };
const writeBox = (a: RunUpload[]): void => { try { localStorage.setItem(OUTBOX, JSON.stringify(a.slice(-30))); } catch { /* 無 */ } };
let flushing = false;
/** 上傳一局；失敗留在佇列。回傳是否已送達 */
export async function submitRun(r: RunUpload | null): Promise<boolean> {
  if (r) writeBox([...readBox(), r]);
  return flushOutbox();
}
export async function flushOutbox(): Promise<boolean> {
  if (flushing) return false; flushing = true;
  try {
    let box = readBox(), ok = true;
    while (box.length) { if (!(await send(box[0]))) { ok = false; break; } box = readBox().slice(1); writeBox(box); }
    return ok;
  } finally { flushing = false; }
}
export const pendingUploads = (): number => readBox().length;

/** 在榜上改名：三個難度的紀錄一起改，只動名字。回傳成功與失敗的筆數（太舊版本的紀錄雲端不允許修改） */
export async function renameBoard(name: string): Promise<{ ok: number; bad: number }> {
  const pid = profile().pid, r = await Promise.all((['normal', 'hell', 'ultra'] as DifficultyId[]).map(async (d) => { const was = await get<string>(`board/${d}/${pid}/name`); return was === null || was === name ? null : put(`board/${d}/${pid}/name`, name); }));
  return { ok: r.filter((x) => x === true).length, bad: r.filter((x) => x === false).length };
}
/** 去掉過期舊版寫入的列；更新前就存在的紀錄不受影響 */
export async function fetchBoard(diff: DifficultyId, n = 50): Promise<BoardRow[] | null> {
  const rows = await fetchRows(diff, n + 30); if (!rows) return null;
  const list = await releases(); return rows.filter((r) => r.name !== ADMIN && !expired(r.build ?? '', r.ts, list)).slice(0, n);
}
async function fetchRows(diff: DifficultyId, n: number): Promise<BoardRow[] | null> {
  const d = await get<Record<string, BoardRow>>(`board/${diff}`, `?orderBy=%22time%22&limitToLast=${n}`);
  if (d === null) { const all = await get<Record<string, BoardRow>>(`board/${diff}`); if (all === null) return null; return sortRows(all).slice(0, n); }
  return sortRows(d);
}
const sortRows = (d: Record<string, BoardRow>): BoardRow[] => Object.entries(d ?? {}).map(([pid, r]) => ({ ...r, pid })).sort((a, b) => b.time - a.time || b.kills - a.kills);
export const fetchStats = (diff: DifficultyId | 'pvpAll'): Promise<DiffStats | null> => get<DiffStats>(`stats/${diff}`);
