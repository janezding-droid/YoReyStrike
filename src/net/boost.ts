/** 多人增益（stats/fx）與懸賞（stats/bounty）。只有測試身分的介面能寫入設定；玩家只寫自己的進度與領取。 */
import { ELO } from '../config/pvp';
import { BOUNTY, cleanFx, FX_ITEMS, fxOk, type FxKind, type FxSet } from '../config/multiFx';
import { ADMIN, get, isAdmin, patch, profile, put, pvpName, randomId, SERVER_TIME, shownName, transact } from './cloud';
import { serverNow } from './party';
import type { PvpRecord } from './pvp';

let memo: { at: number; p: Promise<FxSet> } | null = null;
/** 目前的設定；半分鐘內重複使用。讀不到就當作沒有增益 */
export function fetchFx(fresh = false): Promise<FxSet> { const now = Date.now(); if (fresh || !memo || now - memo.at > 30_000) memo = { at: now, p: get<FxSet>('stats/fx').then((d) => { const o: FxSet = {}; for (const x of FX_ITEMS) if (fxOk(d?.[x.id])) o[x.id] = d![x.id]; return o; }) }; return memo.p; }
export const roomFx = async (kind: FxKind): Promise<FxSet> => cleanFx(await fetchFx(true), kind);
export async function saveFx(v: FxSet): Promise<boolean> { if (!isAdmin()) return false; memo = null; return patch('stats/fx', { ...v, ts: SERVER_TIME }); }

export interface Bounty { /** 要擊殺幾個、哪一位首領、加幾杯、幾份 */ x: number; y: string; z: number; w: number; /** 開始時間 */ at: number; off?: boolean; done?: number; p?: Record<string, { n: string; c: number }>; got?: Record<string, { n: string; at: number }> }
export type BountyRow = Bounty & { id: string };
const inRange = (v: number, [a, b]: readonly [number, number]): boolean => Number.isInteger(v) && v >= a && v <= b;
export const bountyBad = (b: Pick<Bounty, 'x' | 'z' | 'w'>, delayMin: number): string => (!inRange(b.x, BOUNTY.kills) ? `擊殺數要是 ${BOUNTY.kills.join('～')} 的整數` : !inRange(b.z, BOUNTY.cups) ? `杯數要是 ${BOUNTY.cups.join('～')} 的整數` : !inRange(b.w, BOUNTY.slots) ? `份數要是 ${BOUNTY.slots.join('～')} 的整數` : !(delayMin >= 0 && delayMin <= BOUNTY.delayMax) ? '延後時間要在 0～7 天之間' : '');
export const leftOf = (b: Bounty): number => Math.max(0, b.w - Object.keys(b.got ?? {}).length);
/** 正在進行：已開始、沒下架、還有剩 */
export const running = (b: Bounty, now: number): boolean => !b.off && b.at <= now && leftOf(b) > 0;
export async function fetchBounties(): Promise<{ rows: BountyRow[]; now: number }> {
  const [d, now] = await Promise.all([get<Record<string, Bounty>>('stats/bounty'), serverNow()]);
  const rows = Object.entries(d ?? {}).filter(([, b]) => b && typeof b.at === 'number' && !b.off && !bountyBad(b, 0) && (leftOf(b) > 0 || now - Math.max(...Object.values(b.got ?? {}).map((g) => g.at)) < BOUNTY.keep)).map(([id, b]) => ({ ...b, id })).sort((a, b) => Number(leftOf(b) > 0) - Number(leftOf(a) > 0) || a.at - b.at); return { rows, now };
}
export async function postBounty(b: Pick<Bounty, 'x' | 'y' | 'z' | 'w'>, delayMin: number): Promise<string> { const why = bountyBad(b, delayMin); if (why) return why; if (!isAdmin()) return '沒有權限'; return (await put(`stats/bounty/${randomId(8)}`, { ...b, at: Math.round((await serverNow()) + delayMin * 60_000) })) ? '' : '暫時連不上雲端'; }
export const dropBounty = (id: string): Promise<boolean> => (isAdmin() ? put(`stats/bounty/${id}/off`, true) : Promise.resolve(false));
/** 擊殺了某位首領：推進所有相關的懸賞。回傳要顯示的戰報 */
export async function bountyKill(name: string): Promise<string[]> {
  const { rows, now } = await fetchBounties(), pid = profile().pid, out: string[] = [], me = shownName(profile().name);
  for (const b of rows) {
    if (b.y !== name || !running(b, now) || b.got?.[pid]) continue; const r = await transact<{ n: string; c: number }>(`stats/bounty/${b.id}/p/${pid}`, (c) => ({ n: me, c: Math.min(b.x, (c?.c ?? 0) + 1) })); if (!r) continue; if (r.c < b.x) { out.push(`懸賞進度：${b.y} ${r.c}／${b.x}`); continue; }
    // 先搶名額，搶到才加杯
    let mine = false; const g = await transact<Record<string, { n: string; at: number }>>(`stats/bounty/${b.id}/got`, (c) => { mine = false; const cur = c ?? {}; if (cur[pid] || Object.keys(cur).length >= b.w) return null; mine = true; return { ...cur, [pid]: { n: me, at: now } }; }); if (!g || !mine) { out.push('懸賞已被領完'); continue; }
    await transact<PvpRecord>(`stats/pvp/${pid}`, (c) => ({ ...(c ?? { name: shownName(pvpName()), elo: ELO.start, g: 0, w: 0 }), elo: (c?.elo ?? ELO.start) + b.z })); out.push(`完成懸賞！擊殺 ${b.x} 個${b.y}，獲得 ${b.z} 杯`);
  }
  return out;
}
export const canHunt = (): boolean => profile().name !== ADMIN;
