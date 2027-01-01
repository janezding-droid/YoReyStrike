/** 敵方預警、敵彈、持續危險區。所有傷害都在預警讀條完成後才結算。 */
import { botsTelegraph } from './bots';
import { BOSS_SHOT, PLAYER } from '../config/balance';
import { BOSS, BOSSES, bossTune, TIER1 } from '../config/bosses';
import type { Enemy, EnemyShot, Hazard, Telegraph } from './contracts';
import { ccPlayer, hurtPlayer, mire, refillParry } from './combat';
import { LEGEND, LEGEND_BASE, LEGEND_FX } from '../config/legends';
import { isGuest, rtOf, seatPos } from './coop';
import { angDiff } from './math';
import { ricochet } from './voidWalls';
import { foeDmg } from './threat';
import { foeName, shotRing, spawnHazard, spawnShot } from './spawn';
import { emit, type World } from './world';

const HURT_R = PLAYER.radius - 3;
/** 招式傷害倍率：黑潮型態減半、一階首領的紅技能較低、地方傳奇的藍技能較高 */
export function foeMul(e: Enemy, blue = false): number {
  let k = e.tide ? LEGEND_FX.tide.dmg : 1;
  if (e.role === 'boss' && e.boss >= LEGEND_BASE) { if (blue) k *= LEGEND.blueDmg; }
  else if (e.role === 'boss' && e.boss < BOSSES.length && e.bossRt) k *= TIER1.dmg * (TIER1.extra[e.bossRt.def.id] ?? 1);
  return k;
}
const weak = (w: World, o: { owner: number; ownerUid: number; blue?: boolean }): number => { const e = o.owner >= 0 ? w.enemies.items[o.owner] : null; return e && e.uid === o.ownerUid ? foeMul(e, o.blue) : 1; };
/** 閃現路徑穿過的所有藍色攻擊：每一道都吃滿，不受無敵與命中間隔保護 */
export function blinkThroughBlue(w: World, x0: number, y0: number): void {
  const p = w.player, n = Math.max(1, Math.ceil(Math.hypot(p.x - x0, p.y - y0) / 12));
  for (const h of w.hazards.live) {
    if (!h.alive || !h.blue || h.t < h.arm || h.touch) continue;
    for (let i = 0; i <= n; i++) if (sweptBy(w, h, x0 + ((p.x - x0) * i) / n, y0 + ((p.y - y0) * i) / n)) { const o = ownerAlive(w, h.owner, h.ownerUid); h.touch = true; p.blueT = 0; hurtPlayer(w, h.dmg * weak(w, h), h.x, h.y, false, o ? foeName(o) : '', true); break; }
  }
}
/** 掃過型危險區是否碰到某一點 */
function sweptBy(_w: World, h: Hazard, x: number, y: number): boolean {
  const dx = x - h.x, dy = y - h.y, pad = h.r + HURT_R * 0.6;
  if (h.kind === 'wave') return Math.abs(Math.hypot(dx, dy) - h.len) < pad;
  const c = Math.cos(h.ang), s = Math.sin(h.ang), along = dx * c + dy * s, side = Math.abs(-dx * s + dy * c);
  return h.kind === 'bar' ? Math.abs(along) < h.len / 2 && side < pad : h.kind === 'beam' && along > 0 && along < h.cut && side < pad;
}
const d2p = (a: { x: number; y: number }, b: { x: number; y: number }): number => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
export function ownerAlive(w: World, idx: number, uid: number): Enemy | null {
  if (idx < 0) return null;
  const e = w.enemies.items[idx];
  return e.alive && e.uid === uid ? e : null;
}
export function inTelegraph(t: Telegraph, x: number, y: number, pad: number): boolean {
  // 反轉範圍：留給安全區一點寬容，邊界上算安全
  if (t.inv) { t.inv = false; const inside = inTelegraph(t, x, y, 0); t.inv = true; return !inside; }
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
/** 沒被命中的人：不論多遠都被震開 */
export function shove(w: World, t: Telegraph): void { const p = w.player, dx = p.x - t.x, dy = p.y - t.y, d = Math.hypot(dx, dy) || 1; if (w.coop?.down) return; p.pushX += (dx / d) * t.blast; p.pushY += (dy / d) * t.blast; }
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
    let got = false;
    // 藍技能：命中的這一瞬間站著不動就不受傷；閃避被動無效
    if (!(t.blue && !p.moving && p.blinkT <= 0) && inTelegraph(t, p.x, p.y, HURT_R) && (got = hurtPlayer(w, t.dmg * weak(w, t), t.x, t.y, t.blast > 0 /* 秒殺不會被剛碰撞的無敵時間擋掉 */, own ? foeName(own) : '', t.blue, own))) {
      if (t.pull !== 0) { const dx = t.x - p.x, dy = t.y - p.y, d = Math.hypot(dx, dy) || 1; p.pushX += (dx / d) * t.pull; p.pushY += (dy / d) * t.pull; }
      if (t.stun > 0 || t.slow > 0) ccPlayer(w, t.stun, t.slow, t.slowT);
    }
    if (t.blast > 0 && !got) shove(w, t);
    if (w.coop?.lead) botsTelegraph(w, t);
    if (t.burstN > 0) shotRing(w, 'fire', t.x, t.y, t.burstN, t.burstSpd, t.dmg * 0.5, own, 0, t.slow);
    if (t.hazard > 0) { const h = spawnHazard(w, 'pool', t.x, t.y, t.r * 0.9, t.hazard, BOSS.hazardDmg * foeDmg(w) * bossTune(own?.bossRt?.def.id), own); if (h) h.slow = t.slow; }
  }
}
export function updateShots(w: World, dt: number): void {
  const p = w.player;
  refillParry(w, dt);
  for (const s of w.shots.live) {
    if (!s.alive) continue;
    s.px = s.x; s.py = s.y; s.age += dt;
    if (s.age >= s.life) { if (s.fuse) burst(w, s); s.alive = false; continue; }
    if (w.field.portals.length > 1 && s.orbitR <= 0 && s.age >= s.port) warpShot(w, s);
    if (s.orbitR > 0) {
      const o = ownerAlive(w, s.owner, s.ownerUid);
      if (!o) { s.alive = false; continue; }
      s.orbitA += s.turn * dt;
      const grow = Math.min(1, s.age / 0.6);
      s.x = o.x + Math.cos(s.orbitA) * s.orbitR * grow; s.y = o.y + Math.sin(s.orbitA) * s.orbitR * grow;
    } else {
      if (s.homing > 0 && s.age < (s.homing <= BOSS_SHOT.homing ? BOSS_SHOT.homingT : 2.6)) {
        const q = w.coop ? seatPos(w, s.tgt) : p, want = Math.atan2(q.y - s.y, q.x - s.x), cur = Math.atan2(s.vy, s.vx), sp = Math.hypot(s.vx, s.vy);
        const d = angDiff(want, cur), na = cur + Math.max(-s.homing * dt, Math.min(s.homing * dt, d));
        s.vx = Math.cos(na) * sp; s.vy = Math.sin(na) * sp;
      }
      s.x += s.vx * dt; s.y += s.vy * dt; if (s.fuse) lane(w, s);
      // 石頭與樹擋下所有遠程飛彈（含首領）；生成時就在障礙裡的先放行
      const hit = w.map.hitsObstacle(s.x, s.y, s.r * 0.5), wall = hit !== null;
      if (wall && !s.inWall && ricochet(w, s, hit)) continue;
      if (wall && !s.inWall) { s.alive = false; if (d2p(s, p) < 700 * 700) emit(w, 'shotBlock', s.x, s.y, s.r); if (s.fuse) burst(w, s); continue; }
      if (!wall) s.inWall = false;
    }
    const dx = p.x - s.x, dy = p.y - s.y, d2 = dx * dx + dy * dy;
    // 毒彈：穿過玩家，只留下毒霧
    if (s.fuse) { w.shotGrid.update(s.idx, s.x, s.y, s.r); continue; }
    if (d2 > 1500 * 1500) { if (w.coop && w.mates.some((m) => (m.x - s.x) ** 2 + (m.y - s.y) ** 2 < 1500 * 1500)) { w.shotGrid.update(s.idx, s.x, s.y, s.r); continue; } s.alive = false; continue; }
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
/** 綠色炸彈爆炸：波及半徑內受傷，並留下毒霧 */
export function burst(w: World, s: EnemyShot): void {
  const F = LEGEND_FX.bird, p = w.player, o = ownerAlive(w, s.owner, s.ownerUid);
  emit(w, 'slam', s.x, s.y, F.blastR, 0, 0, 0);
  if (d2p(s, p) < (F.blastR + HURT_R) ** 2) hurtPlayer(w, s.dmg * weak(w, s), s.x, s.y, true, s.by);
  if (o && !isGuest(w)) puff(w, s.x, s.y, F.cloudR, F.gasDur, o);
}
/** 毒彈沿路留下的毒霧：一條隨飛行伸長的長帶，各自的裝置自己畫，不必傳送 */
function lane(w: World, s: EnemyShot): void {
  const o = ownerAlive(w, s.owner, s.ownerUid), F = LEGEND_FX.bird, a = Math.atan2(s.vy, s.vx); if (!o) return; let h = s.lane;
  if (!h || !h.alive || h.ownerUid !== s.ownerUid || Math.abs(h.ang - a) > 0.02) { h = s.lane = spawnHazard(w, 'gas', s.px, s.py, F.laneR, s.life - s.age + F.laneDur, 0, o); if (!h) return; h.sent = true; h.ang = a; }
  h.len = Math.hypot(s.x - h.x, s.y - h.y);
}
/** 放一團毒霧。同一個位置已經有就只延長它，不會疊加 */
export function puff(w: World, x: number, y: number, r: number, dur: number, o: Enemy | null): void {
  for (const h of w.hazards.live) if (h.alive && h.kind === 'gas' && h.len <= 0) { const d = Math.hypot(h.x - x, h.y - y); if (d + r > h.r + 10 && !(h.r >= r && d < r * 0.5)) continue; if (h.dur - h.t < dur - 0.5) { h.dur = h.t + dur; h.sent = false; } return; }
  spawnHazard(w, 'gas', x, y, r, dur, 0, o);
}
/** 是否站在毒霧裡 */
const inGas = (h: Hazard, x: number, y: number): boolean => { let dx = x - h.x, dy = y - h.y; if (h.len > 0) { const c = Math.cos(h.ang), s = Math.sin(h.ang), k = Math.max(0, Math.min(h.len, dx * c + dy * s)); dx -= c * k; dy -= s * k; } return dx * dx + dy * dy < (h.r + 4) ** 2; };
/** 毒霧：重疊多片也只算一份，按比例流失並變慢（玩家與人機共用） */
export function breathe(g: World, src: World, dt: number): void { const p = g.player; if (p.blinkT > 0) return; for (const h of src.hazards.live) if (h.alive && h.kind === 'gas' && inGas(h, p.x, p.y)) { mire(g, LEGEND_FX.bird.gasPct, dt); p.gasT = 0.15; return; } }
/** 敵彈穿過傳送門：方向不變，從另一座出來（依飛行時間選，各端一致） */
function warpShot(w: World, s: EnemyShot): void {
  const P = w.field.portals, R = LEGEND_FX.walker.portalR;
  for (let k = 0; k < P.length; k++) if (d2p(s, P[k]) < R * R) { const q = P[(k + 1 + (Math.floor(s.age * 7) % (P.length - 1))) % P.length]; s.lane = null; s.x = s.px = q.x + (s.x - P[k].x); s.y = s.py = q.y + (s.y - P[k].y); s.port = s.age + 0.6; return; }
}
/**
 * 掃過型危險區。紅色：碰著就持續判定。藍色：只在「碰到的那一瞬間」判定有沒有在移動，
 * 當下站定就整段安全通過，離開後再碰到才重新判定。
 */
function sweepHit(w: World, h: Hazard, o: Enemy | null, touch: boolean): boolean {
  if (!touch) { h.touch = false; return false; }
  if (h.blue) { if (h.touch) return false; h.touch = true; if (!w.player.moving && w.player.blinkT <= 0) return false; }
  hurtPlayer(w, h.dmg * weak(w, h), h.x, h.y, false, o ? foeName(o) : '', h.blue, o);
  return true;
}
export function updateHazards(w: World, dt: number): void {
  const p = w.player;
  for (const h of w.hazards.live) {
    if (!h.alive) continue;
    h.t += dt;
    const o = ownerAlive(w, h.owner, h.ownerUid);
    if (h.t >= h.dur || (h.owner >= 0 && !o)) { h.alive = false; continue; }
    if (h.kind === 'gas') continue;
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
  breathe(w, w, dt);
}
export function cancelTelegraphs(w: World, uid: number): void { for (const t of w.telegraphs.live) if (t.ownerUid === uid) t.alive = false; if (w.coop?.lead) rtOf(w).wipe.push([uid, 0]); }
