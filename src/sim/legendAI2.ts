/** 第二批地方傳奇：廚餘飛鳥（毒霧、綠色炸彈、死亡自爆）與空間行者（結界、紅藍互換斬擊、傳送門）。 */
import { LEGEND_FX } from '../config/legends';
import { BOSS } from '../config/bosses';
import { EState, type EnemyShot, type BossRuntime, type Enemy, type LegendRt } from './contracts';
import { killEnemy } from './combat';
import { COOP } from '../config/coop';
import { idle, mateOf, moveSelf, say } from './coop';
import { actAs, eligible, placeMates, unact } from './coopHost';
import { moveBot } from './bots';
import { PLAYER } from '../config/balance';
import { cancelTelegraphs, puff } from './enemyAttacks';
import { addSeal, raiseWalls } from './voidWalls';
import { fillGates, portals, settleGates, tellSeals } from './voidGates';
import { TAU } from './math';
import { confine } from './movement';
import { shotRing, spawnShot, spawnTelegraph } from './spawn';
import { emit, type World } from './world';

interface Vec { x: number; y: number }
const DYING = 9;
/** 廚餘飛鳥倒下後的俯衝自爆階段：不能被鎖定也打不到 */
export const dying = (e: Enemy): boolean => e.bossRt?.lg?.gate === DYING && e.bossRt.def.id === 'bird';
export function startDive(w: World, e: Enemy): boolean {
  const L = e.bossRt!.lg!; if (L.gate === DYING) return false;
  L.gate = DYING; L.a = -1; e.hp = 1; e.bossRt!.skill = null; e.bossRt!.phase = 2; e.bossRt!.enraging = 0; e.frozen = false; e.slowT = 0; e.state = EState.Chase; e.stunT = 0; e.kbx = e.kby = 0; cancelTelegraphs(w, e.uid);
  for (const s of w.shots.live) if (s.ownerUid === e.uid) s.alive = false;
  emit(w, 'toast', e.x, e.y, 0, 0, 0, 0, '廚餘飛鳥撲過來了！'); return true;
}
/** 撲到頭上自爆：固定扣血但不致死 */
export function birdPop(w: World): void { const F = LEGEND_FX.bird, p = w.player; if (w.coop?.down || w.pvp?.alt) return; p.hp = Math.max(1, p.hp - F.pop); w.stats.damageTaken += F.pop; w.field.splats.push({ x: p.x, y: p.y }); if (w.field.splats.length > 12) w.field.splats.shift(); emit(w, 'splat', p.x, p.y); }
/** 回傳 true＝這個 tick 已處理完；false＝交給一般招式流程（狂暴後的衝刺） */
export function birdAct(w: World, e: Enemy, rt: BossRuntime, L: LegendRt, nx: number, ny: number, d: number, dt: number, want: Vec, dmg: number): boolean {
  const F = LEGEND_FX.bird, p = w.player;
  if (L.gate === DYING) {
    e.vx = e.vy = 0; e.stunT = 0;
    if (L.a < 0) { const s = Math.min(d, F.dive * dt); e.x += nx * s; e.y += ny * s; if (d <= 26) L.a = 0; return true; }
    // 貼在頭上膨脹，跟著玩家移動，躲不掉
    e.x = p.x; e.y = p.y - 14; L.a += dt;
    if (L.a < F.fuse) return true;
    if (w.coop?.me) say(w, { k: 'pop' }, w.coop.cur); else birdPop(w); killEnemy(w, e, null); return true;
  }
  if (Math.hypot(e.x - L.hx, e.y - L.hy) >= F.gasGap) { puff(w, e.x, e.y, F.gasR, F.gasDur, e); L.hx = e.x; L.hy = e.y; }
  if (rt.phase === 2) {
    // 狂暴：接連衝刺，每 5 秒再往四周丟一圈
    if ((L.cd -= dt) <= 0) { L.cd = F.every; for (let i = 0; i < F.ring; i++) toss(w, e, e.face + (i / F.ring) * TAU, dmg); }
    return false;
  }
  // 未狂暴：繞著玩家飛，每 5 秒連丟三顆，丟完接一輪衝刺
  if (rt.skill) { L.cd -= dt; return false; } if (L.gate === 1 && (rt.gapT -= dt) <= 0) { L.gate = 0; rt.skill = rt.def.p1[0]; rt.step = 0; rt.stepT = rt.skillT = 0; e.vx = e.vy = 0; return false; }
  e.state = EState.Chase; e.face = Math.atan2(ny, nx);
  const k = d > F.keep + 40 ? 1 : d < F.keep - 40 ? -0.7 : 0, side = 0.75, far = Math.abs(e.x - p.x) > w.view.hw - 40 || Math.abs(e.y - p.y) > w.view.hh - 40, sp = far ? Math.max(e.speed, p.stats.moveSpeed * 1.1) : e.speed; want.x = (nx * k - ny * side) * sp; want.y = (ny * k + nx * side) * sp;
  if (L.b > 0) {
    if ((L.cd -= dt) <= 0) { L.b--; L.cd = L.b > 0 ? F.gap : F.every - F.gap * (F.shots - 1); toss(w, e, Math.atan2(p.y - e.y, p.x - e.x), dmg); if (L.b === 0) { L.gate = 1; rt.gapT = F.dashGap; } }
  } else if ((L.cd -= dt) <= 0) { L.b = F.shots; L.cd = 0; }
  return true;
}
/** 丟出一顆毒彈：飛到衝刺距離的 reach 倍才爆炸 */
function toss(w: World, e: Enemy, a: number, dmg: number): EnemyShot | null { const s = spawnShot(w, 'bomb', e.x, e.y, a, LEGEND_FX.bird.speed, dmg, e, 11, 4); if (s) { s.fuse = true; const rt = e.bossRt!; s.life = ((rt.phase === 2 ? rt.def.p2 : rt.def.p1)[0].len! * LEGEND_FX.bird.reach) / Math.max(1, Math.hypot(s.vx, s.vy)); } emit(w, 'shot', e.x, e.y, 1, 0, 0, 0, 'bomb'); return s; }
/** 每次衝刺出去的瞬間朝玩家丟兩顆 */
export function birdDash(w: World, e: Enemy, rt: BossRuntime): void { const F = LEGEND_FX.bird, p = w.player, a = Math.atan2(p.y - e.y, p.x - e.x); for (let i = 0; i < F.dashShots; i++) toss(w, e, a + (i - (F.dashShots - 1) / 2) * F.dashFan, BOSS.shotDmg * rt.foe * 1.6); }
const inside = (w: World, o: Vec, m: number): void => { const K = w.field.lock!; o.x = Math.max(K.x - K.hw + m, Math.min(K.x + K.hw - m, o.x)); o.y = Math.max(K.y - K.hh + m, Math.min(K.y + K.hh - m, o.y)); };
/** 結界張開：場內的小怪與精英直接消失（不給經驗），場外的停下並收回還沒打完的招式 */
function expel(w: World): void {
  const K = w.field.lock!; let n = 0;
  for (const e of w.enemies.live) { if (!e.alive || e.role === 'boss') continue; cancelTelegraphs(w, e.uid); if (Math.abs(e.x - K.x) > K.hw || Math.abs(e.y - K.y) > K.hh) continue; e.alive = false; if (n++ < 24) emit(w, 'warp', e.x, e.y, e.x, e.y - 6); }
  for (const s of w.shots.live) if (!s.heavy) s.alive = false;
}
function openRealm(w: World, e: Enemy, L: LegendRt): void {
  // 結界以真人為中心，不會把大家拉到人機身邊
  if (w.coop && mateOf(w, w.coop.cur)?.bot) { const s = eligible(w).find((k) => !mateOf(w, k)?.bot); if (s !== undefined) actAs(w, s); }
  const f = w.field, p = w.player, v = { ...w.view };
  // 合作：全隊一起被關進來，畫面以最小的螢幕為準
  if (w.coop) { for (const m of w.mates) { v.hw = Math.min(v.hw, m.vw); v.hh = Math.min(v.hh, m.vh); } const s = w.coop.cur, c = w.coop.side; say(w, { k: 'gather', x: Math.round(p.x), y: Math.round(p.y), s, q: 1 }); unact(w); if (s !== c) moveSelf(w, p.x, p.y, COOP.gatherR, (c / COOP.max) * TAU); placeMates(w, p.x, p.y, s); actAs(w, s); }
  const rocks = w.map.within({ x: p.x, y: p.y, hw: v.hw, hh: v.hh });
  f.lock = { x: p.x, y: p.y, hw: v.hw, hh: v.hh }; w.map.clearBox({ x: p.x, y: p.y, hw: v.hw, hh: v.hh });
  f.portals = []; f.spent = [];
  raiseWalls(w, rocks); fillGates(w); tellSeals(w); expel(w);
  L.gate = 1; L.a = LEGEND_FX.walker.first; L.cd = LEGEND_FX.walker.skillFirst; L.b = 0; inside(w, e, e.r); emit(w, 'warp', e.x, e.y, p.x, p.y);
}
/** 傳送後在原處留下一塊禁制 */
function trace(w: World, x: number, y: number): void {
  if (w.coop) { const s = w.coop.cur; unact(w); addSeal(w, x, y); actAs(w, s); } else addSeal(w, x, y); tellSeals(w);
}
/** 把玩家傳到面前。正前方是禁制時偏轉角度，取旋轉最小的空位；整圈都不行就換距離，再不行就不傳 */
function pullIn(w: World, e: Enemy): void {
  const F = LEGEND_FX.walker, p = w.player, f = w.field, K = f.lock!, x0 = p.x, y0 = p.y, m = F.pad, spot = { x: 0, y: 0 }; let ok = false;
  for (const reach of [F.front, F.front * 1.3, F.front * 0.75, F.front * 1.7]) {
    for (let i = 0; i < 24 && !ok; i++) {
      const a = e.face + (i & 1 ? 1 : -1) * Math.ceil(i / 2) * (TAU / 24), x = e.x + Math.cos(a) * reach, y = e.y + Math.sin(a) * reach;
      if (Math.abs(x - K.x) > K.hw - m || Math.abs(y - K.y) > K.hh - m || w.map.hitsObstacle(x, y, PLAYER.radius + 3)) continue; spot.x = x; spot.y = y; ok = true;
    }
    if (ok) break;
  }
  if (!ok) return;
  if (w.coop) { pullAll(w, spot.x, spot.y); trace(w, x0, y0); return; }
  p.x = p.px = spot.x; p.y = p.py = spot.y; p.pushX = p.pushY = 0; confine(w); f.portT = F.portalCd;
  emit(w, 'warp', x0, y0, p.x, p.y); trace(w, x0, y0);
}
/** 合作：站著的每一位（含人機）都被拉到同一點 */
function pullAll(w: World, x: number, y: number): void {
  const C = w.coop!, s = C.cur, body = w.player; body.x = body.px = x; body.y = body.py = y; body.pushX = body.pushY = 0; unact(w); const me = w.player, x0 = me.x, y0 = me.y;
  if (!C.down) { me.x = me.px = x; me.y = me.py = y; me.pushX = me.pushY = 0; confine(w); w.field.portT = LEGEND_FX.walker.portalCd; if (s !== C.side) emit(w, 'warp', x0, y0, me.x, me.y); }
  for (const m of w.mates) { if (m.down) continue; if (m.bot) moveBot(w, m.side, x, y); else say(w, { k: 'tp', x: Math.round(x), y: Math.round(y) }, m.side); m.x = m.px = m.tx = x; m.y = m.py = m.ty = y; m.vx = m.vy = 0; if (m.body) { m.body.x = x; m.body.y = y; } }
  actAs(w, s);
}
/** gate：1＝等待、4＝舉刀（先藍後紅）、2＝藍斬讀條、3＝紅斬讀條；L.a 倒數；L.seq 決定輪到哪一招 */
export function walkerAct(w: World, e: Enemy, rt: BossRuntime, L: LegendRt, nx: number, ny: number, d: number, dt: number, want: Vec, dmg: number): void {
  const F = LEGEND_FX.walker, p = w.player, f = w.field;
  if (!f.lock) { openRealm(w, e, L); return; }
  const K = f.lock!; if (!w.coop && (K.hw !== w.view.hw || K.hh !== w.view.hh)) { K.hw = w.view.hw; K.hh = w.view.hh; w.map.clearBox({ ...K }); } // 轉向或縮放視窗
  if (w.coop) { const s = w.coop.cur; unact(w); if (!idle(w)) portals(w, dt); settleGates(w); actAs(w, s); } else { portals(w, dt); settleGates(w); }
  inside(w, e, e.r * 0.6); L.a -= dt;
  if (L.gate === 1) {
    e.state = EState.Chase; e.face = Math.atan2(ny, nx); const k = d > F.keep ? 1 : 0; want.x = nx * e.speed * k; want.y = ny * e.speed * k;
    if (L.a > 0) { if (L.a > F.quiet && (L.cd -= dt) <= 0) { L.cd = rt.phase === 2 ? F.skillRage : F.skillEvery; walkerSkill(w, e, L, nx, ny, dmg); } return; }
    L.gate = 4; L.a += F.raise; L.b = e.face;
  } else if (L.gate === 4) { L.b = Math.atan2(ny, nx); if (L.a <= 0) {
    const x0 = e.x, y0 = e.y;
    if (L.seq++ % 2 === 0) { e.x = p.x + p.fx * F.front; e.y = p.y + p.fy * F.front; inside(w, e, e.r); if (Math.hypot(e.x - p.x, e.y - p.y) < F.front * 0.6) { e.x = p.x - p.fx * F.front; e.y = p.y - p.fy * F.front; inside(w, e, e.r); } e.px = e.x; e.py = e.y; emit(w, 'warp', x0, y0, e.x, e.y); trace(w, x0, y0); }
    else pullIn(w, e);
    L.gate = 2; L.a = F.blue; L.b = Math.atan2(p.y - e.y, p.x - e.x); slash(w, e, L.b, F.blue, dmg, true);
  } } else if (L.gate === 2 && L.a <= 0) { L.gate = 3; L.a = F.red; slash(w, e, L.b, F.red, dmg, false); }
  else if (L.gate === 3 && L.a <= 0) { L.gate = 1; L.a = F.every - F.raise - F.blue - F.red; L.cd = F.skillFirst; }
  if (L.gate > 1) { e.state = EState.Cast; e.vx = e.vy = 0; e.face = L.b; }
}
/** 兩次斬擊之間的一般招式：三道斬線 → 彈環（會穿過傳送門）→ 腳下與四周的裂隙。都在斬擊開始前結算完 */
function walkerSkill(w: World, e: Enemy, L: LegendRt, nx: number, ny: number, dmg: number): void {
  const F = LEGEND_FX.walker, p = w.player, k = (L.n = (L.n ?? -1) + 1) % 3, a = Math.atan2(ny, nx);
  if (k === 0) for (let i = -1; i <= 1; i++) spawnTelegraph(w, 'line', e.x, e.y, a + i * 0.42, F.fanLen, F.fanW, 0.8 + Math.abs(i) * 0.2, dmg * 0.8, e);
  else if (k === 1) { shotRing(w, 'orb', e.x, e.y, F.orbs, F.orbSpd, dmg * 0.45, e, a); emit(w, 'shot', e.x, e.y, 1, 0, 0, 0, 'orb'); }
  else for (let i = 0; i < F.rifts; i++) { const b = w.rng.angle(), r = i ? w.rng.range(90, 230) : 0, q = { x: p.x + Math.cos(b) * r, y: p.y + Math.sin(b) * r }; inside(w, q, 20); const t = spawnTelegraph(w, 'circle', q.x, q.y, 0, F.riftR, 0, 0.9 + (i % 3) * 0.12, dmg * 0.8, e); if (t && !i) t.pull = -160; }
}
/** 扇形內外同時讀條，一紅一藍 */
function slash(w: World, e: Enemy, ang: number, dur: number, dmg: number, blueIn: boolean): void {
  const F = LEGEND_FX.walker;
  for (const inv of [false, true]) { const t = spawnTelegraph(w, 'sector', e.x, e.y, ang, F.r, F.arc, dur, dmg, e); if (t) { t.inv = inv; t.blue = inv !== blueIn; } }
  emit(w, 'sig', e.x, e.y, 0, 1, blueIn ? 0x4aa8ff : 0xff4a3a, 0, '');
}
// ── 愛上雷神 ──
/** 跳在空中：不會被暈住、碰不到人、身邊沒有失血領域 */
export const aloft = (e: Enemy): boolean => e.bossRt?.def.id === 'thor' && e.bossRt.lg?.gate === 1;
/** 起跳瞄準目標當下的位置，落地秒殺範圍內的人並震開其他人 → 衝刺兩次 → 再起跳。回傳 true＝這個 tick 已處理完 */
export function thorAct(w: World, e: Enemy, rt: BossRuntime, L: LegendRt, nx: number, ny: number, d: number, dt: number, want: Vec): boolean {
  const F = LEGEND_FX.thor, p = w.player;
  if (L.gate === 1) {
    L.a -= dt; L.blueT = Math.max(0.01, L.a); const k = Math.min(1, 1 - L.a / F.air); e.x = L.hx + (rt.memX - L.hx) * k; e.y = L.hy + (rt.memY - L.hy) * k; e.vx = e.vy = e.kbx = e.kby = 0; e.state = EState.Cast; if (Math.abs(rt.memX - L.hx) > 1) e.face = Math.atan2(rt.memY - L.hy, rt.memX - L.hx);
    if (L.a > 0) return true;
    L.gate = 0; L.blueT = 0; const s = rt.phase === 2 ? rt.def.p2 : rt.def.p1; rt.skill = s[0]; rt.step = 0; rt.stepT = rt.skillT = 0; rt.ang = e.face; L.b = 1; return true;
  }
  if (rt.skill) return false;
  if (L.b === 1) { L.b = 0; rt.gapT = F.gap; }
  e.state = EState.Chase; e.face = Math.atan2(ny, nx); const go = d > 150 ? 1 : 0; want.x = nx * e.speed * go; want.y = ny * e.speed * go;
  if ((rt.gapT -= dt) > 0) return true;
  L.gate = 1; L.a = F.air; L.hx = e.x; L.hy = e.y; rt.memX = p.x; rt.memY = p.y; e.state = EState.Cast; want.x = want.y = 0;
  const t = spawnTelegraph(w, 'circle', p.x, p.y, 0, F.r, 0, F.air, F.kill, e); if (t) t.blast = F.blast; emit(w, 'dash', e.x, e.y, e.face); return true;
}
