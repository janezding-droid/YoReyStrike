/** 首領專屬絕技：十二種幾何圖案。一律先預警、讀條完才結算，並留有可躲的空隙。 */
import { BOSS, type SkillSpec } from '../config/bosses';
import { BOSS_SIGS } from '../config/bossSigs';
import { ccTele } from './bossSkillsCC';
import type { BossRuntime, Enemy } from './contracts';
import { TAU } from './math';
import { bossRamp, foeDmg } from './threat';
import { spawnHazard, spawnShot, spawnTelegraph } from './spawn';
import { emit, type World } from './world';

type Tg = Parameters<typeof spawnTelegraph>;
/** 回傳 true 表示絕技結束 */
export function runSig(w: World, e: Enemy, rt: BossRuntime, s: SkillSpec, tele0: number, slamD: number, shotD: number, ang: number): boolean {
  const D = BOSS_SIGS[rt.def.id], p = w.player, T = rt.skillT, rage = rt.phase === 2, tele = Math.max(0.55, tele0 * 1.15), dmg = slamD * 0.85 * (0.7 + 0.3 * bossRamp(w));
  /** 前期首領數量較少，狂暴後加量 */
  const N = (n: number): number => Math.max(3, Math.round(n * (0.6 + 0.4 * bossRamp(w)) * (rage ? 1.1 : 0.85)));
  const tg = (shape: Tg[1], x: number, y: number, a: number, r: number, wd: number, dur: number, d: number): ReturnType<typeof spawnTelegraph> => { const t = spawnTelegraph(w, shape, x, y, a, r, wd, dur, d, e); ccTele(t, s); return t; };
  /** 穿過 (x,y) 的一條線，兩端各 half 長 */
  const through = (x: number, y: number, a: number, half: number, wd: number, dur: number, d = dmg): ReturnType<typeof spawnTelegraph> => tg('line', x - Math.cos(a) * half, y - Math.sin(a) * half, a, half * 2, wd, dur, d);
  const shoot = (a: number, sp: number, r = 8): void => { const b = spawnShot(w, D.vis ?? 'orb', e.x, e.y, a, sp, shotD, e, r); if (b) b.slow = s.slow ?? 0; };
  if (rt.step === 0) {
    emit(w, 'sig', e.x, e.y, rt.order, 0, parseInt(D.color.slice(1), 16), 0, D.name);
    rt.memX = p.x; rt.memY = p.y; rt.ang = ang; rt.step = 1; e.face = ang;
  }
  const X = rt.memX, Y = rt.memY, k = rt.step - 1;
  /** 依時間逐一執行第 k 項，間隔 gap */
  const seq = (n: number, gap: number, fn: (i: number) => void): boolean => { while (rt.step - 1 < n && rt.skillT >= (rt.step - 1) * gap) { fn(rt.step - 1); rt.step++; } return rt.step - 1 >= n; };
  switch (D.kind) {
    case 'phantom': { // 四面八方的殘影依序穿過玩家去向
      const n = N(D.n), g = rage ? 0.17 : 0.24;
      seq(n, g, (i) => { const dt = w.dt || 1 / 60, L = i % 2 ? tele * 0.45 : 0, t = through(p.x + ((p.x - p.px) / dt) * L, p.y + ((p.y - p.py) / dt) * L, rt.ang + i * 2.4, 440, 46, tele); if (t) t.arrow = true; });
      return T >= n * g + tele + 0.15;
    }
    case 'star': { // 星芒陣：連線劃過後，頂點與中心引爆
      const n = D.n, R = 220, skip = n % 2 ? (n - 1) / 2 : n / 2 - 1;
      const vx = (i: number): number => X + Math.cos(rt.ang + (i / n) * TAU) * R, vy = (i: number): number => Y + Math.sin(rt.ang + (i / n) * TAU) * R;
      if (k === 0) { for (let i = 0; i < n; i++) { const x = vx(i), y = vy(i), dx = vx(i + skip) - x, dy = vy(i + skip) - y; tg('line', x, y, Math.atan2(dy, dx), Math.hypot(dx, dy), 26, tele, dmg * 0.8); } rt.step = 2; }
      else if (k === 1 && T >= tele * 0.75) { for (let i = 0; i < n; i++) tg('circle', vx(i), vy(i), 0, 66, 0, tele, dmg); if (rage) tg('circle', X, Y, 0, 92, 0, tele + 0.15, dmg); rt.step = 3; }
      return k >= 2 && T >= tele * 1.8 + 0.3;
    }
    case 'clock': { // 指針橫掃一圈，跟著轉就能躲
      const n = D.n, g = 0.115, hands = rage ? 2 : 1;
      seq(n, g, (i) => { for (let h = 0; h < hands; h++) tg('sector', e.x, e.y, rt.ang + Math.PI * 0.5 + ((i / n) * TAU) / hands + (h * TAU) / hands, 480, (TAU / n / hands) * 1.08, tele, dmg); });
      return T >= n * g + tele;
    }
    case 'chess': { // 棋盤格交替崩落
      const c = 118, rounds = D.n + (rage ? 1 : 0), g = tele * 0.8 + 0.12, ox = Math.round(X / c) * c, oy = Math.round(Y / c) * c;
      seq(rounds, g, (i) => { for (let a = -3; a <= 3; a++) for (let b = -2; b <= 2; b++) if (((a + b + i) & 1) === 0) tg('line', ox + a * c - c / 2 + 4, oy + b * c, 0, c - 8, c - 8, tele, dmg); });
      return T >= rounds * g + tele * 0.5;
    }
    case 'flower': { // 花瓣彈幕：彈速隨角度起伏
      const waves = rage ? 4 : 3, cnt = N(34);
      if (k === 0) { tg('circle', e.x, e.y, 0, e.r + 60, 0, tele, 0); rt.step = 2; return false; }
      while (rt.step - 2 < waves && T >= tele + (rt.step - 2) * 0.5) { const i = rt.step++ - 2; for (let q = 0; q < cnt; q++) { const a = (q / cnt) * TAU, m = Math.abs(Math.cos((D.n * a) / 2)); shoot(a + rt.ang + i * 0.3, 105 + 125 * m); } emit(w, 'shot', e.x, e.y, 1, 0, 0, 0, 'orb'); }
      return T >= tele + waves * 0.5;
    }
    case 'helix': { // 雙股反向螺旋
      const dur = rage ? 3 : 2.3, every = 0.1;
      if (k === 0) { tg('circle', e.x, e.y, 0, e.r + 60, 0, tele, 0); rt.step = 2; return false; }
      while (T - tele >= (rt.step - 2) * every && T - tele < dur) { const i = rt.step++ - 2; for (let h = 0; h < D.n; h++) { const b = (h / D.n) * TAU; shoot(rt.ang + b + i * 0.27, 175); shoot(rt.ang + b - i * 0.27, 175); } if (i % 5 === 0) { shoot(ang, 215); emit(w, 'shot', e.x, e.y, 1, 0, 0, 0, 'orb'); } }
      return T >= tele + dur + 0.2;
    }
    case 'arena': { // 火環圍場，圈內連砸
      const R = 265, n = D.n, hits = rage ? 6 : 4;
      if (k === 0) { tg('donut', X, Y, 0, R + 30, R - 26, tele, dmg * 0.6); rt.step = 2; return false; }
      if (k === 1) { if (T < tele) return false; for (let i = 0; i < n; i++) spawnHazard(w, 'pool', X + Math.cos((i / n) * TAU) * R, Y + Math.sin((i / n) * TAU) * R, 34, tele * 1.2 + hits * 0.42, BOSS.hazardDmg * foeDmg(w), e); rt.step = 3; return false; }
      while (rt.step - 3 < hits && T >= tele + (rt.step - 3) * 0.42) { const i = rt.step++ - 3; tg('circle', p.x, p.y, 0, i === hits - 1 ? 118 : 78, 0, tele * 0.95, dmg); }
      return T >= tele * 1.9 + hits * 0.42;
    }
    case 'starfall': { // 隕星沿螺旋外擴
      const n = N(D.n), g = 0.065;
      seq(n, g, (i) => { for (let h = 0; h < (rage ? 2 : 1); h++) { const a = rt.ang + h * Math.PI + i * 0.82, r = 18 + i * (rage ? 19 : 16); const t = tg('circle', X + Math.cos(a) * r, Y + Math.sin(a) * r, 0, 54, 0, tele, dmg * 0.9); if (t && i % 6 === 5) t.hazard = 1.6; } });
      return T >= n * g + tele;
    }
    case 'guillotine': { // 平行斬線由一側掃到另一側
      const n = D.n, g = 0.12, passes = rage ? 2 : 1, c = Math.cos(rt.ang), sn = Math.sin(rt.ang);
      seq(n * passes, g, (i) => { const q = i % n, dir = i >= n ? -1 : 1, o = (q - (n - 1) / 2) * 92 * dir + (i >= n ? 46 : 0); through(X + c * o, Y + sn * o, rt.ang + Math.PI / 2, 520, 50, tele, dmg); });
      return T >= n * passes * g + tele;
    }
    case 'wings': { // 兩翼合斬 → 前後夾擊，每輪轉向
      const n = D.n - (rage ? 0 : 1), g = tele * 0.72 + 0.12;
      seq(n, g, (i) => { const a = rt.ang + (i * Math.PI) / 2 + (i > 1 ? Math.PI / 4 : 0); for (const q of [Math.PI / 2, -Math.PI / 2]) tg('sector', e.x, e.y, a + q, 430, 1.62, tele, dmg); });
      return T >= n * g + tele * 0.5;
    }
    case 'vortex': { // 先把人往中心扯，再由內而外炸開
      const n = D.n - (rage ? 0 : 1);
      if (k === 0) { const t = tg('donut', e.x, e.y, 0, 440, 130, tele, dmg * 0.3); if (t) { t.pull = 1350; t.stun = 0; } rt.step = 2; return false; }
      if (T < tele * 0.8) return false;
      while (rt.step - 2 < n && T >= tele * 0.8 + (rt.step - 2) * 0.42) { const i = rt.step++ - 2; if (i === 0) tg('circle', e.x, e.y, 0, 165, 0, tele * 0.95, dmg); else tg('donut', e.x, e.y, 0, 165 + i * 105, 165 + (i - 1) * 105, tele * 0.95, dmg); }
      return T >= tele * 1.8 + n * 0.42;
    }
    case 'judge': { // 十字天罰隨玩家轉動，交點補一擊
      const n = N(D.n), g = 0.42;
      seq(n, g, (i) => { const a = rt.ang + i * 0.52; through(p.x, p.y, a, 380, 38, tele); through(p.x, p.y, a + Math.PI / 2, 380, 38, tele); if (rage && i === n - 1) tg('circle', p.x, p.y, 0, 130, 0, tele + 0.35, dmg); });
      return T >= n * g + tele;
    }
  }
}
