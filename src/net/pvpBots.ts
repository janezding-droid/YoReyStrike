/** 對戰的人機：以數值推算走位與受傷，打真人則靠各端重現牠的武器。練習場與真人房共用同一套。 */
import { ELO, PVP, type PvpMode } from '../config/pvp';
import { PLAYER } from '../config/balance';
import { PASSIVES } from '../config/passives';
import { ALL_STARTS, WEAPONS } from '../config/weapons';
import { schoolOf, SCHOOLS } from '../config/schools';
import { resolveMap, sep } from '../sim/movement';
import { arenaAt, clearArena, standAt } from '../sim/pvp';
import { loadCode, pvpState, sidesOf, teamOf, type PvpRoom, type PvpSnap, type PvpState } from '../sim/pvpRules';
import type { World } from '../sim/world';
import { profile, pvpName } from './cloud';
import { botUser, type PvpLink, type SeatSnap } from './pvp';

/** 各流派喜歡站的距離 */
const RANGE: Record<string, number> = { throw: 270, heavy: 130, guard: 120, blight: 190, amp: 230, summon: 260 };
interface Bot { side: number; skill: number; sc: string; hp: number; will: number; a: number; dir: number; k: number; seen: number[]; kills: number; snap: PvpSnap }
/** NvN 發育時真正在打怪的人機：等級、擊殺與是否倒下由小世界提供 */
export interface BotBody { lv: number; k: number; down: boolean }
export class BotDriver {
  private bots = new Map<number, Bot>(); private gearT = 0;
  constructor(private put: (k: number, side: number, v: number) => void, private gear: (side: number, code: string) => void, private rnd: () => number = Math.random, private body?: (side: number) => BotBody | null) {}
  private make(d: PvpRoom, i: number): Bot {
    const z = (): number[] => new Array<number>(d.n).fill(0), old = d.s?.[i], sc = old?.sc && old.sc !== 'free' ? old.sc : SCHOOLS[Math.floor(this.rnd() * SCHOOLS.length)].id;
    return { side: i, skill: 0.8 + 0.15 * (((i - 1 + d.n) % 5) + 1), sc, hp: 100, will: 0, a: 0, dir: this.rnd() < 0.5 ? 1 : -1, k: -1, seen: z(), kills: old?.k ?? 0, snap: old ? { ...old, out: [...(old.out ?? z())], raid: [...(old.raid ?? z())], curse: [...(old.curse ?? z())] } : { x: 0, y: 0, vx: 0, vy: 0, hp: 100, lv: 1, k: 0, pw: 40, sc, bl: 0, inv: false, f: 0, vw: 640, vh: 360, dead: 0, wl: 0, cn: -1, out: z(), raid: z(), curse: z(), at: 0 } };
  }
  /** 推進由我負責的人機；me：我自己最新的狀態。回傳要送出的狀態 */
  pump(d: PvpRoom, sides: readonly number[], w: World, dt: number, now: number, startAt: number, me: PvpSnap | null): SeatSnap[] {
    for (const i of [...this.bots.keys()]) if (!sides.includes(i)) this.bots.delete(i);
    const st = pvpState(d, startAt, now), P = w.pvp, mine = P?.side ?? 0; if (!P || st.phase === 'over' || now < startAt) return []; d.s ??= {};
    this.gearT -= dt; const kit = this.gearT <= 0 && st.phase === 'hunt'; if (kit) this.gearT = 5; const teams = P.teams;
    for (const i of sides) {
      let b = this.bots.get(i); if (!b) this.bots.set(i, (b = this.make(d, i))); const s = b.snap, real = this.body?.(i) ?? null; d.s[i] = s; s.at = now; s.pw = Math.max(25, P.pw * b.skill); s.sc = b.sc; s.wl = b.will;
      if (real) { s.lv = real.lv; s.k = real.k; } else if (st.phase === 'hunt' || d.mode !== 'team') { s.lv = Math.max(1, Math.round(w.level * b.skill)); b.kills += dt * 2.4 * b.skill; s.k = Math.floor(b.kills); }
      if (kit && d.mode !== 'team') this.outfit(b, w, d);
      if (st.phase === 'clash' && d.r?.[st.k]?.[i] == null) this.fight(d, b, w, st, dt, now, me, mine, real, teams);
      else if (st.phase === 'hunt') this.hunt(d, b, st, dt, now);
    }
    return sides.map((i) => [i, this.bots.get(i)!.snap]);
  }
  private fight(d: PvpRoom, b: Bot, w: World, st: PvpState, dt: number, now: number, me: PvpSnap | null, mine: number, real: BotBody | null, teams: readonly number[]): void {
    const s = b.snap, S = d.s!, P = w.pvp!, t = (now - st.at) / 1000;
    if (b.k !== st.k) { b.k = st.k; clearArena(w.map, st.k); b.hp = real?.down ? PVP.halfHp : 100; s.cn = st.k; s.out.fill(0); b.seen.fill(0); const q = standAt(w.map, st.k, b.side, d.n, teams), c = arenaAt(w.map, st.k); s.x = q.x; s.y = q.y; b.a = Math.atan2(q.y - c.y, q.x - c.x); }
    const c = arenaAt(w.map, st.k), here = P.on && P.hp > 0, pos = (i: number): { x: number; y: number } => (i === mine && here ? w.player : S[i] ?? c), up = sidesOf(d).filter((i) => teamOf(d, i) !== teamOf(d, b.side) && d.r?.[st.k]?.[i] == null && !d.q?.[i]);
    const near = [...up].sort((x, y) => Math.hypot(pos(x).x - s.x, pos(x).y - s.y) - Math.hypot(pos(y).x - s.x, pos(y).y - s.y))[0], g = near === undefined ? c : pos(near), R = (RANGE[b.sc] ?? 220) * (1 + 0.4 * Math.sin(t * 0.9 + b.side * 2)); s.f = Math.atan2(g.y - s.y, g.x - s.x); if (this.rnd() < dt * 0.4) b.dir = -b.dir; b.a += b.dir * dt * 0.75;
    const tx = g.x + Math.cos(b.a) * R, ty = g.y + Math.sin(b.a) * R, dx = tx - s.x, dy = ty - s.y, m = Math.hypot(dx, dy) || 1, sp = Math.min(195, m / Math.max(dt, 1e-3)); s.vx = (dx / m) * sp; s.vy = (dy / m) * sp; resolveMap(w.map, s.x + s.vx * dt, s.y + s.vy * dt, 13); s.x = sep.x; s.y = sep.y;
    { const ox = s.x - c.x, oy = s.y - c.y, o = Math.hypot(ox, oy); if (o > PVP.arenaR) { s.x = c.x + (ox / o) * PVP.arenaR; s.y = c.y + (oy / o) * PVP.arenaR; } }
    // 打真人靠各端重現武器；打其他人機平均分配火力
    const ref = P.ref || 40; for (const i of up) if (d.u[i]?.bot) s.out[i] += (ref * b.skill * 0.6 * dt * (0.5 + this.rnd())) / up.length;
    let raw = 0; for (const i of sidesOf(d)) { if (teamOf(d, i) === teamOf(d, b.side)) continue; const o = i === mine ? me : S[i]; if (!o || o.cn !== st.k) continue; const v = o.out?.[b.side] ?? 0; raw += Math.max(0, v - b.seen[i]) * (1 + PVP.blade * o.bl); b.seen[i] = v; }
    const left = (st.at + PVP.clash - now) / 1000, ramp = left < PVP.rampAt ? 1 + (PVP.rampMul - 1) * (1 - Math.max(0, left) / PVP.rampAt) : 1;
    b.hp = Math.min(100, b.hp + (100 * PVP.regen * dt) / PLAYER.hp); b.hp -= ((100 * raw) / Math.max(1, ref * PVP.ttk)) * 0.8 * ramp + (up.length ? dt * 1.6 * ramp : 0); s.hp = Math.max(0, b.hp);
    if (b.hp <= 0) this.put(st.k, b.side, Math.round(t * 10) / 10); else if (!up.length || left < 0.05) this.put(st.k, b.side, 1000 + Math.round(b.hp * 100) / 100);
  }
  private hunt(d: PvpRoom, b: Bot, st: PvpState, dt: number, now: number): void {
    const s = b.snap; s.cn = -1; for (let k = 0; k < st.k; k++) if (d.r?.[k]?.[b.side] == null) this.put(k, b.side, 1000 + b.hp);
    s.hp = 60 + 40 * Math.abs(Math.sin(now / 9000 + b.side)); b.will += dt * 1.5 * b.skill; s.bl = 0;
    if (b.will > 60 && this.rnd() < dt * 0.15) { const o = sidesOf(d).filter((i) => teamOf(d, i) !== teamOf(d, b.side) && !d.u[i]?.bot && !d.q?.[i]), t = o[Math.floor(this.rnd() * o.length)]; if (t === undefined) return; b.will -= 45; if (this.rnd() < 0.6) s.raid[t]++; else s.curse[t]++; }
  }
  /** 裝備：起始武器加上同流派的幾把，等級跟著玩家走 */
  private outfit(b: Bot, w: World, d: PvpRoom): void {
    const lv = Math.max(1, Math.round(w.level * b.skill)), pool = WEAPONS.filter((x) => schoolOf(x.id) === b.sc), n = Math.min(pool.length, 1 + Math.floor(lv / 5)), ps = PASSIVES.slice(b.side * 3, b.side * 3 + Math.floor(lv / 6));
    const c = loadCode(pool.slice(0, n).map((x, i) => ({ id: x.id, level: Math.max(i ? PVP.newLv : PVP.startLv, Math.min(10, Math.round(lv / n) - i)), evolved: !i || lv / n > 9 })), ps.map((x) => ({ id: x.id, level: Math.max(1, Math.min(5, Math.floor(lv / 8))) }))) + `||${lv}:`; if (d.l?.[b.side] !== c) this.gear(b.side, c);
  }
}
/** 練習場：沒有連線，其他座位全是人機；不影響 Elo */
export class PvpBots implements PvpLink {
  readonly code = 'LOCAL'; readonly side = 0; readonly practice = true; readonly wire = null; error = ''; data: PvpRoom; readonly startAt: number; private froze = 0; private held = 0;
  constructor(mode: PvpMode, n: number, starter: string, private clock: () => number = Date.now, readonly rnd: () => number = Math.random, seed = (Math.random() * 0xffffffff) >>> 0) {
    const t = clock(), p = profile(), T = mode === 'team'; this.startAt = t + 3000;
    this.data = { kind: 'pvp', state: 'ready', mode, n, created: t, readyAt: t, seed, build: '', u: { 0: { pid: p.pid, name: pvpName() || '無名騎士', elo: ELO.start, g: 0, starter, ...(T ? { t: 0 } : {}) } }, s: {}, l: {}, r: {}, ch: {}, q: {}, dd: {} };
    for (let i = 1; i < n; i++) this.data.u[i] = botUser(i, Object.values(this.data.u), ALL_STARTS[Math.floor(rnd() * ALL_STARTS.length)], T ? i % 2 : undefined);
  }
  now(): number { return (this.froze || this.clock()) - this.held; }
  freeze(on: boolean): void { if (on && !this.froze) this.froze = this.clock(); else if (!on && this.froze) { this.held += this.clock() - this.froze; this.froze = 0; } }
  gear(code: string, side = 0): void { this.data.l![side] = code; }
  async raise(pct: number): Promise<boolean> { this.data.rb ??= { side: 0, pct }; return this.data.rb.side === 0; }
  send(s: Omit<PvpSnap, 'at'>): void { this.data.s![0] = { ...s, at: this.now() }; }
  sendBots(): void { /* 就在本機 */ }
  dock(n: number): void { this.data.dd![0] = n; }
  result(k: number, v: number, side = 0): void { ((this.data.r ??= {})[k] ??= {})[side] = v; }
  call(k: number, at: number): void { (this.data.ch ??= {})[k] = at; }
  quit(side: number): void { (this.data.q ??= {})[side] = true; }
  async settle(order: number[]): Promise<number[]> { return (this.data.res = order); }
  close(): void { /* 無連線 */ }
}
