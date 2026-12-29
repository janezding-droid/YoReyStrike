/** 地方傳奇統計：全體數字之後的括號是玩家自己的，沒有紀錄就留白。 */
import { LEGENDS } from '../config/legends';
import { fetchFights, fetchKills, fetchLegends, fetchOwnKills } from '../net/board';
import { fetchMine } from '../net/tally';
import { isAdmin } from '../net/cloud';
import { clock, el } from './dom';
import { expandable, legendLines } from './playerDetail';

const HEAD = ['傳奇', '生成', '挑戰', '挑戰率', '擊殺', '平均戰鬥時間'];
const own = (v: string | number | false | undefined): string => (v ? `(${typeof v === 'number' ? v.toLocaleString() : v})` : '');
export function legendPanel(): HTMLElement {
  const box = el('div', 'lgstat'); box.append(el('p', 'note', '讀取中…'));
  void Promise.all([fetchLegends(), fetchFights(), fetchKills(), fetchOwnKills(), fetchMine()]).then(([d, f, kills, mk, mine]) => {
    const head = el('div', 'lgrow head'), K = new Map(kills ?? []); for (const s of HEAD) head.append(el('span', '', s));
    const cell = (v: string, me: string): HTMLElement => { const c = el('span', '', v); if (me) c.append(el('em', '', me)); return c; }, rate = (o: number, b: number): string => (b ? `${Math.round((o / b) * 100)}%` : '—');
    box.replaceChildren(head, ...LEGENDS.map((L) => {
      const r = el('div', 'lgrow'), t = d?.[L.id] ?? { b: 0, o: 0 }, m = mine?.lg?.[L.id], q = f?.[L.id], n = el('b', '', L.name); n.style.color = L.color; if (isAdmin()) expandable(n, () => r, ['玩家', ...HEAD.slice(1)], (l) => legendLines(L.id, L.name, l));
      r.append(n, cell(t.b.toLocaleString(), own(m?.b)), cell(t.o.toLocaleString(), own(m?.o)), cell(rate(t.o, t.b), m?.b && m.o ? own(rate(m.o, m.b)) : ''), cell((K.get(L.name) ?? 0).toLocaleString(), own(mk[L.name])), cell(q?.n ? clock(q.s / q.n) : '—', m?.n ? own(clock(m.s / m.n)) : '')); return r;
    }), el('p', 'hint', `${d ? '' : '目前還沒有累計資料，或暫時連不上雲端。'}括號內是你自己的數字。生成＝走近後確定身分；挑戰＝踩滿壓力板解除封印；擊殺＝牠擊殺玩家的次數，只計單機三個難度；平均戰鬥時間包含擊敗、倒下與脫戰，從這次更新後開始計算。`));
  }); return box;
}
