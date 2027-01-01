/**
 * 觀看對局。被看的一方送出「一份完整世界」加上之後每個 tick 的操作，觀看端自己重播，因此流量極低而畫面完全相同。
 * 直連優先，不通時改走雲端；沒有人觀看時只有低頻查詢。對戰與合作受其他玩家影響，無法只靠操作重現，改為每隔幾秒重送世界。
 *
 * 路徑 stats/watch/<pid>：r＝觀看請求（含自訂戰報）、m＝直連交握、f＝最近操作、k＝世界
 */
import type { SimInput } from '../sim/contracts';
import { InputLog, MARK_EVERY, markOf } from '../sim/replay';
import { saveWorld } from '../sim/saveState';
import type { World } from '../sim/world';
import type { Shot } from '../ui/menuShot';
import type { Panel } from '../ui/mirror';
import { cleanName, get, profile, put, randomId, SERVER_TIME } from './cloud';
import { fromB64, Mesh, toB64, type RtcNode } from './rtc';

/** 毫秒。idle／live：沒人看與有人看時查詢請求的間隔；fresh：請求多久沒更新就視為離開；key：兩份世界的最短間隔；gap：自訂戰報最短間隔 */
export const WATCH = { idle: 8000, live: 1500, ask: 5000, fresh: 16_000, send: 100, relay: 500, shake: 700, keyP2p: 1500, keyCloud: 5000, keyLive: 2500, chunk: 16_000, gap: 15_000, lost: 15_000, wait: 26_000, textMax: 40, /** 固定戰報的秒數 */ hard: 10, /** 不在局內時查詢觀看請求、檢查選單有沒有變、沒變也要重送的間隔 */ menu: 12_000, shot: 400, again: 3000 };
/** 玩家目前的狀態：0 遊戲中、1 暫停、2 選擇升級、3 不在局內、4 已陣亡 */
export type WatchState = 0 | 1 | 2 | 3 | 4;
export interface Say { i: number; t: string; h: boolean }
export interface WatchReq { id: string; at: number; end?: boolean; need?: number; say?: Say; /** 也要看不在局內時的選單（只有在線玩家清單進來的觀看會帶） */ m?: 1 }
/** 操作封包；g＝第幾局、a/r＝起始 tick 與操作、t＝目前 tick、h＝核對值、j＝搖桿（畫面比例）、s＝哪一次觀看、z＝畫面尺寸、ck＝雲端上最新世界的編號、u＝開著的面板、sw/lk＝倍速設定與是否鎖定、sy＝已顯示的自訂戰報編號 */
export interface Pack { u?: Panel | null; sw?: number; lk?: boolean; sy?: number; g: number; a: number; r: number[]; t: number; st: WatchState; sp: number; h: [number, number]; j: number[] | null; s: string; z: [number, number]; ck: number; live: boolean; i: number; /** 不在局內時開著的選單 */ mn?: { z: boolean; d: string } }
export interface Key { s: string; id: number; g: number; t: number; b: string; z: boolean; lead: boolean; d: string }
export type WatchMsg = ({ k: 'p' } & Pack) | { k: 'k'; id: number; i: number; n: number; d: string; q?: Omit<Key, 'd'> } | { k: 'need' } | { k: 'say'; s: Say };

const pipe = async (b: BlobPart, s: { readable: ReadableStream; writable: WritableStream }): Promise<ArrayBuffer> => new Response(new Blob([b]).stream().pipeThrough(s as ReadableWritablePair<Uint8Array, Uint8Array>)).arrayBuffer();
export async function squeeze(s: string): Promise<{ z: boolean; d: string }> { if (typeof CompressionStream === 'undefined') return { z: false, d: s }; return { z: true, d: toB64(await pipe(s, new CompressionStream('gzip'))) }; }
export async function unsqueeze(z: boolean, d: string): Promise<string> { return z ? new TextDecoder().decode(await pipe(fromB64(d), new DecompressionStream('gzip'))) : d; }
export const watchPath = (pid: string): string => `stats/watch/${pid}`;
/** 直連交握資料的輪詢：連上之後就放慢 */
export class Shaker {
  private node: RtcNode = {}; private t = 0; private busy = false; readonly mesh: Mesh;
  constructor(private path: string, side: 0 | 1, on: (m: WatchMsg) => void) { this.mesh = new Mesh(path, side, () => Date.now(), () => this.node, { state: () => undefined, event: (_, d) => on(d as WatchMsg) }); }
  get linked(): boolean { return this.mesh.linked(1 - this.mesh.side); }
  tick(now: number): void {
    if (this.busy || now < this.t) return; this.busy = true; this.t = now + (this.linked ? 6000 : WATCH.shake);
    void get<RtcNode['g']>(`${this.path}/g`).then((g) => { this.busy = false; this.node = { g: g ?? {} }; this.mesh.tick([1 - this.mesh.side]); });
  }
  /** 只在直連時送出；回傳是否送了 */
  send(m: WatchMsg): boolean { if (!this.linked) return false; this.mesh.event(m, [1 - this.mesh.side]); return true; }
  close(): void { this.mesh.close(); }
}
export interface WatchedHooks { /** 目前狀態：畫面、倍速、搖桿 */ view(): { st: WatchState; sp: number; j: number[] | null; z: [number, number]; u: Panel | null; sw: number; lk: boolean }; /** 不在局內時開著的選單 */ menu(): Shot[]; say(t: string, hard: boolean, i: number): void; mark(on: boolean): void }
/** 被觀看端 */
export class Watched {
  private w: World | null = null; private gen = 0; private log = new InputLog(); private link: Shaker | null = null; private sid = ''; private at = 0; private seenAt = 0; private pollT = 0; private busy = false; private sent = 0; private sendT = 0; private relayT = 0; private relayBusy = false; private keyId = 0; private ck = 0; private keyT = 0; private due = false; private keying = false; private hash: [number, number] = [-1, 0]; private n = 0; private saidI = 0; private saidT = 0; private gone = ''; private menu = false; private shot = ''; private shotT = 0; private shooting = false;
  constructor(private h: WatchedHooks) {}
  /** 最近一則已顯示在畫面上的自訂戰報 */
  shown = 0;
  get on(): boolean { return this.sid !== ''; }
  private get path(): string { return watchPath(profile().pid); }
  /** 換了一局（或回到標題） */
  world(w: World | null): void { if (w === this.w) return; if (!w && this.on && !this.menu) this.bye(); this.w = w; this.gen++; this.shot = ''; if (w) { this.log.clear(w.tick); this.due = true; } }
  /** 操作以外的變動（選牌、改設定、換額外效果…）：補送一份世界 */
  dirty(): void { this.due = true; }
  /** 引擎每執行一個 tick 之前呼叫 */
  step(i: SimInput): void { const w = this.w; if (!w || !this.on) return; if (w.tick % MARK_EVERY === 0) this.hash = [w.tick, markOf(w)]; this.log.push(w.tick, i); }
  /** 每幀呼叫（引擎推進之後） */
  tick(): void {
    const now = Date.now(), w = this.w;
    if (!this.busy && now >= this.pollT) { this.busy = true; this.pollT = now + (this.on ? WATCH.live : w ? WATCH.idle : WATCH.menu); void get<WatchReq>(`${this.path}/r`).then((r) => { this.busy = false; this.request(r); }); }
    if (!this.on) return; if (now - this.seenAt > WATCH.fresh) { this.stop(); return; }
    if (!w) { void this.lobby(now); return; }
    const L = this.link!, live = !!(w.pvp || w.coop); L.tick(now);
    if (live && now - this.keyT > (L.linked ? WATCH.keyLive : WATCH.keyCloud)) this.due = true;
    if (this.due && !this.keying && now - this.keyT > (L.linked ? WATCH.keyP2p : WATCH.keyCloud)) void this.key(w, now);
    if (L.linked) { if (now >= this.sendT) { this.sendT = now + WATCH.send; const p = this.pack(w, this.sent, live); this.sent = this.log.end; L.send({ k: 'p', ...p }); } }
    else if (!this.relayBusy && now >= this.relayT) { this.relayT = now + WATCH.relay; this.relayBusy = true; this.sent = 0; void put(`${this.path}/f`, this.pack(w, w.tick - 900, live)).finally(() => (this.relayBusy = false)); }
  }
  /** 不在局內：選單有變才送，沒變也定時重送一次 */
  private async lobby(now: number): Promise<void> {
    const L = this.link!; L.tick(now); if (this.shooting || now - this.shotT < WATCH.shot) return; const t = JSON.stringify(this.h.menu()); if (t === this.shot && now - this.shotT < WATCH.again) return; this.shooting = true; this.shot = t; this.shotT = now; const sid = this.sid;
    try { const mn = await squeeze(t); if (this.w || this.sid !== sid) return; const p: Pack = { g: this.gen, a: 0, r: [], t: 0, st: 3, sp: 1, h: [-1, 0], j: null, s: sid, z: [innerWidth, innerHeight], ck: this.ck, live: false, i: ++this.n, mn }; if (!L.send({ k: 'p', ...p })) await put(`${this.path}/f`, p); } catch { this.shot = ''; } finally { this.shooting = false; }
  }
  private pack(w: World, from: number, live: boolean): Pack { return { g: this.gen, ...this.log.since(from), t: w.tick, ...this.h.view(), h: this.hash, s: this.sid, ck: this.ck, live, sy: this.shown, i: ++this.n }; }
  private async key(w: World, now: number): Promise<void> {
    this.due = false; this.keying = true; this.keyT = now; const id = ++this.keyId, q = { s: this.sid, id, g: this.gen, t: w.tick, b: __BUILD__, lead: !!w.coop?.lead };
    try {
      const { z, d } = await squeeze(saveWorld(w)), L = this.link; if (!L) return;
      if (L.linked) { const n = Math.ceil(d.length / WATCH.chunk); for (let i = 0; i < n; i++) L.send({ k: 'k', id, i, n, d: d.slice(i * WATCH.chunk, (i + 1) * WATCH.chunk), ...(i ? {} : { q: { ...q, z } }) }); }
      else if (await put(`${this.path}/k`, { ...q, z, d })) this.ck = id;
    } catch { this.due = true; } finally { this.keying = false; }
  }
  private request(r: WatchReq | null): void {
    const now = Date.now(); if (!r?.id || r.end || r.id === this.gone) { if (this.on && r?.id === this.sid) { this.gone = r.id; this.stop(); } return; }
    // 時鐘不準時改看「有沒有在更新」
    if (r.at !== this.at) { const first = this.at === 0; this.at = r.at; if (!first || Math.abs(now - r.at) < WATCH.fresh + 4000) this.seenAt = now; }
    if (now - this.seenAt > WATCH.fresh) return; this.menu = r.m === 1; if (!this.w && !this.menu) { if (this.on) this.stop(); return; }
    if (r.id !== this.sid) this.begin(r.id); if (r.need && r.need >= this.keyId) this.due = true; if (r.say) this.say(r.say);
  }
  private begin(id: string): void { this.link?.close(); this.sid = id; this.saidI = this.shown = 0; this.shot = ''; this.due = true; this.keyT = 0; this.sent = 0; this.ck = 0; if (this.w) this.log.clear(this.w.tick); this.link = new Shaker(`${this.path}/m`, 0, (m) => { if (m.k === 'need') this.due = true; else if (m.k === 'say') this.say(m.s); }); this.h.mark(true); }
  private say(s: Say): void { const now = Date.now(); if (!s || s.i <= this.saidI || !this.w || this.w.phase === 'gameover') return; this.saidI = s.i; if (now - this.saidT < WATCH.gap - 1500) return; const t = cleanName2(s.t); if (!t) return; this.saidT = now; this.h.say(t, !!s.h, s.i); }
  private bye(): void { const p: Pack = { g: this.gen, a: 0, r: [], t: 0, st: 3, sp: 1, h: [-1, 0], j: null, s: this.sid, z: [1, 1], ck: this.ck, live: false, i: ++this.n }; this.link?.send({ k: 'p', ...p }); void put(`${this.path}/f`, p); const L = this.link; this.link = null; setTimeout(() => L?.close(), 800); this.sid = ''; this.at = 0; this.h.mark(false); }
  private stop(): void { this.sid = ''; this.link?.close(); this.link = null; this.h.mark(false); }
}
const cleanName2 = (s: unknown): string => { const t = String(s ?? '').replace(/[\u0000-\u001f<>]/g, ' ').trim(); return cleanName(t.slice(0, 1)) ? t.slice(0, WATCH.textMax) : ''; };
export const newSid = (): string => randomId(8);
export { SERVER_TIME };
