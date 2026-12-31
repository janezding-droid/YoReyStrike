/**
 * 找人一起玩：進行中與等待中的合作房清單（stats/crooms）、申請加入（房間資料的 a 欄位）、房間邀請（stats/inv）。
 * 清單只放名字與時間，不放房號；申請要房內任何一位玩家點了戰報才算同意。
 */
import { get, del, profile, put, serverOffset, SERVER_TIME, shownName, pvpName } from './cloud';

export const PARTY = { /** 清單多久更新、多久沒更新就不列出（毫秒） */ list: 10_000, fresh: 32_000, /** 標題多久查一次 */ look: 12_000,
  /** 申請戰報顯示幾秒、多久內的申請才顯示、申請者最多等多久 */ askSec: 5, askFresh: 9000, wait: 60_000, /** 邀請：查詢間隔、有效時間、戰報顯示幾秒、同一人多久能再邀 */ poll: 5000, invFresh: 60_000, invSec: 10, again: 10_000 };
let skewP: Promise<number> | null = null;
/** 伺服器現在時間 */
export async function serverNow(): Promise<number> { skewP ??= serverOffset(`stats/clk/${profile().pid}`); return Date.now() + (await skewP); }

export interface OpenRoom { cid: string; /** 名字與是否人機 */ u: [string, number][]; /** 目前與曾經的玩家：可以直接回來 */ m: string[]; t: number; at: number; v: string; /** 還在等待室 */ w?: 1 }
export const announceRoom = (cid: string, r: Omit<OpenRoom, 'cid' | 'at'>): Promise<boolean> => put(`stats/crooms/${cid}`, { ...r, at: SERVER_TIME });
export const unlistRoom = (cid: string): Promise<boolean> => del(`stats/crooms/${cid}`);
export async function fetchRooms(): Promise<OpenRoom[] | null> {
  const d = await get<Record<string, Omit<OpenRoom, 'cid'>>>('stats/crooms'); if (!d) return d === null ? [] : null; const now = await serverNow();
  return Object.entries(d).map(([cid, r]) => ({ ...r, cid })).filter((r) => r.at && now - r.at < PARTY.fresh && Array.isArray(r.u)).sort((a, b) => b.t - a.t);
}
/** 還沒看過的新申請：[玩家編號, 名字]；等待室與局內共用 */
export function newAsks(a: Record<string, { n: string; at: number; ok?: boolean }> | undefined, now: number, seen: Map<string, number>): [string, string][] {
  const o: [string, string][] = []; for (const [pid, q] of Object.entries(a ?? {})) { if (!q || q.ok || !q.at || now - q.at > PARTY.askFresh || seen.get(pid) === q.at) continue; seen.set(pid, q.at); o.push([pid, q.n]); } return o;
}
export type RoomKind = 'coop' | 'pvp';
export interface Invite { k: RoomKind; c: string; n: string; at: number }
const last = new Map<string, number>();
export async function sendInvite(pid: string, k: RoomKind, code: string): Promise<boolean> {
  const now = Date.now(); if (now - (last.get(pid) ?? 0) < PARTY.again) return false; last.set(pid, now);
  return put(`stats/inv/${pid}`, { k, c: code, n: shownName(k === 'pvp' ? pvpName() : profile().name), at: SERVER_TIME });
}
/** 定時看有沒有人邀請我；每張邀請只通知一次 */
export class Inbox {
  private t = 0; private seen = 0; private busy = false;
  constructor(private got: (i: Invite) => void) {}
  update(): void {
    const now = Date.now(); if (this.busy || now - this.t < PARTY.poll) return; this.t = now; this.busy = true;
    void (async () => { const i = await get<Invite>(`stats/inv/${profile().pid}`); if (!i?.at || i.at <= this.seen) return; this.seen = i.at; if ((await serverNow()) - i.at < PARTY.invFresh && /^\d{3}$/.test(String(i.c)) && (i.k === 'coop' || i.k === 'pvp')) this.got(i); })().finally(() => (this.busy = false));
  }
}
