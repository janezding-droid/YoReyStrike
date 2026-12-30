/** 合作專屬結算：全隊統計、MVP 榜與拉完了榜。 */
import { bossName } from '../config/bosses';
import { readSum, sumOf, type Sum } from '../sim/runLog';
import type { World } from '../sim/world';
import { short } from '../render/fxRenderer';
import type { CoopGame } from './coopGame';
import { clock, el } from './dom';

interface Row { name: string; bot: boolean; me: boolean; s: Sum }
const n0 = (v: number): string => Math.round(v).toLocaleString(), n1 = (v: number): string => (Math.round(v * 10) / 10).toLocaleString();
export function resultRows(g: CoopGame, w: World): Row[] {
  const d = g.net.data, me = w.coop!.side; return Object.keys(d.u).map(Number).filter((i) => !!d.u[i]).flatMap((i) => { const l = i === me ? sumOf(w) : g.sums.get(i); return l ? [{ name: d.u[i].wn ?? d.u[i].name, bot: !!d.u[i].bot && !d.u[i].wn, me: i === me, s: readSum(l) }] : []; });
}
/** 某一項最高（或最低）的人；同分並列 */
export function topOf(rows: readonly Row[], v: (s: Sum) => number, low = false): { names: string; v: number } | null {
  const l = rows.filter((r) => (low ? v(r.s) >= 0 : v(r.s) > 0)); if (!l.length) return null; const b = (low ? Math.min : Math.max)(...l.map((r) => v(r.s))); return { names: l.filter((r) => v(r.s) === b).map((r) => r.name).join('、'), v: b };
}
export function coopStats(g: CoopGame, w: World): HTMLElement[] {
  const rows = resultRows(g, w), real = rows.filter((r) => !r.bot), my = readSum(sumOf(w)), avg = (v: (s: Sum) => number): number => real.reduce((a, r) => a + v(r.s), 0) / Math.max(1, real.length), life = real.reduce((a, r) => a + r.s.life, 0) / Math.max(1, real.reduce((a, r) => a + r.s.lives, 0)), top = Math.max(-1, ...rows.map((r) => r.s.top)), nm = (k: number): string => (k >= 0 ? bossName(k) : '無');
  const dl = el('dl', 'stats'); for (const [a, b, c] of [
    ['平均存活時間', clock(life), clock(my.life / Math.max(1, my.lives))], ['平均等級', n1(avg((s) => s.lv)), n0(my.lv)], ['平均總擊殺', n0(avg((s) => s.kills)), n0(my.kills)], ['平均開啟寶箱', n1(avg((s) => s.chests)), n0(my.chests)],
    ['平均擊殺首領', n1(avg((s) => s.bosses)), n0(my.bosses)], ['平均總傷', short(avg((s) => s.dmg)), short(my.dmg)], ['平均死亡次數', n1(avg((s) => s.deaths)), n0(my.deaths)], ['最高階首領', nm(top), nm(my.top)],
  ]) { const r = el('div'), dd = el('dd', '', b); dd.append(el('em', '', `(${c})`)); r.append(el('dt', '', a), dd); dl.append(r); }
  const list = (rs: readonly Row[], items: readonly [string, (s: Sum) => number, (v: number) => string, boolean?][]): HTMLElement => { const b = el('div', 'mvp'); for (const [t, v, f, low] of items) { const x = topOf(rs, v, low), r = el('div'); r.append(el('span', '', t), el('b', '', x ? x.names : '—'), el('i', '', x ? f(x.v) : '')); b.append(r); } return b; };
  return [el('h3', '', '全隊統計'), el('p', 'note', '括號內是你自己的數字；平均不計人機。'), dl,
    el('h3', '', 'MVP 榜'), list(rows, [['擊殺最多首領', (s) => s.bosses, (v) => `${n0(v)} 位`], ['擊殺最多敵人', (s) => s.kills, (v) => `${n0(v)} 名`], ['總輸出最高', (s) => s.dmg, short], ['對王總輸出最高', (s) => s.bdmg, short], ['存活最久', (s) => s.best, clock], ['等級最高', (s) => s.lv, (v) => `Lv.${n0(v)}`], ['復活最多隊友', (s) => s.saves, (v) => `${n0(v)} 次`]]),
    el('h3', '', '拉完了榜'), list(real, [['解封最多地方傳奇', (s) => s.seals, (v) => `${n0(v)} 位`], ['被擊殺次數最多', (s) => s.deaths, (v) => `${n0(v)} 次`], ['扣血最多', (s) => s.lost, (v) => `${n0(v)} 點`], ['最快死亡的一條命', (s) => s.fast, clock, true]])];
}
