/** 第二批武器（二）：災厄、增幅、召喚。 */
import type { Companion, Enemy, WeaponInst, Zone } from '../contracts';
import { Motion } from '../contracts';
import { F_NOFLASH, hurtEnemy, mark, muted, poison, slow, strikeCircle, vulnerable } from '../combat';
import { TAU } from '../math';
import { spawnProjectile, spawnZone } from '../spawn';
import { hidden, densestSpot, nearestEnemy, randomEnemy, spot, valuableEnemy } from '../targeting';
import { emit, type World } from '../world';
import type { WeaponBehavior } from './types';

const shot = (w: World, i: WeaponInst): void => emit(w, 'shot', w.player.x, w.player.y, 0, 0, 0, 0, i.id);
/** 逐一放出追蹤彈，輪流面向不同敵人 */
function pack(w: World, i: WeaponInst, vis: string, n: number, turn: number, rehit: boolean): boolean {
  const p = w.player; if (!nearestEnemy(w, p.x, p.y, i.s.range)) return false;
  for (let k = 0; k < n; k++) {
    const t = randomEnemy(w, p.x, p.y, i.s.range), a = t ? Math.atan2(t.y - p.y, t.x - p.x) : w.rng.angle(), q = spawnProjectile(w, vis, Motion.Homing, p.x, p.y, Math.cos(a) * i.s.speed, Math.sin(a) * i.s.speed, i);
    if (!q) break;
    q.a = turn; q.life = i.s.dur; if (t) { q.targetIdx = t.idx; q.targetUid = t.uid; }
    if (rehit) { q.pierce = 1e9; q.rehit = q.rehitT = i.s.tick; }
  }
  shot(w, i); return true;
}
const venom_serpent: WeaponBehavior = { fire: (w, i) => pack(w, i, 'venom_serpent', i.s.count, i.p.turn, true) };
const clock_spider: WeaponBehavior = { fire: (w, i) => pack(w, i, 'clock_spider', i.s.count, i.p.turn, false) };
const locust_jar: WeaponBehavior = {
  fire(w, i) {
    const p = w.player; if (!nearestEnemy(w, p.x, p.y, i.s.range)) return false;
    for (let k = 0; k < i.s.count; k++) if (densestSpot(w, p.x, p.y, i.s.range, i.s.radius, 4)) { const z = spawnZone(w, 'swarm', spot.x, spot.y, i.s.radius, i.s.dur, i.s.dmg, i); if (z) { z.r1 = z.r0 * (i.p.grow ?? 1); z.a = -1; } }
    shot(w, i); return true;
  },
};
export function swarmMove(w: World, z: Zone, dt: number): void {
  let t = z.a >= 0 ? w.enemies.items[z.a] : null;
  if (!t || !t.alive || t.uid !== z.b || hidden(w, t)) { t = nearestEnemy(w, z.x, z.y, 460); z.a = t ? t.idx : -1; z.b = t ? t.uid : 0; }
  if (!t) return;
  const dx = t.x - z.x, dy = t.y - z.y, d = Math.hypot(dx, dy) || 1, s = Math.min(d, z.src.p.chase * dt); z.x += (dx / d) * s; z.y += (dy / d) * s;
}
function curseOn(w: World, i: WeaponInst, e: Enemy, dmg: number, life: number, child: boolean): void {
  const z = spawnZone(w, 'curse', e.x, e.y, i.s.radius, life, dmg, i); if (z) { z.a = e.idx; z.b = e.uid; z.fired = child; }
}
const curse_doll: WeaponBehavior = {
  fire(w, i) {
    const p = w.player; let n = 0;
    for (let k = 0; k < i.s.count; k++) { const t = valuableEnemy(w, p.x, p.y, i.s.range, k === 0 ? 0.2 : 0.95); if (!t) break; curseOn(w, i, t, i.s.dmg, i.s.dur * (1 + k * 0.06), false); n++; }
    if (n) shot(w, i);
    return n > 0;
  },
};
/** 咒印跟隨宿主；宿主死亡則轉移，無處可去就地引爆 */
export function curseMove(w: World, z: Zone): void {
  const e = w.enemies.items[z.a];
  if (e && e.alive && e.uid === z.b) { z.x = e.x; z.y = e.y; return; }
  const t = z.c < z.src.p.hops ? nearestEnemy(w, z.x, z.y, 240) : null;
  if (t) { z.a = t.idx; z.b = t.uid; z.c++; z.x = t.x; z.y = t.y; } else z.age = Math.max(z.age, z.life);
}
export function curseEnd(w: World, z: Zone): void {
  const i = z.src;
  emit(w, 'burst', z.x, z.y, z.r, 0, 0, 0, 'curse'); strikeCircle(w, z.x, z.y, z.r, z.dmg, i, i.s.kb);
  if (z.fired || !i.p.spread || w.zones.count > 300) return;
  for (let k = 0; k < i.p.spread; k++) { const t = randomEnemy(w, z.x, z.y, 220); if (t) curseOn(w, i, t, z.dmg * i.p.spreadDmg, 0.9, true); }
}
const prism_totem: WeaponBehavior = {
  fire(w, i) {
    const p = w.player, a0 = w.rng.angle(), n = i.s.count;
    let live = 0; for (let k = w.zones.live.length - 1; k >= 0; k--) { const z = w.zones.live[k]; if (z.alive && z.kind === 'prism' && z.src === i && ++live > 1) z.alive = false; }
    for (let k = 0; k < n; k++) { const a = a0 + (k / n) * TAU, z = spawnZone(w, 'prism', p.x + Math.cos(a) * 62, p.y + Math.sin(a) * 62, 20, i.s.dur, i.s.dmg, i); if (z) z.tickT = 0.2 + k * 0.15; }
    shot(w, i);
  },
};
/** 稜鏡光線：先鎖定高價值目標，再折射到附近敵人 */
export function prismShoot(w: World, z: Zone): void {
  const i = z.src; let e = valuableEnemy(w, z.x, z.y, i.s.range, 0.5), x = z.x, y = z.y - 34, last = 0;
  if (!e) { z.tickT = 0.15; return; }
  z.b = z.age;
  for (let k = 0; k < i.p.rays && e; k++) {
    const dx = e.x - x, dy = e.y - y, d = Math.hypot(dx, dy) || 1;
    emit(w, 'chain', x, y, e.x, e.y, 0, 0, 'prism'); vulnerable(e, i.p.vuln, 1.6); hurtEnemy(w, e, z.dmg, i, 0, dx / d, dy / d, 0);
    x = e.x; y = e.y; last = e.uid; e = nearestEnemy(w, x + w.rng.range(-70, 70), y + w.rng.range(-70, 70), i.s.radius, last);
  }
}
const war_harp: WeaponBehavior = {
  fire(w, i) {
    if (!pack(w, i, 'war_note', i.s.count, i.p.turn, false)) return false;
    if (++i.seq % 4 === 0) { for (const z of w.zones.live) if (z.kind === 'song' && z.src === i) z.alive = false; spawnZone(w, 'song', w.player.x, w.player.y, 70, i.p.songDur, 0, i); }
    return true;
  },
};
const star_orb: WeaponBehavior = {
  fire(w, i) {
    const p = w.player; if (!nearestEnemy(w, p.x, p.y, i.s.range)) return false;
    const ok = densestSpot(w, p.x, p.y, i.s.range, i.s.radius, 5), a0 = ok ? Math.atan2(spot.y - p.y, spot.x - p.x) : w.rng.angle(), n = i.s.count;
    for (let k = 0; k < n; k++) { const a = a0 + (k / n) * TAU, q = spawnProjectile(w, 'star_orb', Motion.Linear, p.x, p.y, Math.cos(a) * i.s.speed, Math.sin(a) * i.s.speed, i); if (q) { q.life = Math.min(6, i.s.dur); q.pierce = 1e9; q.rehit = q.rehitT = i.s.tick; q.flags = 0; } }
    shot(w, i); return true;
  },
};
/** 法球每次命中：標記並往球心拉 */
export function orbHit(e: Enemy, i: WeaponInst, x: number, y: number): void {
  mark(e, i.p.mark, 1.2); if (e.role === 'boss' || muted()) return;
  const dx = x - e.x, dy = y - e.y, d = Math.hypot(dx, dy) || 1, f = Math.min(d * 6, (i.p.pull * 2.2 * (1 - e.kbResist * 0.8)) / Math.sqrt(e.mass)); e.kbx += (dx / d) * f; e.kby += (dy / d) * f;
}
export const poisonHit = (w: World, e: Enemy, i: WeaponInst): void => poison(w, e, i.s.dmg * i.p.stack, i.p.stackMax, i.p.stackDur, i);

// ── 召喚 ──────────────────────────────────────────────────
const companion = (w: World, i: WeaponInst, kind: Companion['kind'], slot: number, x: number, y: number): void => { w.companions.push({ kind, src: i, slot, x, y, px: x, py: y, ang: 0, state: 0, t: 0, cd: 0.2 + slot * 0.12, tx: 0, ty: 0, targetIdx: -1, targetUid: 0 }); };
const frost_wolves: WeaponBehavior = {
  update(w, i) {
    let have = 0; for (let k = w.companions.length - 1; k >= 0; k--) { const c = w.companions[k]; if (c.src === i && ++have > i.s.count) { w.companions.splice(k, 1); have--; } }
    while (have < i.s.count) companion(w, i, 'wolf', have++, w.player.x, w.player.y);
  },
};
const bone_legion: WeaponBehavior = {
  fire(w, i) {
    let have = 0; for (const c of w.companions) if (c.src === i) have++;
    // 數量加成同時提高同場上限
    const cap = i.p.cap + i.s.count - 1; if (have >= cap || !nearestEnemy(w, w.player.x, w.player.y, i.s.range)) return false;
    for (let k = 0; k < i.s.count && have < cap; k++, have++) { const a = w.rng.angle(); companion(w, i, 'bone', i.seq++ % 8, w.player.x + Math.cos(a) * 46, w.player.y + Math.sin(a) * 46); }
    shot(w, i); return true;
  },
};
const wolfHit = (_w: World, e: Enemy, i: WeaponInst): void => slow(e, i.p.slow, 1);
/** 地面近戰召喚物（霜狼、骸骨兵）；回傳 false 表示應移除 */
export function groundling(w: World, c: Companion, dt: number): boolean {
  const i = c.src, p = w.player, wolf = c.kind === 'wolf', alpha = wolf && i.p.alpha && c.slot === 0 ? i.p.alpha : 1;
  c.cd -= dt; c.t += dt;
  if (!wolf && c.t > i.s.dur) { if (i.p.blast) { const r = i.p.blastR * p.stats.areaMult; emit(w, 'burst', c.x, c.y, r, 0, 0, 0, 'spike'); strikeCircle(w, c.x, c.y, r, i.s.dmg * i.p.blast, i, 60, F_NOFLASH); } return false; }
  let t: Enemy | null = c.targetIdx >= 0 ? w.enemies.items[c.targetIdx] : null;
  if (!t || !t.alive || t.uid !== c.targetUid || hidden(w, t) || Math.hypot(t.x - p.x, t.y - p.y) > i.s.range * 1.3) {
    t = c.slot % 3 === 0 ? valuableEnemy(w, p.x, p.y, i.s.range, 0.4) : c.slot % 3 === 1 ? nearestEnemy(w, p.x, p.y, i.s.range) : randomEnemy(w, p.x, p.y, i.s.range); c.targetIdx = t ? t.idx : -1; c.targetUid = t ? t.uid : 0;
  }
  const a = w.time * 0.7 + c.slot * 1.1, gx = t ? t.x : p.x + Math.cos(a) * 80, gy = t ? t.y : p.y + Math.sin(a) * 80, dx = gx - c.x, dy = gy - c.y, d = Math.hypot(dx, dy) || 1, R = i.s.radius * (alpha > 1 ? 1.4 : 1), reach = t ? t.r + R * 0.5 : 6;
  if (d > reach) { const s = Math.min(d - reach + 1, i.s.speed * dt * (t ? 1 : 0.6)); c.x += (dx / d) * s; c.y += (dy / d) * s; c.ang = Math.atan2(dy, dx); }
  if (!t || c.cd > 0 || d > reach + 10) return true;
  c.cd = wolf ? i.s.cd : i.s.tick; c.state = 1;
  strikeCircle(w, t.x, t.y, R, i.s.dmg * alpha, i, i.s.kb, 0, wolf ? wolfHit : undefined, c.x, c.y);
  emit(w, 'arc', c.x, c.y, R * 1.1, Math.atan2(dy, dx), 1.5, c.slot & 1, wolf ? 'spirit' : 'bone');
  return true;
}
export const PACK2B = { venom_serpent, locust_jar, curse_doll, prism_totem, war_harp, star_orb, frost_wolves, bone_legion, clock_spider };
