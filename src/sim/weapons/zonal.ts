/** 區域與拋射型：火油罐、雷霆、冰陣、地雷、巨礫、香爐、酸液、戰旗、沙鐘、鐘槌、尖刺、鎖鏈。 */
import type { Enemy, WeaponInst } from '../contracts';
import { Motion } from '../contracts';
import { hurtEnemy, isBig, stun } from '../combat';
import { TAU } from '../math';
import { spawnProjectile, spawnZone } from '../spawn';
import { densestSpot, nearestEnemy, randomEnemy, spot, valuableEnemy } from '../targeting';
import { emit, type World } from '../world';
import { totalDamage } from '../zoneSystem';
import { aimAngle, type WeaponBehavior } from './types';

function lob(w: World, i: WeaponInst, vis: string, x: number, y: number, t: number, h: number): void {
  const p = w.player, q = spawnProjectile(w, vis, Motion.Lob, p.x, p.y, 0, 0, i);
  if (q) { q.tx = x; q.ty = y; q.life = t; q.a = h; q.ang = Math.atan2(y - p.y, x - p.x); }
}
const shot = (w: World, i: WeaponInst): void => emit(w, 'shot', w.player.x, w.player.y, 0, 0, 0, 0, i.id);

const fire_pot: WeaponBehavior = {
  fire(w, i) {
    const p = w.player;
    for (let k = 0; k < i.s.count; k++) {
      let x: number, y: number;
      if (densestSpot(w, p.x, p.y, i.s.range, i.s.radius, 3)) { x = spot.x + w.rng.range(-18, 18) * k; y = spot.y + w.rng.range(-18, 18) * k; }
      else { const a = w.rng.angle(); x = p.x + Math.cos(a) * 150; y = p.y + Math.sin(a) * 150; }
      lob(w, i, 'fire_pot', x, y, Math.max(0.3, Math.hypot(x - p.x, y - p.y) / i.s.speed), 60);
    }
    shot(w, i);
  },
};
const judgment_thunder: WeaponBehavior = {
  fire(w, i) {
    const p = w.player;
    if (!valuableEnemy(w, p.x, p.y, i.s.range, 0)) return false;
    for (let k = 0; k < i.s.count; k++) {
      const t = valuableEnemy(w, p.x, p.y, i.s.range, k === 0 ? 0.1 : 0.85);
      if (!t) break;
      const z = spawnZone(w, 'thunder', t.x + t.vx * 0.3, t.y + t.vy * 0.3, i.s.radius, 1, i.s.dmg, i);
      if (z) z.delay = z.b = i.p.delay + k * 0.07;
    }
    return true;
  },
};
const frost_rune: WeaponBehavior = {
  fire(w, i) {
    const p = w.player;
    if (!nearestEnemy(w, p.x, p.y, i.s.range)) return false;
    for (let k = 0; k < i.s.count; k++) {
      if (!densestSpot(w, p.x, p.y, i.s.range, i.s.radius, 3)) break;
      const z = spawnZone(w, 'frost', spot.x, spot.y, i.s.radius, 1, i.s.dmg, i);
      if (z) z.delay = z.b = i.p.delay + k * 0.08;
    }
    return true;
  },
};
const powder_mine: WeaponBehavior = {
  fire(w, i) {
    const p = w.player;
    for (let k = 0; k < i.s.count; k++) {
      // 埋在敵人往玩家走的路線上；周圍沒有敵人時才埋腳下
      const t = k === 0 ? nearestEnemy(w, p.x, p.y, 520) : randomEnemy(w, p.x, p.y, 420);
      let x = p.x, y = p.y;
      if (t) { const dx = t.x - p.x, dy = t.y - p.y, d = Math.hypot(dx, dy) || 1, r = Math.min(i.s.range, Math.max(30, d - t.r - 30)); x += (dx / d) * r; y += (dy / d) * r; }
      spawnZone(w, 'mine', x + w.rng.range(-14, 14), y + w.rng.range(-14, 14), i.s.radius, i.s.dur, i.s.dmg, i);
    }
  },
};
const trebuchet_rock: WeaponBehavior = {
  fire(w, i) {
    const p = w.player;
    if (!nearestEnemy(w, p.x, p.y, i.s.range)) return false;
    for (let k = 0; k < i.s.count; k++) if (densestSpot(w, p.x, p.y, i.s.range, i.s.radius * 2, 4)) lob(w, i, 'trebuchet_rock', spot.x, spot.y, i.p.flight + k * 0.12, 190);
    shot(w, i);
    return true;
  },
};
const plague_censer: WeaponBehavior = {
  fire(w, i) {
    const p = w.player;
    for (let k = 0; k < i.s.count; k++) {
      const t = k === 0 ? null : randomEnemy(w, p.x, p.y, i.s.range);
      const z = spawnZone(w, 'poison', t ? t.x : p.x, t ? t.y : p.y, i.s.radius, i.s.dur, i.s.dmg, i);
      if (z) z.r1 = z.r0 * i.p.grow;
    }
    emit(w, 'shot', p.x, p.y, 0, 0, 0, 0, i.id);
  },
};
const acid_mortar: WeaponBehavior = {
  fire(w, i) {
    const p = w.player, four = !!i.p.four, base = four ? (i.seq++ * Math.PI) / 4 : aimAngle(w, true), dirs = four ? 4 : 1;
    for (let d = 0; d < dirs; d++) {
      const n = four ? Math.ceil(i.s.count / 2) : i.s.count;
      for (let k = 0; k < n; k++) {
        const a = base + (d * Math.PI) / 2 + (n > 1 ? (k / (n - 1) - 0.5) * i.p.fan * (four ? 0.6 : 1) : 0), r = i.s.range * (0.75 + 0.35 * (k % 2));
        lob(w, i, 'acid_mortar', p.x + Math.cos(a) * r, p.y + Math.sin(a) * r, r / i.s.speed, 46);
      }
    }
    shot(w, i);
  },
};
/** 不屈王旗的成長倍率：超出 Lv.5 的每一級都擴大範圍與加成（漸近上限） */
export function bannerGrowth(i: WeaponInst): { r: number; buff: number } {
  const over = Math.max(0, i.level - 5);
  return { r: 1 + Math.min(i.p.growRMax ?? 0, over * (i.p.growR ?? 0)), buff: 1 + Math.min(i.p.growBuffMax ?? 0, over * (i.p.growBuff ?? 0)) };
}
const cursed_banner: WeaponBehavior = {
  update(w, i) {
    if (!i.p.follow) return;
    // 進化後：維持唯一一面跟隨玩家的常駐王旗
    let z = null;
    for (const q of w.zones.live) if (q.alive && q.src === i && q.kind === 'banner') { if (z || !q.b) q.alive = false; else z = q; }
    z ??= spawnZone(w, 'banner', w.player.x, w.player.y, i.s.radius, 1e9, i.s.dmg, i);
    if (!z) return;
    z.b = 1; z.x = w.player.x; z.y = w.player.y; z.r = z.r0 = z.r1 = i.s.radius * bannerGrowth(i).r; z.dmg = i.s.dmg; z.life = 1e9;
  },
  fire(w, i) {
    if (i.p.follow) return;
    const p = w.player;
    for (let k = 0; k < i.s.count; k++) {
      const a = w.rng.angle(), r = k === 0 && !i.evolved ? 0 : 130;
      spawnZone(w, 'banner', p.x + Math.cos(a) * r, p.y + Math.sin(a) * r, i.s.radius, i.s.dur, i.s.dmg, i);
    }
    shot(w, i);
  },
};
const chrono_hourglass: WeaponBehavior = {
  update(_w, i, dt) { if (i.n > 0) i.n -= dt; },
  fire(w, i) {
    const p = w.player;
    // 同時只存在一組；結束後還要重新充能，攻速再高也無法無縫銜接
    if (i.n > 0) return false;
    for (const q of w.zones.live) if (q.alive && q.kind === 'chrono' && q.src === i) return false;
    for (let k = 0; k < i.s.count; k++) {
      const ok = densestSpot(w, p.x, p.y, i.s.range, i.s.radius, 4);
      const z = spawnZone(w, 'chrono', ok ? spot.x : p.x, ok ? spot.y : p.y, i.s.radius, Math.min(i.p.durMax, i.s.dur), i.s.dmg, i);
      if (z) z.a = totalDamage(w, i);
    }
    shot(w, i);
    return true;
  },
};
const resonance_bell: WeaponBehavior = {
  fire(w, i) { i.seq = i.s.count; i.n = 0; },
  update(w, i, dt) {
    if (i.seq <= 0 || (i.n -= dt) > 0) return;
    const k = i.s.count - i.seq--; i.n = i.p.gap;
    const p = w.player, ramp = 1 + (i.p.ramp ?? 0) * Math.min(3, k), z = spawnZone(w, 'ring', p.x, p.y, 1, 9, i.s.dmg * ramp, i);
    if (z) { z.r1 = i.s.radius * Math.min(1.6, 1 + (i.p.ramp ?? 0) * 0.4 * k); z.a = i.s.speed; z.kb = i.s.kb; z.b = 1; }
    shot(w, i);
  },
};
const bone_spikes: WeaponBehavior = {
  fire(w, i) {
    const p = w.player;
    if (!nearestEnemy(w, p.x, p.y, 380)) return false;
    const n = i.p.eight ? 8 : i.s.count, a0 = aimAngle(w, true);
    for (let k = 0; k < n; k++) {
      const a = i.p.eight ? a0 + (k / 8) * TAU : a0 + (k === 0 ? 0 : (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.5);
      const q = spawnProjectile(w, 'bone_spikes', Motion.SpikeLine, p.x, p.y, 0, 0, i);
      if (q) { q.ang = a; q.life = 5; if (i.p.eight) q.dmg *= 1 + 0.15 * Math.max(0, i.s.count - 3); }
    }
    shot(w, i);
    return true;
  },
};
const chainSeen = new Int32Array(32);
const silver_chain: WeaponBehavior = {
  fire(w, i) {
    const p = w.player;
    let cur = valuableEnemy(w, p.x, p.y, i.s.range, 0.3);
    if (!cur) return false;
    let x = p.x, y = p.y, n = 0, dmg = i.s.dmg;
    const z = i.evolved ? spawnZone(w, 'net', p.x, p.y, 150, i.p.netDur, i.s.dmg * i.p.netDmg, i) : null;
    while (cur && n < i.s.count) {
      const e: Enemy = cur;
      chainSeen[n++] = e.uid;
      emit(w, 'chain', x, y, e.x, e.y, 0, 0, i.evolved ? 'chain2' : 'chain');
      if (z && z.nodeN < 16) { z.nodes[z.nodeN * 2] = e.x; z.nodes[z.nodeN * 2 + 1] = e.y; z.nodeN++; }
      const dx = e.x - x, dy = e.y - y, d = Math.hypot(dx, dy) || 1;
      x = e.x; y = e.y;
      stun(e, i.s.dur);
      hurtEnemy(w, e, dmg, i, 0, dx / d, dy / d, 0);
      dmg *= 0.95;
      if (n > 1 && chainSeen[n - 2] === e.uid) dmg *= 0.85;
      cur = null;
      for (let t = 0; t < 5 && !cur; t++) {
        const c = randomEnemy(w, x, y, i.s.radius);
        if (!c) break;
        let used = false;
        for (let k = 0; k < n; k++) if (chainSeen[k] === c.uid) used = true;
        if (!used) cur = c;
      }
      // 附近只剩大型目標時，鎖鏈回跳同一目標
      if (!cur && isBig(e) && e.alive) cur = e;
    }
    if (z) {
      let cx = 0, cy = 0;
      for (let k = 0; k < z.nodeN; k++) { cx += z.nodes[k * 2]; cy += z.nodes[k * 2 + 1]; }
      z.x = cx / z.nodeN; z.y = cy / z.nodeN; z.tick = i.p.netTick; z.tickT = i.p.netTick;
    }
    shot(w, i);
    return true;
  },
};
export const ZONAL = { fire_pot, judgment_thunder, frost_rune, powder_mine, trebuchet_rock, plague_censer, acid_mortar, cursed_banner, chrono_hourglass, resonance_bell, bone_spikes, silver_chain };
