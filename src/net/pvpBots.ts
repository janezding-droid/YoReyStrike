/** 練習場：由電腦扮演其他座位，走與真人對戰完全相同的房間資料與規則；不影響 Elo。 */
import { ELO, PVP, type PvpMode } from '../config/pvp';
import { PLAYER } from '../config/balance';
import { PASSIVES } from '../config/passives';
import { WEAPONS } from '../config/weapons';
import { schoolOf, SCHOOLS } from '../config/schools';
import { resolveMap, sep } from '../sim/movement';
import { arenaAt, clearArena, standAt } from '../sim/pvp';
import { loadCode, pvpState, sidesOf, teamOf, type PvpRoom, type PvpSnap } from '../sim/pvpRules';
import type { World } from '../sim/world';
import { profile, pvpName } from './cloud';
import type { PvpLink } from './pvp';

/** 各流派喜歡站的距離 */
const RANGE: Record<string, number> = { throw: 270, heavy: 130, guard: 120, blight: 190, amp: 230, summon: 260 };
const NAMES = ['練習木人・銅', '練習木人・銀', '練習木人・金', '練習木人・玉', '練習木人・鐵'];
interface Bot { side: number; skill: number; sc: string; hp: number; will: number; a: number; dir: number; k: number; seen: number[]; kills: number }
export class PvpBots implements PvpLink {
  readonly code = 'LOCAL'; readonly side = 0; readonly practice = true; error = ''; data: PvpRoom; readonly startAt: number; private bots: Bot[] = []; private me: PvpSnap | null = null;
  constructor(mode: PvpMode, n: number, starter: string, private clock: () => number = Date.now, private rnd: () => number = Math.random, seed = (Math.random() * 0xffffffff) >>> 0) {
    const t = clock(), p = profile(); this.startAt = t + 3000;
    this.data = { kind: 'pvp', state: 'ready', mode, n, created: t, readyAt: t, seed, build: '', u: { 0: { pid: p.pid, name: pvpName() || '無名騎士', elo: ELO.start, g: 0, starter } }, s: {}, l: {}, r: {}, ch: {}, q: {} };
    for (let i = 1; i < n; i++) { this.data.u[i] = { pid: `bot${i}`, name: NAMES[i - 1], elo: ELO.start, g: 0, starter }; this.bots.push({ side: i, skill: 0.8 + 0.15 * i, sc: SCHOOLS[Math.floor(rnd() * SCHOOLS.length)].id, hp: 100, will: 0, a: 0, dir: rnd() < 0.5 ? 1 : -1, k: -1, seen: new Array<number>(n).fill(0), kills: 0 }); this.data.s![i] = { x: 0, y: 0, vx: 0, vy: 0, hp: 100, lv: 1, k: 0, pw: 40, sc: 'free', bl: 0, inv: false, f: 0, vw: 640, vh: 360, dead: 0, wl: 0, cn: -1, out: new Array<number>(n).fill(0), raid: new Array<number>(n).fill(0), curse: new Array<number>(n).fill(0), at: t }; }
  }
  now(): number { return this.clock(); }
  /** 每幀推進電腦玩家 */
  pump(w: World, dt: number): void {
    const d = this.data, now = this.now(), st = pvpState(d, this.startAt, now), P = w.pvp; if (!P || st.phase === 'over' || now < this.startAt) return;
    this.gearT -= dt; if (this.gearT <= 0 && st.phase === 'hunt') { this.gearT = 5; for (const b of this.bots) this.outfit(b, w); }
    for (const b of this.bots) {
      const s = d.s![b.side]; s.at = now; s.pw = Math.max(25, P.pw * b.skill); s.sc = b.sc; s.lv = Math.max(1, Math.round(w.level * b.skill)); b.kills += dt * 2.4 * b.skill; s.k = Math.floor(b.kills); s.wl = b.will;
      if (st.phase === 'clash' && d.r?.[st.k]?.[b.side] === undefined) {
        if (b.k !== st.k) { b.k = st.k; clearArena(w.map, st.k); b.hp = 70 + 30 * this.rnd(); s.cn = st.k; s.out.fill(0); b.seen.fill(0); const q = standAt(w.map, st.k, b.side, d.n), c = arenaAt(w.map, st.k); s.x = q.x; s.y = q.y; b.a = Math.atan2(q.y - c.y, q.x - c.x); }
        const c = arenaAt(w.map, st.k), t = (now - st.at) / 1000, pos = (i: number): { x: number; y: number } => (i === 0 ? w.player : d.s![i]), near = sidesOf(d).filter((i) => teamOf(d, i) !== teamOf(d, b.side) && d.r?.[st.k]?.[i] === undefined && !d.q?.[i]).sort((x, y) => Math.hypot(pos(x).x - s.x, pos(x).y - s.y) - Math.hypot(pos(y).x - s.x, pos(y).y - s.y))[0], g = near === undefined ? c : pos(near), R = (RANGE[b.sc] ?? 220) * (1 + 0.4 * Math.sin(t * 0.9 + b.side * 2)); s.f = Math.atan2(g.y - s.y, g.x - s.x); if (this.rnd() < dt * 0.4) b.dir = -b.dir; b.a += b.dir * dt * 0.75;
        const tx = g.x + Math.cos(b.a) * R, ty = g.y + Math.sin(b.a) * R, dx = tx - s.x, dy = ty - s.y, m = Math.hypot(dx, dy) || 1, sp = Math.min(195, m / Math.max(dt, 1e-3)); s.vx = (dx / m) * sp; s.vy = (dy / m) * sp; if (resolveMap(w.map, s.x + s.vx * dt, s.y + s.vy * dt, 13)) { /* 沿牆滑動 */ } s.x = sep.x; s.y = sep.y;
        // 其他仍站著的人：平均分配火力
        const up = sidesOf(d).filter((i) => teamOf(d, i) !== teamOf(d, b.side) && d.r?.[st.k]?.[i] === undefined && !d.q?.[i]), ref = P.ref || 40;
        for (const i of up) if (i) s.out[i] += ref * b.skill * 0.6 * dt * (0.5 + this.rnd()) / up.length;
        let raw = 0; for (const i of sidesOf(d)) { if (teamOf(d, i) === teamOf(d, b.side)) continue; const o = (i === 0 ? this.me : d.s![i]) as PvpSnap | null; if (!o || o.cn !== st.k) continue; const v = o.out[b.side] ?? 0; raw += Math.max(0, v - b.seen[i]) * (1 + PVP.blade * o.bl); b.seen[i] = v; }
        const left = (st.at + PVP.clash - now) / 1000, ramp = left < PVP.rampAt ? 1 + (PVP.rampMul - 1) * (1 - Math.max(0, left) / PVP.rampAt) : 1;
        b.hp = Math.min(100, b.hp + (100 * PVP.regen * dt) / PLAYER.hp); b.hp -= ((100 * raw) / Math.max(1, ref * PVP.ttk)) * 0.8 * ramp + (up.length ? dt * 1.6 * ramp : 0); s.hp = Math.max(0, b.hp);
        if (b.hp <= 0) this.put(st.k, b.side, t); else if (!up.length || left < 0.05) this.put(st.k, b.side, 1000 + b.hp);
      } else if (st.phase === 'hunt') {
        for (let k = 0; k < st.k; k++) if (d.r?.[k]?.[b.side] === undefined) this.put(k, b.side, 1000 + b.hp);
        s.hp = 60 + 40 * Math.abs(Math.sin(now / 9000 + b.side)); b.will += dt * 1.5 * b.skill; s.bl = 0;
        if (b.will > 60 && this.rnd() < dt * 0.15) { const o = sidesOf(d).filter((i) => teamOf(d, i) !== teamOf(d, b.side)), t = o[Math.floor(this.rnd() * o.length)]; b.will -= 45; if (this.rnd() < 0.6) s.raid[t]++; else s.curse[t]++; }
      }
    }
  }
  private gearT = 0;
  /** 電腦的裝備：起始武器加上同流派的幾把，等級跟著玩家走 */
  private outfit(b: Bot, w: World): void {
    const lv = Math.max(1, Math.round(w.level * b.skill)), pool = WEAPONS.filter((x) => schoolOf(x.id) === b.sc), n = Math.min(pool.length, 1 + Math.floor(lv / 5)), ps = PASSIVES.slice(b.side * 3, b.side * 3 + Math.floor(lv / 6));
    this.data.l![b.side] = loadCode(pool.slice(0, n).map((x, i) => ({ id: x.id, level: Math.max(i ? PVP.newLv : PVP.startLv, Math.min(10, Math.round(lv / n) - i)), evolved: !i || lv / n > 9 })), ps.map((x) => ({ id: x.id, level: Math.max(1, Math.min(5, Math.floor(lv / 8))) }))) + `||${lv}:`;
  }
  gear(code: string): void { this.data.l![0] = code; }
  async raise(pct: number): Promise<boolean> { this.data.rb ??= { side: 0, pct }; return this.data.rb.side === 0; }
  private put(k: number, side: number, v: number): void { ((this.data.r ??= {})[k] ??= {})[side] = v; }
  send(s: Omit<PvpSnap, 'at'>): void { this.me = { ...s, at: this.now() }; this.data.s![0] = this.me; }
  result(k: number, v: number): void { this.put(k, 0, v); }
  call(k: number, at: number): void { (this.data.ch ??= {})[k] = at; }
  quit(side: number): void { (this.data.q ??= {})[side] = true; }
  async settle(order: number[]): Promise<number[]> { return (this.data.res = order); }
  close(): void { /* 無連線 */ }
}
