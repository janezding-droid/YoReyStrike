/** 敵方預警、敵彈、持續危險區。所有傷害都在預警讀條完成後才結算。 */
import { BOSS_SHOT, PARRY, PLAYER } from '../config/balance';
import { BOSS, bossTune } from '../config/bosses';
import type { Enemy, Hazard, Telegraph } from './contracts';
import { ccPlayer, hurtPlayer } from './combat';
import { LEGEND_FX } from '../config/legends';
import { angDiff } from './math';
import { foeDmg } from './threat';
import { foeName, shotRing, spawnHazard, spawnShot } from './spawn';
import { emit, type World } from './world';

const HURT_R = PLAYER.radius - 3;
/** 黑潮型態首領的招式傷害減半 */
const weak = (w: World, o: { owner: number; ownerUid: number }): number => { const e = o.owner >= 0 ? w.enemies.items[o.owner] : null; return e && e.uid === o.ownerUid && e.tide ? LEGEND_FX.tide.dmg : 1; };
const d2p = (a: { x: number; y: number }, b: { x: number; y: number }): number => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
export function ownerAlive(w: World, idx: number, uid: number): Enemy | null {
  if (idx < 0) return null;
  const e = w.enemies.items[idx];
  return e.alive && e.uid === uid ? e : null;
}
export function inTelegraph(t: Telegraph, x: number, y: number, pad: number): boolean {
  const dx = x - t.x, dy = y - t.y, d = Math.hypot(dx, dy);
  switch (t.shape) {
    case 'circle': return d < t.r + pad;
    case 'donut': return d < t.r + pad && d > t.w - pad;
    case 'sector': return d < t.r + pad && Math.abs(angDiff(Math.atan2(dy, dx), t.ang)) < t.w / 2 + Math.min(1, pad / (d + 1));
    case 'line': {
      const c = Math.cos(t.ang), s = Math.sin(t.ang), along = dx * c + dy * s, side = Math.abs(-dx * s + dy * c);
      return along > -pad && along < t.r + pad && side < t.w / 2 + pad;
    }
  }
}
export function updateTelegraphs(w: World, dt: number): void {
  const p = w.player, n = w.telegraphs.live.length;
  for (let i = 0; i < n; i++) {
    const t = w.telegraphs.live[i];
    if (!t.alive) continue;
    const own = ownerAlive(w, t.owner, t.ownerUid);
    if (t.owner >= 0 && !own) { t.alive = false; continue; }
    t.t += dt;
    if (t.t < t.dur) continue;
    t.alive = false;
    if (t.volley > 0 && own) {
      for (let k = 0; k < t.volley; k++) { const b = spawnShot(w, 'bolt', own.x, own.y, t.ang + (t.volley > 1 ? k / (t.volley - 1) - 0.5 : 0) * BOSS_SHOT.volleyArc, BOSS_SHOT.volleySpeed, BOSS.shotDmg * foeDmg(w) * bossTune(own.bossRt?.def.id), own, 8); if (b) b.homing = BOSS_SHOT.homing; }
      emit(w, 'shot', own.x, own.y, 1, 0, 0, 0, 'bolt');
    }
    if (t.dmg <= 0) continue;
    emit(w, 'slam', t.x, t.y, t.r, t.shape === 'circle' ? 0 : t.shape === 'line' ? 1 : t.shape === 'sector' ? 2 : 3, t.ang, t.w);
    // 藍技能：命中的這一瞬間站著不動就不受傷；閃避被動無效
    if (!(t.blue && !p.moving) && inTelegraph(t, p.x, p.y, HURT_R) && hurtPlayer(w, t.dmg * weak(w, t), t.x, t.y, false, own ? foeName(own) : '', t.blue)) {
      if (t.pull !== 0) { const dx = t.x - p.x, dy = t.y - p.y, d = Math.hypot(dx, dy) || 1; p.pushX += (dx / d) * t.pull; p.pushY += (dy / d) * t.pull; }
      if (t.stun > 0 || t.slow > 0) ccPlayer(w, t.stun, t.slow, t.slowT);
    }
    if (t.burstN > 0) shotRing(w, 'fire', t.x, t.y, t.burstN, t.burstSpd, t.dmg * 0.5, own, 0, t.slow);
    if (t.hazard > 0) { const h = spawnHazard(w, 'pool', t.x, t.y, t.r * 0.9, t.hazard, BOSS.hazardDmg * foeDmg(w) * bossTune(own?.bossRt?.def.id), own); if (h) h.slow = t.slow; }
  }
}
export function updateShots(w: World, dt: number): void {
  const p = w.player;
  { const k = 1 + w.player.stats.ex.parry; w.parry = Math.min(PARRY.cap * k, w.parry + PARRY.regen * k * dt); }
  for (const s of w.shots.live) {
    if (!s.alive) continue;
    s.px = s.x; s.py = s.y; s.age += dt;
    if (s.age >= s.life) { s.alive = false; continue; }
    if (s.orbitR > 0) {
      const o = ownerAlive(w, s.owner, s.ownerUid);
      if (!o) { s.alive = false; continue; }
      s.orbitA += s.turn * dt;
      const grow = Math.min(1, s.age / 0.6);
      s.x = o.x + Math.cos(s.orbitA) * s.orbitR * grow; s.y = o.y + Math.sin(s.orbitA) * s.orbitR * grow;
    } else {
      if (s.homing > 0 && s.age < (s.homing <= BOSS_SHOT.homing ? BOSS_SHOT.homingT : 2.6)) {
        const want = Math.atan2(p.y - s.y, p.x - s.x), cur = Math.atan2(s.vy, s.vx), sp = Math.hypot(s.vx, s.vy);
        const d = angDiff(want, cur), na = cur + Math.max(-s.homing * dt, Math.min(s.homing * dt, d));
        s.vx = Math.cos(na) * sp; s.vy = Math.sin(na) * sp;
      }
      s.x += s.vx * dt; s.y += s.vy * dt;
      // 石頭與樹擋下所有遠程飛彈（含首領）；生成時就在障礙裡的先放行
      const wall = w.map.hitsObstacle(s.x, s.y, s.r * 0.5) !== null;
      if (wall && !s.inWall) { s.alive = false; if (d2p(s, p) < 700 * 700) emit(w, 'shotBlock', s.x, s.y, s.r); continue; }
      if (!wall) s.inWall = false;
    }
    const dx = p.x - s.x, dy = p.y - s.y, d2 = dx * dx + dy * dy;
    if (d2 > 1500 * 1500) { s.alive = false; continue; }
    if (d2 < (s.r + HURT_R) ** 2) {
      const hit = hurtPlayer(w, s.dmg * weak(w, s), s.x, s.y, s.heavy, s.by);
      if (hit && s.heavy) w.stats.shotHits++;
      if (hit && s.vis === 'crow') { if (p.plagueT <= 0) emit(w, 'plague', p.x, p.y); p.plagueT = Math.min(LEGEND_FX.plague.max, p.plagueT + LEGEND_FX.plague.dur); }
      if (hit && s.slow > 0) ccPlayer(w, 0, s.slow, 1.2);
      if (hit && s.orbitR <= 0) { s.alive = false; continue; }
    }
    w.shotGrid.update(s.idx, s.x, s.y, s.r);
  }
}
/**
 * 掃過型危險區。紅色：碰著就持續判定。藍色：只在「碰到的那一瞬間」判定有沒有在移動，
 * 當下站定就整段安全通過，離開後再碰到才重新判定。
 */
function sweepHit(w: World, h: Hazard, o: Enemy | null, touch: boolean): boolean {
  if (!touch) { h.touch = false; return false; }
  if (h.blue) { if (h.touch) return false; h.touch = true; if (!w.player.moving) return false; }
  hurtPlayer(w, h.dmg * weak(w, h), h.x, h.y, false, o ? foeName(o) : '', h.blue);
  return true;
}
export function updateHazards(w: World, dt: number): void {
  const p = w.player;
  for (const h of w.hazards.live) {
    if (!h.alive) continue;
    h.t += dt;
    const o = ownerAlive(w, h.owner, h.ownerUid);
    if (h.t >= h.dur || (h.owner >= 0 && !o)) { h.alive = false; continue; }
    const on = h.t >= h.arm;
    if (h.kind === 'bar') {
      if (on) { h.x += h.vx * dt; h.y += h.vy * dt; }
      const dx = p.x - h.x, dy = p.y - h.y, c = Math.cos(h.ang), s = Math.sin(h.ang);
      sweepHit(w, h, o, on && Math.abs(dx * c + dy * s) < h.len / 2 && Math.abs(-dx * s + dy * c) < h.r + HURT_R * 0.6);
    } else if (h.kind === 'wave') {
      if (on) h.len += h.spin * dt;
      sweepHit(w, h, o, on && Math.abs(Math.hypot(p.x - h.x, p.y - h.y) - h.len) < h.r + HURT_R * 0.6);
    } else if (h.kind === 'beam') {
      if (on) h.ang += h.spin * dt;
      if (o) { h.x = o.x; h.y = o.y; }
      h.cut = w.map.rayLen(h.x, h.y, h.ang, h.len, (o?.r ?? 0) * 0.6);
      const dx = p.x - h.x, dy = p.y - h.y, c = Math.cos(h.ang), s = Math.sin(h.ang);
      const along = dx * c + dy * s, side = Math.abs(-dx * s + dy * c);
      if (sweepHit(w, h, o, on && along > 0 && along < h.cut && side < h.r + HURT_R * 0.6) && h.slow > 0) ccPlayer(w, 0, h.slow, 0.6);
    } else {
      if (h.spin !== 0 && o) { h.x = o.x; h.y = o.y; }
      if ((p.x - h.x) ** 2 + (p.y - h.y) ** 2 < (h.r + 2) ** 2) { hurtPlayer(w, h.dmg * weak(w, h), h.x, h.y, false, o ? foeName(o) : ''); if (h.slow > 0) ccPlayer(w, 0, h.slow, 0.4); }
    }
  }
}
export function cancelTelegraphs(w: World, uid: number): void { for (const t of w.telegraphs.live) if (t.ownerUid === uid) t.alive = false; }
