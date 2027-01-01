/** 敵群主迴圈：狀態、兵種 AI、軟分離、防卡牆滑動、接觸傷害。 */
import { ENEMY, PLAYER } from '../config/balance';
import { BOSS, bossDefAt } from '../config/bosses';
import { ENEMIES, EX_BOSS } from '../config/enemies';
import { LEGEND_FX } from '../config/legends';
import { updateBoss } from './bossAI';
import type { Enemy } from './contracts';
import { EState } from './contracts';
import { F_NOCRIT, hurtEnemy, hurtPlayer, lockOver, tickStatus } from './combat';
import { legendAura } from './legendAI';
import { cancelTelegraphs, foeMul } from './enemyAttacks';
import { angDiff, clamp } from './math';
import { kbDecay, resolveMap, sep } from './movement';
import { foeName, shotRing, spawnShot, spawnTelegraph } from './spawn';
import { pickSpawnPos, spawnPos } from './waveDirector';
import { aggro, react } from './threat';
import { aloft, dying } from './legendAI2';
import { curseSpeed } from './pvp';
import { arenaAim, arenaBack } from './pvpLegends';
import { actAs, pickTarget, unact } from './coopHost';
import { emit, popBuf, pushBuf, type World } from './world';

/** AI 意圖輸出（目標速度） */
const want = { x: 0, y: 0 };

/** only：只更新符合條件的敵人（決鬥場上的地方傳奇；獵場凍結） */
export function updateEnemies(w: World, dt: number, only: ((e: Enemy) => boolean) | null = null): void {
  const C = w.coop, me = w.player, decay = kbDecay(dt), steer = 1 - Math.exp(-ENEMY.steer * dt), curse = curseSpeed(w), K = w.field.lock;
  const far = Math.hypot(w.view.hw, w.view.hh) * 2 * ENEMY.recycleDist, count = w.enemies.live.length;
  w.wave.archers = 0; w.wave.cavalry = 0;
  for (let i = 0; i < count; i++) {
    const e = w.enemies.live[i];
    if (!e.alive || (only && !only(e))) continue;
    e.px = e.x; e.py = e.y;
    // 空間行者的結界外：整個時停
    if (K && e.role !== 'boss' && (Math.abs(e.x - K.x) > K.hw || Math.abs(e.y - K.y) > K.hh)) { e.vx = e.vy = 0; continue; }
    // 死前鎖血：倒數不受暈眩與距離影響，時間一到就真正倒下
    { const L = e.bossRt?.lg; if (L && !e.tide) legendAura(w, e, L, dt); if (L?.lockT && (L.lockT = Math.max(0, L.lockT - dt)) === 0 && lockOver(w, e)) continue; }
    if (e.dieAt > 0 && w.time >= e.dieAt) { e.alive = false; cancelTelegraphs(w, e.uid); emit(w, 'warp', e.x, e.y, e.x, e.y - 6); continue; }
    if (dying(e) || aloft(e)) { e.stunT = 0; e.frozen = false; }
    tickStatus(w, e, dt);
    if (!e.alive) continue;
    if (e.def.ai === 'archer') w.wave.archers++; else if (e.def.ai === 'cavalry') w.wave.cavalry++;
    // 合作：以這隻敵人的目標當作「玩家」來思考，想完就換回自己
    if (C) { const s = pickTarget(w, e, dt); actAs(w, s < 0 ? C.side : s); } else if (only) arenaAim(w, e, dt);
    const p = w.player; let dx = p.x - e.x, dy = p.y - e.y, d = Math.hypot(dx, dy) || 1;
    if (!only && !e.phantom && !(e.bossRt?.lg && (e.bossRt.lg.split > 0 || e.mass > 1e5)) && d > (e.role === 'boss' ? BOSS.retreatDist : far) && e.state !== EState.Dash) {
      // 落後太遠：回收到視野外圈，避免玩家甩開後形同消失
      pickSpawnPos(w, e.r);
      e.x = e.px = spawnPos.x; e.y = e.py = spawnPos.y; e.kbx = e.kby = 0;
      w.grid.update(e.idx, e.x, e.y, e.r);
      dx = p.x - e.x; dy = p.y - e.y; d = Math.hypot(dx, dy) || 1;
    }
    want.x = want.y = 0; if (e.tide) e.speed = PLAYER.speed * (w.coop || w.pvp ? LEGEND_FX.tide.speed : LEGEND_FX.tide.solo); // 以玩家的基礎速度計，不隨加速改變
    if (e.stunT > 0) {
      if (e.state === EState.Windup || e.state === EState.Cast) { e.state = EState.Chase; e.atkCd = 1; cancelTelegraphs(w, e.uid); }
      else if (e.state === EState.Dash && e.role !== 'boss') e.state = EState.Recover;
    } else if (e.phantom) e.vx = e.vy = 0;
    else if (e.role === 'boss') updateBoss(w, e, dx / d, dy / d, d, dt, want);
    else think(w, e, dx / d, dy / d, d, dt);
    if (C) unact(w); else if (only) arenaBack(w);
    if (!e.alive) continue;

    const dashing = e.state === EState.Dash && e.stunT <= 0;
    if (dashing) { e.vx = e.dashX * e.dashSpd; e.vy = e.dashY * e.dashSpd; }
    else {
      const sl = (e.slowT > 0 ? e.slowMul : 1) * curse;
      e.vx += (want.x * sl - e.vx) * steer; e.vy += (want.y * sl - e.vy) * steer;
      if (e.stunT > 0) { e.vx = 0; e.vy = 0; }
      separate(w, e, dt);
    }
    e.x += (e.vx + e.kbx) * dt; e.y += (e.vy + e.kby) * dt;
    e.kbx *= decay; e.kby *= decay;
    if (e.shoveT > 0) e.shoveT -= dt;
    if (e.r < ENEMY.obstacleIgnoreR && e.role !== 'boss' && resolveMap(w.map, e.x, e.y, e.r)) {
      e.x = sep.x; e.y = sep.y;
      const vn = e.vx * sep.nx + e.vy * sep.ny;
      if (e.shoveT > 0 && e.kbx * sep.nx + e.kby * sep.ny < -40 && e.shoveSrc) {
        e.shoveT = 0;
        hurtEnemy(w, e, e.shoveDmg, e.shoveSrc, 0, 0, 0, F_NOCRIT);
        emit(w, 'burst', e.x, e.y, e.r + 14, 0, 0, 0, 'crush');
        if (!e.alive) continue;
      }
      if (vn < 0) {
        // 法向速度歸零，並沿切線繞行（方向由目前切線分量或個體奇偶決定，避免正面卡死）
        const tx = -sep.ny, ty = sep.nx, vt = e.vx * tx + e.vy * ty;
        const dir = Math.abs(vt) > 8 ? Math.sign(vt) : e.uid & 1 ? 1 : -1;
        const sp = Math.max(Math.abs(vt), Math.hypot(e.vx, e.vy) * 0.85);
        e.vx = tx * dir * sp; e.vy = ty * dir * sp;
        e.x += e.vx * dt * 0.6; e.y += e.vy * dt * 0.6;
        if (dashing) { e.state = EState.Recover; e.stateT = 0.6; }
      }
    }
    // 結界內的首領不會衝出畫面
    if (K && e.role === 'boss' && Math.abs(e.x - K.x) < K.hw + 90 && Math.abs(e.y - K.y) < K.hh + 90) { e.x = clamp(e.x, K.x - K.hw + e.r, K.x + K.hw - e.r); e.y = clamp(e.y, K.y - K.hh + e.r, K.y + K.hh - e.r); }
    if (!Number.isFinite(e.x) || !Number.isFinite(e.y)) { e.x = p.x + 500; e.y = p.y; e.vx = e.vy = e.kbx = e.kby = 0; }
    w.grid.update(e.idx, e.x, e.y, e.r);
    if (e.touchCd <= 0 && !dying(e) && !aloft(e) && e.stunT <= 0 && e.shoveT <= 0) {
      const rr = e.r + PLAYER.radius - 3;
      if ((me.x - e.x) ** 2 + (me.y - e.y) ** 2 < rr * rr) {
        e.touchCd = ENEMY.hitIframeTouch;
        hurtPlayer(w, e.dmg * (dashing ? 1.5 * foeMul(e) : 1) * (e.burnT > 0 || e.poisonT > 0 || e.bleedT > 0 ? 1 - me.stats.ex.weaken : 1), e.x, e.y, false, foeName(e));
      }
    }
  }
}
function separate(w: World, e: Enemy, dt: number): void {
  const buf = pushBuf(w);
  const n = w.grid.query(e.x, e.y, e.r * ENEMY.separationRadiusMul, buf);
  let sx = 0, sy = 0, c = 0;
  for (let i = 0; i < n && c < 10; i++) {
    const o = w.enemies.items[buf[i]];
    if (o === e || !o.alive) continue;
    let dx = e.x - o.x, dy = e.y - o.y;
    let d = Math.hypot(dx, dy);
    const min = e.r + o.r;
    if (d >= min) continue;
    if (d < 0.01) { dx = e.uid & 1 ? 1 : -1; dy = e.uid & 2 ? 1 : -1; d = 1.414; }
    const k = ((min - d) / min) * Math.min(2, o.mass / e.mass);
    sx += (dx / d) * k; sy += (dy / d) * k; c++;
  }
  popBuf(w);
  if (c) { e.x += sx * ENEMY.separation * dt; e.y += sy * ENEMY.separation * dt; }
}
function turnTo(e: Enemy, ang: number, rate: number, dt: number): void { e.face += clamp(angDiff(ang, e.face), -rate * dt, rate * dt); }

function think(w: World, e: Enemy, nx: number, ny: number, d: number, dt: number): void {
  e.atkCd -= dt; e.stateT -= dt;
  const ang = Math.atan2(ny, nx);
  if (e.role === 'exElite' || e.role === 'exGrunt') { exThink(w, e, nx, ny, d, ang); return; }
  const P = e.def.p;
  switch (e.def.ai) {
    case 'swarm': e.face = ang; want.x = nx * e.speed; want.y = ny * e.speed; break;
    case 'shield': turnTo(e, ang, P.turn, dt); want.x = nx * e.speed; want.y = ny * e.speed; break;
    case 'cavalry':
      if (e.state === EState.Chase) {
        e.face = ang; want.x = nx * e.speed; want.y = ny * e.speed;
        if (e.atkCd <= 0 && d < P.trigger && d > 90) beginCharge(w, e, nx, ny, P.windup * react(w), P.dashLen, P.width);
      } else chargeStates(e, P.dashSpeed * Math.sqrt(aggro(w)), P.dashLen, P.recover / aggro(w), P.cd / aggro(w));
      break;
    case 'archer': {
      e.face = ang;
      if (e.state === EState.Windup) {
        if (e.stateT <= 0) {
          spawnShot(w, 'bolt', e.x, e.y, Math.atan2(e.dashY, e.dashX), P.shotSpeed, e.dmg, e, P.shotR);
          emit(w, 'shot', e.x, e.y, 0, 0, 0, 0, 'bolt');
          e.state = EState.Chase; e.atkCd = P.cd * w.rng.range(0.85, 1.2) / aggro(w);
        }
        break;
      }
      const k = d > P.range ? 1 : d < P.near ? -0.8 : 0, side = e.uid & 1 ? 0.35 : -0.35;
      want.x = (nx * k - ny * side * (k === 0 ? 1 : 0.3)) * e.speed; want.y = (ny * k + nx * side * (k === 0 ? 1 : 0.3)) * e.speed;
      if (e.atkCd <= 0 && d < P.range * 1.25 && e.silenceT <= 0) {
        const aim = P.aim * react(w);
        e.state = EState.Windup; e.stateT = aim; e.dashX = nx; e.dashY = ny;
        spawnTelegraph(w, 'line', e.x, e.y, ang, 130, 7, aim, 0, e);
      }
      break;
    }
    case 'heavy':
      if (e.state === EState.Cast) { if (e.stateT <= 0) { e.state = EState.Chase; e.atkCd = P.cd / aggro(w); } break; }
      e.face = ang; want.x = nx * e.speed; want.y = ny * e.speed;
      if (e.atkCd <= 0 && d < P.trigger) {
        const wu = P.windup * react(w);
        e.state = EState.Cast; e.stateT = wu + 0.25;
        spawnTelegraph(w, 'circle', e.x + nx * 46, e.y + ny * 46, ang, P.slamR, 0, wu, e.dmg * P.slamMul, e);
      }
      break;
  }
}
function beginCharge(w: World, e: Enemy, nx: number, ny: number, windup: number, len: number, width: number): void {
  e.state = EState.Windup; e.stateT = windup; e.dashX = nx; e.dashY = ny;
  const t = spawnTelegraph(w, 'line', e.x, e.y, Math.atan2(ny, nx), len, width, windup, 0, e);
  if (t) t.arrow = true; else e.state = EState.Chase;
}
function chargeStates(e: Enemy, speed: number, len: number, recover: number, cd: number): void {
  if (e.stateT > 0) return;
  if (e.state === EState.Windup) { e.state = EState.Dash; e.dashSpd = speed; e.stateT = len / speed; }
  else if (e.state === EState.Dash) { e.state = EState.Recover; e.stateT = recover; }
  else { e.state = EState.Chase; e.atkCd = cd; }
}
/** 降格舊王：保留代表性小招（縮水版紅線／紅圈／環彈），仍有完整預警 */
function exThink(w: World, e: Enemy, nx: number, ny: number, d: number, ang: number): void {
  const S = EX_BOSS.skill, mini = bossDefAt(e.boss).mini;
  if (e.state === EState.Chase) {
    e.face = ang; want.x = nx * e.speed; want.y = ny * e.speed;
    if (e.atkCd > 0 || d > S.trigger) return;
    if (e.role === 'exGrunt' && w.telegraphs.count > 40) { e.atkCd = 1.5; return; }
    const tele = S.windup * react(w), sc = e.role === 'exElite' ? 1 : 0.7;
    if (mini === 'charge') beginCharge(w, e, nx, ny, tele, S.dashLen * sc, S.width * sc);
    else {
      e.state = EState.Cast; e.stateT = tele;
      spawnTelegraph(w, 'circle', e.x, e.y, ang, mini === 'slam' ? S.slamR * sc + e.r : e.r + 10, 0, tele, mini === 'slam' ? e.dmg * 1.4 : 0, e);
    }
  } else if (mini === 'charge') chargeStates(e, S.dashSpeed, S.dashLen * (e.role === 'exElite' ? 1 : 0.7), 0.6, S.cd);
  else if (e.stateT <= 0) {
    if (mini === 'shot') shotRing(w, 'orb', e.x, e.y, e.role === 'exElite' ? S.shotN : 3, S.shotSpeed, ENEMIES.archer.dmg * (e.dmg / ENEMIES.serf.dmg) * 0.8, e, ang);
    e.state = EState.Chase; e.atkCd = (S.cd + w.rng.next() * 2) / aggro(w);
  }
}
