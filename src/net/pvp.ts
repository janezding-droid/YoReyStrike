/** 對戰模式的連線：房間、即時串流（斷線時改輪詢）、名次結算與 Elo 紀錄。資料放在 duels/<代碼>，段位在 stats/pvp/<玩家>。 */
import { ELO, MODE_NAME, PVP, type PvpMode } from '../config/pvp';
import { eloDeltas, sidesOf, teamOf, type PvpRoom, type PvpSnap, type PvpUser } from '../sim/pvpRules';
import { Mesh, type RtcNode } from './rtc';
import { ADMIN, get, isAdmin, profile, put, pvpName, serverOffset, SERVER_TIME, shownName, streamUrl, transact } from './cloud';

export interface PvpRecord { name: string; elo: number; g: number; w: number; m?: Record<string, { g: number; w: number }>; last?: string[]; at?: number }
/** 戰績分類鍵：1v1 沿用舊鍵 2，大亂鬥為人數，2v2 另計 */
export const modeKey = (mode: PvpMode | undefined, n: number): string => (mode === 'team' ? 't4' : String(n));
export const keyName = (k: string): string => (k === '2' ? MODE_NAME.duel : k === 't4' ? MODE_NAME.team : `${k} 人${MODE_NAME.ffa}`);
export interface LadderRow extends PvpRecord { pid: string }
/** 對戰連線的共同介面：真人連線與電腦練習都實作它 */
export interface PvpLink {
  readonly code: string; readonly side: number; readonly practice: boolean; data: PvpRoom; error: string;
  now(): number; readonly startAt: number; /** 所有對手都已直連：可以更頻繁地送出 */ readonly fast?: boolean;
  send(s: Omit<PvpSnap, 'at'>): void; /** 送出目前裝備 */ gear(code: string): void; /** 賽點加注：先送出的一方算數，回傳是否由我方成立 */ raise(pct: number): Promise<boolean>;
  result(k: number, v: number): void; call(k: number, at: number): void; quit(side: number): void;
  settle(order: number[]): Promise<number[]>; close(): void;
}
/** 把串流的局部更新套進本機資料 */
export function applyDelta(root: Record<string, unknown>, path: string, v: unknown, merge: boolean): Record<string, unknown> {
  const ks = path.split('/').filter(Boolean); if (!ks.length) return merge ? { ...root, ...(v as object) } : ((v ?? {}) as Record<string, unknown>);
  let o = root; for (const k of ks.slice(0, -1)) o = (o[k] && typeof o[k] === 'object' ? o[k] : (o[k] = {})) as Record<string, unknown>;
  const k = ks[ks.length - 1]; if (merge) o[k] = { ...(o[k] as object), ...(v as object) }; else if (v === null) delete o[k]; else o[k] = v; return root;
}
export class PvpNet implements PvpLink {
  readonly practice = false; error = ''; offset = 0; private es: EventSource | null = null; private live = 0; private timer = 0; private closed = false; private busy = false;
  constructor(readonly code: string, readonly side: number, public data: PvpRoom) {}
  /** 房號只有三位數、會重複使用：以種子區分是哪一場 */
  private get key(): string { return `${this.code}-${this.data.seed}`; }
  now(): number { return Date.now() + this.offset; }
  get startAt(): number { return this.data.state === 'ready' && this.data.readyAt ? this.data.readyAt + PVP.countdown : 0; }
  async open(): Promise<void> { this.offset = await serverOffset(`duels/${this.code}/clk${this.side}`); this.stream(); this.timer = window.setInterval(() => void this.poll(), 900); }
  private stream(): void {
    if (typeof EventSource === 'undefined') return;
    try {
      const es = (this.es = new EventSource(streamUrl(`duels/${this.code}`)));
      const on = (merge: boolean) => (ev: Event): void => { try { const m = JSON.parse((ev as MessageEvent<string>).data) as { path: string; data: unknown }; const seat = /^\/s\/(\d)$/.exec(m.path); if (seat && this.mesh?.linked(Number(seat[1]))) return; this.data = applyDelta(this.data as unknown as Record<string, unknown>, m.path, m.data, merge) as unknown as PvpRoom; this.live = Date.now(); this.error = ''; } catch { /* 忽略壞封包 */ } };
      es.addEventListener('put', on(false)); es.addEventListener('patch', on(true)); es.addEventListener('keep-alive', () => (this.live = Date.now()));
    } catch { this.es = null; }
  }
  /** 串流安靜太久才用輪詢補上 */
  private async poll(): Promise<void> {
    if (this.closed || this.busy || Date.now() - this.live < 3000) return; this.busy = true;
    const d = await get<PvpRoom>(`duels/${this.code}`); this.busy = false; if (this.closed) return; if (d) { this.data = d; this.error = ''; } else this.error = '連線中斷，重試中…';
  }
  private sending = false;
  // ── 直連：決鬥時每秒約 20 次位置與冷卻；連不上就走雲端 ──
  private mesh: Mesh | null = null; private cloudT = 0;
  private others(): number[] { return sidesOf(this.data).filter((i) => i !== this.side && !!this.data.u?.[i] && !this.data.q?.[i]); }
  /** 所有對手都已直連 */
  get fast(): boolean { const o = this.others(); return !!this.mesh && o.length > 0 && o.every((i) => this.mesh!.linked(i)); }
  private link(): void {
    if (this.mesh || this.closed || this.data.state !== 'ready') return;
    this.mesh = new Mesh(`duels/${this.code}`, this.side, () => this.now(), () => this.data as unknown as RtcNode, { state: (i, d) => { if (typeof d !== 'string') return; try { const s = JSON.parse(d) as PvpSnap; if (s.at > (this.data.s?.[i]?.at ?? 0)) (this.data.s ??= {})[i] = s; this.live = Date.now(); } catch { /* 壞封包 */ } }, event: () => undefined });
  }
  send(s: Omit<PvpSnap, 'at'>): void {
    this.link(); if (this.mesh) { this.mesh.tick(this.others()); const m = JSON.stringify({ ...s, at: this.now() }); for (const i of this.others()) this.mesh.state(i, m); }
    const t = Date.now(); if (this.sending || t < this.cloudT) return; this.cloudT = t + (this.fast ? PVP.sendSlow : PVP.sendClash - 20); this.sending = true; void put(`duels/${this.code}/s/${this.side}`, { ...s, at: SERVER_TIME }).finally(() => (this.sending = false)); }
  gear(code: string): void { (this.data.l ??= {})[this.side] = code; void put(`duels/${this.code}/l/${this.side}`, code); }
  async raise(pct: number): Promise<boolean> { const r = await transact<{ side: number; pct: number }>(`duels/${this.code}/rb`, (cur) => (cur ? null : { side: this.side, pct })); if (r) this.data.rb = r; return r?.side === this.side; }
  result(k: number, v: number): void { ((this.data.r ??= {})[k] ??= {})[this.side] = v; void this.sure(`duels/${this.code}/r/${k}/${this.side}`, v); }
  call(k: number, at: number): void { const o = this.data.ch?.[k]; if (o && o <= at) return; (this.data.ch ??= {})[k] = at; void this.sure(`duels/${this.code}/ch/${k}`, at); }
  quit(side: number): void { (this.data.q ??= {})[side] = true; void this.sure(`duels/${this.code}/q/${side}`, true); }
  private async sure(p: string, v: unknown): Promise<void> { for (let i = 0; i < 4; i++) { if (await put(p, v)) return; await new Promise((r) => setTimeout(r, 400 * (i + 1))); } }
  /** 第一個寫入名次的人替全員更新 Elo；其他人稍後確認自己的有寫到。以房間代碼去重，不會重複計算 */
  async settle(order: number[]): Promise<number[]> {
    let first = false; const r = await transact<number[]>(`duels/${this.code}/res`, (cur) => { first = !cur; return cur ? null : order; }), fin = Array.isArray(r) ? r : order, us = sidesOf(this.data).map((i) => this.data.u[i]), ds = eloDeltas(this.data, fin), win = (i: number): boolean => teamOf(this.data, i) === teamOf(this.data, fin[0]);
    if (first) for (const i of sidesOf(this.data)) await this.credit(i, us[i], ds[i], win(i)); else { await new Promise((q) => setTimeout(q, 4000)); await this.credit(this.side, us[this.side], ds[this.side], win(this.side)); }
    return fin;
  }
  private async credit(_i: number, u: PvpUser, d: number, win: boolean): Promise<void> {
    if (u.name === ADMIN || u.x) return; // 不上榜
    await transact<PvpRecord>(`stats/pvp/${u.pid}`, (cur) => {
      const c = cur ?? { name: u.name, elo: ELO.start, g: 0, w: 0 }; if (c.last?.includes(this.key)) return null;
      const n = modeKey(this.data.mode, this.data.n), m = { ...(c.m ?? {}) }, q = m[n] ?? { g: 0, w: 0 }; m[n] = { g: q.g + 1, w: q.w + (win ? 1 : 0) };
      return { ...c, name: u.name, elo: Math.max(ELO.floor, c.elo + d), g: c.g + 1, w: c.w + (win ? 1 : 0), m, last: [...(c.last ?? []), this.key].slice(-8), at: SERVER_TIME as unknown as number };
    });
  }
  /** 等人時離開：房主離開＝關房，其他人只讓出位置 */
  async leaveLobby(): Promise<void> {
    this.close();
    await transact<PvpRoom>(`duels/${this.code}`, (d) => { if (!d || d.state === 'ready' || d.state === 'gone') return null; if (this.side === 0) return { ...d, state: 'gone' }; const u: Record<string, PvpUser> = { ...d.u }; delete u[this.side]; return { ...d, u }; });
  }
  close(): void { this.closed = true; this.mesh?.close(); this.mesh = null; this.es?.close(); this.es = null; clearInterval(this.timer); }
}
export async function myRecord(): Promise<PvpRecord> { const p = profile(); return (await get<PvpRecord>(`stats/pvp/${p.pid}`)) ?? { name: pvpName(), elo: ELO.start, g: 0, w: 0 }; }
export async function fetchLadder(): Promise<LadderRow[] | null> {
  const d = await get<Record<string, PvpRecord>>('stats/pvp'); if (d === null) return null;
  return Object.entries(d).map(([pid, r]) => ({ ...r, pid })).filter((r) => r.g > 0 && r.name !== ADMIN).sort((a, b) => b.elo - a.elo || b.w - a.w);
}
async function meUser(starter: string): Promise<PvpUser> { const p = profile(), r = await myRecord(); return { pid: p.pid, name: shownName(pvpName()), elo: r.elo, g: r.g, starter, ...(isAdmin() || pvpName() === ADMIN ? { x: 1 } : {}) }; }
/** 找一個沒人在用的三位數房號：已關閉、已結算或開超過一小時的舊房間可以重複使用 */
export async function freeCode(): Promise<string | null> {
  for (let i = 0; i < 14; i++) { const code = String(100 + (crypto.getRandomValues(new Uint32Array(1))[0] % 900)), d = await get<{ state?: string; res?: unknown; created?: number }>(`duels/${code}`); if (!d || d.state === 'gone' || d.res || Date.now() - (d.created ?? 0) > 3_600_000) return code; }
  return null;
}
export async function createPvp(mode: PvpMode, n: number, starter: string, pub: boolean): Promise<PvpNet | string> {
  const u = await meUser(starter);
  for (let i = 0; i < 2; i++) {
    const code = await freeCode(); if (!code) return '房號暫時用完了，請稍後再試。';
    const d: PvpRoom = { kind: 'pvp', state: pub ? 'pvpopen' : 'pvpwait', mode, n, created: SERVER_TIME as unknown as number, seed: crypto.getRandomValues(new Uint32Array(1))[0] >>> 0, build: __BUILD__, u: { 0: u } };
    if (!(await put(`duels/${code}`, d))) return '無法連線到雲端，請稍後再試。';
    const l = new PvpNet(code, 0, { ...d, created: Date.now() }); await l.open(); return l;
  }
  return '建立失敗，請再試一次。';
}
export async function joinPvp(code: string, starter: string): Promise<PvpNet | string> {
  code = code.trim(); if (!/^\d{3}$/.test(code)) return '房號是三位數字。';
  const u = await meUser(starter); let why = '', side = -1;
  const r = await transact<PvpRoom>(`duels/${code}`, (d) => {
    why = ''; side = -1;
    if (!d || d.kind !== 'pvp') { why = '找不到這個對戰房。'; return null; }
    if (d.build !== __BUILD__) { why = '雙方遊戲版本不同，請兩邊都重新整理頁面。'; return null; }
    if (d.state !== 'pvpopen' && d.state !== 'pvpwait') { why = '這個房間已開打或已關閉。'; return null; }
    const us: Record<string, PvpUser> = d.u ?? {}; if (Object.values(us).some((x) => x?.pid === u.pid)) { why = '不能重複加入同一個房間。'; return null; }
    side = sidesOf(d).find((i) => !us[i]) ?? -1; if (side < 0) { why = '房間已滿。'; return null; }
    const nu: Record<string, PvpUser> = { ...us, [side]: u }, full = sidesOf(d).every((i) => nu[i]);
    return { ...d, u: nu, ...(full ? { state: 'ready' as const, readyAt: SERVER_TIME as unknown as number } : {}) };
  });
  if (why) return why; if (!r || side < 0) return '加入失敗，請再試一次。';
  const l = new PvpNet(code, side, r); await l.open(); return l;
}
/** 隨機配對：找同人數、同版本、近期開的公開房；沒有就自己開一間等人 */
export async function quickPvp(mode: PvpMode, n: number, starter: string): Promise<PvpNet | string> {
  const off = await serverOffset(`duels/T${profile().pid}`), list = await get<Record<string, PvpRoom>>('duels', '?orderBy=%22state%22&equalTo=%22pvpopen%22&limitToLast=30'), now = Date.now() + off, mine = profile().pid;
  const c = Object.entries(list ?? {}).filter(([, d]) => d.kind === 'pvp' && d.mode === mode && d.n === n && d.build === __BUILD__ && d.u && !Object.values(d.u).some((x) => x?.pid === mine) && now - d.created < 600_000).sort((a, b) => Object.keys(b[1].u).length - Object.keys(a[1].u).length || b[1].created - a[1].created);
  for (const [code] of c) { const r = await joinPvp(code, starter); if (typeof r !== 'string') return r; }
  return createPvp(mode, n, starter, true);
}
