/** 對戰模式的純規則：時程、計分、名次、Elo。所有玩家用同一份房間資料各自推算，結果必定一致。 */
import { ELO, PVP, TIERS } from '../config/pvp';

export interface PvpUser { pid: string; name: string; elo: number; g: number; starter: string }
export interface PvpSnap {
  x: number; y: number; vx: number; vy: number; hp: number; lv: number; k: number; pw: number; sc: string; bl: number; inv: boolean; dead: number;
  /** 所在輪次；對各座位的累計傷害（換輪歸零）、累計派兵與詛咒次數 */
  /** 目前戰意 */ wl: number;
  cn: number; out: number[]; raid: number[]; curse: number[]; at: number;
}
export interface PvpRoom {
  kind: 'pvp'; state: 'pvpwait' | 'pvpopen' | 'ready' | 'gone'; n: number; created: number; seed: number; build: string; readyAt?: number;
  u: Record<string, PvpUser>; s?: Record<string, PvpSnap>;
  /** 約戰把第 k 輪提前到的時刻 */ ch?: Record<string, number>;
  /** 各輪各座位的結果值：存活＝1000＋剩餘生命%，倒下＝撐了幾秒 */ r?: Record<string, Record<string, number>>;
  /** 離開或離線的座位 */ q?: Record<string, boolean>;
  /** 結算名次（座位依序），由第一個完成的人寫入 */ res?: number[];
}
export const sidesOf = (d: PvpRoom): number[] => Array.from({ length: d.n }, (_, i) => i);
/** 各輪決鬥的開始時刻 */
export function clashTimes(d: PvpRoom, startAt: number): number[] {
  const out: number[] = [];
  for (let k = 0; k < PVP.rounds; k++) {
    const prev = k ? out[k - 1] + PVP.clash : startAt, base = prev + (k ? PVP.hunt : PVP.firstHunt), call = d.ch?.[k];
    out.push(call ? Math.max(prev + PVP.minHunt, Math.min(base, call)) : base);
  }
  return out;
}
/** 這一輪是否已有定論：全員交出結果，或已過等待期限 */
export function clashDone(d: PvpRoom, k: number, at: number, now: number): boolean {
  if (now < at) return false; const r = d.r?.[k];
  return now > at + PVP.clash + PVP.settle || sidesOf(d).every((i) => r?.[i] != null || d.q?.[i]);
}
/** 一輪的得分：每贏過一人得 1 分，同分的不算贏 */
export function clashPoints(d: PvpRoom, k: number): number[] { const r = d.r?.[k] ?? {}, v = sidesOf(d).map((i) => r[i] ?? -1); return v.map((x) => v.filter((y) => y < x).length); }
export interface PvpState { phase: 'hunt' | 'clash' | 'over'; k: number; at: number; times: number[]; pts: number[]; resolved: number }
export function pvpState(d: PvpRoom, startAt: number, now: number): PvpState {
  const times = clashTimes(d, startAt), pts = sidesOf(d).map((i) => -(d.s?.[i]?.dead ?? 0)); let resolved = 0;
  const alive = sidesOf(d).filter((i) => !d.q?.[i]).length;
  while (resolved < PVP.rounds && clashDone(d, resolved, times[resolved], now)) { clashPoints(d, resolved).forEach((p, i) => (pts[i] += p)); resolved++; if (Math.max(...pts) >= PVP.goal * (d.n - 1)) break; }
  const over = !!d.res || alive <= 1 || resolved >= PVP.rounds || (resolved > 0 && Math.max(...pts) >= PVP.goal * (d.n - 1));
  // 仍在這一輪的時間內就算決鬥中（自己先倒下的人由控制器放回獵場）
  const k = Math.min(resolved, PVP.rounds - 1), on = !over && now >= times[k] && now < times[k] + PVP.clash;
  return { phase: over ? 'over' : on ? 'clash' : 'hunt', k, at: times[k], times, pts, resolved };
}
/** 最終名次（座位由第一名排到最後）；離線者墊底，同分比擊殺 */
export function finalOrder(d: PvpRoom, pts: readonly number[]): number[] {
  const kills = (i: number): number => d.s?.[i]?.k ?? 0;
  return sidesOf(d).sort((a, b) => Number(!!d.q?.[a]) - Number(!!d.q?.[b]) || pts[b] - pts[a] || kills(b) - kills(a) || a - b);
}
/** 多人 Elo：與每位對手各算一次勝負再平均 */
export function eloDeltas(us: readonly { elo: number; g: number }[], order: readonly number[]): number[] {
  return us.map((u, i) => {
    let s = 0; us.forEach((v, j) => { if (j !== i) s += (order.indexOf(i) < order.indexOf(j) ? 1 : 0) - 1 / (1 + Math.pow(10, (v.elo - u.elo) / 400)); });
    return Math.max(ELO.floor - u.elo, Math.round(((u.g < ELO.newGames ? ELO.kNew : ELO.k) * s) / Math.max(1, us.length - 1)));
  });
}
export const tierOf = (elo: number): (typeof TIERS)[number] => TIERS.filter((t) => elo >= t.min).at(-1) ?? TIERS[0];
/** 段位內的小階：III、II、I（王者不分） */
export function tierText(elo: number): string { const i = TIERS.indexOf(tierOf(elo)), next = TIERS[i + 1]; if (!next) return TIERS[i].name; const k = Math.min(2, Math.floor(((elo - TIERS[i].min) / (next.min - TIERS[i].min)) * 3)); return `${TIERS[i].name} ${['III', 'II', 'I'][k]}`; }
