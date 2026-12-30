/** 召喚型：斥候戰鷹、召喚英靈、引路提燈，以及合體「蒼穹英靈軍團」。 */
import type { Companion, CompanionKind, Enemy, WeaponInst } from '../contracts';
import { Motion } from '../contracts';
import { mark, strikeArc, strikeCircle } from '../combat';
import { angDiff, TAU } from '../math';
import { spawnProjectile, spawnZone } from '../spawn';
import { hidden, nearestEnemy, randomEnemy, valuableEnemy } from '../targeting';
import { bossCount, emit, type World } from '../world';
import { groundling } from './pack2b';
import type { WeaponBehavior } from './types';

/** 提燈最多為幾位首領分身 */
const LANTERN_BOSSES = 4;
/** 依目前數值補齊／裁減召喚物 */
function ensure(w: World, i: WeaponInst, kind: CompanionKind, n: number): void {
  let have = 0;
  for (let k = w.companions.length - 1; k >= 0; k--) { const c = w.companions[k]; if (c.src === i && c.kind === kind && ++have > n) { w.companions.splice(k, 1); have--; } }
  while (have < n) { const p = w.player; w.companions.push({ kind, src: i, slot: have++, x: p.x, y: p.y, px: p.x, py: p.y, ang: 0, state: 0, t: 0, cd: 0.3 + have * 0.25, tx: 0, ty: 0, targetIdx: -1, targetUid: 0 }); }
}
const target = (w: World, c: Companion): Enemy | null => { const e = c.targetIdx >= 0 ? w.enemies.items[c.targetIdx] : null; return e && e.alive && e.uid === c.targetUid && !hidden(w, e) ? e : null; };
const follow = (c: Companion, x: number, y: number, rate: number, dt: number): void => { const k = 1 - Math.exp(-rate * dt); c.x += (x - c.x) * k; c.y += (y - c.y) * k; };
const markHit = (w: World, e: Enemy, i: WeaponInst): void => mark(e, i.p.mark, 3);

function swordWave(w: World, i: WeaponInst, x: number, y: number, a: number, mul: number): void {
  const q = spawnProjectile(w, 'spirit_wave', Motion.Linear, x, y, Math.cos(a) * i.p.waveSpeed, Math.sin(a) * i.p.waveSpeed, i);
  if (q) { q.r = i.p.waveR; q.life = i.p.waveLife; q.pierce = 99; q.dmg = i.s.dmg * mul; q.kb = 80; }
}
function falcon(w: World, c: Companion, n: number, dt: number): void {
  const i = c.src, p = w.player;
  if (c.state === 0) {
    const a = w.time * 1.5 + (c.slot / n) * TAU;
    follow(c, p.x + Math.cos(a) * 110, p.y + Math.sin(a) * 80 - 30, 5, dt);
    c.ang = a + Math.PI / 2; c.cd -= dt;
    if (c.cd <= 0) {
      const t = c.slot === 0 ? valuableEnemy(w, p.x, p.y, i.s.range, 0.4) : randomEnemy(w, p.x, p.y, i.s.range);
      if (t) { c.state = 1; c.targetIdx = t.idx; c.targetUid = t.uid; c.tx = t.x; c.ty = t.y; c.t = 0; } else c.cd = 0.2;
    }
    return;
  }
  const t = target(w, c);
  if (t && c.state === 1) { c.tx = t.x; c.ty = t.y; }
  const dx = c.tx - c.x, dy = c.ty - c.y, d = Math.hypot(dx, dy), step = i.s.speed * dt;
  c.ang = Math.atan2(dy, dx); c.t += dt;
  if (d <= step + 4 || c.t > 1.2) {
    strikeCircle(w, c.tx, c.ty, i.s.radius, i.s.dmg, i, i.s.kb, 0, markHit);
    emit(w, 'burst', c.tx, c.ty, i.s.radius, 0, 0, 0, i.evolved ? 'holy' : 'claw');
    c.x = c.tx; c.y = c.ty; c.state = 0; c.cd = i.s.cd;
  } else { c.x += (dx / d) * step; c.y += (dy / d) * step; }
}
function knight(w: World, c: Companion, n: number, dt: number, legion: boolean): void {
  const i = c.src, p = w.player, R = legion ? 84 : i.s.radius, range = legion ? 300 : i.s.range;
  c.cd -= dt; c.t = Math.max(0, c.t - dt);
  let t = target(w, c);
  if (!t || Math.hypot(t.x - p.x, t.y - p.y) > range * 1.2) { t = nearestEnemy(w, c.x, c.y, range); if (t && Math.hypot(t.x - p.x, t.y - p.y) > range * 1.2) t = null; c.targetIdx = t ? t.idx : -1; c.targetUid = t ? t.uid : 0; }
  if (t && !legion) {
    const dx = t.x - c.x, dy = t.y - c.y, d = Math.hypot(dx, dy) || 1;
    c.ang = Math.atan2(dy, dx);
    if (d > R * 0.6) { const s = Math.min(d, i.s.speed * dt); c.x += (dx / d) * s; c.y += (dy / d) * s; }
  } else { const a = w.time * 0.8 + (c.slot / n) * TAU; follow(c, p.x + Math.cos(a) * 92, p.y + Math.sin(a) * 92, 6, dt); if (t) c.ang = Math.atan2(t.y - c.y, t.x - c.x); }
  if (c.cd > 0 || !t || Math.hypot(t.x - c.x, t.y - c.y) > (legion ? 330 : R + t.r)) return;
  c.cd = legion ? i.s.cd * 0.9 : i.s.cd; c.t = 0.25;
  strikeArc(w, c.x, c.y, R, c.ang, 2.3, i.s.dmg * (legion ? 0.8 : 1), i, 120);
  emit(w, 'arc', c.x, c.y, R, c.ang, 2.3, c.slot & 1, legion ? 'legion' : 'spirit');
  if (legion) swordWave(w, i, c.x, c.y, c.ang, 0.7);
}
/** 第 k 位在場首領（依池內順序循環）；沒有首領時為 null */
function nthBoss(w: World, k: number): Enemy | null {
  const n = bossCount(w); if (n <= 0) return null;
  let j = k % n;
  for (const e of w.enemies.live) if (e.alive && e.role === 'boss' && !hidden(w, e) && j-- === 0) return e;
  return null;
}
function lantern(w: World, c: Companion, n: number, dt: number): void {
  const i = c.src, p = w.player;
  c.cd -= dt; c.t += dt;
  // 多出來的提燈各自盯住一位首領
  const b0 = c.slot >= i.s.count ? nthBoss(w, c.slot - i.s.count) : null, hunt = b0 && Math.hypot(b0.x - p.x, b0.y - p.y) < i.s.range * 1.6 ? b0 : null;
  let t = hunt ?? target(w, c);
  if (!hunt && (!t || c.t > 2.5 || Math.hypot(t.x - p.x, t.y - p.y) > i.s.range)) { c.t = 0; t = valuableEnemy(w, p.x, p.y, i.s.range * 0.8, 0.35 + c.slot * 0.2); c.targetIdx = t ? t.idx : -1; c.targetUid = t ? t.uid : 0; }
  const a = w.time * 1.1 + (c.slot / n) * TAU;
  let gx = p.x + Math.cos(a) * 120, gy = p.y + Math.sin(a) * 120;
  if (t) { gx = t.x + Math.cos(a) * 90; gy = t.y + Math.sin(a) * 90; }
  const dx = gx - c.x, dy = gy - c.y, d = Math.hypot(dx, dy) || 1, s = Math.min(d, i.p.cruise * (i.evolved ? 1.4 : 1) * dt * Math.min(2, 0.4 + d / 120));
  c.x += (dx / d) * s; c.y += (dy / d) * s; c.ang += angDiff(Math.atan2(dy, dx), c.ang) * Math.min(1, 4 * dt);
  if (t && c.cd <= 0) {
    c.cd = i.s.cd;
    const b = Math.atan2(t.y - c.y, t.x - c.x), q = spawnProjectile(w, 'ghost_bolt', Motion.Homing, c.x, c.y, Math.cos(b) * i.s.speed, Math.sin(b) * i.s.speed, i);
    if (q) { q.a = i.p.turn; q.life = i.s.dur; q.pierce += i.evolved ? 1 : 0; q.b = 1; }
  }
  if (!i.p.trail) return;
  c.tx += dt;
  if (c.tx >= i.p.trail) {
    c.tx = 0;
    const z = spawnZone(w, 'ghostfire', c.x, c.y, i.p.trailR * w.player.stats.areaMult, i.p.trailDur, i.s.dmg * 0.35, i);
    if (z) z.tick = 0.4;
      }
}
const scout_falcon: WeaponBehavior = {
  update(w, i) { ensure(w, i, 'falcon', i.s.count); if (i.p.legion) ensure(w, i, 'knight', Math.min(5, i.p.legion + Math.floor(Math.max(0, i.level - 5) / 10))); },
};
const phantom_knight: WeaponBehavior = { update(w, i) { ensure(w, i, 'knight', i.s.count); } };
const soul_lantern: WeaponBehavior = { update(w, i) {
  ensure(w, i, 'lantern', i.s.count + Math.min(LANTERN_BOSSES, bossCount(w)) * i.p.perBoss);
  let k = 0; for (const c of w.companions) if (c.src === i) c.slot = k++;
} };

export function updateCompanions(w: World, dt: number): void {
  for (let k = w.companions.length - 1; k >= 0; k--) {
    const c = w.companions[k]; if (!c) continue; // 人機打倒首領當下就開箱進化，召喚物可能剛被收掉
    c.px = c.x; c.py = c.y;
    // 傳送保護：離玩家過遠直接召回
    if (Math.hypot(c.x - w.player.x, c.y - w.player.y) > 1200) { c.x = c.px = w.player.x; c.y = c.py = w.player.y; c.state = 0; }
    if (c.kind === 'wolf' || c.kind === 'bone') { if (!groundling(w, c, dt)) w.companions.splice(k, 1); continue; }
    const legion = c.src.id === 'scout_falcon' && c.kind === 'knight', n = legion ? c.src.p.legion : c.kind === 'lantern' ? Math.max(1, c.src.s.count + Math.min(LANTERN_BOSSES, bossCount(w)) * c.src.p.perBoss) : c.src.s.count;
    if (c.kind === 'falcon') falcon(w, c, n, dt); else if (c.kind === 'knight') knight(w, c, n, dt, legion); else lantern(w, c, n, dt);
  }
}
export const SUMMONS = { scout_falcon, phantom_knight, soul_lantern };
