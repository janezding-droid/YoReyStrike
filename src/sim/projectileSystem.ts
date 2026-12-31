/** 我方投射物：13 種運動模式 + 命中效果。 */
import { LEGEND_FX, PINNED } from '../config/legends';
import { FATIGUE, KNOCKBACK, TERRAIN } from '../config/balance';
import type { Enemy, Projectile } from './contracts';
import { EState, Motion } from './contracts';
import {
  F_CLEARSHOT, F_PIERCE_SHIELD, F_PROJ, clearShots, hitCrates, bleed, hurtEnemy, isBig, pinDown, shred, slow, strikeCircle, stun,
} from './combat';
import { dying } from './legendAI2';
import { angDiff, clamp, knockbackImpulse, TAU } from './math';
import { separateCircleBox, sep } from './movement';
import { spawnProjectile, spawnZone } from './spawn';
import { hidden, nearestEnemy } from './targeting';
import { orbHit, poisonHit } from './weapons/pack2b';
import { emit, popBuf, pushBuf, type World } from './world';

function seen(p: Projectile, uid: number): boolean {
  const n = Math.min(p.hitN, p.hits.length);
  for (let i = 0; i < n; i++) if (p.hits[i] === uid) return true;
  return false;
}
export function remember(p: Projectile, uid: number): void { p.hits[p.hitN % p.hits.length] = uid; p.hitN++; }

function steer(w: World, p: Projectile, dt: number): void {
  let t: Enemy | null = p.targetIdx >= 0 ? w.enemies.items[p.targetIdx] : null;
  if (!t || !t.alive || t.uid !== p.targetUid || hidden(w, t) || seen(p, t.uid)) {
    t = nearestEnemy(w, p.x, p.y, 420, p.hitN ? p.hits[(p.hitN - 1) % p.hits.length] : 0);
    if (t && seen(p, t.uid)) t = null;
    p.targetIdx = t ? t.idx : -1; p.targetUid = t ? t.uid : 0;
  }
  if (!t) return;
  const sp = Math.hypot(p.vx, p.vy), cur = Math.atan2(p.vy, p.vx), d = angDiff(Math.atan2(t.y - p.y, t.x - p.x), cur);
  const a = cur + clamp(d, -p.a * dt, p.a * dt);
  p.vx = Math.cos(a) * sp; p.vy = Math.sin(a) * sp; p.ang = a;
}

/** 命中特效（依視覺種類／武器） */
function onHit(w: World, p: Projectile, e: Enemy): void {
  const i = p.src;
  switch (p.vis) {
    case 'bone_hammer': shred(w, e, i.p.shred, 40, 4); break;
    case 'raven_swarm': if (p.evolved) { slow(e, i.p.slow, 1.2); e.silenceT = Math.max(e.silenceT, i.p.silence); } break;
    case 'ice_shard': slow(e, 0.6, 1); break;
    case 'flail_chain':
      if (p.evolved && i.t - i.n >= i.p.blastCd) { i.n = i.t; blast(w, e.x, e.y, i.p.blastR, p.dmg * i.p.blast, p); }
      break;
    case 'turret_bolt': if (p.evolved) blast(w, e.x, e.y, i.p.blastR, p.dmg * i.p.blast, p); break;
    case 'ghost_bolt': if (p.b > 0 && e.role === 'boss' && i.p.bossSplit) ghostSplit(w, p, e); break;
    case 'splinter_star': case 'splinter_bit': splinter(w, p, e); break;
    case 'oath_hammer': pinDown(e, i.p.pin, i.p.bossSlow, i.p.bossSlowT); if (p.evolved && i.t - i.n >= 0.14) { i.n = i.t; blast(w, e.x, e.y, i.p.blastR, p.dmg * i.p.blast, p); } break;
    case 'venom_serpent': poisonHit(w, e, i); break;
    case 'star_orb': orbHit(e, i, p.x, p.y); break;
    case 'blood_page': if (i.p.bleedDur) bleed(w, e, i.s.dmg * i.p.bleed, i.p.bleedDur, i); break;
    case 'bastion_wave': if (!w.ghost) { e.shoveT = 0.45; e.shoveDmg = p.dmg * i.p.wall; e.shoveSrc = i; } break;
  }
}
/** 裂星：命中後分裂成追蹤碎星；b 為剩餘可分裂代數，只在首次命中時分裂 */
function splinter(w: World, p: Projectile, e: Enemy): void {
  const P = p.src.p;
  if (p.b <= 0 || w.projectiles.count > 620) return;
  const a0 = w.rng.angle(), n = p.vis === 'splinter_bit' ? 2 : P.split;
  // 對單一大型目標時碎星改為回擊原目標，不再依賴身邊有小怪
  const solo = isBig(e) && !nearestEnemy(w, p.x, p.y, 260, e.uid);
  for (let k = 0; k < n; k++) {
    const a = a0 + (k / n) * TAU, q = spawnProjectile(w, 'splinter_bit', Motion.Homing, p.x, p.y, Math.cos(a) * 360, Math.sin(a) * 360, p.src);
    if (!q) return;
    q.r = 7; q.dmg = p.dmg * P.bitDmg; q.life = P.bitLife; q.a = P.turn * 1.5; q.b = p.b - 1; q.pierce = 0; q.kb = 15; if (!solo) remember(q, e.uid);
  }
  p.b = 0;
}
/** 引路提燈：幽火打中首領時裂開，繞出去再回擊；b＝剩餘可分裂次數 */
function ghostSplit(w: World, p: Projectile, e: Enemy): void {
  const P = p.src.p, a0 = w.rng.angle(); p.b = 0;
  if (w.projectiles.count > 620) return;
  for (let k = 0; k < P.bossSplit; k++) {
    const a = a0 + (k / P.bossSplit) * TAU, q = spawnProjectile(w, 'ghost_bolt', Motion.Homing, e.x + Math.cos(a) * (e.r + 30), e.y + Math.sin(a) * (e.r + 30), Math.cos(a) * 340, Math.sin(a) * 340, p.src);
    if (!q) return;
    q.dmg = p.dmg * P.bossSplitDmg; q.life = 1.4; q.a = P.turn * 1.2; q.r *= 0.8; q.pierce = 0; q.targetIdx = e.idx; q.targetUid = e.uid;
  }
}
function blast(w: World, x: number, y: number, r: number, dmg: number, p: Projectile): void {
  emit(w, 'burst', x, y, r, 0, 0, 0, 'rock');
  strikeCircle(w, x, y, r, dmg, p.src, 60);
}
/** 流星錘：順著錘頭擺動的切線方向推開。精英與雜兵一樣推得動，首領是雜兵的 bossKb 倍 */
function swing(w: World, p: Projectile, e: Enemy): void {
  if (w.ghost === 2 || e.phantom || e.rival >= 0 || e.tide || dying(e)) return;
  const d = Math.sign(p.angV) || 1, big = e.role === 'elite' || e.role === 'exElite' || e.role === 'boss' || e.def.ai === 'heavy', k = knockbackImpulse(p.kb * w.player.stats.kbMult * w.kbScale, big ? 0 : e.kbResist, big ? 1 : e.mass) / (1 + e.kbFat) * (e.role === 'boss' ? p.src.p.bossKb : 1);
  e.kbFat = Math.min(FATIGUE.kbMax, e.kbFat + k / FATIGUE.kbUnit); e.kbx -= Math.sin(p.ang) * d * k; e.kby += Math.cos(p.ang) * d * k;
  const s = Math.hypot(e.kbx, e.kby); if (s > KNOCKBACK.maxSpeed) { e.kbx *= KNOCKBACK.maxSpeed / s; e.kby *= KNOCKBACK.maxSpeed / s; }
}
function collide(w: World, p: Projectile): void {
  const buf = pushBuf(w);
  const n = w.grid.query(p.x, p.y, p.r, buf);
  const sp = Math.hypot(p.vx, p.vy);
  for (let i = 0; i < n && p.alive; i++) {
    const e = w.enemies.items[buf[i]];
    if (!e.alive || seen(p, e.uid)) continue;
    let dx: number, dy: number;
    const c = Math.cos(p.ang), s = Math.sin(p.ang);
    if (p.motion === Motion.Wall) {
      const along = (e.x - p.x) * c + (e.y - p.y) * s;
      if (Math.abs(along) > 18 + e.r) continue;
      dx = c; dy = s;
    } else if (p.motion === Motion.Orbit || p.motion === Motion.Flail || p.motion === Motion.Spiral || p.motion === Motion.Hammer) {
      const ox = e.x - w.player.x, oy = e.y - w.player.y, d = Math.hypot(ox, oy) || 1; dx = ox / d; dy = oy / d;
    } else if (sp > 1) { dx = p.vx / sp; dy = p.vy / sp; } else { dx = 0; dy = 0; }
    remember(p, e.uid);
    onHit(w, p, e);
    // 千針飛扇：越近越痛
    hurtEnemy(w, e, p.vis === 'needle_fan' ? p.dmg * (1 + p.src.p.close * Math.max(0, 1 - p.age / p.life)) : p.dmg, p.src, p.motion === Motion.Flail ? 0 : p.kb, dx, dy, p.flags);
    if (p.motion === Motion.Flail && e.alive) swing(w, p, e);
    if (p.vis === 'ballista_bolt' && p.c < p.src.p.skewerMax) { const k = p.src.p.skewer; p.dmg *= (1 + p.c + k) / (1 + p.c); p.c += k; }
    if (p.motion === Motion.Bounce) { bounceOff(w, p, e); break; }
    if (p.pierce-- <= 0 && p.rehit <= 0) { p.alive = false; end(w, p); }
  }
  popBuf(w);
}
/** 飛輪：命中後直接彈向另一個敵人；沒有其他目標才以物理反彈離開 */
function bounceOff(w: World, p: Projectile, e: Enemy): void {
  if (!aimNext(w, p, e.uid)) {
    const dx = p.x - e.x, dy = p.y - e.y, d = Math.hypot(dx, dy) || 1, nx = dx / d, ny = dy / d, vn = p.vx * nx + p.vy * ny;
    if (vn < 0) { p.vx -= 2 * vn * nx; p.vy -= 2 * vn * ny; }
  }
  ramp(w, p);
}
function aimNext(w: World, p: Projectile, skip: number): boolean {
  let t = nearestEnemy(w, p.x, p.y, 420, skip);
  if (t && seen(p, t.uid)) t = null;
  if (!t) return false;
  const sp = Math.hypot(p.vx, p.vy), a = Math.atan2(t.y - p.y, t.x - p.x); p.vx = Math.cos(a) * sp; p.vy = Math.sin(a) * sp;
  return true;
}
/** 每次彈跳遞增傷害；進化後每彈數次炸出一圈血齒 */
function ramp(w: World, p: Projectile): void {
  const P = p.src.p; p.bounces++;
  if (P.ramp && p.b < P.rampMax) { p.dmg *= (1 + p.b + P.ramp) / (1 + p.b); p.b += P.ramp; }
  if (P.every && p.bounces % P.every === 0) blast(w, p.x, p.y, P.blastR, p.dmg * P.blast, p);
}
/** 壽命結束／耗盡 */
function end(w: World, p: Projectile): void {
  const i = p.src;
  switch (p.vis) {
    case 'ballista_bolt': if (p.evolved) { emit(w, 'burst', p.x, p.y, i.p.blastR, 0, 0, 0, 'fire'); strikeCircle(w, p.x, p.y, i.p.blastR, p.dmg * i.p.blast, i, 160); } break;
    case 'meteor_rock': { const r = i.s.radius * 1.35; emit(w, 'burst', p.tx, p.ty, r, 1, 0, 0, 'fire'); strikeCircle(w, p.tx, p.ty, r, i.s.dmg * i.p.meteorDmg, i, 160); break; }
    case 'clock_spider': {
      const r = i.p.blastR * Math.sqrt(w.player.stats.areaMult) * (p.b ? 0.75 : 1); emit(w, 'burst', p.x, p.y, r, 0, 0, 0, 'fire'); strikeCircle(w, p.x, p.y, r, p.dmg * i.p.blast, i, i.s.kb);
      if (!p.b && i.p.brood && w.projectiles.count < 900) for (let k = 0; k < i.p.brood; k++) { const a = w.rng.angle(), q = spawnProjectile(w, 'clock_spider', Motion.Homing, p.x, p.y, Math.cos(a) * i.s.speed * 1.2, Math.sin(a) * i.s.speed * 1.2, i); if (q) { q.b = 1; q.r = 8; q.a = i.p.turn; q.life = 1.8; q.dmg = i.s.dmg * i.p.broodDmg; } }
      break;
    }
    case 'star_orb': if (p.evolved) { const r = p.r * i.p.novaR; emit(w, 'burst', p.x, p.y, r, 0, 0, 0, 'vortex'); strikeCircle(w, p.x, p.y, r, p.dmg * i.p.nova, i, 140); } break;
    case 'fire_pot': {
      const z = spawnZone(w, 'fire', p.tx, p.ty, i.s.radius, i.s.dur, i.s.dmg, i);
      if (z) z.r1 = z.r0 * (i.p.grow ?? 1);
      emit(w, 'burst', p.tx, p.ty, i.s.radius, 0, 0, 0, 'fire');
      hitCrates(w, p.tx, p.ty, i.s.radius, 99);
      break;
    }
    case 'acid_mortar': { const z = spawnZone(w, 'acid', p.tx, p.ty, i.s.radius, i.s.dur, i.s.dmg, i); if (z) emit(w, 'burst', p.tx, p.ty, i.s.radius * 0.7, 0, 0, 0, 'acid'); break; }
    case 'trebuchet_rock': {
      const r = i.s.radius * i.p.impact;
      emit(w, 'burst', p.tx, p.ty, r, 1, 0, 0, 'rock');
      strikeCircle(w, p.tx, p.ty, r, i.s.dmg, i, i.s.kb);
      const q = spawnProjectile(w, 'rock_roll', Motion.Roll, p.tx, p.ty, Math.cos(p.ang) * i.s.speed, Math.sin(p.ang) * i.s.speed, i);
      if (q) { q.dmg = i.s.dmg * i.p.rollDmg; q.life = i.s.dur; q.ang = p.ang; q.rehit = 0.5; q.rehitT = 0.5; }
      break;
    }
    case 'rock_roll':
      if (p.evolved) for (let k = 0; k < i.p.split; k++) {
        const a = p.ang + (k / i.p.split) * TAU;
        const q = spawnProjectile(w, 'rock_bit', Motion.Linear, p.x, p.y, Math.cos(a) * 300, Math.sin(a) * 300, i);
        if (q) { q.r = i.s.radius * 0.5; q.dmg = i.s.dmg * 0.4; q.life = 0.6; q.pierce = 6; q.ang = a; }
      }
      break;
  }
}

/**
 * 會被石頭與樹攔下的投射物。例外只有：環身轉的（Orbit、Flail，等同貼身武器）、從地面竄出的（SpikeLine）、
 * 從天而降的隕星，以及本來就靠撞牆反彈的飛輪（Bounce，自己處理）。
 */
const flies = (p: Projectile): boolean => p.motion !== Motion.Orbit && p.motion !== Motion.Flail && p.motion !== Motion.SpikeLine && p.motion !== Motion.Bounce && p.vis !== 'meteor_rock';
/** 對戰中可以被對手攔截的飛行物：離手飛出的才算，環身、盾牆、地刺、滾石與隕星不算 */
export const parryable = (p: Projectile): boolean => (flies(p) || p.motion === Motion.Bounce) && p.motion !== Motion.Hammer && p.motion !== Motion.Wall && p.motion !== Motion.Roll;
/** 碰到地形：拋投物就地落下，回力刃提前折返，其餘消失 */
function blocked(w: World, p: Projectile): boolean {
  const wall = w.map.hitsObstacle(p.x, p.y, Math.min(TERRAIN.shotR, p.r * 0.5)) !== null;
  if (!wall) { p.inWall = false; return false; }
  if (p.inWall) return false;
  if (p.motion === Motion.Return && p.b === 0) { turnBack(w, p); p.inWall = true; return false; }
  if (p.motion === Motion.Lob) { p.tx = p.x; p.ty = p.y; }
  if ((p.x - w.player.x) ** 2 + (p.y - w.player.y) ** 2 < TERRAIN.sparkD ** 2) emit(w, 'shotBlock', p.x, p.y, Math.min(9, p.r));
  p.alive = false; end(w, p); return true;
}
/** 回力刃折返 */
function turnBack(w: World, p: Projectile): void {
  const P = p.src.p; p.b = 1; p.hitN = 0; p.dmg *= P.back ?? 1;
  if (P.blast) { emit(w, 'burst', p.x, p.y, P.blastR, 0, 0, 0, 'holy'); strikeCircle(w, p.x, p.y, P.blastR, p.dmg * P.blast, p.src, 60); }
}
export function updateProjectiles(w: World, dt: number): void {
  const pl = w.player, n = w.projectiles.live.length, halt = w.field.stop > w.time;
  // 枯竭沙漏：釘住的投擲物過多時，先收掉較早的
  let extra = 0; if (halt) { for (const p of w.projectiles.live) if (p.alive && p.age >= LEGEND_FX.sand.flight && PINNED.has(p.vis)) extra++; extra -= LEGEND_FX.sand.maxPins; }
  for (let k = 0; k < n; k++) {
    const p = w.projectiles.live[k];
    if (!p.alive) continue;
    const pin = halt && PINNED.has(p.vis);
    // 時停：離手的投擲物釘在原地，10 秒後或沙漏倒下時消失
    if (pin && p.age >= LEGEND_FX.sand.flight) { p.px = p.x; p.py = p.y; if ((p.pin += dt) > LEGEND_FX.sand.hold || extra-- > 0) p.alive = false; continue; }
    p.px = p.x; p.py = p.y; p.age += dt;
    if (p.rehit > 0 && (p.rehitT -= dt) <= 0) { p.rehitT = p.rehit; p.hitN = 0; }
    let hits = true;
    switch (p.motion) {
      case Motion.Linear: p.x += p.vx * dt; p.y += p.vy * dt; if (p.src.p.tail && p.vis === 'comet_staff') tail(w, p, dt, 'ember', p.src.p.tail, p.r * 0.8, p.src.p.tailDur, p.src.p.tailDmg); break;
      case Motion.Homing: steer(w, p, dt); p.x += p.vx * dt; p.y += p.vy * dt; if (p.vis === 'venom_serpent') { p.spin += dt * 9; if (p.src.p.trail) tail(w, p, dt, 'poison', p.src.p.trail, p.r * 1.3, p.src.p.trailDur, p.src.p.trailDmg); } break;
      case Motion.Return: {
        p.spin += dt * 17;
        if (p.b === 0) {
          // 去程逐漸減速，到最遠處折返
          const far = Math.hypot(p.x - p.ox, p.y - p.oy) / p.a, k = Math.max(0.25, 1.15 - far); p.x += p.vx * k * dt; p.y += p.vy * k * dt;
          if (far >= 1 || p.age > 1.4) turnBack(w, p);
        } else {
          const dx = pl.x - p.x, dy = pl.y - p.y, d = Math.hypot(dx, dy) || 1, v = Math.hypot(p.vx, p.vy) * 1.25;
          if (d < v * dt + 16) { p.alive = false; p.src.cdT -= p.src.p.catchCd * p.src.s.cd; break; }
          p.x += (dx / d) * v * dt; p.y += (dy / d) * v * dt; p.ang = Math.atan2(dy, dx);
        }
        break;
      }
      case Motion.Hammer: { const t = Math.min(1, p.age / p.life), R = 26 + p.a * t; p.ang += p.angV * (1 - 0.5 * t) * dt; p.spin += dt * 13; p.x = pl.x + Math.cos(p.ang) * R; p.y = pl.y + Math.sin(p.ang) * R; break; }
      case Motion.Arc: p.vy += p.a * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.spin += dt * 14; break;
      case Motion.Boomerang: {
        const t = Math.min(1, p.age / p.life);
        if (t > 0.5 && p.b === 0) { p.b = 1; p.hitN = 0; }
        p.ang += p.angV * dt; p.spin += dt * 16;
        const R = p.a * Math.sin(Math.PI * t);
        p.x = pl.x + Math.cos(p.ang) * R; p.y = pl.y + Math.sin(p.ang) * R;
        break;
      }
      case Motion.Orbit: p.ang += p.angV * dt; { const g = Math.min(1, p.age / 0.25); p.x = pl.x + Math.cos(p.ang) * p.a * g; p.y = pl.y + Math.sin(p.ang) * p.a * g; } break;
      case Motion.Lob: { hits = false; const t = Math.min(1, p.age / p.life); p.x = p.ox + (p.tx - p.ox) * t; p.y = p.oy + (p.ty - p.oy) * t; p.z = Math.sin(Math.PI * t) * p.a; p.spin += dt * 9; break; }
      case Motion.Spiral: { const t = Math.min(1, p.age / p.life); p.ang += p.angV * dt; p.spin += dt * 18 * Math.sign(p.angV); const R = p.a * Math.sin(Math.PI * t); p.x = pl.x + Math.cos(p.ang) * R; p.y = pl.y + Math.sin(p.ang) * R; break; }
      case Motion.Sine: {
        const c = Math.cos(p.ang), s = Math.sin(p.ang);
        if (p.c === 1 && p.age > p.life / 2) { p.c = 2; p.hitN = 0; }
        const adv = p.c === 2 ? p.life - p.age : p.age, o = Math.sin(p.age * p.b + p.targetIdx) * p.a;
        p.x = p.ox + c * p.vx * adv - s * o; p.y = p.oy + s * p.vx * adv + c * o;
        break;
      }
      case Motion.Bounce: {
        p.x += p.vx * dt; p.y += p.vy * dt; p.spin += dt * 20;
        const o = w.map.hitsObstacle(p.x, p.y, p.r);
        // 空間行者的禁制與傳送門：飛輪碰到就消失，不反彈
        if (o?.kind === 'seal' || atGate(w, p)) { emit(w, 'shotBlock', p.x, p.y, Math.min(9, p.r)); p.alive = false; break; }
        if (o && separateCircleBox(p.x, p.y, p.r, o)) { p.x = sep.x; p.y = sep.y; const vn = p.vx * sep.nx + p.vy * sep.ny; if (vn < 0) { p.vx -= 2 * vn * sep.nx; p.vy -= 2 * vn * sep.ny; ramp(w, p); aimNext(w, p, 0); } }
        const L = pl.x - w.view.hw, R = pl.x + w.view.hw, T = pl.y - w.view.hh, B = pl.y + w.view.hh;
        if (p.x < L + p.r) { p.x = L + p.r; if (p.vx < 0) { p.vx = -p.vx; ramp(w, p); } } else if (p.x > R - p.r) { p.x = R - p.r; if (p.vx > 0) { p.vx = -p.vx; ramp(w, p); } }
        if (p.y < T + p.r) { p.y = T + p.r; if (p.vy < 0) { p.vy = -p.vy; ramp(w, p); } } else if (p.y > B - p.r) { p.y = B - p.r; if (p.vy > 0) { p.vy = -p.vy; ramp(w, p); } }
        break;
      }
      case Motion.Roll:
        p.x += p.vx * dt; p.y += p.vy * dt; p.spin += dt * 8;
        if (p.evolved && (p.b += dt) >= p.src.p.trail) { p.b = 0; const z = spawnZone(w, 'ember', p.x, p.y, p.r * 1.1, p.src.p.trailDur, p.src.s.dmg * 0.12, p.src); if (z) z.tick = 0.4; }
        break;
      case Motion.Flail: {
        // 角速度以正弦調變模擬鏈球慣性：快甩時半徑外張、慢擺時收回
        const osc = Math.sin(p.age * 2.1 + p.c);
        p.ang += p.angV * (1 + p.b * osc) * dt;
        // 錘頭主動伸向最近敵人的距離，不用跑動也打得到
        if ((p.targetUid = p.targetUid + 1) % 8 === 1) { const t = nearestEnemy(w, pl.x, pl.y, p.a * 1.7); p.tx = t ? clamp(Math.hypot(t.x - pl.x, t.y - pl.y) / p.a, 0.85, 1.5) : 1; }
        p.ty = clamp(p.ty + (p.tx - p.ty) * Math.min(1, dt * 5), 0.85, 1.5);
        const R = p.a * p.ty * (0.85 + 0.15 * osc) * Math.min(1, p.age / 0.3);
        p.x = pl.x + Math.cos(p.ang) * R; p.y = pl.y + Math.sin(p.ang) * R;
        break;
      }
      case Motion.Wall: p.x += p.vx * dt; p.y += p.vy * dt; break;
      case Motion.SpikeLine: hits = false; spikes(w, p, dt); break;
    }
    if (!p.alive) continue;
    if (flies(p) && blocked(w, p)) continue;
    if (hits && !pin) {
      hitCrates(w, p.x, p.y, p.r, p.dmg);
      collide(w, p);
      if (p.flags & F_CLEARSHOT) shield(w, p);
    }
    if (p.alive && p.age >= p.life) { p.alive = false; end(w, p); }
  }
}
const atGate = (w: World, p: Projectile): boolean => { const f = w.field, r = LEGEND_FX.walker.portalR + p.r * 0.5; return f.lock !== null && [f.portals, f.spent].some((l) => l.some((q) => (q.x - p.x) ** 2 + (q.y - p.y) ** 2 < r * r)); };
/** 沿途留下地面區域；b 為計時 */
function tail(w: World, p: Projectile, dt: number, kind: 'ember' | 'poison', every: number, r: number, dur: number, dmg: number): void {
  if ((p.b += dt) < every || w.zones.count > 300) return;
  p.b = 0; const z = spawnZone(w, kind, p.x, p.y, r, dur, p.src.s.dmg * dmg, p.src); if (z) z.tick = 0.4;
}
/** 聖盾／聖劍環：摧毀敵彈；超武反彈為飛劍 */
function shield(w: World, p: Projectile): void {
  const rf = p.src.p.reflect ?? 0;
  if (rf <= 0) { clearShots(w, p.src, p.x, p.y, p.r + 4); return; }
  clearShots(w, p.src, p.x, p.y, p.r + 6, (sx, sy, vx, vy) => {
    const t = nearestEnemy(w, sx, sy, 520), a = t ? Math.atan2(t.y - sy, t.x - sx) : Math.atan2(-vy, -vx);
    const q = spawnProjectile(w, 'holy_sword', Motion.Homing, sx, sy, Math.cos(a) * 560, Math.sin(a) * 560, p.src);
    if (q) { q.r = 10; q.dmg = p.dmg * rf; q.pierce = 3; q.life = 1.2; q.a = 6; q.kb = 90; q.flags = F_PROJ | F_PIERCE_SHIELD; }
  });
}
function spikes(w: World, p: Projectile, dt: number): void {
  const P = p.src.p;
  p.b -= dt;
  while (p.b <= 0 && p.c < P.steps) {
    p.b += P.stepGap; p.c++;
    p.x = p.ox + Math.cos(p.ang) * P.stepDist * p.c; p.y = p.oy + Math.sin(p.ang) * P.stepDist * p.c;
    emit(w, 'burst', p.x, p.y, p.r, p.c, 0, 0, 'spike');
    const buf = pushBuf(w), n = w.grid.query(p.x, p.y, p.r, buf);
    for (let i = 0; i < n; i++) {
      const e = w.enemies.items[buf[i]];
      if (!e.alive || seen(p, e.uid)) continue;
      remember(p, e.uid);
      const rush = e.state === EState.Dash || e.state === EState.Windup;
      if (rush && P.stop && e.role !== 'boss') stun(e, 0.6);
      hurtEnemy(w, e, p.dmg * (rush ? P.interrupt : 1), p.src, p.kb, Math.cos(p.ang), Math.sin(p.ang), F_PIERCE_SHIELD);
    }
    popBuf(w);
    hitCrates(w, p.x, p.y, p.r, p.dmg);
  }
  if (p.c >= P.steps) p.alive = false;
}
