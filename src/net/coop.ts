/** 合作模式的連線。房間放在 duels/c<cid>（長期保留，供繼續），三位數房號只是指向它的捷徑。 */
import type { DifficultyId } from '../config/difficulty';
import { ALL_STARTS } from '../config/weapons';
import { BOT_NAMES, COOP } from '../config/coop';
import { get, profile, put, randomId, serverOffset, SERVER_TIME, streamUrl, transact, shownName } from './cloud';
import { applyDelta, freeCode } from './pvp';
import { Mesh, type MeshHooks, type RtcNode } from './rtc';

export interface CoopUser { pid: string; name: string; starter: string; /** 人機 */ bot?: 1 }
/** 雲端上的存活訊號：低頻，供離線判斷、大廳與直連不通時使用 */
export interface CoopSnap { x: number; y: number; hp: number; lv: number; k: number; t: number; bk: number; dn: number; down: boolean; hold: boolean; /** 帶隊者附上各人機的等級：滿員時真人頂替最高的那位 */ bl?: [number, number][]; at: number }
/** 退出時的戰報 */
export interface CoopBye { t: number; lv: number; k: number; bk: number; dps: number; at: number }
export interface CoopRoom { kind: 'coop'; state: 'coopwait' | 'coop' | 'over' | 'gone'; cid: string; code: string; seed: number; diff: DifficultyId; build: string; created: number; n?: number; u: Record<string, CoopUser>; s?: Record<string, CoopSnap>; q?: Record<string, CoopBye> }
export const seats = (d: CoopRoom): number[] => Array.from({ length: COOP.max }, (_, i) => i).filter((i) => !!d.u?.[i]);
/** 控制器需要的連線能力；測試以假連線代替 */
export interface CoopLink {
  readonly cid: string; readonly side: number; data: CoopRoom; now(): number; send(s: Omit<CoopSnap, 'at'>): void; over(): Promise<void>; bye(b: Omit<CoopBye, 'at'>): void; close(): void;
  tick(others: readonly number[]): void; linked(i: number): boolean; state(to: number, d: ArrayBuffer | string): void; relay(d: string): boolean; event(d: unknown, to: number): void; talk(on: boolean): Promise<string>; readonly talking: boolean; hooks: MeshHooks | null;
}
export class CoopNet implements CoopLink {
  hooks: MeshHooks | null = null; private mesh: Mesh | null = null;
  tick(others: readonly number[]): void { if (this.closed) return; this.mesh ??= new Mesh(this.path, this.side, () => this.now(), () => this.data as unknown as RtcNode, { state: (i, d) => this.hooks?.state(i, d), event: (i, d) => this.hooks?.event(i, d), link: (i, on) => this.hooks?.link?.(i, on) }); this.mesh.tick(others); }
  linked(i: number): boolean { return !!this.mesh?.linked(i); }
  state(to: number, d: ArrayBuffer | string): void { this.mesh?.state(to, d); }
  relay(d: string): boolean { return this.mesh?.relay(d) ?? false; }
  event(d: unknown, to: number): void { this.mesh?.event(d, [to], to); }
  talk(on: boolean): Promise<string> { return this.mesh?.talk(on) ?? Promise.resolve('尚未連上隊友'); }
  get talking(): boolean { return !!this.mesh?.talking; }
  /** 加入時已經開打 */ late = false; error = ''; offset = 0; private es: EventSource | null = null; private live = 0; private timer = 0; private closed = false; private busy = false; private sending = false;
  constructor(readonly cid: string, readonly side: number, public data: CoopRoom) {}
  private get path(): string { return `duels/c${this.cid}`; }
  now(): number { return Date.now() + this.offset; }
  async open(): Promise<this> {
    this.offset = await serverOffset(`${this.path}/clk${this.side}`); this.timer = window.setInterval(() => void this.poll(), 1200);
    if (typeof EventSource !== 'undefined') try {
      const es = (this.es = new EventSource(streamUrl(this.path))), on = (merge: boolean) => (ev: Event): void => { try { const m = JSON.parse((ev as MessageEvent<string>).data) as { path: string; data: unknown }; this.data = applyDelta(this.data as unknown as Record<string, unknown>, m.path, m.data, merge) as unknown as CoopRoom; this.live = Date.now(); this.error = ''; } catch { /* 壞封包 */ } };
      es.addEventListener('put', on(false)); es.addEventListener('patch', on(true)); es.addEventListener('keep-alive', () => (this.live = Date.now()));
    } catch { this.es = null; }
    return this;
  }
  private async poll(): Promise<void> {
    if (this.closed || this.busy || Date.now() - this.live < 3500) return; this.busy = true; const d = await get<CoopRoom>(this.path); this.busy = false; if (this.closed) return; if (d) { this.data = d; this.error = ''; } else this.error = '連線中斷，重試中…';
  }
  send(s: Omit<CoopSnap, 'at'>): void { if (this.sending || this.closed) return; this.sending = true; void put(`${this.path}/s/${this.side}`, { ...s, at: SERVER_TIME }).finally(() => (this.sending = false)); }
  /** 房主開始：之後不再接受新成員 */
  async begin(): Promise<void> { const r = await transact<CoopRoom>(this.path, (d) => (!d || d.state !== 'coopwait' || seats(d).length < COOP.min ? null : openRoom(d))); if (r) this.data = r; }

  /** 加入一位人機：起始武器避開房內所有人 */
  async addBot(pool: readonly string[]): Promise<string> {
    let why = ''; const r = await transact<CoopRoom>(this.path, (d) => { why = ''; if (!d || d.state !== 'coopwait') return null; const i = firstFree(d); if (i < 0) { why = `最多 ${COOP.max} 人`; return null; } return { ...d, u: { ...d.u, [i]: botUser(d, i, pool) } }; }); if (r) this.data = r; return why;
  }
  async dropBot(i: number): Promise<void> { const r = await transact<CoopRoom>(this.path, (d) => { if (!d || d.state !== 'coopwait' || !d.u?.[i]?.bot) return null; const u = { ...d.u }; delete u[i]; return { ...d, u }; }); if (r) this.data = r; }
  async over(): Promise<void> { await put(`${this.path}/state`, 'over'); }
  /** 退出（保留進度，之後可以繼續） */
  bye(b: Omit<CoopBye, 'at'>): void { void put(`${this.path}/q/${this.side}`, { ...b, at: SERVER_TIME }); this.close(); }
  async leaveLobby(): Promise<void> { this.close(); await transact<CoopRoom>(this.path, (d) => { if (!d || d.state !== 'coopwait') return null; if (this.side === 0) return { ...d, state: 'gone' }; const u = { ...d.u }; delete u[this.side]; return { ...d, u }; }); }
  close(): void { this.closed = true; this.mesh?.close(); this.mesh = null; this.es?.close(); this.es = null; clearInterval(this.timer); }
}
const me = (starter: string): CoopUser => { const p = profile(); return { pid: p.pid, name: shownName(p.name), starter }; };
/** 開打：人機的起始武器與任何人相同時自動更換 */
export function openRoom(d: CoopRoom): CoopRoom { const u = { ...d.u }, l = seats(d); for (const i of l) if (u[i].bot && l.some((k) => k !== i && u[k].starter === u[i].starter)) u[i] = { ...u[i], starter: ALL_STARTS.find((id) => !l.some((k) => u[k].starter === id)) ?? u[i].starter }; return { ...d, u, n: l.length, state: 'coop' }; }
const firstFree = (d: CoopRoom): number => { for (let i = 0; i < COOP.max; i++) if (!d.u?.[i]) return i; return -1; };
function botUser(d: CoopRoom, i: number, pool: readonly string[]): CoopUser { const on = seats(d).map((k) => d.u[k]), free = pool.filter((id) => !on.some((u) => u.starter === id)), l = free.length ? free : pool; return { pid: `bot${i}`, name: BOT_NAMES.find((n) => !on.some((u) => u.name === n)) ?? `人機・${i}`, starter: l[Math.floor(Math.random() * l.length)], bot: 1 }; }
export async function createCoop(starter: string, diff: DifficultyId = COOP.diff): Promise<CoopNet | string> {
  const code = await freeCode(); if (!code) return '房號暫時用完了，請稍後再試。'; const cid = randomId(9);
  const d: CoopRoom = { kind: 'coop', state: 'coopwait', cid, code, seed: crypto.getRandomValues(new Uint32Array(1))[0] >>> 0, diff, build: __BUILD__, created: SERVER_TIME as unknown as number, u: { 0: me(starter) } };
  if (!(await put(`duels/c${cid}`, d)) || !(await put(`duels/${code}`, { kind: 'coopjoin', state: 'coopjoin', cid, created: SERVER_TIME }))) return '無法連線到雲端，請稍後再試。';
  return new CoopNet(cid, 0, { ...d, created: Date.now() }).open();
}
export async function joinCoop(code: string, starter: string): Promise<CoopNet | string> {
  code = code.trim(); if (!/^\d{3}$/.test(code)) return '房號是三位數字。';
  const p = await get<{ kind?: string; cid?: string }>(`duels/${code}`); if (!p?.cid || p.kind !== 'coopjoin') return '找不到這個合作房。';
  const u = me(starter); let why = '', side = -1;
  const r = await transact<CoopRoom>(`duels/c${p.cid}`, (d) => {
    why = ''; side = -1; if (!d || d.state === 'gone') { why = '這個房間已關閉。'; return null; } if (d.build !== __BUILD__) { why = '雙方遊戲版本不同，請兩邊都重新整理頁面。'; return null; }
    const old = seats(d).find((i) => d.u[i].pid === u.pid); if (old !== undefined) { why = d.state === 'coopwait' ? '不能重複加入同一個房間。' : '你已在這一局，請按「繼續」。'; return null; }
    if (d.state !== 'coopwait' && d.state !== 'coop') { why = '這一局已經結束了。'; return null; } side = firstFree(d);
    // 滿員但有人機：等待中移除一位，已開局就頂替等級最高的那位
    if (side < 0) { const lv = new Map(Object.values(d.s ?? {}).sort((a, b) => (a?.at ?? 0) - (b?.at ?? 0)).flatMap((s) => s?.bl ?? [])), bots = seats(d).filter((i) => d.u[i].bot).sort((a, b) => (lv.get(b) ?? 0) - (lv.get(a) ?? 0)); side = bots[0] ?? -1; }
    if (side < 0) { why = `房間已滿（最多 ${COOP.max} 人）。`; return null; } return { ...d, u: { ...d.u, [side]: u } };
  });
  if (why) return why; if (!r || side < 0) return '加入失敗，請再試一次。'; const n = new CoopNet(p.cid, side, r); n.late = r.state === 'coop'; return n.open();
}
/** 繼續之前的合作局：回到原本的座位 */
export async function resumeCoop(cid: string, side: number): Promise<CoopNet | string> {
  const d = await get<CoopRoom>(`duels/c${cid}`); if (!d) return '暫時連不上雲端，請稍後再試。'; if (d.state === 'over') return 'over';
  await put(`duels/c${cid}/q/${side}`, null); const q = { ...(d.q ?? {}) }; delete q[side]; return new CoopNet(cid, side, { ...d, q }).open();
}
