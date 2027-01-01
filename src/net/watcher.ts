/** 觀看端的連線：送出請求、收世界與操作。重播與畫面在 ui/watchView.ts。 */
import { get, put, SERVER_TIME } from './cloud';
import { type Key, newSid, type Pack, type Say, Shaker, unsqueeze, WATCH, watchPath, type WatchMsg } from './watch';

export interface WatcherHooks { pack(p: Pack): void; key(k: Omit<Key, 'd'>, text: string): void }
export class WatcherNet {
  private id = newSid(); private link: Shaker; private path: string; private askT = 0; private pollT = 0; private busy = false; private lastI = 0; private kid = 0; private kBusy = false; private parts = new Map<number, { q: Omit<Key, 'd'> | null; d: string[]; got: number }>(); private need = 0; private say: Say | null = null; private sayN = 0; private dead = false;
  constructor(pid: string, private h: WatcherHooks, /** 也要看選單 */ private menu = false) { this.path = watchPath(pid); this.link = new Shaker(`${this.path}/m`, 1, (m) => this.take(m)); }
  get linked(): boolean { return this.link.linked; }
  private ask(now: number): void { this.askT = now + WATCH.ask; void put(`${this.path}/r`, { id: this.id, at: SERVER_TIME, need: this.need, ...(this.menu ? { m: 1 } : {}), ...(this.say ? { say: this.say } : {}) }); }
  tick(): void {
    if (this.dead) return; const now = Date.now(); if (now >= this.askT) this.ask(now); this.link.tick(now);
    if (this.busy || now < this.pollT) return; this.busy = true; this.pollT = now + (this.linked ? 4000 : WATCH.relay);
    void get<Pack>(`${this.path}/f`).then((p) => { this.busy = false; if (this.dead || !p || p.s !== this.id || p.i === this.lastI) return; this.lastI = p.i; if (!this.linked || p.st === 3) this.h.pack({ ...p, r: p.r ?? [], j: p.j ?? null }); if (p.ck > this.kid) this.fetchKey(); });
  }
  private fetchKey(): void { if (this.kBusy) return; this.kBusy = true; void get<Key>(`${this.path}/k`).then(async (k) => { this.kBusy = false; if (!k || k.s !== this.id || k.id <= this.kid) return; await this.deliver(k, k.d); }); }
  private async deliver(q: Omit<Key, 'd'>, d: string): Promise<void> { if (q.id <= this.kid) return; this.kid = q.id; try { const s = await unsqueeze(q.z, d); if (!this.dead) this.h.key(q, s); } catch { this.resync(); } }
  private take(m: WatchMsg): void {
    if (m.k === 'p') { if (m.s === this.id) this.h.pack(m); return; } if (m.k !== 'k') return;
    let p = this.parts.get(m.id); if (!p) { for (const k of this.parts.keys()) if (k < m.id - 1) this.parts.delete(k); this.parts.set(m.id, (p = { q: null, d: [], got: 0 })); }
    p.d[m.i] = m.d; p.got++; if (m.q) p.q = m.q; if (p.got >= m.n && p.q) { this.parts.delete(m.id); void this.deliver(p.q, p.d.join('')); }
  }
  /** 重播與對方走岔：要一份新的世界 */
  resync(): void { if (this.link.send({ k: 'need' })) return; this.need = this.kid; this.ask(Date.now()); }
  /** 對方離開這一局：未送達的戰報作廢，才不會在下一局冒出來 */
  drop(): void { this.say = null; }
  /** 自訂戰報：直連與雲端都送，對方依編號只顯示一次。回傳編號 */
  report(t: string, hard: boolean): number { this.say = { i: ++this.sayN, t: t.slice(0, WATCH.textMax), h: hard }; this.link.send({ k: 'say', s: this.say }); this.ask(Date.now()); return this.sayN; }
  close(): void { this.dead = true; void put(`${this.path}/r`, { id: this.id, at: SERVER_TIME, end: true }); this.link.close(); }
}
