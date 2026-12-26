/** 我方地面區域：火海、毒霧、冰陣、地雷、戰旗、時空泡、擴張聲波等。 */
import { HITSTOP, PARRY, PLAYER } from '../config/balance';
import type { Enemy, WeaponInst, Zone } from './contracts';
import {
  F_CRATE, F_NOCRIT, F_NOFLASH, burn, clearShots, hitCrates, hurtEnemy, isBig, poison, requestHitStop, shred, slow, strikeCircle, strikeLine, stun, vulnerable,
} from './combat';
import { TAU } from './math';
import { spawnZone } from './spawn';
import { emit, popBuf, pushBuf, type World } from './world';
import { turretShoot, vortexEnd, vortexTick } from './weapons/arcane';
import { curseEnd, curseMove, prismShoot, swarmMove } from './weapons/pack2b';
import { bannerGrowth } from './weaponFx';

// 命中附帶效果（模組級函式，避免熱迴圈建立 closure）
const hitFire = (w: World, e: Enemy, i: WeaponInst): void => { burn(w, e, i.s.dmg * i.p.burn, i.p.burnDur, i); if (i.p.vuln) vulnerable(e, i.p.vuln, 1); };
const hitPoison = (w: World, e: Enemy, i: WeaponInst): void => poison(w, e, i.s.dmg * i.p.stack, i.p.stackMax, i.p.stackDur, i);
const hitFrost = (w: World, e: Enemy, i: WeaponInst): void => { stun(e, i.s.dur, true); slow(e, i.p.slow, i.s.dur + 1.2); if (e.frozen) vulnerable(e, i.p.brittle, i.s.dur); };
const hitAcid = (w: World, e: Enemy, i: WeaponInst): void => { shred(w, e, i.p.shred * (i.evolved ? 0.4 : 1), i.p.shredMax, i.p.shredDur); slow(e, 0.85, 0.5); };
const hitBanner = (w: World, e: Enemy, i: WeaponInst): void => vulnerable(e, i.p.vuln * (i.p.follow ? bannerGrowth(i).buff : 1), 0.9);
const hitShock = (w: World, e: Enemy, i: WeaponInst): void => vulnerable(e, i.p.shockVuln, 0.8);
const hitBell = (w: World, e: Enemy, i: WeaponInst): void => { if (i.p.stun) stun(e, i.p.stun); if (i.p.vuln) vulnerable(e, i.p.vuln, 3); };
const hitChrono = (w: World, e: Enemy, i: WeaponInst): void => slow(e, i.p.slow, 0.5);

export function updateZones(w: World, dt: number): void {
  const n = w.zones.live.length, pl = w.player;
  w.buffHaste = 0; w.buffCrit = 0; if (n > 400) capZones(w);
  // 環身武器自帶的小型增幅：與戰旗取較高者，不相加
  for (const i of w.weapons) {
    if (i.p.auraHaste) w.buffHaste = Math.max(w.buffHaste, i.p.auraHaste);
    if (i.p.auraCrit) w.buffCrit = Math.max(w.buffCrit, i.p.auraCrit);
    if (i.p.shotSlow) slowShots(w, { x: pl.x, y: pl.y, r: i.s.radius }, i.p.shotSlow, dt);
  }
  for (let k = 0; k < n; k++) {
    const z = w.zones.live[k];
    if (!z.alive) continue;
    const i = z.src;
    z.age += dt;
    if (z.delay > 0) { z.delay -= dt; if (z.delay > 0) continue; z.age = 0; trigger(w, z); if (!z.alive) continue; }
    if (z.kind === 'ring') { ring(w, z, dt); continue; }
    if (z.kind === 'beam' || z.kind === 'aegis') continue; // 傷害由武器行為器結算，區域只供顯示
    if (z.kind === 'mine') { mine(w, z, dt); continue; }
    if (z.age >= z.life) { z.alive = false; if (z.kind === 'chrono') chronoBurst(w, z); else if (z.kind === 'vortex') vortexEnd(w, z); else if (z.kind === 'curse') curseEnd(w, z); else if (z.kind === 'sword') swordAfter(w, z); continue; }
    if (z.kind === 'sword') continue;
    if (z.kind === 'curse') { curseMove(w, z); continue; }
    if (z.kind === 'song') { z.x = pl.x; z.y = pl.y; w.buffHaste = Math.max(w.buffHaste, i.p.songHaste); w.buffCrit = Math.max(w.buffCrit, i.p.songCrit ?? 0); continue; }
    if (z.kind === 'swarm') swarmMove(w, z, dt);
    if (z.r1 !== z.r0) z.r = z.r0 + (z.r1 - z.r0) * Math.min(1, z.age / (z.life * 0.8));
    if (z.kind === 'banner') {
      const g = i.p.follow ? bannerGrowth(i).buff : 1;
      if ((pl.x - z.x) ** 2 + (pl.y - z.y) ** 2 < (z.r + PLAYER.radius) ** 2) { w.buffHaste = Math.max(w.buffHaste, i.p.haste * g); w.buffCrit = Math.max(w.buffCrit, i.p.crit * g); }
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
    case 'banner': strikeCircle(w, z.x, z.y, z.r, z.dmg, i, 0, F_NOFLASH, hitBanner); break;
    case 'chrono': {
      // 泡內持續小傷害與緩速
      const buf = pushBuf(w), n = w.grid.query(z.x, z.y, z.r, buf);
      for (let k = 0; k < n; k++) { const e = w.enemies.items[buf[k]]; if (e.alive) { hitChrono(w, e, i); hurtEnemy(w, e, z.dmg, i, 0, 0, 0, F_NOFLASH); } }
      popBuf(w);
      break;
    }
    case 'net': net(w, z); break;
    case 'vortex': vortexTick(w, z); break;
    case 'turret': turretShoot(w, z); break;
    case 'swarm': strikeCircle(w, z.x, z.y, z.r, z.dmg, i, 0, F_NOFLASH); break;
    case 'prism': prismShoot(w, z); break;
    case 'pillar': z.b = z.age; emit(w, 'burst', z.x, z.y, z.r, 0, 0, 0, 'pillar'); strikeCircle(w, z.x, z.y, z.r, z.dmg, i, i.s.kb); break;
  }
}
function slowShots(w: World, z: { x: number; y: number; r: number }, mul: number, dt: number): void {
  const buf = pushBuf(w), n = w.shotGrid.query(z.x, z.y, z.r, buf);
  for (let k = 0; k < n; k++) { const s = w.shots.items[buf[k]]; if (s.alive && s.orbitR <= 0) { const k2 = (1 - mul) * (s.heavy ? PARRY.bossSlow : 1); s.x -= s.vx * dt * k2; s.y -= s.vy * dt * k2; } }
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
  } else if (z.kind === 'sword') {
    // 天墜巨劍：落地重擊，大型敵人受到更多傷害
    emit(w, 'burst', z.x, z.y, z.r, z.c ? 0 : 1, 0, 0, 'sword');
    const buf = pushBuf(w), n = w.grid.query(z.x, z.y, z.r, buf);
    for (let k = 0; k < n; k++) { const e = w.enemies.items[buf[k]]; if (!e.alive) continue; const dx = e.x - z.x, dy = e.y - z.y, d = Math.hypot(dx, dy) || 1; hurtEnemy(w, e, z.dmg * (isBig(e) ? i.p.big : 1), i, i.s.kb, dx / d, dy / d, 0); }
    popBuf(w); hitCrates(w, z.x, z.y, z.r, z.dmg);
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
    // 外圈斬波：後期敵人進不了身時仍有輸出
    const o = spawnZone(w, 'ring', pl.x, pl.y, z.r, 9, z.dmg * P.outer, i);
    if (o) { o.r1 = z.r * P.outerR; o.a = 520; o.kb = 0; }
    if (P.refund) i.cdT -= Math.min(P.refundMax, P.refund * (i.evolved ? i.kills - before : execs)) * i.s.cd;
    z.alive = false;
  }
}
function swordAfter(w: World, z: Zone): void {
  if (z.c) return; const P = z.src.p, r = z.r * P.afterR;
  emit(w, 'burst', z.x, z.y, r, 0, 0, 0, 'holy'); strikeCircle(w, z.x, z.y, r, z.dmg * P.after, z.src, 120);
}
/** 區域過多時先淘汰最舊的殘留地面效果 */
function capZones(w: World): void { let c = 40; for (const z of w.zones.live) { if (z.alive && (z.kind === 'ember' || z.kind === 'ghostfire' || z.kind === 'shock' || (z.kind === 'poison' && z.life < 2))) { z.alive = false; if (--c <= 0) return; } } }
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
  if (z.b) clearShots(w, z.x, z.y, z.r, false);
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
  const i = z.src, buf = pushBuf(w), n = w.grid.query(z.x, z.y, z.r, buf);
  popBuf(w);
  i.n = i.p.rest;
  emit(w, 'burst', z.x, z.y, z.r, 0, 0, 0, 'chrono');
  // 只記錄其他武器的傷害，並由範圍內敵人分攤，避免自我回饋與多目標倍增
  const rec = Math.min(z.dmg * i.p.recordCap, Math.max(0, totalDamage(w, i) - z.a) * i.p.record) / Math.sqrt(Math.max(1, n));
  if (rec > 1) strikeCircle(w, z.x, z.y, z.r, rec, i, 100, F_NOCRIT);
}
export function totalDamage(w: World, skip: WeaponInst): number { let s = 0; for (const i of w.weapons) if (i !== skip) s += i.dmgDone; return s; }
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
    if (!e.alive || e.role === 'boss' || w.ghost) continue;
    const dx = z.x - e.x, dy = z.y - e.y, d = Math.hypot(dx, dy) || 1, f = (i.p.pull * 2.2) / Math.sqrt(e.mass);
    e.kbx += (dx / d) * f; e.kby += (dy / d) * f;
  }
  popBuf(w);
}
