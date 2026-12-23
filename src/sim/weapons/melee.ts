/** 近戰與環身型：長劍、長鞭、處刑斧、聖盾、流星錘、戰鼓。 */
import type { Enemy, WeaponInst } from '../contracts';
import { Motion } from '../contracts';
import { F_CLEARSHOT, F_NOFLASH, bleed, heal, hurtEnemy, slow, strikeArc, strikeCircle, strikeLine } from '../combat';
import { TAU } from '../math';
import { spawnProjectile, spawnZone } from '../spawn';
import { emit, type World } from '../world';
import { aimAngle, type WeaponBehavior } from './types';

/** 連擊佇列：i.seq 剩餘段數、i.n 下一段倒數 */
function runBurst(i: WeaponInst, dt: number): boolean { if (i.seq <= 0) return false; i.n -= dt; return i.n <= 0; }

const bleedHit = (w: World, e: Enemy, i: WeaponInst): void => {
  if (i.p.detonate && e.bleedT > 0 && e.bleedN >= 3) {
    const d = e.bleedDps * e.bleedN * 2.2;
    e.bleedT = 0; e.bleedN = 0;
    emit(w, 'burst', e.x, e.y, 18, 0, 0, 0, 'blood');
    heal(w, 0.4, true);
    if (hurtEnemy(w, e, d, i, 0, 0, 0, 0)) return;
  }
  bleed(w, e, i.s.dmg * i.p.bleed, i.s.dur, i);
};
const drumHit = (w: World, e: Enemy, i: WeaponInst): void => slow(e, i.p.slow, 0.7);

const knight_sword: WeaponBehavior = {
  fire(w, i) { i.seq = i.s.count; i.n = 0; i.t = aimAngle(w, true, i.s.radius * 2.2); },
  update(w, i, dt) {
    if (!runBurst(i, dt)) return;
    const k = i.s.count - i.seq; i.seq--; i.n = i.p.swingGap;
    const p = w.player, a = i.t + (k % 2 ? Math.PI : 0), both = i.evolved;
    for (let s = 0; s < (both ? 2 : 1); s++) {
      const b = a + s * Math.PI;
      strikeArc(w, p.x, p.y, i.s.radius, b, i.p.arc, i.s.dmg, i, i.s.kb);
      emit(w, 'arc', p.x, p.y, i.s.radius, b, i.p.arc, k % 2, both ? 'sword2' : 'sword');
      {
        const q = spawnProjectile(w, both ? 'blood_wave' : 'spirit_wave', Motion.Linear, p.x, p.y, Math.cos(b) * i.p.waveSpeed, Math.sin(b) * i.p.waveSpeed, i);
        if (q) { q.r = i.p.waveR * (i.s.radius / 140); q.life = i.p.waveLife; q.dmg = i.s.dmg * i.p.waveDmg; q.pierce = 99; q.kb = 60; }
      }
    }
  },
};
const blood_whip: WeaponBehavior = {
  fire(w, i) { i.seq = i.s.count + (i.evolved ? 0 : 1); i.n = 0; },
  update(w, i, dt) {
    if (!runBurst(i, dt)) return;
    const p = w.player, k = i.seq--; i.n = i.p.gap;
    const face = p.fx >= 0 ? 0 : Math.PI, n = i.evolved ? 4 : 1;
    for (let s = 0; s < n; s++) {
      const a = i.evolved ? (s * Math.PI) / 2 + (k % 2 ? Math.PI / 4 : 0) : face + (k % 2 ? Math.PI : 0);
      strikeLine(w, p.x, p.y, a, i.s.range, i.s.radius, i.s.dmg, i, i.s.kb, bleedHit);
      emit(w, 'line', p.x, p.y, i.s.range, a, i.s.radius, k % 2, i.evolved ? 'whip2' : 'whip');
    }
  },
};
const executioner_axe: WeaponBehavior = {
  fire(w, i) {
    const z = spawnZone(w, 'windup', w.player.x, w.player.y, i.s.radius, 1, i.s.dmg, i);
    if (z) { z.delay = z.b = i.p.windup; }
  },
};
const holy_shield: WeaponBehavior = {
  fire(w, i) { if (!i.p.permanent) ringOf(w, i, i.s.dur); },
  update(w, i) {
    if (!i.p.permanent) return;
    // 常駐：數值變動（i.n 存簽章）時重建劍陣
    const sig = i.s.count * 1000 + Math.round(i.s.range) + i.level * 1e5;
    if (i.n !== sig || i.t > 30) { i.n = sig; i.t = 0; ringOf(w, i, 1e9); }
  },
};
function ringOf(w: World, i: WeaponInst, life: number): void {
  for (const p of w.projectiles.live) if (p.src === i && p.motion === Motion.Orbit) p.alive = false;
  for (let k = 0; k < i.s.count; k++) {
    const q = spawnProjectile(w, i.evolved ? 'holy_sword' : 'holy_shield', Motion.Orbit, w.player.x, w.player.y, 0, 0, i);
    if (!q) return;
    q.ang = (k / i.s.count) * TAU; q.angV = i.s.speed * (i.evolved ? 1.1 : 1); q.a = i.s.range; q.life = life; q.pierce = 1e9; q.rehit = i.s.tick; q.rehitT = i.s.tick; q.flags = F_CLEARSHOT;
  }
}
const flail_chain: WeaponBehavior = {
  update(w, i) {
    const sig = i.s.count * 1000 + i.level * 1e5 + Math.round(i.s.range) + Math.round(i.s.speed * 10);
    if (i.seq === sig) return;
    i.seq = sig; i.n = -9;
    for (const p of w.projectiles.live) if (p.src === i) p.alive = false;
    for (let k = 0; k < i.s.count; k++) {
      const q = spawnProjectile(w, 'flail_chain', Motion.Flail, w.player.x, w.player.y, 0, 0, i);
      if (!q) return;
      const ccw = i.p.counter && k % 2 ? -1 : 1;
      q.ang = (k / i.s.count) * TAU; q.angV = i.s.speed * ccw; q.a = i.s.range; q.tx = q.ty = 1; q.b = i.p.swing; q.c = k * 1.3;
      q.life = 1e9; q.pierce = 1e9; q.rehit = i.s.tick; q.rehitT = i.s.tick; q.flags = 0;
    }
  },
};
const war_drum_aura: WeaponBehavior = {
  update(w, i, dt) {
    i.n -= dt;
    const p = w.player;
    if (i.n <= 0) { i.n += i.s.tick; strikeCircle(w, p.x, p.y, i.s.radius, i.s.dmg, i, i.s.kb, F_NOFLASH, drumHit); emit(w, 'ring', p.x, p.y, i.s.radius, 0, 0, 0, 'drum'); }
    if (!i.p.pulseCd) return;
    i.cdT = 1;
    i.seq += dt * 1000;
    if (i.seq >= i.p.pulseCd * 1000) {
      i.seq = 0;
      const z = spawnZone(w, 'ring', p.x, p.y, 1, 9, i.s.dmg * i.p.pulseDmg, i);
      if (z) { z.r1 = i.s.radius * i.p.pulseR; z.a = 420; z.kb = i.p.pulseKb; z.c = 1; }
    }
  },
};
export const MELEE = { knight_sword, blood_whip, executioner_axe, holy_shield, flail_chain, war_drum_aura };
