/** 管理員：每位地方傳奇的生成次數與被挑戰（解除封印）次數。 */
import { LEGENDS } from '../config/legends';
import { fetchLegends, legendCount, type LegendTally } from '../net/board';
import type { World } from '../sim/world';
import { el } from './dom';

export function legendPanel(w?: World): HTMLElement {
  const box = el('div', 'lgstat'), now = w ? legendCount(w) : null;
  const draw = (d: LegendTally | null, note: string): void => {
    const head = el('div', 'lgrow head'); for (const s of ['傳奇', '生成', '挑戰', '挑戰率', ...(now ? ['本局'] : [])]) head.append(el('span', '', s));
    box.replaceChildren(head, ...LEGENDS.map((L) => { const r = el('div', 'lgrow'), t = d?.[L.id] ?? { b: 0, o: 0 }, n = el('b', '', L.name); n.style.color = L.color; r.append(n, el('span', '', t.b.toLocaleString()), el('span', '', t.o.toLocaleString()), el('span', '', t.b ? `${Math.round((t.o / t.b) * 100)}%` : '—')); if (now) { const q = now[L.id] ?? [0, 0]; r.append(el('span', '', `${q[0]}／${q[1]}`)); } return r; }), el('p', 'hint', note));
  };
  draw(null, '讀取中…');
  void fetchLegends().then((d) => draw(d, `${d ? '' : '目前還沒有累計資料，或暫時連不上雲端。'}全體玩家的單機與合作局合計，每局結束時累加，從這一版開始統計。生成＝玩家走近、傳奇身分確定；挑戰＝踩滿壓力板解除封印。管理員自己的局不計入。${now ? '本局為生成／挑戰。' : ''}`)); return box;
}
