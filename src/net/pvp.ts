/** 對戰模式的連線：房間、即時串流（斷線時改輪詢）、名次結算與 Elo 紀錄。資料放在 duels/<代碼>，段位在 stats/pvp/<玩家>。 */
import { ELO, modeName, PVP, type PvpMode } from '../config/pvp';
import { eloDeltas, realsOf, scorers, sidesOf, teamOf, type PvpRoom, type PvpSnap, type PvpUser } from '../sim/pvpRules';
import { roomFx } from './boost';
import { Mesh, type MeshHooks, type RtcNode } from './rtc';
import { dayFrom } from './tally';
import { serverNow } from './party';
import { liveNames, withNames } from './names';
import { ADMIN, patch, get, isAdmin, profile, put, serverOffset, SERVER_TIME, shownName, streamUrl, transact } from './cloud';

export interface PvpRecord { name: string; elo: number; g: number; w: number; m?: Record<string, { g: number; w: number }>; last?: string[]; at?: number; /** 今天（早上 7 點起算）已改變杯數的場次 */ day?: { k: number; n: number } }
/** 戰績分類鍵：1v1 沿用舊鍵 2，大亂鬥為人數，隊伍模式為 t＋人數 */
export const modeKey = (mode: PvpMode | undefined, n: number): string => (mode === 'team' ? `t${n}` : String(n));
export const keyName = (k: string): string => (k === '2' ? modeName('duel', 2) : k[0] === 't' ? modeName('team', Number(k.slice(1))) : `${k} 人${modeName('ffa', 0)}`);
export interface LadderRow extends PvpRecord { pid: string }
/** 對戰連線的共同介面：真人連線與電腦練習都實作它 */
/** 封包：自己的狀態，或附上座位的人機狀態 */
export type SeatSnap = [number, Omit<PvpSnap, 'at'>];
export interface PvpLink {
  readonly code: string; readonly side: number; readonly practice: boolean; data: PvpRoom; error: string;
  now(): number; readonly startAt: number; /** 所有對手都已直連：可以更頻繁地送出 */ readonly fast?: boolean;
  send(s: Omit<PvpSnap, 'at'>): void; /** 代人機送出狀態 */ sendBots(l: readonly SeatSnap[]): void; /** 送出目前裝備 */ gear(code: string, side?: number): void; /** 決鬥前倒下：累計次數 */ dock(n: number): void; /** 只有一位真人時：暫停就停住整場的時鐘 */ freeze(on: boolean): void; /** NvN 發育用的直連通道 */ wire: TeamWire | null; /** 賽點加注：先送出的一方算數，回傳是否由我方成立 */ raise(pct: number): Promise<boolean>;
  result(k: number, v: number, side?: number): void; call(k: number, at: number): void; quit(side: number): void;
  settle(order: number[]): Promise<number[]>; close(): void;
}
/** 直連通道裡屬於合作的部分 */
export interface TeamWire { hooks: MeshHooks | null; tick(): void; linked(i: number): boolean; state(to: number, d: ArrayBuffer | string): void; relay(d: string): boolean; event(d: unknown, to: number): void; talk(on: boolean): Promise<string>; readonly talking: boolean }
/** 把串流的局部更新套進本機資料 */
export function applyDelta(root: Record<string, unknown>, path: string, v: unknown, merge: boolean): Record<string, unknown> {
  const ks = path.split('/').filter(Boolean); if (!ks.length) return merge ? { ...root, ...(v as object) } : ((v ?? {}) as Record<string, unknown>);
  let o = root; for (const k of ks.slice(0, -1)) o = (o[k] && typeof o[k] === 'object' ? o[k] : (o[k] = {})) as Record<string, unknown>;
  const k = ks[ks.length - 1]; if (merge) o[k] = { ...(o[k] as object), ...(v as object) }; else if (v === null) delete o[k]; else o[k] = v; return root;
}
export class PvpNet implements PvpLink {
  /** 只有一位真人（其餘是人機）：等同練習，不影響杯數 */
  get practice(): boolean { return realsOf(this.data).length < 2; }
  error = ''; offset = 0; private froze = 0; /** 由我代打的人機：雲端回音不蓋掉本機的版本 */ private mine = new Set<number>(); private es: EventSource | null = null; private live = 0; private timer = 0; private closed = false; private busy = false;
  constructor(readonly code: string, public side: number, public data: PvpRoom) {}
  /** 房號只有三位數、會重複使用：以種子區分是哪一場 */
  private get key(): string { return `${this.code}-${this.data.seed}`; }
  now(): number { return (this.froze || Date.now()) + this.offset; }
  freeze(on: boolean): void { if (on && !this.froze) this.froze = Date.now(); else if (!on && this.froze) { this.offset -= Date.now() - this.froze; this.froze = 0; } }
  get startAt(): number { return this.data.state === 'ready' && this.data.readyAt ? this.data.readyAt + PVP.countdown : 0; }
  async open(): Promise<void> { this.offset = await serverOffset(`duels/${this.code}/clk${this.side}`); this.stream(); this.timer = window.setInterval(() => void this.poll(), 900); }
  private stream(): void {
    if (typeof EventSource === 'undefined') return;
    try {
      const es = (this.es = new EventSource(streamUrl(`duels/${this.code}`)));
      const on = (merge: boolean) => (ev: Event): void => { try { const m = JSON.parse((ev as MessageEvent<string>).data) as { path: string; data: unknown }; const seat = /^\/s\/(\d)$/.exec(m.path), skip = (k: number, v: unknown): boolean => this.mine.has(k) || !!this.mesh?.linked(k) || ((v as PvpSnap | null)?.at ?? Infinity) < (this.data.s?.[k]?.at ?? 0); if (seat && skip(Number(seat[1]), m.data)) return; if (m.path === '/s' && merge) for (const k of Object.keys(m.data as object)) if (skip(Number(k), (m.data as Record<string, unknown>)[k])) delete (m.data as Record<string, unknown>)[k]; this.data = applyDelta(this.data as unknown as Record<string, unknown>, m.path, m.data, merge) as unknown as PvpRoom; this.live = Date.now(); this.error = ''; } catch { /* 忽略壞封包 */ } };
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
  private others(): number[] { return sidesOf(this.data).filter((i) => i !== this.side && !!this.data.u?.[i] && !this.data.u[i].bot && !this.data.q?.[i]); }
  /** 所有對手都已直連 */
  get fast(): boolean { const o = this.others(); return !!this.mesh && o.length > 0 && o.every((i) => this.mesh!.linked(i)); }
  private link(): void {
    if (this.mesh || this.closed || this.data.state !== 'ready') return;
    this.mesh = new Mesh(`duels/${this.code}`, this.side, () => this.now(), () => this.data as unknown as RtcNode, { link: (i, on) => this.wire.hooks?.link?.(i, on), event: (i, d) => this.wire.hooks?.event(i, d), state: (i, d) => { if (typeof d !== 'string') { this.wire.hooks?.state(i, d); return; } if (d.startsWith('{"p"')) { this.wire.hooks?.state(i, d); return; } try { const s = JSON.parse(d) as PvpSnap & { b?: SeatSnap[] }; if (s.b) { for (const [k, q] of s.b) if (!this.mine.has(k) && s.at > (this.data.s?.[k]?.at ?? 0)) (this.data.s ??= {})[k] = { ...q, at: s.at }; this.live = Date.now(); return; } if (s.at > (this.data.s?.[i]?.at ?? 0)) (this.data.s ??= {})[i] = s; this.live = Date.now(); } catch { /* 壞封包 */ } } });
  }
  send(s: Omit<PvpSnap, 'at'>): void {
    this.link(); if (this.mesh) { this.mesh.tick(this.others()); const m = JSON.stringify({ ...s, at: this.now() }); for (const i of this.others()) this.mesh.state(i, m); }
    const t = Date.now(); if (this.sending || t < this.cloudT) return; this.cloudT = t + (this.fast ? PVP.sendSlow : PVP.sendClash - 20); this.sending = true; void put(`duels/${this.code}/s/${this.side}`, { ...s, at: SERVER_TIME }).finally(() => (this.sending = false)); }
  private botT = 0;
  sendBots(l: readonly SeatSnap[]): void {
    this.mine = new Set(l.map(([k]) => k)); if (!l.length) return; const at = this.now(); if (this.mesh) { const m = JSON.stringify({ b: l, at }); for (const i of this.others()) this.mesh.state(i, m); }
    const t = Date.now(); if (t < this.botT || !this.others().length) return; this.botT = t + (this.fast ? PVP.sendSlow : 420); void patch(`duels/${this.code}/s`, Object.fromEntries(l.map(([k, s]) => [k, { ...s, at: SERVER_TIME }])));
  }
  readonly wire: TeamWire = ((net: PvpNet): TeamWire => ({
    hooks: null, tick: () => { net.link(); net.mesh?.tick(net.others()); }, linked: (i) => !!net.mesh?.linked(i), state: (to, d) => net.mesh?.state(to, d), relay: (d) => net.mesh?.relay(d) ?? false, event: (d, to) => net.mesh?.event(d, [to], to), talk: (on) => net.mesh?.talk(on) ?? Promise.resolve('尚未連上隊友'), get talking() { return !!net.mesh?.talking; },
  }))(this);
  gear(code: string, side = this.side): void { (this.data.l ??= {})[side] = code; void put(`duels/${this.code}/l/${side}`, code); }
  dock(n: number): void { (this.data.dd ??= {})[this.side] = n; void this.sure(`duels/${this.code}/dd/${this.side}`, n); }
  async raise(pct: number): Promise<boolean> { const r = await transact<{ side: number; pct: number }>(`duels/${this.code}/rb`, (cur) => (cur ? null : { side: this.side, pct })); if (r) this.data.rb = r; return r?.side === this.side; }
  result(k: number, v: number, side = this.side): void { ((this.data.r ??= {})[k] ??= {})[side] = v; void this.sure(`duels/${this.code}/r/${k}/${side}`, v); }
  call(k: number, at: number): void { const o = this.data.ch?.[k]; if (o && o <= at) return; (this.data.ch ??= {})[k] = at; void this.sure(`duels/${this.code}/ch/${k}`, at); }
  quit(side: number): void { (this.data.q ??= {})[side] = true; void this.sure(`duels/${this.code}/q/${side}`, true); }
  private async sure(p: string, v: unknown): Promise<void> { for (let i = 0; i < 4; i++) { if (await put(p, v)) return; await new Promise((r) => setTimeout(r, 400 * (i + 1))); } }
  /** 第一個寫入名次的人替全員更新 Elo；其他人稍後確認自己的有寫到。以房間代碼去重，不會重複計算 */
  async settle(order: number[]): Promise<number[]> {
    let first = false; const r = await transact<number[]>(`duels/${this.code}/res`, (cur) => { first = !cur; return cur ? null : order; }), fin = Array.isArray(r) ? r : order, us = sidesOf(this.data).map((i) => this.data.u[i]), ds = eloDeltas(this.data, fin), win = (i: number): boolean => teamOf(this.data, i) === teamOf(this.data, fin[0]);
    if (first) for (const i of scorers(this.data)) await this.credit(i, us[i], ds[i], win(i)); else { await new Promise((q) => setTimeout(q, 4000)); await this.credit(this.side, us[this.side], ds[this.side], win(this.side)); }
    return fin;
  }
  private async credit(_i: number, u: PvpUser, d: number, win: boolean): Promise<void> {
    if (u.name === ADMIN || u.x || u.bot) return; // 不上榜
    const k = dayFrom(await serverNow()); await transact<PvpRecord>(`stats/pvp/${u.pid}`, (cur) => {
      const c = cur ?? { name: u.name, elo: ELO.start, g: 0, w: 0 }; if (c.last?.includes(this.key)) return null;
      const n = modeKey(this.data.mode, this.data.mode === 'ffa' ? scorers(this.data).length : this.data.n), m = { ...(c.m ?? {}) }, q = m[n] ?? { g: 0, w: 0 }; m[n] = { g: q.g + 1, w: q.w + (win ? 1 : 0) };
      const today = c.day?.k === k ? c.day.n : 0, count = d !== 0 && today < ELO.perDay;
      return { ...c, name: u.name, elo: count ? Math.max(ELO.floor, c.elo + d) : c.elo, day: { k, n: today + (count ? 1 : 0) }, g: c.g + 1, w: c.w + (win ? 1 : 0), m, last: [...(c.last ?? []), this.key].slice(-8), at: SERVER_TIME as unknown as number };
    });
  }
  /** 等人時的調整：加人機、換隊、房主開打 */
  private async room(f: (d: PvpRoom) => PvpRoom | string): Promise<string> { let why = ''; const r = await transact<PvpRoom>(`duels/${this.code}`, (d) => { why = ''; if (!d || (d.state !== 'pvpwait' && d.state !== 'pvpopen')) return null; const x = f(d); if (typeof x === 'string') { why = x; return null; } return x; }); if (r) this.data = r; return why; }
  addBot(starters: readonly string[], t?: number): Promise<string> { return this.room((d) => { const i = sidesOf(d).find((k) => !d.u[k]); if (i === undefined) return `最多 ${d.n} 人`; return { ...d, u: { ...d.u, [i]: botUser(i, Object.values(d.u), starters[Math.floor(Math.random() * starters.length)], t) } }; }); }
  dropBot(i: number): Promise<string> { return this.room((d) => { if (!d.u[i]?.bot) return '已經不在了'; const u = { ...d.u }; delete u[i]; return { ...d, u }; }); }
  pickTeam(t: number): Promise<string> { return this.room((d) => ({ ...d, u: { ...d.u, [this.side]: { ...d.u[this.side], t } } })); }
  async begin(): Promise<string> { const fx = await roomFx('pvp'); return this.room((d) => { const why = notReady(d); return why || { ...seal(d), fx }; }); }
  /** 開打後座位可能重排：用玩家代碼找回自己 */
  reseat(): void { const pid = profile().pid, i = sidesOf(this.data).find((k) => this.data.u[k]?.pid === pid); if (i !== undefined) this.side = i; }
  /** 等人時離開：房主離開＝關房，其他人只讓出位置 */
  async leaveLobby(): Promise<void> {
    this.close();
    await transact<PvpRoom>(`duels/${this.code}`, (d) => { if (!d || d.state === 'ready' || d.state === 'gone') return null; if (this.side === 0) return { ...d, state: 'gone' }; const u: Record<string, PvpUser> = { ...d.u }; delete u[this.side]; return { ...d, u }; });
  }
  close(): void { this.closed = true; this.mesh?.close(); this.mesh = null; this.es?.close(); this.es = null; clearInterval(this.timer); }
}
/** 開打前把座位排緊：真人在前、人機在後，n 改為實際人數 */
export function seal(d: PvpRoom): PvpRoom { const l = Object.keys(d.u).map(Number).filter((i) => !!d.u[i]).sort((a, b) => Number(!!d.u[a].bot) - Number(!!d.u[b].bot) || a - b); return { ...d, n: l.length, u: Object.fromEntries(l.map((i, k) => [k, d.u[i]])), state: 'ready', readyAt: SERVER_TIME as unknown as number }; }
const teamSize = (d: PvpRoom, t: number, real = false): number => Object.values(d.u).filter((u) => u && u.t === t && !(real && u.bot)).length;
/** 現在還缺什麼才能開打；空字串＝可以 */
export function notReady(d: PvpRoom): string {
  const l = Object.values(d.u).filter(Boolean); if (d.mode === 'team') { if (!teamSize(d, 0, true) || !teamSize(d, 1, true)) return '每隊至少要有一位真人'; return teamSize(d, 0) === teamSize(d, 1) ? '' : '兩隊人數要相同'; } return l.length >= PVP.min ? '' : '等待加入…';
}
const BOTS = ['練習木人・銅', '練習木人・銀', '練習木人・金', '練習木人・玉', '練習木人・鐵', '練習木人・石', '練習木人・火', '練習木人・霜', '練習木人・雷'];
export const botUser = (i: number, on: readonly PvpUser[], starter: string, t?: number): PvpUser => ({ pid: `bot${i}`, name: BOTS.find((n) => !on.some((u) => u?.name === n)) ?? `練習木人・${i}`, elo: ELO.start, g: 0, starter, bot: 1, ...(t === undefined ? {} : { t }) });
export async function myRecord(): Promise<PvpRecord> { const p = profile(); return (await get<PvpRecord>(`stats/pvp/${p.pid}`)) ?? { name: shownName(), elo: ELO.start, g: 0, w: 0 }; }
export async function fetchLadder(): Promise<LadderRow[] | null> {
  const [d, names] = await Promise.all([get<Record<string, PvpRecord>>('stats/pvp'), liveNames()]); if (d === null) return null;
  return withNames(Object.entries(d).map(([pid, r]) => ({ ...r, pid })), names).filter((r) => (r.g > 0 || r.elo !== ELO.start) && r.name !== ADMIN).sort((a, b) => b.elo - a.elo || b.w - a.w);
}
/** 今天還能改變杯數的場次 */
export const cupsLeft = async (r: PvpRecord): Promise<number> => Math.max(0, ELO.perDay - (r.day?.k === dayFrom(await serverNow()) ? r.day.n : 0));
async function meUser(starter: string): Promise<PvpUser> { const p = profile(), r = await myRecord(), cap = (await cupsLeft(r)) <= 0; return { ...(cap ? { cap: 1 as const } : {}), pid: p.pid, name: shownName(p.name), elo: r.elo, g: r.g, starter, ...(isAdmin() ? { x: 1 } : {}) }; }
/** 找一個沒人在用的三位數房號：已關閉、已結算或開超過一小時的舊房間可以重複使用 */
export async function freeCode(): Promise<string | null> {
  for (let i = 0; i < 14; i++) { const code = String(100 + (crypto.getRandomValues(new Uint32Array(1))[0] % 900)), d = await get<{ state?: string; res?: unknown; created?: number }>(`duels/${code}`); if (!d || d.state === 'gone' || d.res || Date.now() - (d.created ?? 0) > 3_600_000) return code; }
  return null;
}
export async function createPvp(mode: PvpMode, n: number, starter: string): Promise<PvpNet | string> {
  const u = await meUser(starter);
  for (let i = 0; i < 2; i++) {
    const code = await freeCode(); if (!code) return '房號暫時用完了，請稍後再試。';
    const d: PvpRoom = { kind: 'pvp', state: 'pvpwait', mode, n, created: SERVER_TIME as unknown as number, seed: crypto.getRandomValues(new Uint32Array(1))[0] >>> 0, build: __BUILD__, u: { 0: { ...u, ...(mode === 'team' ? { t: 0 } : {}) } } };
    if (!(await put(`duels/${code}`, d))) return '無法連線到雲端，請稍後再試。';
    const l = new PvpNet(code, 0, { ...d, created: Date.now() }); await l.open(); return l;
  }
  return '建立失敗，請再試一次。';
}
export async function joinPvp(code: string, starter: string): Promise<PvpNet | string> {
  code = code.trim(); if (!/^\d{3}$/.test(code)) return '房號是三位數字。';
  const u = await meUser(starter), fx = await roomFx('pvp'); let why = '', side = -1;
  const r = await transact<PvpRoom>(`duels/${code}`, (d) => {
    why = ''; side = -1;
    if (!d || d.kind !== 'pvp') { why = '找不到這個對戰房。'; return null; }
    if (d.build !== __BUILD__) { why = '雙方遊戲版本不同，請兩邊都重新整理頁面。'; return null; }
    if (d.state !== 'pvpopen' && d.state !== 'pvpwait') { why = '這個房間已開打或已關閉。'; return null; }
    const us: Record<string, PvpUser> = d.u ?? {}; if (Object.values(us).some((x) => x?.pid === u.pid)) { why = '不能重複加入同一個房間。'; return null; }
    side = sidesOf(d).find((i) => !us[i]) ?? sidesOf(d).filter((i) => us[i].bot).at(-1) ?? -1; if (side < 0) { why = '房間已滿。'; return null; } // 滿員但有人機：讓出一位
    const t = us[side]?.t ?? (teamSize({ ...d, u: us }, 1) < teamSize({ ...d, u: us }, 0) ? 1 : 0), nu: Record<string, PvpUser> = { ...us, [side]: { ...u, ...(d.mode === 'team' ? { t } : {}) } };
    return { ...d, u: nu, ...(d.mode === 'duel' && sidesOf(d).every((i) => nu[i]) ? { state: 'ready' as const, fx, readyAt: SERVER_TIME as unknown as number } : {}) };
  });
  if (why) return why; if (!r || side < 0) return '加入失敗，請再試一次。';
  const l = new PvpNet(code, side, r); await l.open(); return l;
}
