/** 第二批武器（一）：投擲、重擊、守護、通用。 */
import type { WeaponInst, Zone } from '../contracts';
import { Motion } from '../contracts';
import { F_NOFLASH, F_PIERCE_SHIELD, F_PROJ, clearShots, slow, strikeArc, strikeCircle, strikeLine } from '../combat';
import { TAU } from '../math';
import { spawnProjectile, spawnZone } from '../spawn';
import { densestSpot, nearestEnemy, spot, valuableEnemy } from '../targeting';
import { emit, type World } from '../world';
import { aimAngle, lineAim, type WeaponBehavior } from './types';

const shot = (w: World, i: WeaponInst): void => emit(w, 'shot', w.player.x, w.player.y, 0, 0, 0, 0, i.id);

const moon_glaive: WeaponBehavior = {
  fire(w, i) {
    const p = w.player; if (!nearestEnemy(w, p.x, p.y, i.s.range * 1.6)) return false;
    const a0 = lineAim(w, i.s.range, i.s.radius);
    for (let k = 0; k < i.s.count; k++) {
      const a = a0 + (k === 0 ? 0 : (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.5), q = spawnProjectile(w, 'moon_glaive', Motion.Return, p.x, p.y, Math.cos(a) * i.s.speed, Math.sin(a) * i.s.speed, i);
      if (q) { q.a = i.s.range; q.life = i.s.dur; q.pierce = 1e9; }
    }
    shot(w, i); return true;
  },
};
const needle_fan: WeaponBehavior = {
  fire(w, i) {
    const p = w.player; if (!nearestEnemy(w, p.x, p.y, i.s.range * 1.15)) return false;
    const n = i.s.count, a0 = i.p.around ? w.rng.angle() : aimAngle(w, true, i.s.range * 1.2);
    for (let k = 0; k < n; k++) {
      const a = i.p.around ? a0 + (k / n) * TAU : a0 + (k / Math.max(1, n - 1) - 0.5) * i.p.fan, v = i.s.speed * w.rng.range(0.9, 1.08);
      const q = spawnProjectile(w, 'needle_fan', Motion.Linear, p.x, p.y, Math.cos(a) * v, Math.sin(a) * v, i);
      if (q) q.life = i.s.range / i.s.speed;
    }
    shot(w, i); return true;
  },
};
const spiral_kunai: WeaponBehavior = {
  fire(w, i) {
    const p = w.player; if (!nearestEnemy(w, p.x, p.y, i.s.range * 1.1)) return false;
    i.n = (i.n + i.p.turnStep) % TAU;
    for (let d = 0; d < (i.p.counter ? 2 : 1); d++) for (let k = 0; k < i.s.count; k++) {
      const a = (d ? -i.n : i.n) + (k / i.s.count) * TAU + d * 0.4, q = spawnProjectile(w, 'spiral_kunai', Motion.Linear, p.x, p.y, Math.cos(a) * i.s.speed, Math.sin(a) * i.s.speed, i);
      if (q) q.life = i.s.range / i.s.speed;
    }
    if (++i.seq % 3 === 0) shot(w, i);
    return true;
  },
};
const meteor_fist: WeaponBehavior = {
  fire(w, i) {
    const p = w.player, t = i.seq % 3 === 2 ? valuableEnemy(w, p.x, p.y, i.s.range, 0.3) : nearestEnemy(w, p.x, p.y, i.s.range);
    if (!t) return false;
    const fin = i.seq++ % 3 === 2, r = i.s.radius * (fin ? i.p.finR : 1);
    strikeCircle(w, t.x, t.y, r, i.s.dmg * (fin ? i.p.finisher : 1), i, i.s.kb * (fin ? 1.6 : 1), 0, undefined, p.x, p.y);
    emit(w, 'line', p.x, p.y, Math.hypot(t.x - p.x, t.y - p.y), Math.atan2(t.y - p.y, t.x - p.x), 10, 0, 'fist');
    emit(w, 'burst', t.x, t.y, r, fin ? 1 : 0, 0, 0, 'fist'); shot(w, i);
    if (fin && i.p.meteors) for (let k = 0; k < i.p.meteors; k++) {
      const e = valuableEnemy(w, p.x, p.y, 520, 0.7); if (!e) break;
      const q = spawnProjectile(w, 'meteor_rock', Motion.Lob, e.x - 170, e.y - 340, 0, 0, i);
      if (q) { q.tx = e.x; q.ty = e.y; q.life = 0.42 + k * 0.12; q.a = 30; q.ang = 1.1; }
    }
    return true;
  },
};
const dragon_halberd: WeaponBehavior = {
  fire(w, i) {
    const p = w.player, sweepR = i.s.range * i.p.sweepR;
    if (!nearestEnemy(w, p.x, p.y, i.s.range)) return false;
    if (i.seq++ % 2 === 0) {
      const a = lineAim(w, i.s.range, i.s.radius);
      strikeLine(w, p.x, p.y, a, i.s.range, i.s.radius, i.s.dmg * i.p.thrust, i, i.s.kb, undefined, F_PIERCE_SHIELD);
      emit(w, 'line', p.x, p.y, i.s.range, a, i.s.radius * 0.8, 0, i.evolved ? 'dragon' : 'halberd');
      if (i.p.waveSpeed) { const q = spawnProjectile(w, 'dragon_wave', Motion.Linear, p.x, p.y, Math.cos(a) * i.p.waveSpeed, Math.sin(a) * i.p.waveSpeed, i); if (q) { q.r = i.p.waveR; q.life = i.p.waveLife; q.pierce = 999; q.dmg = i.s.dmg * i.p.waveDmg; q.flags = F_PROJ | F_PIERCE_SHIELD; } }
    } else {
      const a = aimAngle(w, true, i.s.range);
      strikeArc(w, p.x, p.y, sweepR, a, i.p.arc, i.s.dmg, i, i.s.kb);
      emit(w, 'arc', p.x, p.y, sweepR, a, Math.min(TAU, i.p.arc), i.seq & 1, i.evolved ? 'dragon' : 'halberd');
    }
    shot(w, i); return true;
  },
};
const heaven_blade: WeaponBehavior = {
  fire(w, i) {
    const p = w.player; let n = 0;
    for (let k = 0; k < i.s.count; k++) {
      const t = valuableEnemy(w, p.x, p.y, i.s.range, k === 0 ? 0.05 : 0.8); if (!t) break;
      const z = spawnZone(w, 'sword', t.x + t.vx * 0.4, t.y + t.vy * 0.4, i.s.radius, i.s.dur, i.s.dmg, i); if (!z) break;
      z.delay = z.b = i.p.delay + k * 0.12; n++;
      for (let m = 0; m < (i.p.minis ?? 0); m++) {
        const a = (m / i.p.minis) * TAU + 0.6, q = spawnZone(w, 'sword', z.x + Math.cos(a) * z.r * 1.15, z.y + Math.sin(a) * z.r * 1.15, z.r * 0.5, 0.7, z.dmg * i.p.miniDmg, i);
        if (q) { q.delay = q.b = z.delay + 0.15 + m * 0.06; q.c = 1; }
      }
    }
    if (n) shot(w, i);
    return n > 0;
  },
};
const oath_hammer: WeaponBehavior = {
  fire(w, i) {
    const p = w.player, n = i.s.count, a0 = w.rng.angle();
    let live = 0; for (const q of w.projectiles.live) if (q.alive && q.src === i) live++;
    if (live > n * 3) return false;
    for (let k = 0; k < n; k++) {
      const q = spawnProjectile(w, 'oath_hammer', Motion.Hammer, p.x, p.y, 0, 0, i);
      if (q) { q.ang = a0 + (k / n) * TAU; q.angV = i.s.speed * (i.p.counter && k % 2 ? -1 : 1); q.a = i.s.range; q.life = i.s.dur; q.pierce = 1e9; q.rehit = q.rehitT = i.s.tick; }
    }
    shot(w, i); return true;
  },
};
/** 維持唯一一個跟隨玩家的顯示區 */
export function keepZone(w: World, i: WeaponInst, kind: Zone['kind'], r: number): Zone | null {
  let z: Zone | null = null;
  for (const q of w.zones.live) if (q.alive && q.src === i && q.kind === kind) { if (z) q.alive = false; else z = q; }
  z ??= spawnZone(w, kind, w.player.x, w.player.y, r, 1e9, 0, i);
  if (z) { z.x = w.player.x; z.y = w.player.y; z.r = z.r0 = z.r1 = r; z.evolved = i.evolved; }
  return z;
}
const mirror_aegis: WeaponBehavior = {
  update(w, i, dt) {
    const p = w.player, z = keepZone(w, i, 'aegis', i.s.radius); if (!z) return;
    const t = nearestEnemy(w, p.x, p.y, i.s.range), g = t ? Math.atan2(t.y - p.y, t.x - p.x) : Math.atan2(p.fy, p.fx);
    let d = (g - z.a) % TAU; if (d > Math.PI) d -= TAU; else if (d < -Math.PI) d += TAU;
    z.a += d * Math.min(1, dt * 7); z.b = Math.min(i.p.chargeMax, i.seq);
    i.n -= dt; if (i.n > 0) return; i.n = 0.08;
    i.seq += clearShots(w, p.x + Math.cos(z.a) * 30, p.y + Math.sin(z.a) * 30, i.s.radius * 0.72, true);
  },
  fire(w, i) {
    const p = w.player, t = nearestEnemy(w, p.x, p.y, i.s.range); if (!t) return false;
    const a0 = Math.atan2(t.y - p.y, t.x - p.x), n = i.s.count, mul = 1 + i.p.charge * Math.min(i.p.chargeMax, i.seq); i.seq = 0;
    for (let k = 0; k < n; k++) {
      const a = a0 + (k - (n - 1) / 2) * 0.17, q = spawnProjectile(w, 'mirror_shard', i.p.turn ? Motion.Homing : Motion.Linear, p.x + Math.cos(a) * 26, p.y + Math.sin(a) * 26, Math.cos(a) * i.s.speed, Math.sin(a) * i.s.speed, i);
      if (q) { q.r = 11; q.life = i.s.dur; q.a = i.p.turn ?? 0; q.dmg *= mul; }
    }
    shot(w, i); return true;
  },
};
const pillarSlow = (_w: World, e: Parameters<typeof slow>[0], i: WeaponInst): void => slow(e, i.p.linkSlow, 0.6);
const sanctum_pillar: WeaponBehavior = {
  fire(w, i) {
    const p = w.player, a0 = w.rng.angle(), n = i.s.count;
    let live = 0; for (let k = w.zones.live.length - 1; k >= 0; k--) { const z = w.zones.live[k]; if (z.alive && z.kind === 'pillar' && z.src === i && ++live > n) z.alive = false; }
    for (let k = 0; k < n; k++) { const a = a0 + (k / n) * TAU, z = spawnZone(w, 'pillar', p.x + Math.cos(a) * i.s.range, p.y + Math.sin(a) * i.s.range, i.s.radius, i.s.dur, i.s.dmg, i); if (z) z.tickT = 0.15 + k * 0.1; }
    shot(w, i);
  },
  update(w, i, dt) {
    if (!i.p.link || (i.n -= dt) > 0) return;
    i.n = 0.35;
    // 依序把場上石柱連成一圈光壁
    let first: Zone | null = null, prev: Zone | null = null, c = 0;
    const join = (a: Zone, b: Zone): void => { const L = Math.hypot(b.x - a.x, b.y - a.y), g = Math.atan2(b.y - a.y, b.x - a.x); if (L > 700) return; strikeLine(w, a.x, a.y, g, L, 10, i.s.dmg * i.p.link, i, 0, pillarSlow, F_NOFLASH); emit(w, 'line', a.x, a.y, L, g, 9, 0, 'banner'); };
    for (const z of w.zones.live) { if (!z.alive || z.kind !== 'pillar' || z.src !== i) continue; if (prev) join(prev, z); first ??= z; prev = z; c++; }
    if (c > 2) join(prev!, first!);
  },
};
const comet_staff: WeaponBehavior = {
  fire(w, i) {
    const p = w.player, L = Math.hypot(w.view.hw, w.view.hh) + 80;
    if (!nearestEnemy(w, p.x, p.y, L)) return false;
    for (let k = 0; k < i.s.count; k++) {
      const ok = densestSpot(w, p.x, p.y, L * 0.75, 90, 4), tx = ok ? spot.x : p.x, ty = ok ? spot.y : p.y, a = w.rng.angle(), c = Math.cos(a), s = Math.sin(a);
      const q = spawnProjectile(w, 'comet_staff', Motion.Linear, tx - c * L, ty - s * L, c * i.s.speed, s * i.s.speed, i);
      if (q) { q.life = (2 * L) / i.s.speed; q.pierce = 1e9; q.flags = F_PROJ | F_PIERCE_SHIELD; }
    }
    shot(w, i); return true;
  },
};
const blood_codex: WeaponBehavior = {
  fire(w, i) {
    const p = w.player; if (!nearestEnemy(w, p.x, p.y, i.s.range)) return false;
    if (p.hp > p.stats.maxHp * 0.4) p.hp -= p.stats.maxHp * i.p.cost;
    const a0 = w.rng.angle(), n = i.s.count;
    for (let k = 0; k < n; k++) { const a = a0 + (k / n) * TAU, q = spawnProjectile(w, 'blood_page', Motion.Homing, p.x, p.y, Math.cos(a) * i.s.speed, Math.sin(a) * i.s.speed, i); if (q) { q.a = i.p.turn; q.life = i.s.dur; } }
    shot(w, i); return true;
  },
};
export const PACK2A = { moon_glaive, needle_fan, spiral_kunai, meteor_fist, dragon_halberd, heaven_blade, oath_hammer, mirror_aegis, sanctum_pillar, comet_staff, blood_codex };
