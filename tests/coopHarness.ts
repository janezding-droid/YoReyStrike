/** 合作模式的無頭測試環境：多個世界透過帶延遲的假連線共用一片戰場。 */
import type { DifficultyId } from '../src/config/difficulty';
import type { CoopLink, CoopRoom, CoopSnap } from '../src/net/coop';
import type { MeshHooks } from '../src/net/rtc';
import { Bot } from '../src/sim/bot';
import { newCoop } from '../src/sim/coop';
import { createWorld, step } from '../src/sim/engine';
import { settlePhase } from '../src/sim/progression';
import type { World } from '../src/sim/world';
import { ALL_STARTS } from '../src/config/weapons';
import { CoopGame } from '../src/ui/coopGame';

export const still = { mx: 0, my: 0, aim: false, ax: 1, ay: 0 };
export interface P { w: World; g: CoopGame; say: string[]; hold: boolean; off: boolean; bytes: number; move: { mx: number; my: number } }
class FakeLink implements CoopLink {
  hooks: MeshHooks | null = null; talking = false; readonly cid = 'x'; closed = false; bytes = 0; private rt = 0;
  constructor(readonly side: number, public data: CoopRoom, private hub: { t: number; q: [number, () => void][]; links: FakeLink[]; p2p: boolean; lag: number }) {}
  now(): number { return this.hub.t; } tick(): void { /* 已連上 */ } linked(i: number): boolean { return this.hub.p2p && !this.hub.links[i].closed; }
  private later(ms: number, f: () => void): void { this.hub.q.push([this.hub.t + ms, f]); }
  state(to: number, d: ArrayBuffer | string): void { if (!this.linked(to)) return; this.bytes += typeof d === 'string' ? d.length : d.byteLength; const l = this.hub.links[to]; this.later(this.hub.lag, () => l.hooks?.state(this.side, d)); }
  relay(d: string): boolean { if (this.hub.t < this.rt) return false; this.rt = this.hub.t + 260; this.bytes += d.length; for (const l of this.hub.links) if (l && l !== this && !l.closed) this.later(220, () => l.hooks?.state(this.side, d)); return true; }
  event(d: unknown, to: number): void { const s = JSON.stringify(d), l = this.hub.links[to]; this.bytes += s.length; this.later(this.hub.p2p ? this.hub.lag : 220, () => l.hooks?.event(this.side, JSON.parse(s))); }
  async talk(): Promise<string> { return ''; }
  send(s: Omit<CoopSnap, 'at'>): void { this.data.s![this.side] = { ...(JSON.parse(JSON.stringify(s)) as CoopSnap), at: this.hub.t }; }
  async standIn(i: number, u: CoopRoom['u'][string]): Promise<boolean> { this.data.u[i] = u; delete this.data.q![i]; return true; }
  async over(): Promise<void> { this.data.state = 'over'; } bye(b: object): void { this.data.q![this.side] = { ...b, at: this.hub.t } as never; this.close(); } close(): void { this.closed = true; }
}
export interface Party { ps: P[]; d: CoopRoom; hub: { t: number; p2p: boolean }; /** 半路加入或頂替人機；back＝回到自己的座位 */ join(i: number, back?: boolean): P; run(s: number, each?: () => void, bot?: Bot): void }
export function party(n: number, o: { quiet?: boolean; p2p?: boolean; diff?: DifficultyId; seed?: number; lag?: number; /** 人機數 */ bots?: number } = {}): Party {
  const { quiet = true, p2p = true, diff = 'normal', seed = 5, lag = 60, bots = 0 } = o, d: CoopRoom = { kind: 'coop', state: 'coop', cid: 'x', code: '123', seed, diff, build: '', created: 0, n, u: {}, s: {}, q: {} };
  const hub = { t: 1e6, q: [] as [number, () => void][], links: [] as FakeLink[], p2p, lag }; for (let i = 0; i < n; i++) { d.u[i] = { pid: 'p' + i, name: '玩家' + i, starter: 'knight_sword' }; hub.links.push(new FakeLink(i, d, hub)); } for (let i = n; i < n + bots; i++) d.u[i] = { pid: 'bot' + i, name: '人機' + i, starter: ALL_STARTS[1 + (i % (ALL_STARTS.length - 1))], bot: 1 };
  const make = (link: FakeLink, i: number, fresh = false): P => { const w = createWorld(seed, 'knight_sword', diff); w.coop = newCoop(i); w.coop.fresh = fresh; w.stats.tainted = true; if (quiet) w.cheats.noSpawn = true; const say: string[] = []; return { w, g: new CoopGame(link, { say: (x) => say.push(x), over: () => undefined }), say, hold: false, off: false, bytes: 0, move: { mx: 0, my: 0 } }; }, ps = hub.links.map((l, i) => make(l, i));
  return { ps, d, hub, join(i, back = false) { d.u[i] = { pid: 'p' + i, name: '玩家' + i, starter: 'war_axe' }; const l = new FakeLink(i, d, hub); hub.links[i] = l; const p = make(l, i, true); p.g.returning = back; ps[i] = p; return p; }, run(s, each, bot) {
    for (let k = 0; k < s * 60; k++) {
      hub.t += 1000 / 60; hub.q.sort((a, b) => a[0] - b[0]); while (hub.q.length && hub.q[0][0] <= hub.t) hub.q.shift()![1]();
      ps.forEach((p, i) => { if (p.off) return; p.w.evN = 0; p.g.update(p.w, 1 / 60, p.hold); if (!p.hold && p.w.phase !== 'playing' && p.w.phase !== 'gameover') { if (bot) bot.resolve(p.w); else { p.w.phase = 'playing'; p.w.pendingLevels = 0; p.w.chestQueue = 0; settlePhase(p.w); } } step(p.w, p.hold ? { ...still } : bot ? bot.think(p.w) : { ...still, ...p.move }); p.bytes = hub.links[i].bytes; for (const G of p.w.ghosts) G.w.evN = 0; }); each?.();
    }
  } };
}
