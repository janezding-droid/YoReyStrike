/** 合作模式的模擬端：每人各自清怪，首領的傷害合計；倒下、救援、支援火力、傳送與時間同步。網路收送在 ui/coopGame.ts。 */
import { COOP } from '../config/coop';
import { PLAYER } from '../config/balance';
import type { Enemy } from './contracts';
import { F_NOCRIT, F_NOFLASH, hurtEnemy } from './combat';
import { newMate, tickMates, type Mate } from './mates';
import { resolveMap, sep } from './movement';
import { addXp } from './progression';
import { emit, popBuf, pushBuf, type World } from './world';

/** 代表這位首領已被擊倒（一般的合計傷害以最大生命的倍數計） */
export const SLAIN = 9;
export interface CoopSim {
  side: number; /** 目前在線人數（含自己） */ active: number; down: boolean; /** 累計倒下次數；res：各座位已被我救起到第幾次倒下 */ downs: number; res: number[];
  /** 我對各首領（依登場序）造成的傷害，以最大生命的比例計；got：已套用的隊友傷害 */ mine: Record<string, number>; got: Record<string, number>; warpT: number; /** 隊友回報的首領傷害 */ team: Record<string, Record<string, number>>;
}
export const newCoop = (side: number): CoopSim => ({ side, active: 1, down: false, downs: 0, res: [0, 0, 0, 0], mine: {}, got: {}, warpT: 0, team: {} });
export const bossScale = (w: World): number => (w.coop ? 1 + COOP.bossHp * (w.coop.active - 1) : 1);
export const spawnScale = (w: World): number => (w.coop ? 1 + COOP.spawn * (w.coop.active - 1) : 1);
const isShared = (e: Enemy): boolean => e.alive && e.role === 'boss' && !!e.bossRt && !e.bossRt.lg && !e.tide && !e.phantom && e.rival < 0;
/** 首領在本機倒下：通知隊友 */
export function coopSlain(w: World, order: number): void { if (w.coop) w.coop.mine['o' + order] = SLAIN; }
/** 生命歸零：不結束遊戲，等隊友救援 */
export function coopDown(w: World): void {
  const c = w.coop!, p = w.player; if (c.down) return; c.down = true; c.downs++; p.hp = 0; p.moving = false; p.pushX = p.pushY = 0; emit(w, 'coop', p.x, p.y, 0);
}
/** 復活（自己被救起，或救起別人後）：生命設為上限的 30% */
function setLow(w: World): void { const p = w.player; p.hp = p.stats.maxHp * COOP.reviveHp; p.iframe = p.shotT = p.blueT = Math.max(p.iframe, COOP.reviveIframe); p.plagueT = p.stunT = 0; }
export function coopRevive(w: World): void { const c = w.coop!; if (!c.down) return; c.down = false; setLow(w); emit(w, 'coop', w.player.x, w.player.y, 1); }
export const mateOf = (w: World, side: number): Mate | undefined => w.mates.find((m) => m.side === side);
export function addMate(w: World, side: number, name: string, x: number, y: number): Mate { const o = mateOf(w, side); if (o) return o; const m = newMate(side, name, x, y); w.mates.push(m); return m; }
/** 傳送到隊友身旁；回傳不能傳送的原因 */
export function coopWarp(w: World, side: number): string {
  const c = w.coop!, m = mateOf(w, side), p = w.player; if (!m) return '隊友不在線上'; if (c.down) return '倒下時不能傳送'; if (w.field.lock) return '空間行者的結界內不能傳送'; if (c.warpT > 0) return `${Math.ceil(c.warpT)} 秒後可再傳送`;
  const x0 = p.x, y0 = p.y, a = w.rng.angle(); resolveMap(w.map, m.x + Math.cos(a) * COOP.warpR, m.y + Math.sin(a) * COOP.warpR, PLAYER.radius + 2); p.x = p.px = sep.x; p.y = p.py = sep.y; p.pushX = p.pushY = 0; p.iframe = Math.max(p.iframe, 1); p.shotT = Math.max(p.shotT, 1);
  for (const q of w.companions) { q.x = q.px = p.x; q.y = q.py = p.y; q.targetIdx = -1; q.state = 0; } c.warpT = COOP.warpCd; emit(w, 'warp', x0, y0, p.x, p.y); return '';
}
/** 落後隊伍時跟上時間；離開太久再回來，等級補到隊友平均的一定比例 */
export function coopCatchUp(w: World, t: number, avgLv: number): void {
  const d = t - w.time; if (d < COOP.lag) return; w.time = t; const v = w.wave;
  if (d < 45) return; v.nextSurge = Math.max(v.nextSurge, t + 6); v.nextHeavy = Math.max(v.nextHeavy, t + 8); v.nextExElite = Math.max(v.nextExElite, t + 10);
  const want = Math.floor(avgLv * COOP.catchLv); for (let i = 0; i < 80 && w.level < want; i++) addXp(w, w.xpNext - w.xp + 0.01);
}
function slay(w: World, e: Enemy): void { for (let i = 0; i < 3 && e.alive && e.hp > 0; i++) { e.hp = Math.min(e.hp, 1); hurtEnemy(w, e, 1e12, null, 0, 0, 0, F_NOCRIT | F_NOFLASH); if (e.bossRt?.grey) e.hp = 1; } }
/** 首領傷害合計：把自己的輸出記成比例，並套用隊友回報的部分 */
function syncBosses(w: World): void {
  const c = w.coop!;
  for (const e of w.enemies.live) {
    if (!isShared(e)) continue; const rt = e.bossRt!, k = 'o' + rt.order; let sum = 0; for (const id in rt.by) sum += rt.by[id];
    const add = sum - (rt.seen ?? 0); if (add > 0) { rt.seen = sum; if ((c.mine[k] ?? 0) < SLAIN) c.mine[k] = Math.min(SLAIN - 1, (c.mine[k] ?? 0) + add / e.maxHp); }
    for (const s in c.team) {
      const v = c.team[s][k] ?? 0, g = `${s}:${k}`, was = c.got[g] ?? 0; if (v <= was) continue; c.got[g] = v;
      if (v >= SLAIN) { slay(w, e); break; } e.hp -= (v - was) * e.maxHp; if (e.hp <= 0) { slay(w, e); break; }
    }
  }
  const old = w.wave.bossOrder - 12; if (old > 0) { delete c.mine['o' + old]; for (const s in c.team) delete c.got[`${s}:o${old}`]; }
}
/** 隊友在附近時會幫忙打你畫面上的敵人 */
function support(w: World, m: Mate, dt: number): void {
  if (m.down || m.hold || m.pw <= 0 || (m.cd -= dt) > 0) return; m.cd = COOP.supportEvery; const p = w.player; if (Math.hypot(m.x - p.x, m.y - p.y) > COOP.supportR) return;
  const buf = pushBuf(w), n = w.grid.query(m.x, m.y, COOP.supportRange, buf); let best: Enemy | null = null, bd = Infinity;
  for (let i = 0; i < n; i++) { const e = w.enemies.items[buf[i]]; if (!e.alive || e.role === 'boss' || e.tide) continue; const d = (e.x - m.x) ** 2 + (e.y - m.y) ** 2; if (d < bd) { bd = d; best = e; } }
  popBuf(w); if (!best) return; const d = Math.sqrt(bd) || 1; emit(w, 'chain', m.x, m.y - 8, best.x, best.y); hurtEnemy(w, best, m.pw * COOP.supportEvery * COOP.supportK, null, 40, (best.x - m.x) / d, (best.y - m.y) / d, F_NOCRIT);
}
/** 每 tick；倒下時只推進隊友與時間 */
export function updateCoop(w: World, dt: number): void {
  const c = w.coop!, p = w.player; tickMates(w, dt); if (c.warpT > 0) c.warpT -= dt; if (c.down) return;
  syncBosses(w);
  for (const m of w.mates) {
    if (!m.down) { m.res = 0; support(w, m, dt); continue; }
    if (Math.hypot(m.x - p.x, m.y - p.y) > COOP.reviveR) { m.res = Math.max(0, m.res - dt * 2); continue; }
    if ((m.res += dt) >= COOP.reviveSec) { m.res = 0; m.down = false; c.res[m.side] = m.dn; setLow(w); emit(w, 'coop', m.x, m.y, 2, 0, 0, 0, m.name); }
  }
}
