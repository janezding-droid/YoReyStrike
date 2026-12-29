/** 對戰模式的純規則：時程、計分、名次、Elo。所有玩家用同一份房間資料各自推算，結果必定一致。 */
import { ELO, PVP, TIERS, type PvpMode } from '../config/pvp';

export interface PvpUser { pid: string; name: string; elo: number; g: number; starter: string; /** 不列入段位 */ x?: number }
export interface PvpSnap {
  x: number; y: number; vx: number; vy: number; hp: number; lv: number; k: number; pw: number; sc: string; bl: number; inv: boolean; dead: number;
  /** 所在輪次；對各座位的累計傷害（換輪歸零）、累計派兵與詛咒次數 */
  /** 目前戰意 */ wl: number;
  cn: number; out: number[]; raid: number[]; curse: number[]; at: number;
  /** 面向角、螢幕半寬半高、各武器冷卻（依 loadCode 的順序）：讓對方重現我的攻擊 */ f?: number; vw?: number; vh?: number; cd?: number[];
  /** 最後一局的封印陣：哪幾座由我解封、我打掉的生命比例、我這邊看到的位置 */ lu?: number[]; ld?: number[]; lp?: number[];
}
export interface PvpRoom {
  kind: 'pvp'; state: 'pvpwait' | 'pvpopen' | 'ready' | 'gone'; mode: PvpMode; n: number; created: number; seed: number; build: string; readyAt?: number;
  u: Record<string, PvpUser>; s?: Record<string, PvpSnap>;
  /** 各座位目前的裝備（loadCode） */ l?: Record<string, string>;
  /** 約戰把第 k 輪提前到的時刻 */ ch?: Record<string, number>;
  /** 各輪各座位的結果值：存活＝1000＋剩餘生命%，倒下＝撐了幾秒 */ r?: Record<string, Record<string, number>>;
  /** 離開或離線的座位 */ q?: Record<string, boolean>;
  /** 賽點加注：主動方座位與比例，先寫入的人算數 */ rb?: { side: number; pct: number };
  /** 結算名次（座位依序），由第一個完成的人寫入 */ res?: number[];
}
export const sidesOf = (d: PvpRoom): number[] => Array.from({ length: d.n }, (_, i) => i);
/** 隊伍編號：隊伍模式依座位交錯分兩隊；其餘模式每人自成一隊 */
export const teamOf = (d: { mode?: PvpMode }, i: number): number => (d.mode === 'team' ? i % 2 : i);
export const teamsOf = (d: PvpRoom): number[] => (d.mode === 'team' ? [0, 1] : sidesOf(d));
export const goalOf = (d: PvpRoom): number => (d.mode === 'ffa' ? PVP.goal * (d.n - 1) : PVP.goal);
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
/** 一輪的得分：每贏過一隊得 1 分，同分的不算贏。隊伍成績＝存活者合計，全倒則看誰撐得最久 */
export function clashPoints(d: PvpRoom, k: number): number[] {
  const r = d.r?.[k] ?? {}, score = (t: number): number => { let up = 0, long = -1; for (const i of sidesOf(d)) if (teamOf(d, i) === t) { const v = r[i] ?? -1; if (v >= 1000) up += v; long = Math.max(long, v); } return up || long; };
  const v = new Map(teamsOf(d).map((t) => [t, score(t)])); return sidesOf(d).map((i) => { const x = v.get(teamOf(d, i))!; let n = 0; for (const y of v.values()) if (y < x) n++; return n; });
}
export interface PvpState { phase: 'hunt' | 'clash' | 'over'; k: number; at: number; times: number[]; pts: number[]; resolved: number; /** 賽點 2:2 */ mp: boolean }
export function pvpState(d: PvpRoom, startAt: number, now: number): PvpState {
  const times = clashTimes(d, startAt), pts = sidesOf(d).map(() => 0), goal = goalOf(d); let resolved = 0;
  const alive = new Set(sidesOf(d).filter((i) => !d.q?.[i]).map((i) => teamOf(d, i))).size;
  while (resolved < PVP.rounds && clashDone(d, resolved, times[resolved], now)) { clashPoints(d, resolved).forEach((p, i) => (pts[i] += p)); resolved++; if (Math.max(...pts) >= goal) break; }
  const over = !!d.res || alive <= 1 || resolved >= PVP.rounds || (resolved > 0 && Math.max(...pts) >= goal);
  // 仍在這一輪的時間內就算決鬥中（自己先倒下的人由控制器放回獵場）
  const k = Math.min(resolved, PVP.rounds - 1), on = !over && now >= times[k] && now < times[k] + PVP.clash;
  return { phase: over ? 'over' : on ? 'clash' : 'hunt', k, at: times[k], times, pts, resolved, mp: !over && d.mode !== 'ffa' && resolved === PVP.rounds - 1 && pts.every((p) => p === PVP.goal - 1) };
}
/** 賽點期間的倍速：只看種子與時刻，所有人相同 */
export function mpRate(seed: number, now: number): number {
  let h = (seed ^ Math.imul(Math.floor(now / PVP.rateEvery), 0x9e3779b1)) >>> 0; h = Math.imul(h ^ (h >>> 15), 0x85ebca6b) >>> 0; h ^= h >>> 13;
  return Math.round((PVP.rateMin + ((h >>> 0) % 1000) / 999 * (PVP.rateMax - PVP.rateMin)) * 100) / 100;
}
/** 最終名次（座位由第一名排到最後）；整隊離線者墊底，同分比擊殺 */
export function finalOrder(d: PvpRoom, pts: readonly number[]): number[] {
  const gone = (i: number): number => Number(sidesOf(d).filter((j) => teamOf(d, j) === teamOf(d, i)).every((j) => !!d.q?.[j]));
  const kills = (i: number): number => d.s?.[i]?.k ?? 0, team = (i: number): number => sidesOf(d).reduce((a, j) => a + (teamOf(d, j) === teamOf(d, i) ? kills(j) : 0), 0);
  return sidesOf(d).sort((a, b) => gone(a) - gone(b) || pts[b] - pts[a] || team(b) - team(a) || teamOf(d, a) - teamOf(d, b) || Number(!!d.q?.[a]) - Number(!!d.q?.[b]) || kills(b) - kills(a) || a - b);
}
/** 這一場的 K 值：依每個人的場次與杯數決定後取平均。新人升降快，高段較穩 */
export const kOf = (d: PvpRoom): number => { const l = sidesOf(d).map((i) => d.u[i]); return l.reduce((a, u) => a + (u.g < ELO.fresh ? ELO.kNew : u.elo >= ELO.high ? ELO.kHigh : ELO.k), 0) / l.length; };
/** 每人的下注：預期勝率越高下越多；賽點加注時主動方照比例追加、跟注方追加一半 */
export function stakesOf(d: PvpRoom): number[] {
  const avg = (t: number): number => { const m = sidesOf(d).filter((i) => teamOf(d, i) === t); return m.reduce((a, i) => a + d.u[i].elo, 0) / m.length; }, ts = teamsOf(d), R = new Map(ts.map((t) => [t, avg(t)]));
  return sidesOf(d).map((i) => {
    const t = teamOf(d, i), foes = ts.filter((x) => x !== t), e = foes.reduce((a, x) => a + 1 / (1 + Math.pow(10, (R.get(x)! - R.get(t)!) / 400)), 0) / Math.max(1, foes.length), base = Math.max(2, Math.round(kOf(d) * e));
    return base + (d.rb && d.mode !== 'ffa' ? Math.round((base * d.rb.pct * (teamOf(d, d.rb.side) === t ? 1 : 0.5)) / 100) : 0);
  });
}
/** 結算：勝方平分整個獎池；大亂鬥依名次分，最後一名拿不到 */
export function eloDeltas(d: PvpRoom, order: readonly number[]): number[] {
  const st = stakesOf(d), pot = st.reduce((a, b) => a + b, 0), out = st.map((x) => -x), n = d.n;
  if (d.mode === 'ffa') { let left = pot; for (let r = n - 2; r >= 0; r--) { const v = r ? Math.round((pot * 2 * (n - 1 - r)) / (n * (n - 1))) : left; out[order[r]] += v; left -= v; } }
  else { const win = sidesOf(d).filter((i) => teamOf(d, i) === teamOf(d, order[0])); let left = pot; win.forEach((i, k) => { const v = Math.round(left / (win.length - k)); out[i] += v; left -= v; }); }
  return out.map((v, i) => Math.max(ELO.floor - d.u[i].elo, v));
}
// ── 裝備摘要：武器 id:等級:進化，被動 id:等級 ──
export interface GearLine { id: string; lv: number; evo: boolean }
export type Loadout = { w: GearLine[]; p: GearLine[]; b: GearLine[]; lv: number; fx: string };
/** 第三段為祝福，第四段為等級與選用的額外效果 */
export const fullCode = (w: { weapons: Parameters<typeof loadCode>[0]; passives: Parameters<typeof loadCode>[1]; blessings: Map<string, number>; level: number; fxPick: string | null }): string => `${loadCode(w.weapons, w.passives)}|${[...w.blessings].map(([id, n]) => `${id}:${n}`).join()}|${w.level}:${w.fxPick ?? ''}`;
export const loadCode = (ws: readonly { id: string; level: number; evolved: boolean; temp?: boolean }[], ps: readonly { id: string; level: number; temp?: boolean }[]): string => `${ws.filter((x) => !x.temp).map((x) => `${x.id}:${x.level}:${x.evolved ? 1 : 0}`).join()}|${ps.filter((x) => !x.temp).map((x) => `${x.id}:${x.level}`).join()}`;
export function loadParse(s: string | undefined): Loadout {
  const f = (t = ''): GearLine[] => t.split(',').filter(Boolean).map((x) => { const [id, lv, e] = x.split(':'); return { id, lv: Number(lv) || 1, evo: e === '1' }; }); const [a, b, c, d = ''] = (s ?? '').split('|'), [lv, fx = ''] = d.split(':'); return { w: f(a), p: f(b), b: f(c), lv: Number(lv) || 1, fx };
}
export const tierOf = (elo: number): (typeof TIERS)[number] => TIERS.filter((t) => elo >= t.min).at(-1) ?? TIERS[0];
/** 段位名稱（不分小階） */
export const tierText = (elo: number): string => tierOf(elo).name;
