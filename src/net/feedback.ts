/**
 * 玩家反饋：先存在這台裝置，再送上雲端；送不出去就留著，下次自動補送。
 * 頻率限制有兩層：本機（間隔＋每日上限）與資料庫規則（同一玩家 10 分鐘一則，見 firebase/database.rules.json）。
 */
import { profile, randomId, SERVER_TIME, writeFeedback } from './cloud';

export const FB = { gapMs: 10 * 60_000, perDay: 5, min: 5, max: 500, keep: 20 } as const;
export const FB_TYPES = ['建議', '問題回報', '平衡', '其他'] as const;
export type FbType = (typeof FB_TYPES)[number];
export interface FbItem { id: string; at: number; type: FbType; text: string; info: string; sent: boolean }
interface FbStore { items: FbItem[]; draft: string; type: FbType }
const KEY = 'yourui-tegong-feedback';

export function loadFb(): FbStore {
  try { const d = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<FbStore> | null; if (d) return { items: Array.isArray(d.items) ? d.items : [], draft: d.draft ?? '', type: d.type ?? '建議' }; } catch { /* 無 */ }
  return { items: [], draft: '', type: '建議' };
}
function save(d: FbStore): boolean { try { localStorage.setItem(KEY, JSON.stringify(d)); return true; } catch { return false; } }
export function saveDraft(draft: string, type: FbType): void { save({ ...loadFb(), draft, type }); }

/** 還要等多久才能再填（毫秒）；0＝可以送。clock 往回調時以間隔為上限，不會永久卡住 */
export function waitMs(items: readonly FbItem[], now: number): number {
  const last = items.reduce((m, x) => Math.max(m, x.at), 0), gap = last ? Math.min(FB.gapMs, last + FB.gapMs - now) : 0;
  const day = items.filter((x) => x.at <= now && now - x.at < 86_400_000).map((x) => x.at).sort((a, b) => b - a);
  const cap = day.length >= FB.perDay ? day[FB.perDay - 1] + 86_400_000 - now : 0;
  return Math.max(0, gap, cap);
}
export const waitText = (ms: number): string => { const m = Math.ceil(ms / 60_000); return m >= 60 ? `${Math.ceil(m / 60)} 小時` : `${m} 分鐘`; };
export const cleanText = (s: string): string => s.replace(/[\u0000-\u0009\u000b-\u001f]/g, '').trim().slice(0, FB.max);

let busy = false;
/** 依序補送；雲端同一玩家有間隔限制，一次只送最舊的一則 */
export async function flushFeedback(): Promise<void> {
  if (busy) return; busy = true;
  try {
    const it = loadFb().items.filter((x) => !x.sent).sort((a, b) => a.at - b.at)[0]; if (!it) return;
    const me = profile(), ok = await writeFeedback(me.pid, it.id, { type: it.type, text: it.text, name: me.name || '無名騎士', info: it.info.slice(0, 300), ts: SERVER_TIME }, SERVER_TIME);
    if (ok) { const d = loadFb(); for (const x of d.items) if (x.id === it.id) x.sent = true; save(d); }
  } finally { busy = false; }
}
/** 送出一則：回傳 'sent' 已送達、'kept' 已存在裝置待補送、其餘為未受理的原因 */
export async function submitFeedback(type: FbType, raw: string, info: string): Promise<'sent' | 'kept' | 'short' | 'wait' | 'full'> {
  const text = cleanText(raw), d = loadFb(), now = Date.now();
  if (text.length < FB.min) return 'short';
  if (waitMs(d.items, now) > 0) return 'wait';
  const it: FbItem = { id: randomId(12), at: now, type, text, info, sent: false };
  const all = [it, ...d.items]; while (all.length > FB.keep) { const k = all.map((x) => x.sent).lastIndexOf(true); all.splice(k > 0 ? k : all.length - 1, 1); }
  if (!save({ items: all, draft: '', type })) return 'full';
  await flushFeedback();
  return loadFb().items.find((x) => x.id === it.id)?.sent ? 'sent' : 'kept';
}
