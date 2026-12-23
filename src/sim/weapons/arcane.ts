/** 秘術型：影牙突襲、裂星魔彈、機關弩塔、殉道血印、曦光聖輪、深淵漩渦。 */
import type { Enemy, WeaponInst, Zone } from '../contracts';
import { Motion } from '../contracts';
import { F_NOFLASH, F_PIERCE_SHIELD, F_PROJ, F_WALLSTOP, burn, clearShots, hurtEnemy, isBig, strikeArc, strikeCircle, strikeLine, vulnerable } from '../combat';
import { TAU } from '../math';
import { spawnProjectile, spawnZone } from '../spawn';
import { densestSpot, nearestEnemy, spot, valuableEnemy } from '../targeting';
import { emit, popBuf, pushBuf, type World } from '../world';
import type { WeaponBehavior } from './types';

const shot = (w: World, i: WeaponInst): void => emit(w, 'shot', w.player.x, w.player.y, 0, 0, 0, 0, i.id);

const shadow_fang: WeaponBehavior = {
  fire(w, i) {
    if (!nearestEnemy(w, w.player.x, w.player.y, i.s.range)) return false;
    i.seq = i.s.count; i.n = 0; shot(w, i);
    return true;
  },
  update(w, i, dt) {
    if (i.seq <= 0 || (i.n -= dt) > 0) return;
    i.seq--; i.n = i.p.gap;
    const p = w.player, t = valuableEnemy(w, p.x, p.y, i.s.range, 0.75);
    if (!t) { i.seq = 0; return; }
    const x = t.x, y = t.y, dx = x - p.x, dy = y - p.y, d = Math.hypot(dx, dy) || 1, a = Math.atan2(dy, dx);
    if (i.p.vuln) vulnerable(t, i.p.vuln, 2);
    // 從背後刺入：受力方向朝玩家
    hurtEnemy(w, t, i.s.dmg * (isBig(t) ? i.p.big : 1), i, i.s.kb, -dx / d, -dy / d, F_PIERCE_SHIELD);
    strikeCircle(w, x, y, i.s.radius, i.s.dmg * i.p.splash, i, 0, F_NOFLASH);
    emit(w, 'burst', x, y, i.s.radius, i.evolved ? 1 : 0, a, 0, 'shadow');
    if (!i.p.cross) return;
    const L = i.p.crossLen * w.player.stats.areaMult;
    for (let k = 0; k < 2; k++) {
      const b = a + Math.PI / 4 + (k * Math.PI) / 2, c = Math.cos(b), s = Math.sin(b);
      strikeLine(w, x - (c * L) / 2, y - (s * L) / 2, b, L, 9, i.s.dmg * i.p.cross, i, 0, undefined, F_PIERCE_SHIELD | F_NOFLASH);
      emit(w, 'line', x - (c * L) / 2, y - (s * L) / 2, L, b, 9, 0, 'shadow');
    }
  },
};
const splinter_star: WeaponBehavior = {
  fire(w, i) {
    const p = w.player, t = nearestEnemy(w, p.x, p.y, i.s.range);
    if (!t) return false;
    const a0 = Math.atan2(t.y - p.y, t.x - p.x);
    for (let k = 0; k < i.s.count; k++) {
      const a = a0 + (k - (i.s.count - 1) / 2) * 0.35, q = spawnProjectile(w, 'splinter_star', Motion.Homing, p.x, p.y, Math.cos(a) * i.s.speed, Math.sin(a) * i.s.speed, i);
      if (q) { q.a = i.p.turn; q.life = i.s.dur; q.b = i.p.gen; q.flags = F_PROJ | F_WALLSTOP; }
    }
    shot(w, i);
    return true;
  },
};
const siege_turret: WeaponBehavior = {
  fire(w, i) {
    const p = w.player, a0 = w.rng.angle(), cap = i.s.count + i.p.extra;
    // 同時存在上限：攻速與持續時間再高也不會疊出整排弩塔
    let live = 0;
    for (let k = w.zones.live.length - 1; k >= 0; k--) { const z = w.zones.live[k]; if (z.alive && z.kind === 'turret' && z.src === i && ++live > cap - i.s.count) z.alive = false; }
    for (let k = 0; k < i.s.count; k++) {
      const a = a0 + (k / i.s.count) * TAU, z = spawnZone(w, 'turret', p.x + Math.cos(a) * i.p.offset, p.y + Math.sin(a) * i.p.offset, 18, i.s.dur, i.s.dmg, i);
      if (z) { z.a = a; z.tickT = 0.25 + k * 0.07; }
    }
    shot(w, i);
  },
};
/** 弩塔射擊（由 zoneSystem 於每次 tick 呼叫） */
export function turretShoot(w: World, z: Zone): void {
  const i = z.src, t = nearestEnemy(w, z.x, z.y, i.s.range);
  if (!t) { z.tickT = 0.12; return; }
  z.a = Math.atan2(t.y - z.y, t.x - z.x); z.b = z.age;
  for (let k = 0; k < i.p.shots; k++) {
    const a = z.a + (k - (i.p.shots - 1) / 2) * i.p.fan, q = spawnProjectile(w, 'turret_bolt', Motion.Linear, z.x + Math.cos(a) * 16, z.y - 10 + Math.sin(a) * 16, Math.cos(a) * i.s.speed, Math.sin(a) * i.s.speed, i);
    if (q) { q.life = Math.min(1.2, i.s.range / i.s.speed * 1.2); q.flags = F_PROJ | F_WALLSTOP; }
  }
}
const martyr_sigil: WeaponBehavior = {
  fire(w, i) { i.seq = i.s.count; i.n = 0; },
  update(w, i, dt) {
    if (i.seq <= 0 || (i.n -= dt) > 0) return;
    const k = i.s.count - i.seq--; i.n = i.p.gap;
    const p = w.player, mul = 1 + i.p.low * Math.max(0, 1 - p.hp / p.stats.maxHp), r = i.s.radius * (1 + i.p.step * k);
    strikeCircle(w, p.x, p.y, r, i.s.dmg * mul, i, i.s.kb);
    emit(w, 'burst', p.x, p.y, r, 0, 0, 0, 'martyr'); shot(w, i);
    if (k > 0) return;
    const venge = i.venge; i.venge = false;
    if (!venge || !i.p.waves) return;
    const a0 = w.rng.angle();
    for (let n = 0; n < i.p.waves; n++) {
      const a = a0 + (n / i.p.waves) * TAU, q = spawnProjectile(w, 'blood_wave', Motion.Linear, p.x, p.y, Math.cos(a) * i.p.waveSpeed, Math.sin(a) * i.p.waveSpeed, i);
      if (q) { q.r = i.p.waveR; q.life = i.p.waveLife; q.dmg = i.s.dmg * mul * i.p.waveDmg; q.pierce = 99; q.kb = 40; }
    }
  },
};
const beamBurn = (w: World, e: Enemy, i: WeaponInst): void => { if (i.p.burn) burn(w, e, i.s.dmg * i.p.burn, i.p.burnDur, i); };
const dawn_beam: WeaponBehavior = {
  update(w, i, dt) {
    const p = w.player, step = i.s.speed * dt;
    i.n = (i.n + step) % TAU;
    // 維持唯一一個光束顯示區，位置與數值每 tick 同步
    let z: Zone | null = null;
    for (const q of w.zones.live) if (q.alive && q.src === i && q.kind === 'beam') { if (z) q.alive = false; else z = q; }
    z ??= spawnZone(w, 'beam', p.x, p.y, i.s.range, 1e9, 0, i);
    if (z) { z.evolved = i.evolved; z.x = p.x; z.y = p.y; z.r = z.r0 = z.r1 = i.s.range; z.a = i.n; z.b = i.s.count; z.c = i.s.radius; }
    if ((i.cdT -= dt) > 0) return;
    i.cdT += i.s.tick;
    // 以這段時間掃過的扇形判定，轉再快也不會漏掉敵人
    const sweep = i.s.speed * i.s.tick;
    for (let k = 0; k < i.s.count; k++) strikeArc(w, p.x, p.y, i.s.range, i.n - sweep / 2 + (k / i.s.count) * TAU, sweep + i.s.radius / i.s.range, i.s.dmg, i, i.s.kb, beamBurn);
  },
};
const abyss_vortex: WeaponBehavior = {
  fire(w, i) {
    const p = w.player;
    if (!nearestEnemy(w, p.x, p.y, i.s.range)) return false;
    for (let k = 0; k < i.s.count; k++) if (densestSpot(w, p.x, p.y, i.s.range, i.s.radius, 5)) {
      const z = spawnZone(w, 'vortex', spot.x, spot.y, i.s.radius, i.s.dur, i.s.dmg, i);
      if (z) z.r1 = z.r0 * (i.p.grow ?? 1);
    }
    shot(w, i);
    return true;
  },
};
/** 漩渦每次 tick：傷害並往中心拖曳（首領只受傷不被拖） */
export function vortexTick(w: World, z: Zone): void {
  const i = z.src, buf = pushBuf(w), n = w.grid.query(z.x, z.y, z.r, buf);
  for (let k = 0; k < n; k++) {
    const e = w.enemies.items[buf[k]];
    if (!e.alive) continue;
    const dx = z.x - e.x, dy = z.y - e.y, d = Math.hypot(dx, dy) || 1;
    if (e.role !== 'boss') { const f = Math.min(d * 7, (i.p.pull * 2.2 * (1 - e.kbResist * 0.8)) / Math.sqrt(e.mass)); e.kbx += (dx / d) * f; e.kby += (dy / d) * f; }
    hurtEnemy(w, e, z.dmg, i, 0, 0, 0, F_NOFLASH);
  }
  popBuf(w);
  if (i.p.eat) clearShots(w, z.x, z.y, z.r, false);
}
export function vortexEnd(w: World, z: Zone): void {
  emit(w, 'burst', z.x, z.y, z.r, 0, 0, 0, 'vortex');
  strikeCircle(w, z.x, z.y, z.r, z.dmg * z.src.p.implode, z.src, 90);
}
export const ARCANE = { shadow_fang, splinter_star, siege_turret, martyr_sigil, dawn_beam, abyss_vortex };
