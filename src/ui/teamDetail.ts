/** 數據總覽合作分頁的「詳情」：撐過 30 分鐘的隊伍。 */
import { PASSIVE_MAP, PASSIVE_MAX, type PassiveId } from '../config/passives';
import { cleanFx } from '../config/multiFx';
import { WEAPON_MAP, WEAPON_MAX, type WeaponId } from '../config/weapons';
import { fetchTeams, type TeamLog } from '../net/teamLog';
import { loadParse } from '../sim/pvpRules';
import { fxList } from './boost';
import { clock, el, iconEl } from './dom';

const lv = (n: number, max: number): string => (n > max ? `超限 +${n - max}` : `Lv.${n}`);
function one(r: TeamLog): HTMLElement {
  const d = el('details', 'hist team'), day = new Date(r.at), s = el('summary', '', `${clock(r.t)}　${r.won ? '成功通關' : '戰死沙場'}　${day.getMonth() + 1}/${day.getDate()}　${r.u.map((u) => u.n).join('、')}`); d.append(s);
  d.addEventListener('toggle', () => {
    if (!d.open || d.childElementCount > 1) return; const st = el('dl', 'stats'); for (const [a, b] of [['存活時間', clock(r.t)], ['擊殺首領總數', `${r.b} 位`], ['最後一位死於', r.won ? '—' : r.kb || '—']]) { const q = el('div'); q.append(el('dt', '', a), el('dd', '', b)); st.append(q); } d.append(st);
    d.append(el('h4', '', '當時的合作效果'), fxList('coop', cleanFx(r.fx, 'coop')));
    for (const u of r.u) { const g = loadParse(u.g), c = el('div', 'tm'), w = el('div', 'ldpas'); c.append(el('b', '', `${u.n}${u.bot ? '（人機）' : ''}　Lv.${u.lv}`), el('small', '', `擊殺 ${u.k.toLocaleString()}　被復活 ${u.rv} 次　救人 ${u.sv} 次`)); for (const x of [...g.w.map((q) => ({ ...q, m: WEAPON_MAX, n: (WEAPON_MAP[q.id as WeaponId] && (q.evo ? WEAPON_MAP[q.id as WeaponId].evo.name : WEAPON_MAP[q.id as WeaponId].name)) || '' })), ...g.p.map((q) => ({ ...q, m: PASSIVE_MAX, n: PASSIVE_MAP[q.id as PassiveId]?.name ?? '' }))]) { if (!x.n) continue; const k = el('span', 'chip'); k.append(iconEl(x.id, x.evo), el('span', '', `${x.n} ${lv(x.lv, x.m)}`)); w.append(k); } c.append(w); d.append(c); }
  }); return d;
}
export function teamPanel(): HTMLElement { const b = el('div', 'teams', '讀取中…'); void fetchTeams().then((l) => b.replaceChildren(...(l?.length ? l.map(one) : [el('p', 'note', '還沒有撐過 30 分鐘的隊伍。從這個版本開始記錄。')]))); return b; }
