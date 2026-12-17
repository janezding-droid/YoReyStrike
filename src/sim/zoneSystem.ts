/** 我方地面區域：火海、毒霧、冰陣、地雷、戰旗、時空泡、擴張聲波等。 */
import { HITSTOP, PLAYER } from '../config/balance';
import type { Enemy, WeaponInst, Zone } from './contracts';
import {
  F_CRATE, F_NOCRIT, F_NOFLASH, burn, clearShots, hitCrates, hurtEnemy, poison, requestHitStop, shred, slow, strikeCircle, strikeLine, stun, vulnerable,
} from './combat';
import { TAU } from './math';
import { spawnZone } from './spawn';
import { emit, popBuf, pushBuf, type World } from './world';

// 命中附帶效果（模組級函式，避免熱迴圈建立 closure）
const hitFire = (w: World, e: Enemy, i: WeaponInst): void => { burn(w, e, i.s.dmg * i.p.burn, i.p.burnDur, i); if (i.p.vuln) vulnerable(e, i.p.vuln, 1); };
const hitPoison = (w: World, e: Enemy, i: WeaponInst): void => poison(w, e, i.s.dmg * i.p.stack, i.p.stackMax, i.p.stackDur, i);
const hitFrost = (w: World, e: Enemy, i: WeaponInst): void => { stun(e, i.s.dur, true); slow(e, i.p.slow, i.s.dur + 1.2); };
const hitAcid = (w: World, e: Enemy, i: WeaponInst): void => { shred(w, e, i.p.shred * (i.evolved ? 0.4 : 1), i.p.shredMax, i.p.shredDur); slow(e, 0.85, 0.5); };
const hitBanner = (w: World, e: Enemy, i: WeaponInst): void => vulnerable(e, i.p.vuln, 0.9);
const hitShock = (w: World, e: Enemy, i: WeaponInst): void => vulnerable(e, i.p.shockVuln, 0.8);
const hitBell = (w: World, e: Enemy, i: WeaponInst): void => { if (i.p.stun) stun(e, i.p.stun); if (i.p.vuln) vulnerable(e, i.p.vuln, 3); };
const hitChrono = (w: World, e: Enemy, i: WeaponInst): void => slow(e, i.p.slow, 0.5);

export function updateZones(w: World, dt: number): void {
  const n = w.zones.live.length, pl = w.player;
  w.buffHaste = 0; w.buffCrit = 0;
  for (let k = 0; k < n; k++) {
    const z = w.zones.live[k];
    if (!z.alive) continue;
    const i = z.src;
    z.age += dt;
    if (z.delay > 0) { z.delay -= dt; if (z.delay > 0) continue; z.age = 0; trigger(w, z); if (!z.alive) continue; }
    if (z.kind === 'ring') { ring(w, z, dt); continue; }
    if (z.kind === 'mine') { mine(w, z, dt); continue; }
    if (z.age >= z.life) { z.alive = false; if (z.kind === 'chrono') chronoBurst(w, z); continue; }
    if (z.r1 !== z.r0) z.r = z.r0 + (z.r1 - z.r0) * Math.min(1, z.age / (z.life * 0.8));
    if (z.kind === 'banner') {
      if ((pl.x - z.x) ** 2 + (pl.y - z.y) ** 2 < (z.r + PLAYER.radius) ** 2) { w.buffHaste = Math.max(w.buffHaste, i.p.haste); w.buffCrit = Math.max(w.buffCrit, i.p.crit); }
      if (i.p.shotSlow) slowShots(w, z, i.p.shotSlow, dt);
    } else if (z.kind === 'chrono') slowShots(w, z, i.p.slow, dt);
    z.tickT -= dt;
    if (z.tickT <= 0) { z.tickT += z.tick; tick(w, z); }
  }
}
function tick(w: World, z: Zone): void {
  const i = z.src;
  switch (z.kind) {
    case 'fire': strikeCircle(w, z.x, z.y, z.r, z.dmg, i, 0, F_NOFLASH, hitFire); break;
    case 'ember': case 'ghostfire': strikeCircle(w, z.x, z.y, z.r, z.dmg, i, 0, F_NOCRIT | F_NOFLASH); break;
    case 'poison': strikeCircle(w, z.x, z.y, z.r, z.dmg, i, 0, F_NOCRIT | F_NOFLASH, hitPoison); break;
    case 'acid': strikeCircle(w, z.x, z.y, z.r, z.dmg, i, 0, F_NOFLASH, hitAcid); break;
    case 'shock': strikeCircle(w, z.x, z.y, z.r, z.dmg, i, 0, F_NOCRIT | F_NOFLASH, hitShock); break;
    case 'banner': strikeCircle(w, z.x, z.y, z.r, z.dmg, i, 0, F_NOFLASH, hitBanner); if (i.p.link) linkBanners(w, z); break;
    case 'chrono': {
      // 泡內敵人於本 tick 期間承受的總傷害（含其他武器）以血量差記錄
      const buf = pushBuf(w), n = w.grid.query(z.x, z.y, z.r, buf);
      for (let k = 0; k < n; k++) { const e = w.enemies.items[buf[k]]; if (e.alive) { hitChrono(w, e, i); hurtEnemy(w, e, z.dmg, i, 0, 0, 0, F_NOFLASH); } }
      popBuf(w);
      break;
    }
    case 'net': net(w, z); break;
  }
}
function slowShots(w: World, z: Zone, mul: number, dt: number): void {
  const buf = pushBuf(w), n = w.shotGrid.query(z.x, z.y, z.r, buf);
  for (let k = 0; k < n; k++) { const s = w.shots.items[buf[k]]; if (s.alive && s.orbitR <= 0) { s.x -= s.vx * dt * (1 - mul); s.y -= s.vy * dt * (1 - mul); } }
  popBuf(w);
}
/** 延遲型區域引爆 */
function trigger(w: World, z: Zone): void {
  const i = z.src;
  if (z.kind === 'thunder') {
    emit(w, 'burst', z.x, z.y, z.r, 0, 0, 0, 'thunder');
    strikeCircle(w, z.x, z.y, z.r, z.dmg, i, i.s.kb);
    if (i.p.shockDur) { const q = spawnZone(w, 'shock', z.x, z.y, z.r * 0.9, i.p.shockDur, z.dmg * i.p.shockDmg, i); if (q) q.tick = 0.5; }
    z.alive = false;
  } else if (z.kind === 'frost') {
    emit(w, 'burst', z.x, z.y, z.r, 0, 0, 0, 'frost');
    strikeCircle(w, z.x, z.y, z.r, z.dmg, i, 0, 0, hitFrost);
    for (let c = 0; z.a < 1 && c < (i.p.chain ?? 0); c++) {
      const a = w.rng.angle(), q = spawnZone(w, 'frost', z.x + Math.cos(a) * z.r * 1.4, z.y + Math.sin(a) * z.r * 1.4, z.r * 0.8, 1, z.dmg * 0.6, i);
      if (q) { q.delay = q.b = 0.3; q.a = z.a + 1; }
    }
    z.alive = false;
  } else if (z.kind === 'windup') {
    // 處刑巨斧：蓄力完成的 360° 重斬
    const pl = w.player, P = i.p, before = i.kills;
    emit(w, 'arc', pl.x, pl.y, z.r, 0, TAU, 0, i.evolved ? 'exec2' : 'exec');
    const buf = pushBuf(w), n = w.grid.query(pl.x, pl.y, z.r, buf);
    let execs = 0;
    for (let k = 0; k < n; k++) {
      const e = w.enemies.items[buf[k]];
      if (!e.alive) continue;
      const dx = e.x - pl.x, dy = e.y - pl.y, d = Math.hypot(dx, dy) || 1, low = e.hp < e.maxHp * P.gate;
      const heavy = e.role !== 'normal' || e.def.ai === 'heavy';
      if (hurtEnemy(w, e, z.dmg * (low ? P.exec : 1), i, i.s.kb, dx / d, dy / d, 0) && low) { execs++; if (heavy) { emit(w, 'execute', e.x, e.y); if (w.executeStopT <= 0) { requestHitStop(w, HITSTOP.execute); w.executeStopT = HITSTOP.executeIcd; } } }
    }
    popBuf(w);
    hitCrates(w, pl.x, pl.y, z.r, z.dmg);
    if (P.refund) i.cdT -= Math.min(P.refundMax, P.refund * (i.evolved ? i.kills - before : execs)) * i.s.cd;
    z.alive = false;
  }
}
/** 擴張聲波／脈衝：波前掃過時各命中一次 */
function ring(w: World, z: Zone, dt: number): void {
  const prev = z.r, i = z.src;
  z.r = Math.min(z.r1, z.r + z.a * dt);
  if (z.c) { z.x = w.player.x; z.y = w.player.y; }
  const buf = pushBuf(w), n = w.grid.query(z.x, z.y, z.r, buf);
  for (let k = 0; k < n; k++) {
    const e = w.enemies.items[buf[k]];
    if (!e.alive) continue;
    const dx = e.x - z.x, dy = e.y - z.y, d = Math.hypot(dx, dy) || 1;
    if (prev > 1 && d - e.r < prev) continue;
    if (z.b) hitBell(w, e, i);
    hurtEnemy(w, e, z.dmg, i, z.kb, dx / d, dy / d, 0);
  }
  popBuf(w);
  if (z.b) clearShots(w, z.x, z.y, z.r);
  if (z.r >= z.r1) z.alive = false;
}
function mine(w: World, z: Zone, dt: number): void {
  const i = z.src;
  if (!z.fired) {
    if (z.age > z.life) { z.fired = true; z.b = 0; }
    else if (z.age > 0.3) {
      const buf = pushBuf(w), n = w.grid.query(z.x, z.y, i.p.trigger, buf);
      popBuf(w);
      if (n > 0) { z.fired = true; z.b = i.p.fuse; }
    }
    return;
  }
  z.b -= dt;
  if (z.b > 0) return;
  z.alive = false;
  emit(w, 'burst', z.x, z.y, z.r, 1, 0, 0, 'fire');
  strikeCircle(w, z.x, z.y, z.r, z.dmg, i, i.s.kb, F_CRATE);
  if (i.p.chain) {
    for (const o of w.zones.live) if (o.alive && o.kind === 'mine' && !o.fired && (o.x - z.x) ** 2 + (o.y - z.y) ** 2 < (z.r * 1.6) ** 2) { o.fired = true; o.b = 0.12; }
    const q = spawnZone(w, 'ember', z.x, z.y, z.r * 0.8, i.p.scorchDur, z.dmg * i.p.scorch, i);
    if (q) q.tick = 0.4;
  }
}
/** 永劫靜滯儀／時裂沙鐘：結束時爆出記錄傷害 */
function chronoBurst(w: World, z: Zone): void {
  const i = z.src, rec = Math.min(z.dmg * i.p.recordCap, Math.max(0, totalDamage(w) - z.a) * i.p.record);
  emit(w, 'burst', z.x, z.y, z.r, 0, 0, 0, 'chrono');
  if (rec > 1) strikeCircle(w, z.x, z.y, z.r, rec, i, 140, F_NOCRIT);
}
export function totalDamage(w: World): number { let s = 0; for (const i of w.weapons) s += i.dmgDone; return s; }
/** 不屈王旗：與其他戰旗連成切割光幕 */
function linkBanners(w: World, z: Zone): void {
  for (const o of w.zones.live) {
    if (!o.alive || o.kind !== 'banner' || o.idx <= z.idx) continue;
    const dx = o.x - z.x, dy = o.y - z.y, d = Math.hypot(dx, dy);
    if (d < 30 || d > 700) continue;
    strikeLine(w, z.x, z.y, Math.atan2(dy, dx), d, 14, z.dmg * z.src.p.linkDmg, z.src, 0, undefined, F_NOCRIT);
    emit(w, 'line', z.x, z.y, d, Math.atan2(dy, dx), 10, 0, 'banner');
  }
}
/** 審判天鎖：節點網持續傷害並向中心微扯 */
function net(w: World, z: Zone): void {
  const i = z.src;
  for (let k = 0; k + 1 < z.nodeN; k++) {
    const x = z.nodes[k * 2], y = z.nodes[k * 2 + 1], x2 = z.nodes[k * 2 + 2], y2 = z.nodes[k * 2 + 3], d = Math.hypot(x2 - x, y2 - y);
    strikeLine(w, x, y, Math.atan2(y2 - y, x2 - x), d, 10, z.dmg, i, 0, undefined, F_NOCRIT);
  }
  const buf = pushBuf(w), n = w.grid.query(z.x, z.y, z.r, buf);
  for (let k = 0; k < n; k++) {
    const e = w.enemies.items[buf[k]];
    if (!e.alive || e.role === 'boss') continue;
    const dx = z.x - e.x, dy = z.y - e.y, d = Math.hypot(dx, dy) || 1, f = (i.p.pull * 2.2) / Math.sqrt(e.mass);
    e.kbx += (dx / d) * f; e.kby += (dy / d) * f;
  }
  popBuf(w);
}
