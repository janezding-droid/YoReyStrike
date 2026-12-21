/**
 * 同種子即時對決：兩人同時開打同一個種子、同難度、同起始武器，存活較久者勝（同秒比擊殺）。
 * 以輪詢 REST 同步（每秒一次），不需長連線。開打時刻以伺服器時間對齊。
 */
import type { DifficultyId } from '../config/difficulty';
import type { WeaponId } from '../config/weapons';
import { get, patch, profile, put, randomId, serverOffset, SERVER_TIME, transact } from './cloud';

export interface DuelSide { pid: string; name: string }
export interface DuelSnap { t: number; hp: number; mhp: number; lv: number; k: number; b: number; dead: boolean; paused: boolean; at: number }
export interface DuelData {
  state: 'open' | 'wait' | 'ready' | 'gone'; created: number; seed: number; diff: DifficultyId; starter: WeaponId; build: string;
  h: DuelSide; g?: DuelSide; readyAt?: number; p0?: DuelSnap; p1?: DuelSnap;
}
export const DUEL = { countdown: 5000, staleMs: 20000, pausedStaleMs: 120000, openMaxAge: 90000, poll: 1000, report: 2000 };
export type DuelResult = 'win' | 'lose' | 'draw' | null;

export class Duel {
  data: DuelData | null = null; offset = 0; error = ''; lastPoll = 0;
  constructor(readonly code: string, readonly side: 0 | 1) {}
  get me(): DuelSnap | undefined { return this.side ? this.data?.p1 : this.data?.p0; }
  get opp(): DuelSnap | undefined { return this.side ? this.data?.p0 : this.data?.p1; }
  get oppName(): string { return (this.side ? this.data?.h.name : this.data?.g?.name) || '對手'; }
  /** 伺服器時間 */
  now(): number { return Date.now() + this.offset; }
  /** 開打時刻（伺服器時間）；尚未配對到人則為 0 */
  get startAt(): number { return this.data?.state === 'ready' && this.data.readyAt ? this.data.readyAt + DUEL.countdown : 0; }
  async sync(): Promise<boolean> {
    this.lastPoll = Date.now();
    const d = await get<DuelData>(`duels/${this.code}`);
    if (!d) { this.error = '連線中斷，重試中…'; return false; }
    this.data = d; this.error = ''; return true;
  }
  async calibrate(): Promise<void> { this.offset = await serverOffset(`duels/${this.code}/clk${this.side}`); }
  report(s: Omit<DuelSnap, 'at'>): Promise<boolean> { return patch(`duels/${this.code}/p${this.side}`, { ...s, at: SERVER_TIME }); }
  /** 對手是否已離線（心跳過久沒更新） */
  oppGone(): boolean {
    const o = this.opp; if (!o) return this.startAt > 0 && this.now() - this.startAt > DUEL.staleMs;
    return !o.dead && this.now() - o.at > (o.paused ? DUEL.pausedStaleMs : DUEL.staleMs);
  }
  /** 勝負：雙方都結束（陣亡或離線）才定案 */
  result(myT: number, myK: number, iAmDone: boolean): DuelResult {
    if (!iAmDone) return null;
    const o = this.opp, gone = this.oppGone();
    if (!o) return gone ? 'win' : null;
    if (!o.dead && !gone) return o.t > myT ? 'lose' : null;
    const ot = o.t;
    if (Math.abs(myT - ot) < 0.05) return myK > o.k ? 'win' : myK < o.k ? 'lose' : 'draw';
    return myT > ot ? 'win' : 'lose';
  }
  async leave(): Promise<void> { if (this.data && (this.data.state === 'open' || this.data.state === 'wait')) await patch(`duels/${this.code}`, { state: 'gone' }); }
}

const me = (): DuelSide => { const p = profile(); return { pid: p.pid, name: p.name || '無名騎士' }; };
const newCode = (): string => randomId(5, 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789');

/** 建立對決房；isPublic 為隨機配對池中的房間 */
export async function createDuel(diff: DifficultyId, starter: WeaponId, isPublic: boolean): Promise<Duel | null> {
  for (let i = 0; i < 3; i++) {
    const code = newCode();
    if (await get(`duels/${code}`)) continue;
    const seed = (crypto.getRandomValues(new Uint32Array(1))[0]) >>> 0;
    const d = { state: isPublic ? 'open' : 'wait', created: SERVER_TIME, seed, diff, starter, build: __BUILD__, h: me() };
    if (!(await put(`duels/${code}`, d))) return null;
    const duel = new Duel(code, 0); await duel.calibrate(); await duel.sync(); return duel;
  }
  return null;
}
/** 以代碼加入；回傳錯誤訊息字串表示失敗 */
export async function joinDuel(code: string): Promise<Duel | string> {
  code = code.trim().toUpperCase();
  if (!/^[A-Z0-9]{4,8}$/.test(code)) return '代碼格式不正確';
  let why = '';
  const r = await transact<DuelData>(`duels/${code}`, (d) => {
    if (!d) { why = '找不到這個對決房'; return null; }
    if (d.build !== __BUILD__) { why = `雙方版本不同（對方 ${d.build}，你 ${__BUILD__}），請兩邊都重新整理頁面`; return null; }
    if ((d.state !== 'open' && d.state !== 'wait') || d.g) { why = '這個房間已開打或已關閉'; return null; }
    if (d.h.pid === profile().pid) { why = '不能加入自己開的房間'; return null; }
    return { ...d, g: me(), state: 'ready', readyAt: SERVER_TIME as unknown as number };
  });
  if (why) return why;
  if (!r || r.state !== 'ready') return '加入失敗，請再試一次';
  const duel = new Duel(code, 1); await duel.calibrate(); await duel.sync(); return duel;
}
/** 隨機配對：先找同難度、同版本、近期開的公開房；沒有就自己開一間等人 */
export async function quickMatch(diff: DifficultyId, starter: WeaponId): Promise<Duel | null> {
  const off = await serverOffset(`duels/T${profile().pid}`);
  const list = await get<Record<string, DuelData>>('duels', '?orderBy=%22state%22&equalTo=%22open%22&limitToLast=30');
  const now = Date.now() + off, mine = profile().pid;
  const cands = Object.entries(list ?? {}).filter(([, d]) => d.diff === diff && d.build === __BUILD__ && d.h.pid !== mine && now - d.created < DUEL.openMaxAge).sort((a, b) => b[1].created - a[1].created);
  for (const [code] of cands) { const r = await joinDuel(code); if (typeof r !== 'string') return r; }
  return createDuel(diff, starter, true);
}
