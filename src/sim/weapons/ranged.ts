/** 投射型：飛刀、戰斧、騎槍、重弩、飛輪、渡鴉、飛鐮、聖釘、盾波。 */
import type { WeaponInst } from '../contracts';
import { Motion } from '../contracts';
import { PLAYER } from '../../config/balance';
import { F_CLEARSHOT, F_PIERCE_SHIELD, F_PROJ } from '../combat';
import { TAU } from '../math';
import { LANCE_FLAGS } from '../projectileSystem';
import { spawnProjectile } from '../spawn';
import { nearestEnemy, randomEnemy } from '../targeting';
import { emit, type World } from '../world';
import { aimAngle, lineAim, type WeaponBehavior } from './types';

const shot = (w: World, i: WeaponInst): void => emit(w, 'shot', w.player.x, w.player.y, 0, 0, 0, 0, i.id);

const throwing_dagger: WeaponBehavior = {
  fire(w, i) { if (!nearestEnemy(w, w.player.x, w.player.y, i.s.range)) return false; i.seq = i.s.count; i.n = 0; return true; },
  update(w, i, dt) {
    if (i.seq <= 0) return;
    i.n -= dt;
    while (i.n <= 0 && i.seq > 0) {
      i.seq--; i.n += i.p.burstGap;
      const p = w.player, t = i.seq % 3 === 2 ? randomEnemy(w, p.x, p.y, i.s.range * 0.7) : nearestEnemy(w, p.x, p.y, i.s.range);
      if (!t) { i.seq = 0; return; }
      const a = Math.atan2(t.y - p.y, t.x - p.x) + w.rng.range(-0.05, 0.05);
      const q = spawnProjectile(w, i.evolved ? 'hunter_bolt' : 'throwing_dagger', i.evolved ? Motion.Homing : Motion.Linear, p.x, p.y, Math.cos(a) * i.s.speed, Math.sin(a) * i.s.speed, i);
      if (q) { q.life = i.s.dur; q.a = i.p.turn ?? 0; q.flags = F_PROJ; }
      shot(w, i);
    }
  },
};
const war_axe: WeaponBehavior = {
  fire(w, i) {
    const p = w.player;
    if (i.evolved) {
      for (let k = 0; k < i.s.count; k++) {
        const q = spawnProjectile(w, 'bone_hammer', Motion.Boomerang, p.x, p.y, 1, 0, i);
        if (q) { q.ang = (k / i.s.count) * TAU + i.t; q.angV = 2.6; q.a = i.p.outR * Math.sqrt(i.s.radius / 30); q.life = i.s.dur * 1.25; q.flags = F_PROJ | F_PIERCE_SHIELD; }
      }
    } else {
      const t = nearestEnemy(w, p.x, p.y, 500), dir = t ? Math.sign(t.x - p.x) || 1 : p.fx >= 0 ? 1 : -1;
      for (let k = 0; k < i.s.count; k++) {
        // 依目標位置反推拋物線初速，輪流瞄準最近與隨機敵人
        const e = k === 0 ? t : randomEnemy(w, p.x, p.y, 460), T = 0.75, g = i.p.gravity;
        const vx = e ? (e.x - p.x) / T : dir * (60 + 75 * (k % 4)), vy = e ? (e.y - p.y) / T - (g * T) / 2 : -i.s.speed;
        const q = spawnProjectile(w, 'war_axe', Motion.Arc, p.x, p.y, vx, vy, i);
        if (q) { q.a = g; q.life = i.s.dur; }
      }
    }
    shot(w, i);
  },
};
const cavalry_lance: WeaponBehavior = {
  fire(w, i) {
    const p = w.player, a0 = lineAim(w, i.s.speed * i.s.dur, i.s.radius);
    // 衝刺：移動中傷害依移速提高
    const rush = 1 + (p.moving ? i.p.rush * (p.stats.moveSpeed / PLAYER.speed) : 0);
    for (let d = 0; d < (i.p.both ? 2 : 1); d++) {
      const a = a0 + d * Math.PI, c = Math.cos(a), s = Math.sin(a);
      for (let k = 0; k < i.s.count; k++) {
        const o = (k - (i.s.count - 1) / 2) * i.p.gap, back = Math.abs(o) * 0.5;
        const q = spawnProjectile(w, 'cavalry_lance', Motion.Linear, p.x - s * o - c * back, p.y + c * o - s * back, c * i.s.speed, s * i.s.speed, i);
        if (q) { q.life = i.s.dur; q.dmg *= rush; q.flags = i.evolved ? F_PROJ | F_PIERCE_SHIELD : LANCE_FLAGS; }
      }
    }
    shot(w, i);
  },
};
const ballista_bolt: WeaponBehavior = {
  fire(w, i) {
    const p = w.player;
    if (!w.input.aim && !nearestEnemy(w, p.x, p.y, i.s.range)) return false;
    // 支數多時收窄間距，總張角不超過 fanMax，單一目標才不會越多支越打不到
    const a0 = lineAim(w, i.s.range, i.s.radius), gap = Math.min(i.p.fanGap, i.p.fanMax / Math.max(1, i.s.count - 1));
    for (let k = 0; k < i.s.count; k++) {
      const a = a0 + (k - (i.s.count - 1) / 2) * gap;
      const q = spawnProjectile(w, 'ballista_bolt', Motion.Linear, p.x, p.y, Math.cos(a) * i.s.speed, Math.sin(a) * i.s.speed, i);
      if (q) { q.life = i.s.dur; q.flags = LANCE_FLAGS; }
    }
    shot(w, i);
    return true;
  },
};
const ricochet_chakram: WeaponBehavior = {
  fire(w, i) {
    const p = w.player;
    for (let k = 0; k < i.s.count; k++) {
      const t = randomEnemy(w, p.x, p.y, 420), a = t ? Math.atan2(t.y - p.y, t.x - p.x) : w.rng.angle();
      const q = spawnProjectile(w, 'ricochet_chakram', Motion.Bounce, p.x, p.y, Math.cos(a) * i.s.speed, Math.sin(a) * i.s.speed, i);
      if (q) { q.life = i.s.dur; q.pierce = 1e9; q.rehit = i.s.tick; q.rehitT = i.s.tick; }
    }
    shot(w, i);
  },
};
const raven_swarm: WeaponBehavior = {
  fire(w, i) {
    const p = w.player, t = nearestEnemy(w, p.x, p.y, 600);
    const a = (t ? Math.atan2(t.y - p.y, t.x - p.x) : w.rng.angle()) + w.rng.range(-0.3, 0.3), c = Math.cos(a), s = Math.sin(a);
    const L = Math.hypot(w.view.hw, w.view.hh) * 0.95, back = i.p.back ? 2 : 1;
    for (let k = 0; k < i.s.count; k++) {
      const o = (k - (i.s.count - 1) / 2) * 44, d = L + (k % 3) * 30;
      const q = spawnProjectile(w, 'raven_swarm', Motion.Sine, p.x - c * d - s * o, p.y - s * d + c * o, i.s.speed, 0, i);
      if (q) { q.ang = a; q.a = i.p.amp; q.b = i.p.freq; q.targetIdx = k; q.life = ((2 * L) / i.s.speed) * back; q.c = i.p.back ? 1 : 0; q.vx = i.s.speed; }
    }
    shot(w, i);
  },
};
const twin_scythes: WeaponBehavior = {
  fire(w, i) {
    const sets = i.p.counter ? 2 : 1, a0 = w.rng.angle();
    // 同時存在上限兩輪：避免攻速過高時整圈鐮刃無限重疊
    let live = 0;
    for (const q of w.projectiles.live) if (q.alive && q.src === i && q.motion === Motion.Spiral) live++;
    if (live > i.s.count * sets) return false;
    for (let s = 0; s < sets; s++) for (let k = 0; k < i.s.count; k++) {
      const q = spawnProjectile(w, 'twin_scythes', Motion.Spiral, w.player.x, w.player.y, 0, 0, i);
      if (q) { q.ang = a0 + (k / i.s.count) * TAU; q.angV = i.s.speed * (s ? -1 : 1); q.a = i.s.range * (s ? 0.7 : 1); q.life = i.s.dur; q.pierce = 1e9; q.rehit = i.s.tick; q.rehitT = i.s.tick; q.flags = 0; }
    }
    shot(w, i);
    return true;
  },
};
const holy_nails: WeaponBehavior = {
  fire(w, i) {
    const p = w.player, inner = i.p.alternate && i.t > 0 && (i.n = 1 - i.n) === 1, a0 = w.rng.angle(), R = i.s.range;
    // 收網中心放在最近敵人與玩家之間，不再只絞殺貼身的敵人
    const near = inner ? null : nearestEnemy(w, p.x, p.y, R), cx = near ? p.x + (near.x - p.x) * 0.6 : p.x, cy = near ? p.y + (near.y - p.y) * 0.6 : p.y;
    for (let k = 0; k < i.s.count; k++) {
      const a = a0 + (k / i.s.count) * TAU, c = Math.cos(a), s = Math.sin(a), dir = inner ? 1 : -1, r = inner ? 12 : R;
      const q = spawnProjectile(w, 'holy_nails', Motion.Linear, cx + c * r, cy + s * r, c * dir * i.s.speed, s * dir * i.s.speed, i);
      if (q) q.life = Math.max(0.2, (R * 0.96) / i.s.speed);
    }
    shot(w, i);
  },
};
const bastion_wave: WeaponBehavior = {
  fire(w, i) {
    const p = w.player, a0 = aimAngle(w, false);
    for (let k = 0; k < i.s.count; k++) {
      const a = a0 + (k === 0 ? 0 : k % 2 ? Math.PI : (Math.PI / 2) * (k > 2 ? -1 : 1)), c = Math.cos(a), s = Math.sin(a);
      const q = spawnProjectile(w, 'bastion_wave', Motion.Wall, p.x + c * 20, p.y + s * 20, c * i.s.speed, s * i.s.speed, i);
      if (q) { q.life = i.s.dur; q.pierce = 1e9; q.ang = a; q.flags = F_PIERCE_SHIELD | F_CLEARSHOT; }
    }
    shot(w, i);
  },
};
export const RANGED = { throwing_dagger, war_axe, cavalry_lance, ballista_bolt, ricochet_chakram, raven_swarm, twin_scythes, holy_nails, bastion_wave };
