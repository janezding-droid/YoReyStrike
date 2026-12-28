/** 對戰模式的無頭測試環境：N 個世界透過帶延遲的共享房間對打。 */
import { PVP } from '../src/config/pvp';
import type { WeaponId } from '../src/config/weapons';
import type { PvpLink } from '../src/net/pvp';
import { PvpBots } from '../src/net/pvpBots';
import { Bot } from '../src/sim/bot';
import { SeededRng } from '../src/sim/rng';
import { createWorld, step } from '../src/sim/engine';
import { newPvp, openPvp } from '../src/sim/pvp';
import type { PvpMode } from '../src/config/pvp';
import type { PvpRoom, PvpSnap, PvpState } from '../src/sim/pvpRules';
import type { World } from '../src/sim/world';
import { PvpGame } from '../src/ui/pvpGame';

export interface Seat { w: World; g: PvpGame; bot: Bot; order: number[] | null; st: PvpState | null; hpLog: number[]; clashSec: number[]; idle?: boolean; dead?: boolean }
class FakeLink implements PvpLink {
  readonly code = 'TEST'; readonly practice = false; error = ''; data: PvpRoom; q: [number, () => void][] = [];
  constructor(private hub: Hub, readonly side: number) { this.data = JSON.parse(JSON.stringify(hub.room)) as PvpRoom; }
  now(): number { return this.hub.t; } get startAt(): number { return this.data.readyAt! + PVP.countdown; }
  private cast(f: (d: PvpRoom) => void): void { f(this.data); for (const l of this.hub.links) if (l !== this) l.q.push([this.hub.t + 180 + 140 * ((this.hub.t * 7919) % 1000) / 1000, () => f(l.data)]); }
  pump(): void { while (this.q.length && this.q[0][0] <= this.hub.t) this.q.shift()![1](); }
  send(s: Omit<PvpSnap, 'at'>): void { const at = this.hub.t, c = JSON.stringify(s); this.cast((d) => { (d.s ??= {})[this.side] = { ...(JSON.parse(c) as PvpSnap), at }; }); }
  result(k: number, v: number): void { this.cast((d) => { ((d.r ??= {})[k] ??= {})[this.side] = v; }); }
  gear(c: string): void { this.cast((d) => { (d.l ??= {})[this.side] = c; }); }
  async raise(pct: number): Promise<boolean> { this.cast((d) => { d.rb ??= { side: this.side, pct }; }); return this.data.rb!.side === this.side; }
  call(k: number, at: number): void { this.cast((d) => { (d.ch ??= {})[k] = Math.min(d.ch?.[k] ?? Infinity, at); }); }
  quit(side: number): void { this.cast((d) => { (d.q ??= {})[side] = true; }); }
  async settle(o: number[]): Promise<number[]> { return o; } close(): void { /* 無 */ }
}
class Hub { t = 1_000_000; links: FakeLink[] = []; constructor(readonly room: PvpRoom) {} }
const seat = (g: (s: Seat) => PvpGame, w: World): Seat => { const s = { w, bot: new Bot(4), order: null, st: null, hpLog: [], clashSec: [] } as unknown as Seat; s.g = g(s); return s; };
const drive = (s: Seat, dt: number, tick: number): void => {
  const w = s.w; w.evN = 0; const was = w.pvp!.on, hp = w.pvp!.hp, t = w.pvp!.t; s.g.update(w, dt); if (was && !w.pvp!.on) { s.hpLog.push(hp); s.clashSec.push(t); }
  if (w.phase === 'levelup' || w.phase === 'chest') s.bot.resolve(w); if (w.phase === 'playing' && s.g.waitMs() <= 0) step(w, s.idle ? { mx: 0, my: 0, aim: false, ax: 1, ay: 0 } : s.bot.think(w));
  if (tick % 240 === 0 && !w.pvp!.on && !s.idle) for (const id of (['blade', 'raid', 'guard', 'curse'] as const)) if (s.g.buy(w, id)) break;
};
export function match(starters: WeaponId[], seed: number, each?: (seats: Seat[], hub: Hub) => void, max = 700, mode: PvpMode = starters.length === 2 ? 'duel' : 'ffa'): { seats: Seat[]; hub: Hub; secs: number } {
  const n = starters.length, hub = new Hub({ kind: 'pvp', state: 'ready', mode, n, created: 0, readyAt: 1_000_000, seed, build: '', u: Object.fromEntries(starters.map((s, i) => [i, { pid: 'p' + i, name: '玩家' + i, elo: 1000, g: 0, starter: s }])) });
  hub.links = starters.map((_, i) => new FakeLink(hub, i));
  const seats = starters.map((s, i) => { const w = createWorld(seed, s, PVP.diff); w.pvp = newPvp(i, n, mode); openPvp(w); w.rng = new SeededRng((seed * 31 + i * 977) >>> 0); return seat((x) => new PvpGame(hub.links[i], { say: () => undefined, over: (o, st) => { x.order = o; x.st = st; } }), w); });
  let k = 0; for (; k < max * 60 && seats.some((s) => !s.order && !s.dead); k++) { hub.t += 1000 / 60; for (const l of hub.links) l.pump(); for (const s of seats) if (!s.order && !s.dead) drive(s, 1 / 60, k); each?.(seats, hub); }
  return { seats, hub, secs: k / 60 };
}
export function practice(n: number, starter: WeaponId, seed: number, mode: PvpMode = n === 2 ? 'duel' : 'ffa'): { s: Seat; link: PvpBots; secs: number } {
  let t = 1_000_000, r = seed; const link = new PvpBots(mode, n, starter, () => t, () => { r = (r * 16807) % 2147483647; return r / 2147483647; }, seed), w = createWorld(seed, starter, PVP.diff); w.pvp = newPvp(0, n, mode); openPvp(w);
  const s = seat((x) => new PvpGame(link, { say: () => undefined, over: (o, st) => { x.order = o; x.st = st; } }), w); let k = 0;
  for (; k < 700 * 60 && !s.order; k++) { t += 1000 / 60; drive(s, 1 / 60, k); }
  return { s, link, secs: k / 60 };
}
