/** 第二批地方傳奇：廚餘飛鳥（毒霧、綠色炸彈、死亡自爆）與空間行者（結界、紅藍互換斬擊、傳送門）。 */
import { LEGEND_FX } from '../config/legends';
import { EState, type BossRuntime, type Enemy, type LegendRt } from './contracts';
import { killEnemy } from './combat';
import { COOP } from '../config/coop';
import { idle, mateOf, moveSelf, rtOf, say } from './coop';
import { actAs, placeMates, unact } from './coopHost';
import { PLAYER } from '../config/balance';
import { cancelTelegraphs } from './enemyAttacks';
import { raiseWalls } from './voidWalls';
import { TAU } from './math';
import { confine } from './movement';
import { shotRing, spawnHazard, spawnShot, spawnTelegraph } from './spawn';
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
export function birdPop(w: World): void { const F = LEGEND_FX.bird, p = w.player; if (w.coop?.down) return; p.hp = Math.max(1, p.hp - F.pop); w.stats.damageTaken += F.pop; w.field.splats.push({ x: p.x, y: p.y }); if (w.field.splats.length > 12) w.field.splats.shift(); emit(w, 'splat', p.x, p.y); }
/** 站上傳送門就換到另一座 */
export function portals(w: World, dt: number): void {
  const F = LEGEND_FX.walker, f = w.field, p = w.player; if (f.portals.length < 2) return; if (f.portT > 0) { f.portT -= dt; return; }
  for (let k = 0; k < 2; k++) if (Math.hypot(p.x - f.portals[k].x, p.y - f.portals[k].y) < F.portalR) { const q = f.portals[1 - k], x = p.x, y = p.y; p.x = p.px = q.x; p.y = p.py = q.y; f.portT = F.portalCd; emit(w, 'warp', x, y, p.x, p.y); break; }
}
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
  if (Math.hypot(e.x - L.hx, e.y - L.hy) >= F.gasGap) { spawnHazard(w, 'gas', e.x, e.y, F.gasR, F.gasDur, 0, e); L.hx = e.x; L.hy = e.y; }
  if (rt.phase === 2) return false;
  // 未狂暴：繞著玩家飛，每 5 秒連丟三顆
  e.state = EState.Chase; e.face = Math.atan2(ny, nx);
  const k = d > F.keep + 40 ? 1 : d < F.keep - 40 ? -0.7 : 0, side = 0.75, far = Math.abs(e.x - p.x) > w.view.hw - 40 || Math.abs(e.y - p.y) > w.view.hh - 40, sp = far ? Math.max(e.speed, p.stats.moveSpeed * 1.1) : e.speed; want.x = (nx * k - ny * side) * sp; want.y = (ny * k + nx * side) * sp;
  if (L.b > 0) {
    if ((L.cd -= dt) <= 0) { L.b--; L.cd = L.b > 0 ? F.gap : F.every - F.gap * (F.shots - 1); const s = spawnShot(w, 'bomb', e.x, e.y, Math.atan2(p.y - e.y, p.x - e.x), F.speed, dmg, e, 11, 4); if (s) s.fuse = true; emit(w, 'shot', e.x, e.y, 1, 0, 0, 0, 'bomb'); }
  } else if ((L.cd -= dt) <= 0) { L.b = F.shots; L.cd = 0; }
  return true;
}
const inside = (w: World, o: Vec, m: number): void => { const K = w.field.lock!; o.x = Math.max(K.x - K.hw + m, Math.min(K.x + K.hw - m, o.x)); o.y = Math.max(K.y - K.hh + m, Math.min(K.y + K.hh - m, o.y)); };
/** 合作：把禁制傳給隊友 */
export const packWalls = (w: World): number[][] => w.map.seals.map((o) => [Math.round(o.x * 10) / 10, Math.round(o.y * 10) / 10, o.hw, o.hh, o.v]);
/** 結界張開：場內的小怪與精英直接消失（不給經驗），場外的停下並收回還沒打完的招式 */
function expel(w: World): void {
  const K = w.field.lock!; let n = 0;
  for (const e of w.enemies.live) { if (!e.alive || e.role === 'boss') continue; cancelTelegraphs(w, e.uid); if (Math.abs(e.x - K.x) > K.hw || Math.abs(e.y - K.y) > K.hh) continue; e.alive = false; if (n++ < 24) emit(w, 'warp', e.x, e.y, e.x, e.y - 6); }
  for (const s of w.shots.live) if (!s.heavy) s.alive = false;
}
function openRealm(w: World, e: Enemy, L: LegendRt): void {
  const f = w.field, p = w.player, v = { ...w.view };
  // 合作：全隊一起被關進來，畫面以最小的螢幕為準
  if (w.coop) { for (const m of w.mates) { v.hw = Math.min(v.hw, m.vw); v.hh = Math.min(v.hh, m.vh); } const s = w.coop.cur, c = w.coop.side; say(w, { k: 'gather', x: Math.round(p.x), y: Math.round(p.y), s, q: 1 }); unact(w); if (s !== c) moveSelf(w, p.x, p.y, COOP.gatherR, (c / COOP.max) * TAU); placeMates(w, p.x, p.y, s); actAs(w, s); }
  const rocks = w.map.within({ x: p.x, y: p.y, hw: v.hw, hh: v.hh });
  f.lock = { x: p.x, y: p.y, hw: v.hw, hh: v.hh }; w.map.clearBox({ x: p.x, y: p.y, hw: v.hw, hh: v.hh });
  const s = w.rng.chance(0.5) ? 1 : -1; f.portals = [{ x: p.x - v.hw * 0.62, y: p.y - s * v.hh * 0.5 }, { x: p.x + v.hw * 0.62, y: p.y + s * v.hh * 0.5 }];
  raiseWalls(w, rocks); if (w.coop) say(w, { k: 'seal', l: packWalls(w) }); expel(w);
  L.gate = 1; L.a = LEGEND_FX.walker.first; L.cd = LEGEND_FX.walker.skillFirst; L.b = 0; inside(w, e, e.r); emit(w, 'warp', e.x, e.y, p.x, p.y);
}
/** gate：1＝等待、4＝舉刀（先藍後紅）、2＝藍斬讀條、3＝紅斬讀條；L.a 倒數；L.seq 決定輪到哪一招 */
export function walkerAct(w: World, e: Enemy, rt: BossRuntime, L: LegendRt, nx: number, ny: number, d: number, dt: number, want: Vec, dmg: number): void {
  const F = LEGEND_FX.walker, p = w.player, f = w.field;
  if (!f.lock) openRealm(w, e, L);
  const K = f.lock!; if (!w.coop && (K.hw !== w.view.hw || K.hh !== w.view.hh)) { K.hw = w.view.hw; K.hh = w.view.hh; w.map.clearBox({ ...K }); } // 轉向或縮放視窗
  if (w.coop) { const s = w.coop.cur; unact(w); if (!idle(w)) portals(w, dt); actAs(w, s); } else portals(w, dt);
  inside(w, e, e.r * 0.6); L.a -= dt;
  if (L.gate === 1) {
    e.state = EState.Chase; e.face = Math.atan2(ny, nx); const k = d > F.keep ? 1 : 0; want.x = nx * e.speed * k; want.y = ny * e.speed * k;
    if (L.a > 0) { if (L.a > F.quiet && (L.cd -= dt) <= 0) { L.cd = rt.phase === 2 ? F.skillRage : F.skillEvery; walkerSkill(w, e, L, nx, ny, dmg); } return; }
    // 舉刀前收回自己還在飛的彈，站定才安全
    for (const s of w.shots.live) if (s.ownerUid === e.uid) s.alive = false; if (w.coop) rtOf(w).wipe.push([e.uid, 1]);
    L.gate = 4; L.a += F.raise; L.b = e.face;
  } else if (L.gate === 4) { L.b = Math.atan2(ny, nx); if (L.a <= 0) {
    const x0 = e.x, y0 = e.y;
    if (L.seq++ % 2 === 0) { e.x = p.x + p.fx * F.front; e.y = p.y + p.fy * F.front; inside(w, e, e.r); if (Math.hypot(e.x - p.x, e.y - p.y) < F.front * 0.6) { e.x = p.x - p.fx * F.front; e.y = p.y - p.fy * F.front; inside(w, e, e.r); } e.px = e.x; e.py = e.y; emit(w, 'warp', x0, y0, e.x, e.y); }
    else { const x1 = p.x, y1 = p.y; let a = e.face; for (let i = 0; i < 8; i++) { const q = { x: e.x + Math.cos(a) * F.front, y: e.y + Math.sin(a) * F.front }, r = { ...q }; inside(w, r, F.pad); if (Math.hypot(r.x - q.x, r.y - q.y) < 1 && !w.map.hitsObstacle(q.x, q.y, PLAYER.radius + 2)) break; a += TAU / 8; } p.x = p.px = e.x + Math.cos(a) * F.front; p.y = p.py = e.y + Math.sin(a) * F.front; p.pushX = p.pushY = 0; confine(w); f.portT = F.portalCd; if (w.coop?.me) { say(w, { k: 'tp', x: Math.round(p.x), y: Math.round(p.y) }, w.coop.cur); const m = mateOf(w, w.coop.cur); if (m) { m.x = m.px = m.tx = p.x; m.y = m.py = m.ty = p.y; m.vx = m.vy = 0; } } emit(w, 'warp', x1, y1, p.x, p.y); }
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
