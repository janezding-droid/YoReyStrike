/** 進階首領招式：包圍、預判、冰霜、追擊。皆先預警、讀條完才結算；控場效果由預警／危險區帶入。 */
import { BOSS, type SkillSpec } from '../config/bosses';
import type { BossRuntime, Enemy } from './contracts';
import { TAU } from './math';
import { foeDmg } from './threat';
import { spawnHazard, spawnTelegraph } from './spawn';
import type { World } from './world';

/** 套上本招的控場屬性 */
export function ccTele(t: ReturnType<typeof spawnTelegraph>, s: SkillSpec): void {
  if (!t || t.dmg <= 0) return;
  t.stun = s.stun ?? 0; t.slow = s.slow ?? 0; t.slowT = BOSS.slowT;
}
/** 回傳 true 表示招式結束 */
export function runCC(w: World, e: Enemy, rt: BossRuntime, s: SkillSpec, tele: number, slamD: number, ang: number): boolean {
  const p = w.player, n = s.n ?? 1;
  switch (s.type) {
    case 'cage': {
      // 一圈紅圈圍住玩家，背向首領的方向留兩格缺口；中央稍晚落下重擊，逼玩家從缺口突圍
      if (rt.step === 0) {
        const R = s.r ?? 150, cnt = Math.max(6, n), rr = R * Math.sin(Math.PI / cnt) * 1.25, hole = ((ang + TAU) % TAU) / TAU * cnt;
        const h0 = Math.round(hole) % cnt, h1 = (h0 + 1) % cnt;
        for (let i = 0; i < cnt; i++) {
          if (i === h0 || i === h1) continue;
          const a = (i / cnt) * TAU, t = spawnTelegraph(w, 'circle', p.x + Math.cos(a) * R, p.y + Math.sin(a) * R, 0, rr, 0, tele, slamD * 0.7, e);
          ccTele(t, s);
        }
        rt.memX = p.x; rt.memY = p.y;
        rt.step = 1;
      } else if (rt.step === 1 && rt.skillT >= 0.3) {
        const t = spawnTelegraph(w, 'circle', rt.memX, rt.memY, 0, (s.r ?? 150) * 0.85, 0, tele + 0.1, slamD, e);
        ccTele(t, s); rt.step = 2;
      }
      return rt.step === 2 && rt.skillT >= tele + 0.6;
    }
    case 'lead': {
      // 依玩家目前速度預判讀條結束時的位置；玩家越快，落點越遠
      const g = s.gap ?? 0.35, dt = 1 / 60;
      while (rt.step < n && rt.skillT >= rt.step * g) {
        rt.step++;
        const vx = (p.x - p.px) / dt, vy = (p.y - p.py) / dt, k = tele * (s.spread ?? 0.9);
        const t = spawnTelegraph(w, 'circle', p.x + vx * k, p.y + vy * k, 0, s.r ?? 70, 0, tele, slamD * 0.9, e);
        ccTele(t, s);
      }
      e.face = ang;
      return rt.skillT >= n * g + tele;
    }
    case 'frost': {
      // 先標出大範圍冰霜區（落下後成為緩速地面），再於區內連續砸擊
      const dur = s.dur ?? 3.5, g = s.gap ?? 0.55;
      if (rt.step === 0) { spawnTelegraph(w, 'circle', p.x, p.y, 0, s.r ?? 240, 0, tele, 0, e); rt.memX = p.x; rt.memY = p.y; rt.step = 1; return false; }
      if (rt.step === 1) {
        if (rt.skillT < tele) return false;
        const h = spawnHazard(w, 'pool', rt.memX, rt.memY, s.r ?? 240, dur, BOSS.hazardDmg * foeDmg(w) * 0.35, e);
        if (h) h.slow = s.slow ?? 0.6;
        rt.step = 2; rt.stepT = 0;
      }
      while (rt.step - 2 < n && rt.stepT >= (rt.step - 2) * g) {
        rt.step++;
        const t = spawnTelegraph(w, 'circle', p.x, p.y, 0, 75, 0, Math.max(BOSS.minTele, tele * 0.8), slamD * 0.8, e);
        if (t) { t.stun = s.stun ?? 0; }
      }
      return rt.step - 2 >= n && rt.stepT >= n * g + tele;
    }
    case 'chain': {
      // 沿玩家軌跡連續落點，最後一擊範圍加大並帶控場
      const g = s.gap ?? 0.2;
      while (rt.step < n && rt.skillT >= rt.step * g) {
        const i = rt.step++, last = i === n - 1;
        const t = spawnTelegraph(w, 'circle', p.x, p.y, 0, (s.r ?? 60) * (last ? 1.8 : 1), 0, tele, slamD * (last ? 1 : 0.6), e);
        if (last) ccTele(t, s);
        else if (t) { t.slow = s.slow ?? 0; t.slowT = BOSS.slowT; }
      }
      return rt.skillT >= n * g + tele;
    }
    default: return true;
  }
}
