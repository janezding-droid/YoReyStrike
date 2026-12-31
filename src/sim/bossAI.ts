/** 首領雙階段狀態機：招式由 config/bosses.ts 的 SkillSpec 資料驅動。 */
import { CAPS } from '../config/balance';
import { BOSS, ROSTER, type SkillSpec, tailOf } from '../config/bosses';
import { LEGEND_FX } from '../config/legends';
import type { BossRuntime, Enemy } from './contracts';
import { EState } from './contracts';
import { capOf } from './coop';
import { updateLegend } from './legendAI';
import { birdBar, birdDash } from './legendAI2';
import { TAU } from './math';
import { BOSS_SIGS } from '../config/bossSigs';
import { runSig } from './bossSigs';
import { ccTele, runCC } from './bossSkillsCC';
import { greyTick } from './grey';
import { AGGRO, BOSS_PRESS, BOSS_SHOT } from '../config/balance';
import { aggro, bossRamp, eased, foeDmg, press, react } from './threat';
import { bossShotSpeed, shotRing, spawnEnemy, spawnHazard, spawnShot, spawnTelegraph } from './spawn';
import { pickSpawnPos, spawnPos } from './waveDirector';
import { emit, type World } from './world';

interface Vec { x: number; y: number }

export function updateBoss(w: World, e: Enemy, nx: number, ny: number, d: number, dt: number, want: Vec): void {
  const rt = e.bossRt as BossRuntime;
  if (rt.guardT > 0) rt.guardT -= dt;
  greyTick(w, e, rt, dt);
  // 狂暴不打斷出招：等手上的招式（含藍技能）放完才轉階段，已亮出的預警照常結算
  if (rt.phase === 1 && rt.grey <= 0 && e.hp <= e.maxHp * BOSS.enrageAt && !rt.skill && !(rt.lg && rt.lg.blueT > 0)) {
    rt.phase = 2; rt.enraging = BOSS.enrageTime; rt.guardT = BOSS.enrageTime; rt.skill = null; rt.skillIdx = 0; rt.gapT = 0.2;
    e.state = EState.Cast;
    emit(w, 'bossRage', e.x, e.y, rt.order, 0, 0, 0, rt.def.name);
  }
  if (rt.enraging > 0) { rt.enraging -= dt; if (rt.enraging <= 0) e.state = EState.Chase; return; }
  if (rt.lg) { updateLegend(w, e, rt, nx, ny, d, dt, want, castRed); return; }
  if (!rt.skill) {
    e.state = EState.Chase; e.face = Math.atan2(ny, nx);
    if (hunt(w, e, rt, nx, ny, dt, want)) return;
    const keep = rt.def.mini === 'shot' ? 230 : 70, k = d > keep ? 1 : rt.def.mini === 'shot' && d < 150 ? -0.6 : 0;
    const sp = e.speed * (rt.phase === 2 ? BOSS.rageSpeed : 1);
    want.x = nx * sp * k; want.y = ny * sp * k;
    rt.gapT -= dt;
    volley(w, e, rt, d, dt, 1);
    if (rt.gapT <= 0) {
      rt.skill = nextSkill(rt); rt.step = 0; rt.stepT = 0; rt.skillT = 0; rt.ang = Math.atan2(ny, nx);
      e.state = EState.Cast; e.vx = e.vy = 0;
    }
    return;
  }
  rt.skillT += dt; rt.stepT += dt;
  // 狂暴後出招時也會穿插壓制射擊，招式與彈幕同時逼位
  if (rt.phase === 2) volley(w, e, rt, d, dt, 0.55);
  cur = rt.skill;
  const done = runSkill(w, e, rt, rt.skill, nx, ny, d, dt, want);
  cur = null;
  if (done) { rt.skill = null; rt.gapT = skillGap(w, rt); e.state = EState.Chase; }
}
/** 執行目前的紅技能；回傳 true 表示結束（地方傳奇共用） */
function castRed(w: World, e: Enemy, rt: BossRuntime, nx: number, ny: number, d: number, dt: number, want: Vec): boolean {
  cur = rt.skill; const done = runSkill(w, e, rt, rt.skill!, nx, ny, d, dt, want); cur = null; return done;
}
/** 首領離開畫面時不空放招式，改為全速追獵；太久追不上就從玩家前方重新登場。回傳 true 表示追獵中 */
export function hunt(w: World, e: Enemy, rt: BossRuntime, nx: number, ny: number, dt: number, want: Vec): boolean {
  const p = w.player, m = BOSS.huntMargin;
  if (Math.abs(e.x - p.x) < w.view.hw - m && Math.abs(e.y - p.y) < w.view.hh - m) { rt.offT = 0; return false; }
  rt.offT += dt;
  if (rt.offT > BOSS.huntMax && !w.pvp?.on) {
    rt.offT = 0;
    pickSpawnPos(w, e.r, (Math.atan2(p.fy, p.fx) + w.rng.range(-0.5, 0.5) + TAU) % TAU);
    e.x = e.px = spawnPos.x; e.y = e.py = spawnPos.y; e.vx = e.vy = e.kbx = e.kby = 0;
    w.grid.update(e.idx, e.x, e.y, e.r);
  }
  const sp = Math.max(e.speed, p.stats.moveSpeed * BOSS.huntSpeed);
  want.x = nx * sp; want.y = ny * sp;
  rt.gapT = Math.max(rt.gapT, BOSS.entryGap);
  return true;
}
/** 壓制射擊：先亮瞄準線，讀條完成才開火 */
function volley(w: World, e: Enemy, rt: BossRuntime, d: number, dt: number, rate: number): void {
  rt.volT -= dt * rate * eased(w, BOSS_PRESS.easeVolley);
  if (rt.volT > 0 || d < 90) return;
  rt.volT = BOSS_SHOT.volleyEvery / aggro(w);
  const t = spawnTelegraph(w, 'line', e.x, e.y, leadAngle(w, e, BOSS_SHOT.volleySpeed), 300, 16, Math.max(BOSS.minTele, BOSS_SHOT.volleyTele * react(w)), 0, e);
  if (t) t.volley = BOSS_SHOT.volleyN + (rt.phase === 2 ? Math.round(2 * bossRamp(w)) : 0) + Math.round(press(w) * 4);
}
/** 預判落點：玩家在 t 秒後的位置 */
const ahead = { x: 0, y: 0 };
function leadPoint(w: World, t: number): void { const p = w.player, dt = w.dt || 1 / 60; ahead.x = p.x + ((p.x - p.px) / dt) * t; ahead.y = p.y + ((p.y - p.py) / dt) * t; }
/** 預判射角：依玩家目前移動速度推估彈著點 */
function leadAngle(w: World, e: Enemy, speed: number, k = 1): number {
  const p = w.player, dt = w.dt || 1 / 60, sp = speed * bossShotSpeed(w), T = Math.min(BOSS_SHOT.leadMax, Math.hypot(p.x - e.x, p.y - e.y) / Math.max(60, sp)) * k;
  return Math.atan2(p.y + ((p.y - p.py) / dt) * T - e.y, p.x + ((p.x - p.px) / dt) * T - e.x);
}
const aimAhead = (w: World, e: Enemy, t: number): number => { leadPoint(w, t); return Math.atan2(ahead.y - e.y, ahead.x - e.x); };
const SIG_SPEC = new Map<string, SkillSpec>(Object.entries(BOSS_SIGS).map(([id, s]) => [id, { type: 'sig', stun: s.stun, slow: s.slow }]));
function nextSkill(rt: BossRuntime): SkillSpec {
  const { p1, p2 } = rt.def, turn = rt.skillIdx++, rage = rt.phase === 2;
  // 絕技：狂暴後第一招必出，之後每四招一次；第一階段從第三招起每四招一次
  if (turn % 4 === (rage ? 0 : 2)) return SIG_SPEC.get(rt.def.id)!;
  const i = turn - (rage ? Math.floor(turn / 4) + 1 : Math.floor((turn + 1) / 4));
  if (rt.phase === 1) { if (rt.cycle === 0) return p1[i % p1.length]; const all = i % 3 === 2 ? p2 : p1; return all[i % all.length]; }
  // 二階段：以狂暴招式為主，每輪穿插一招一階段招式
  const L = p2.length + 1, k = i % L;
  return k < p2.length ? p2[k] : p1[Math.floor(i / L) % p1.length];
}
/** 本招的控場屬性：經由下列包裝器套到預警、敵彈、危險區上 */
let cur: SkillSpec | null = null;
const tgC = (...a: Parameters<typeof spawnTelegraph>): ReturnType<typeof spawnTelegraph> => { const t = spawnTelegraph(...a); if (cur) ccTele(t, cur); return t; };
const shotC = (...a: Parameters<typeof spawnShot>): ReturnType<typeof spawnShot> => { const b = spawnShot(...a); if (b && cur) b.slow = cur.slow ?? 0; return b; };
const aimed = (b: ReturnType<typeof spawnShot>): void => { if (b && b.homing <= 0) b.homing = BOSS_SHOT.homing; };
const ringC = (w: World, vis: Parameters<typeof shotRing>[1], x: number, y: number, n: number, sp: number, dmg: number, o: Enemy | null, a0 = 0): void => shotRing(w, vis, x, y, n, sp, dmg, o, a0, cur?.slow ?? 0);
const hazC = (...a: Parameters<typeof spawnHazard>): ReturnType<typeof spawnHazard> => { const h = spawnHazard(...a); if (h && cur) h.slow = cur.slow ?? 0; return h; };
/** 出招間隔：二階段較短，且隨登場序號與後期攻勢縮短 */
const skillGap = (w: World, rt: BossRuntime): number => (rt.phase === 2 ? BOSS.gapP2 : BOSS.gapP1) * Math.max(AGGRO.bossGapMin, 1 - AGGRO.bossGapPerOrder * rt.order) / aggro(w) * eased(w, BOSS_PRESS.easeGap);
const scaleN = (w: World, rt: BossRuntime, n: number): number => Math.round(n * (1 + BOSS.cyclePower * rt.cycle + press(w) * BOSS_PRESS.count));

/** 回傳 true 表示招式結束 */
function runSkill(w: World, e: Enemy, rt: BossRuntime, s: SkillSpec, nx: number, ny: number, d: number, dt: number, want: Vec): boolean {
  let D = rt.def.dmg * (rt.foe || foeDmg(w));
  const p = w.player, tele = Math.max(BOSS.minTele, (s.tele ?? 0.8) * react(w)), ang = Math.atan2(ny, nx);
  /** 後期攻勢：範圍更大、傷害更高 */
  const P = press(w), wide = 1 + P * BOSS_PRESS.area; D *= (1 + P * BOSS_PRESS.dmg) * eased(w, 0.86);
  const slamD = BOSS.slamDmg * D, shotD = BOSS.shotDmg * D * (s.dmg ?? 1), n = s.n ?? 1;
  /** 只在進入第 k 步的首個 tick 執行 */
  const enter = rt.step;
  const fire = (next: number): void => { rt.step = next; rt.stepT = 0; };
  switch (s.type) {
    case 'cage': case 'lead': case 'frost': case 'chain': return runCC(w, e, rt, s, tele, slamD, ang);
    case 'sig': return runSig(w, e, rt, s, tele, slamD, shotD, ang);
    case 'charge': {
      const i = Math.floor(enter / 3), sub = enter % 3, len = s.len ?? 500, speed = s.speed ?? 700;
      if (i >= n) return true;
      if (sub === 0) {
        const zig = s.zig ? (i % 2 ? -s.zig : s.zig) : 0;
        rt.ang = (zig ? ang : aimAhead(w, e, tele * BOSS_PRESS.lead * bossRamp(w))) + zig;
        // 廚餘飛鳥：第三次衝刺往背離前兩次轉折點的一側偏，讓三道毒霧把玩家圍在三角形裡
        if (rt.def.id === 'bird') { if (i % 3 === 1) { rt.memX = e.x; rt.memY = e.y; } else if (i % 3 === 2) rt.ang = ang + LEGEND_FX.bird.trap * (Math.cos(ang) * (rt.memY - e.y) - Math.sin(ang) * (rt.memX - e.x) > 0 ? -1 : 1); } if (rt.def.id === 'bird') birdBar(w, e, rt, tele, len / speed, slamD);
        e.face = rt.ang; e.state = EState.Windup;
        const t = tgC(w, 'line', e.x, e.y, rt.ang, len + e.r, s.w ?? e.r * 1.7, tele, 0, e);
        if (t) t.arrow = true;
        fire(enter + 1);
      } else if (sub === 1) {
        if (rt.stepT >= tele) { e.state = EState.Dash; e.dashX = Math.cos(rt.ang); e.dashY = Math.sin(rt.ang); e.dashSpd = speed; if (rt.def.id === 'bird') birdDash(w, e, rt); emit(w, 'dash', e.x, e.y, rt.ang); fire(enter + 1); }
      } else if (rt.stepT >= len / speed) { e.state = EState.Recover; e.vx = e.vy = 0; fire(enter + 1); }
      return false;
    }
    case 'slam': case 'mortar': case 'pools': {
      const gap = s.gap ?? (s.type === 'slam' ? 0.4 : 0.09), total = s.type === 'slam' ? n + Math.round(P * 3) : scaleN(w, rt, n), spread = s.spread ?? 0;
      while (rt.step < total && rt.skillT >= rt.step * gap) {
        const i = rt.step++;
        // 隔發預判走向：一直往同方向跑也躲不掉
        let x = p.x, y = p.y; if (i % 2 === 1 || rt.phase === 2 && i % 3 === 0) { leadPoint(w, tele * BOSS_PRESS.lead * bossRamp(w)); x = ahead.x; y = ahead.y; }
        if (s.at === 'self') { x = e.x; y = e.y; const a = ang + (i - (n - 1) / 2) * 0.9; x += Math.cos(a) * spread; y += Math.sin(a) * spread; }
        else if (i > 0 && spread > 0) { const a = w.rng.angle(), r = Math.sqrt(w.rng.next()) * spread; x += Math.cos(a) * r; y += Math.sin(a) * r; }
        const t = tgC(w, 'circle', x, y, 0, (s.r ?? 80) * wide, 0, tele, slamD * (s.type === 'slam' ? 1 : 0.85), e);
        if (t) { t.burstN = s.burst ?? 0; t.burstSpd = 190; t.hazard = s.type === 'pools' ? s.dur ?? 3 : s.hazard ?? 0; }
      }
      e.face = ang;
      return rt.skillT >= total * gap + tele * 0.8;
    }
    case 'cross': {
      if (enter === 0) { rt.ang = ang; for (let i = 0; i < n; i++) tgC(w, 'line', e.x, e.y, ang + (i / n) * TAU, s.len ?? 420, (s.w ?? 50) * wide, tele, slamD, e); fire(1); }
      return rt.stepT >= tele + 0.25 && rt.step === 1;
    }
    case 'array': {
      const sets = s.zig ? 2 : 1, g = s.gap ?? 90, len = s.len ?? 800;
      if (enter < sets && (enter === 0 || rt.stepT >= tele * 0.75)) {
        const a = ang + (enter ? Math.PI / 2 : 0), c = Math.cos(a), sn = Math.sin(a);
        for (let i = 0; i < n; i++) { const o = (i - (n - 1) / 2) * g; tgC(w, 'line', p.x - c * len / 2 - sn * o, p.y - sn * len / 2 + c * o, a, len, (s.w ?? 36) * wide, tele, slamD, e); }
        fire(enter + 1);
      }
      return rt.step >= sets && rt.stepT >= tele + 0.2;
    }
    case 'snipe': {
      const g = s.gap ?? 0.4;
      while (rt.step < n && rt.skillT >= rt.step * g) { rt.step++; tgC(w, 'line', e.x, e.y, aimAhead(w, e, tele * (rt.step % 2 ? 0.2 : BOSS_PRESS.lead * bossRamp(w))), s.len ?? 900, (s.w ?? 26) * wide, tele, slamD * 1.1, e); }
      e.face = ang;
      return rt.skillT >= n * g + tele;
    }
    case 'sweep': {
      const g = s.gap ?? 0.7;
      while (rt.step < n && rt.skillT >= rt.step * g) { const i = rt.step++; tgC(w, 'sector', e.x, e.y, ang + (i % 2 ? Math.PI * 0.75 : 0), (s.r ?? 200) * wide, s.arc ?? 2.4, tele, slamD, e); }
      return rt.skillT >= n * g + tele;
    }
    case 'quake': {
      const g = 0.42, W = s.w ?? 80;
      while (rt.step < n + 1 && rt.skillT >= rt.step * g) {
        const i = rt.step++;
        if (i === 0) tgC(w, 'circle', e.x, e.y, 0, W + e.r * 0.5, 0, tele, slamD, e);
        else tgC(w, 'donut', e.x, e.y, 0, W * (i + 1) + e.r * 0.5, W * i + e.r * 0.5, tele, slamD, e);
      }
      return rt.skillT >= (n + 1) * g + tele * 0.6;
    }
    case 'push': case 'pull': {
      const g = s.gap ?? 0.5;
      while (rt.step < n && rt.skillT >= rt.step * g) {
        rt.step++;
        const t = s.type === 'push' ? tgC(w, 'circle', e.x, e.y, 0, s.r ?? 220, 0, tele, slamD * 0.7, e) : tgC(w, 'line', e.x, e.y, ang, s.len ?? 560, s.w ?? 40, tele, slamD * 0.8, e);
        if (t) { t.pull = s.type === 'push' ? -900 : 1500; t.arrow = s.type === 'pull'; }
      }
      return rt.skillT >= n * g + tele;
    }
    case 'fan': case 'ring': {
      const waves = s.waves ?? 1, g = s.type === 'fan' ? 0.3 : 0.5, arc = s.arc ?? 1;
      if (enter === 0) {
        if (s.type === 'fan') { rt.ang = leadAngle(w, e, s.speed ?? 200, 0.6); tgC(w, 'sector', e.x, e.y, rt.ang, 190, arc + 0.25, tele, 0, e); } else tgC(w, 'circle', e.x, e.y, 0, e.r + 46, 0, tele, 0, e);
        if (s.type === 'ring') rt.ang = ang;
        fire(1);
      } else if (rt.stepT >= (enter === 1 ? tele : g) && enter <= waves) {
        const vis = s.vis ?? 'orb', sp = s.speed ?? 200, cnt = scaleN(w, rt, n);
        if (s.type === 'fan') {
          const a0 = enter === 1 ? rt.ang : leadAngle(w, e, sp, enter % 2 ? 0 : 1);
          for (let i = 0; i < cnt; i++) { const b = shotC(w, vis, e.x, e.y, a0 + (cnt > 1 ? (i / (cnt - 1) - 0.5) * arc : 0), sp, shotD, e, vis === 'stone' ? 11 : 7); if (b) b.homing = s.homing ?? 0; }
        } else {
          const a0 = rt.ang + (s.spin ?? Math.PI / cnt) * enter;
          if (s.homing) for (let i = 0; i < cnt; i++) { const b = shotC(w, vis, e.x, e.y, a0 + (i / cnt) * TAU, sp, shotD, e, 9); if (b) b.homing = s.homing; }
          else ringC(w, vis, e.x, e.y, cnt, sp, shotD, e, a0);
          // 環形彈在遠處縫隙很大：補上瞄準玩家去向的三發，逼玩家換方向
          const la = leadAngle(w, e, sp * 1.15);
          const na = bossRamp(w) < 0.5 ? 3 : BOSS_SHOT.ringAimed;
          for (let i = 0; i < na; i++) aimed(shotC(w, vis, e.x, e.y, la + (i - (na - 1) / 2) * 0.16, sp * 1.15, shotD, e, 8));
        }
        emit(w, 'shot', e.x, e.y, 1, 0, 0, 0, vis);
        fire(enter + 1);
      }
      return rt.step > waves && rt.stepT >= 0.3;
    }
    case 'spiral': {
      if (enter === 0) { tgC(w, 'circle', e.x, e.y, 0, e.r + 46, 0, tele, 0, e); rt.ang = ang; fire(1); return false; }
      if (enter === 1) { if (rt.stepT >= tele) fire(2); return false; }
      const every = 0.12;
      while (rt.stepT >= (rt.step - 2) * every && rt.stepT < (s.dur ?? 2.5)) {
        const a = rt.ang + (rt.step - 2) * every * (s.spin ?? 2);
        ringC(w, s.vis ?? 'orb', e.x, e.y, n, s.speed ?? 180, shotD, e, a);
        if ((rt.step & 3) === 0) { emit(w, 'shot', e.x, e.y, 1, 0, 0, 0, 'orb'); aimed(shotC(w, s.vis ?? 'orb', e.x, e.y, leadAngle(w, e, 230), 230, shotD, e, 8)); }
        rt.step++;
      }
      return rt.stepT >= (s.dur ?? 2.5) + 0.3;
    }
    case 'gapwall': {
      const waves = s.waves ?? 1, gap = s.gap ?? 3;
      if (enter === 0) { tgC(w, 'sector', e.x, e.y, ang, 230, 1.9, tele, 0, e); fire(1); }
      else if (enter <= waves && rt.stepT >= (enter === 1 ? tele : 0.9)) {
        const ang = leadAngle(w, e, s.speed ?? 190, 0.7), c = Math.cos(ang), sn = Math.sin(ang), hole = 2 + w.rng.int(Math.max(1, n - gap - 4));
        for (let i = 0; i < n; i++) if (i < hole || i >= hole + gap) { const o = (i - (n - 1) / 2) * 30; shotC(w, s.vis ?? 'orb', e.x - sn * o, e.y + c * o, ang, s.speed ?? 190, shotD, e, 9); }
        emit(w, 'shot', e.x, e.y, 1, 0, 0, 0, 'orb');
        fire(enter + 1);
      }
      return rt.step > waves && rt.stepT >= 0.3;
    }
    case 'blades': {
      if (enter === 0) { tgC(w, 'donut', e.x, e.y, 0, (s.r ?? 130) + 14, (s.r ?? 130) - 14, tele, 0, e); fire(1); }
      else if (enter === 1 && rt.stepT >= tele) {
        const c = scaleN(w, rt, n);
        for (let i = 0; i < c; i++) { const b = shotC(w, s.vis ?? 'orb', e.x, e.y, 0, 0, shotD, e, 8, s.dur ?? 4); if (b) { b.orbitR = s.r ?? 130; b.orbitA = (i / c) * TAU; b.turn = s.spin ?? 1.6; } }
        fire(2);
      }
      return rt.step === 2 && rt.stepT > 0.3;
    }
    case 'beam': {
      const len = s.len ?? 450;
      if (enter === 0) { rt.ang = ang + Math.PI / n; for (let i = 0; i < n; i++) tgC(w, 'line', e.x, e.y, rt.ang + (i / n) * TAU, len, (s.w ?? 30) * 1.2, tele, 0, e); fire(1); }
      else if (enter === 1 && rt.stepT >= tele) {
        for (let i = 0; i < n; i++) { const h = hazC(w, 'beam', e.x, e.y, (s.w ?? 30) / 2, s.dur ?? 3, slamD * 0.8, e); if (h) { h.len = len; h.ang = rt.ang + (i / n) * TAU; h.spin = s.spin ?? 0.5; } }
        fire(2);
      }
      return rt.step === 2 && rt.stepT >= (s.dur ?? 3);
    }
    case 'guard': {
      if (enter === 0) { rt.guardT = s.dur ?? 3; fire(1); }
      else if (rt.stepT >= 0.75) { tgC(w, 'circle', e.x, e.y, 0, e.r + 30, 0, 0.4, 0, e); ringC(w, 'orb', e.x, e.y, scaleN(w, rt, n), s.speed ?? 190, shotD, e, rt.step * 0.4); fire(rt.step + 1); }
      want.x = nx * e.speed * 0.5; want.y = ny * e.speed * 0.5;
      return rt.skillT >= (s.dur ?? 3);
    }
    case 'orbit': {
      const R = s.r ?? 0, sp = s.speed ?? 200, dur = s.dur ?? 3;
      if (enter === 0) { tgC(w, 'circle', e.x, e.y, 0, R > 0 ? R : e.r + 40, 0, tele, 0, e); fire(1); return false; }
      if (enter === 1) {
        if (rt.stepT < tele) return false;
        if (R > 0) { const h = hazC(w, 'pool', e.x, e.y, R, dur, slamD * 0.7, e); if (h) h.spin = 1; }
        fire(2);
      }
      e.face += dt * (R > 0 ? 14 : 0);
      if (R > 0) { want.x = nx * sp; want.y = ny * sp; }
      else { const k = d > 260 ? 0.6 : d < 200 ? -0.6 : 0; want.x = (-ny + nx * k) * sp; want.y = (nx + ny * k) * sp; e.face = ang; }
      if (rt.stepT >= (rt.step - 1) * 0.5) {
        if (R > 0) ringC(w, 'stone', e.x, e.y, n, 200, shotD, e, rt.step * 0.5);
        else for (let i = -1; i <= 1; i++) shotC(w, 'bolt', e.x, e.y, ang + i * 0.22, 250, shotD, e);
        rt.step++;
      }
      return rt.stepT >= dur;
    }
    case 'summon': {
      if (enter === 0) { tgC(w, 'circle', e.x, e.y, 0, e.r + 60, 0, tele, 0, e); fire(1); }
      else if (enter === 1 && rt.stepT >= tele) {
        const pool = w.wave.defeated;
        for (let i = 0; i < n && w.enemies.count < capOf(w) + CAPS.eventSlack; i++) {
          const a = ang + Math.PI / 2 + (i / n) * TAU, x = e.x + Math.cos(a) * 90, y = e.y + Math.sin(a) * 90;
          if (s.who === 'exBoss') { let q = (pool.length ? pool[w.rng.int(pool.length)] : w.rng.int(Math.max(1, rt.order))) % ROSTER; while (tailOf(q) >= 0) q--; spawnEnemy(w, 'heavy', x, y, 'exElite', 0, q); }
          else spawnEnemy(w, s.who ?? 'shield', x, y, 'normal', 0);
        }
        fire(2);
      }
      return rt.step === 2 && rt.stepT > 0.2;
    }
  }
}
