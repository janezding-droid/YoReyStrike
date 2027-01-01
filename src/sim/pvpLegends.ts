/**
 * 最後一局決鬥場上的兩座地方傳奇封印陣。沒有伺服器：每位玩家各自推算同一隻傳奇，
 * 由座位最前面、還站著的人提供位置校正；生命以「各人打掉的比例」相加，所有人看到的進度相同；打到自己的傷害仍由自己結算。
 */
import { MAP } from '../config/balance';
import { LEGEND, LEGENDS, type LegendId } from '../config/legends';
import { PVP } from '../config/pvp';
import type { Enemy, Player } from './contracts';
import { updateEnemies } from './enemyAI';
import { cancelTelegraphs } from './enemyAttacks';
import { dying } from './legendAI2';
import { dropAttacks, legendClear, plate, platePos } from './legends';
import { bossPrize } from './loot';
import { TAU } from './math';
import { hash2, SeededRng } from './rng';
import { spawnLegend } from './spawn';
import type { PvpSim } from './pvp';
import { baseStats, emit, type World } from './world';

/** site：封印地索引；by：誰解封（-1＝還沒）；req：網路通知某座位已解封；mine／oth：自己與各座位打掉的生命比例；tx/ty：校正位置 */
export interface ArenaLegend { site: number; i: number; by: number; req: number; uid: number; mine: number; oth: number[]; dead: boolean; tx: number; ty: number; seen: boolean }
const A = PVP.arena, BAN = new Set<LegendId>(['walker', 'doctor', 'thor']);
/** 決鬥中屬於決鬥場的敵人；獵場的敵人全部凍結在遠處 */
export const inArena = (w: World, e: Enemy): boolean => { const P = w.pvp!; return e.rival < 0 && Math.abs(e.x - P.cx) < A.far && Math.abs(e.y - P.cy) < A.far; };
/** 進場：只有最後一局才有封印陣；挑哪兩位、擺在哪裡只看種子與輪次 */
export function setupLegends(w: World, k: number): void {
  const P = w.pvp!; P.leg = []; if (k !== PVP.rounds - 1) return;
  const h = hash2(k, 77, w.map.seed), r = new SeededRng(h), pool = LEGENDS.flatMap((d, i) => (BAN.has(d.id) ? [] : [i])), C = MAP.chunk; P.lr = hash2(k, 131, w.map.seed);
  // 從幾個方向裡挑離所有起始站位最遠的，避免一進場就踩到
  const T = P.teams; let a0 = 0, best = -1; for (let q = 0; q < 12; q++) { const a = r.angle(); let near = Infinity; for (let s = 0; s < P.n; s++) for (const o of [0, Math.PI]) { const b = T.length ? T[s] * Math.PI - TAU / 4 : (s / P.n) * TAU - TAU / 4; near = Math.min(near, Math.hypot(Math.cos(a + o) * A.r - Math.cos(b) * PVP.startR, Math.sin(a + o) * A.r - Math.sin(b) * PVP.startR)); } if (near > best) { best = near; a0 = a; } }
  for (let j = 0; j < 2; j++) {
    const i = pool.splice(r.int(pool.length), 1)[0], x = P.cx + Math.cos(a0 + j * Math.PI) * A.r, y = P.cy + Math.sin(a0 + j * Math.PI) * A.r, box = LEGEND.plateR + 60;
    w.map.clearBox({ x, y, hw: box, hh: box }); w.map.sites.push({ i, cx: Math.floor(x / C), cy: Math.floor(y / C), x, y, state: 0, mask: 0, t: 0, a0: 0 });
    P.leg.push({ site: w.map.sites.length - 1, i, by: -1, req: -1, uid: 0, mine: 0, oth: new Array<number>(P.n).fill(0), dead: false, tx: 0, ty: 0, seen: false });
  }
}
/** 離場：封印陣、傳奇與牠們造成的場地影響全部收掉 */
export function clearLegends(w: World): void {
  const P = w.pvp!; for (const e of w.enemies.live) if (e.alive && inArena(w, e)) { if (e.bossRt?.lg) { legendClear(w, e); w.wave.legendsAlive--; } cancelTelegraphs(w, e.uid); e.alive = false; }
  if (P.leg.length) w.map.sites.length = P.leg[0].site; P.leg = [];
}
function unlock(w: World, L: ArenaLegend, side: number, name: string): void {
  const s = w.map.sites[L.site]; if (s.state !== 0) return; s.mask = (1 << LEGEND.plates) - 1; s.state = 3; s.t = LEGEND.wake; L.by = side;
  emit(w, 'legendWake', s.x, s.y, s.i, 0, 0, 0, LEGENDS[s.i].name); emit(w, 'toast', s.x, s.y, 0, 0, 0, 0, side === w.pvp!.side ? `你解開了${LEGENDS[s.i].name}的封印` : `${name}跟你爆了`);
}
const nameOf = (w: World, side: number): string => { const P = w.pvp!; return P.rivals.find((r) => r.side === side)?.name ?? w.mates.find((m) => m.side === side)?.name ?? '對手'; };
/** 我造成的傷害記成比例，回報給其他人 */
export function noteLegendHit(w: World, e: Enemy, dealt: number): void { const L = w.pvp!.leg.find((q) => q.uid === e.uid); if (L) L.mine += dealt / e.maxHp; }
/** 決鬥場的傳奇倒下：沒有寶箱與經驗，只解除牠的影響並補滿閃現 */
export function arenaDown(w: World, e: Enemy): void {
  const L = w.pvp!.leg.find((q) => q.uid === e.uid); if (L) { L.dead = true; w.map.sites[L.site].i = -1; } /* 陣地只是不再畫出來；標成「已倒下」會讓區塊長出符文石 */ w.wave.legendsAlive--; legendClear(w, e); cancelTelegraphs(w, e.uid); dropAttacks(w, e); bossPrize(w); emit(w, 'bossKill', e.x, e.y, e.boss, 1, 0, 0, LEGENDS[e.bossRt!.lg!.i].name);
}
/** 座位最前面、還站著的人：由他的畫面校正會移動的傳奇 */
export const anchorOf = (P: PvpSim, mates: World['mates']): number => { let s = P.hp > 0 ? P.side : 99; for (const r of P.rivals) if (!r.down && !r.bot) s = Math.min(s, r.side); for (const m of mates) if (!m.down && !m.bot) s = Math.min(s, m.side); return s; };
// ── 替身：傳奇以最近的一位玩家為目標，想完就換回自己 ──
const stand = new WeakMap<World, Player>();
/** 決鬥場上還站著的人（依座位） */
export function arenaSpots(w: World): { s: number; x: number; y: number; vx: number; vy: number }[] {
  const P = w.pvp!, me = P.alt ?? w.player, spots: { s: number; x: number; y: number; vx: number; vy: number }[] = [];
  if (P.hp > 0) spots.push({ s: P.side, x: me.x, y: me.y, vx: 0, vy: 0 });
  for (const r of P.rivals) if (!r.down) { const b = w.enemies.live.find((q) => q.alive && q.uid === r.uid); if (b) spots.push({ s: r.side, x: b.x, y: b.y, vx: r.vx, vy: r.vy }); }
  for (const m of w.mates) if (!m.down) spots.push({ s: m.side, x: m.x, y: m.y, vx: m.vx, vy: m.vy });
  return spots.sort((a, b) => a.s - b.s);
}
export function arenaAim(w: World, e: Enemy, dt: number): void {
  const P = w.pvp!, me = w.player, spots = arenaSpots(w);
  let q = spots.find((o) => o.s === e.tgt); if ((e.tgtT -= dt) <= 0 || !q) { e.tgtT = A.aim; q = spots.sort((a, b) => (a.x - e.x) ** 2 + (a.y - e.y) ** 2 - (b.x - e.x) ** 2 - (b.y - e.y) ** 2 || a.s - b.s)[0]; e.tgt = q?.s ?? P.side; }
  if (!q || q.s === P.side) return;
  let b = stand.get(w); if (!b) stand.set(w, (b = { ...me, pushX: 0, pushY: 0, slowT: 0, stunT: 0, plagueT: 0, stats: baseStats() }));
  b.x = q.x; b.y = q.y; b.px = q.x - q.vx * dt; b.py = q.y - q.vy * dt; b.moving = Math.hypot(q.vx, q.vy) > 20; if (b.moving) { const v = Math.hypot(q.vx, q.vy); b.fx = q.vx / v; b.fy = q.vy / v; }
  P.alt = me; w.player = b;
}
export function arenaBack(w: World): void { const P = w.pvp!; if (P.alt) { w.player = P.alt; P.alt = null; } }
export function stepLegends(w: World, dt: number): void {
  const P = w.pvp!; if (!P.leg.length) return; const p = w.player, anchor = anchorOf(P, w.mates);
  for (const L of P.leg) {
    const s = w.map.sites[L.site];
    if (s.state === 0) {
      if (L.req >= 0) unlock(w, L, L.req, nameOf(w, L.req));
      // 六塊板子踩到任何一塊就立刻解封
      else if (P.hp > 0) for (let k = 0; k < LEGEND.plates && s.state === 0; k++) { platePos(s, k); if ((plate.x - p.x) ** 2 + (plate.y - p.y) ** 2 < LEGEND.plateHit ** 2) unlock(w, L, P.side, ''); }
    } else if (s.state === 3 && (s.t -= dt) <= 0) {
      const e = spawnLegend(w, s.i, L.site, s.x, s.y); if (!e) { s.t = 0.5; continue; }
      s.state = 1; L.uid = e.uid; e.hp = e.maxHp = P.ref * A.hpSec; e.dmg = A.touch; e.bossRt!.foe = A.foe; e.xp = 0; e.tgtT = 0; emit(w, 'bossSpawn', s.x, s.y, e.boss, 2, 1, 0, LEGENDS[s.i].name);
    } else if (s.state === 1) {
      const e = w.enemies.live.find((q) => q.alive && q.uid === L.uid); if (!e || dying(e)) continue; let hit = L.mine; for (const v of L.oth) hit += v; e.hp = Math.min(e.hp, e.maxHp * (1 - hit));
      if (e.hp <= 0) { e.hp = 0; e.alive = false; arenaDown(w, e); continue; }
      const still = LEGENDS[L.i].still || (e.bossRt!.lg!.split ?? 0) > 0;
      if (!still && L.seen && anchor !== P.side) { const d = Math.hypot(L.tx - e.x, L.ty - e.y), k = d > 320 ? 1 : 1 - Math.exp(-3 * dt); e.x += (L.tx - e.x) * k; e.y += (L.ty - e.y) * k; }
      { const dx = e.x - P.cx, dy = e.y - P.cy, d = Math.hypot(dx, dy), m = PVP.arenaR - e.r; if (d > m) { e.x = P.cx + (dx / d) * m; e.y = P.cy + (dy / d) * m; } }
    }
  }
  if (!P.leg.some((L) => L.uid && !L.dead)) return;
  // 牠們的隨機只看種子，各端出招順序才會一致
  const keep = w.rng, r = (w.rng = new SeededRng(P.lr)); try { updateEnemies(w, dt, (e) => inArena(w, e)); } finally { arenaBack(w); w.rng = keep; P.lr = r.state; }
}
/** 決鬥中的持續失血：換算成決鬥生命的百分比 */
export const arenaDrain = (pct: number, dt: number): number => 100 * pct * A.drain * dt;
export const legendReport = (w: World): { lu: number[]; ld: number[]; lp: number[] } => {
  const P = w.pvp!; return { lu: P.leg.map((L) => (L.by === P.side ? 1 : 0)), ld: P.leg.map((L) => Math.round(L.mine * 1000) / 1000), lp: P.leg.flatMap((L) => { const e = w.enemies.live.find((q) => q.alive && q.uid === L.uid); return e ? [Math.round(e.x), Math.round(e.y)] : [0, 0]; }) };
};
export function legendHear(w: World, side: number, s: { lu?: number[]; ld?: number[]; lp?: number[] }): void {
  const P = w.pvp!, lead = anchorOf(P, w.mates) === side;
  P.leg.forEach((L, j) => { if (s.lu?.[j] && L.by < 0) L.req = side; L.oth[side] = Math.max(L.oth[side], s.ld?.[j] ?? 0); if (lead && s.lp?.[j * 2]) { L.tx = s.lp[j * 2]; L.ty = s.lp[j * 2 + 1] ?? L.ty; L.seen = true; } });
}
