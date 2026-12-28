/** 升級志願面板：排定優先序、顯示進化缺少的條件、自動升級的各項規則。 */
import { LEVELUP } from '../config/balance';
import { BLESSINGS, PASSIVES, PASSIVE_MAX, passiveCap, type PassiveId } from '../config/passives';
import { PASSIVE_MAP } from '../config/passives';
import { WEAPONS, WEAPON_MAP, WEAPON_MAX } from '../config/weapons';
import { findPassive, findWeapon, itemLevel, ratioGoal, ratioItems, ratioOf, weaponName } from '../sim/progression';
import type { AutoPlan, World } from '../sim/world';
import { bySchool } from '../config/schools';
import { schoolBadge, schoolGroups } from './schoolUi';
import { btn, el, iconEl } from './dom';

export const defaultPlan = (): AutoPlan => ({ on: true, list: [], healAt: 0.5, takeNew: true, others: true, reroll: true, banish: false, byRatio: false, ratio: {} });
/** 升級比例可調範圍 */
const RATIO_MAX = 10;
/** 志願是空的時，以目前持有的裝備當作預設志願（不會主動開新裝備） */
export function seedPlan(w: World, a: AutoPlan): void { if (!a.list.length) a.list.push(...w.weapons.filter((i) => !i.temp).map((i) => i.id), ...w.passives.filter((p) => !p.temp).map((p) => p.id)); }
/** 被動等級文字 */
export const passiveLv = (id: string, lv: number): string => (id === 'undying_oath' ? (lv > PASSIVE_MAX ? '5+1 圓滿' : `Lv.${lv}`) : lv >= passiveCap(id as PassiveId) ? `超限 +${lv - PASSIVE_MAX}（MAX）` : lv > PASSIVE_MAX ? `超限 +${lv - PASSIVE_MAX}` : `Lv.${lv}`);

export interface WishItem { id: string; name: string; lv: string; owned: boolean; max: boolean; evo: boolean; cond: string; ready: boolean }
/** 全部項目與各自缺少的條件 */
export function wishItems(w: World): WishItem[] {
  const out: WishItem[] = [];
  for (const d of WEAPONS) {
    if (w.consumed.has(d.id)) continue;
    const o = findWeapon(w, d.id), miss: string[] = [];
    let ready = false, cond = '';
    if (o?.evolved) cond = '已進化';
    else {
      const e = d.evo, main = d.fusesInto ? WEAPON_MAP[d.fusesInto] : d, goal = main.evo.name;
      if (!o || o.level < WEAPON_MAX) miss.push(`本武器 Lv.${WEAPON_MAX}${o ? `（目前 ${o.level}）` : ''}`);
      if (e.partner) { const q = findWeapon(w, e.partner); if (!q || q.level < WEAPON_MAX) miss.push(`${WEAPON_MAP[e.partner].name} Lv.${WEAPON_MAX}${q ? `（目前 ${q.level}）` : ''}`); }
      else if (e.passive && !findPassive(w, e.passive)) miss.push(PASSIVE_MAP[e.passive].name);
      ready = !miss.length;
      cond = ready ? `可進化「${goal}」：開寶箱即可` : `進化「${goal}」還缺：${miss.join('、')}`;
    }
    if (!o && w.banished.has(d.id)) cond = '本局已排除，不會再出現';
    out.push({ id: d.id, name: o ? weaponName(o) : d.name, lv: !o ? '未獲得' : o.level > WEAPON_MAX ? `超限 +${o.level - WEAPON_MAX}` : `Lv.${o.level}`, owned: !!o, max: false, evo: !!o?.evolved, cond, ready });
  }
  for (const d of PASSIVES) {
    const o = findPassive(w, d.id), use = w.weapons.filter((i) => !i.evolved && i.def.evo.passive === d.id).map((i) => i.def.name);
    let cond = use.length && !o ? `${use.join('、')} 的進化條件` : d.desc;
    if (!o && w.banished.has(d.id)) cond = '本局已排除，不會再出現';
    out.push({ id: d.id, name: d.name, lv: o ? passiveLv(d.id, o.level) : '未獲得', owned: !!o, max: !!o && o.level >= passiveCap(d.id), evo: false, cond, ready: false });
  }
  if (w.level >= LEVELUP.blessLevel) for (const b of BLESSINGS) { const n = w.blessings.get(b.id) ?? 0; out.push({ id: b.id, name: b.name, lv: n ? `${n} 層` : '未獲得', owned: n > 0, max: false, evo: false, cond: b.desc, ready: false }); }
  return out;
}

export function wishPanel(w: World, a: AutoPlan, changed: () => void): HTMLElement {
  const box = el('div', 'wish');
  const redraw = (): void => { const top = box.closest('.body')?.scrollTop ?? 0; const n = wishPanel(w, a, changed); box.replaceWith(n); const b = n.closest('.body'); if (b) b.scrollTop = top; };
  const save = (): void => { changed(); redraw(); };
  const seg = <T>(label: string, cur: T, opts: [T, string][], set: (v: T) => void): void => { const r = el('div', 'set'), g = el('div', 'seg'); r.append(el('b', '', label)); for (const [v, n] of opts) g.append(btn(n, v === cur ? 'on' : '', () => { set(v); save(); })); r.append(g); box.append(r); };
  box.append(el('p', 'note', `Lv.${LEVELUP.autoLevel} 起生效：每次升級抽出 ${LEVELUP.autoChoices} 個選項，${a.byRatio ? '自動拿離目標比例最遠的志願' : '自動拿志願最前面的那一項'}，不中斷戰鬥。目前 Lv.${w.level}${w.level >= LEVELUP.autoLevel ? (a.on ? '，自動升級中。' : '，手動選牌中。') : '。'}`));
  seg('升級方式', a.on, [[true, '依志願自動'], [false, '手動三選一']], (v) => (a.on = v));
  if (a.on) {
    seg('志願分配', !!a.byRatio, [[false, '依順序'], [true, '依比例']], (v) => { a.byRatio = v; a.ratio ??= {}; });
    if (a.byRatio) box.append(el('p', 'hint', `用每一項的「−／＋」設定比例，例如 3：2：1 代表等級盡量維持 3：2：1。會盡量讓每一項落在目標等級的 ±${LEVELUP.ratioErr * 100}% 再加 ${LEVELUP.ratioPad} 級以內；已滿級的不參與計算。`));
    seg('低血量先回血', a.healAt, [[0, '不使用'], [0.3, '≤30%'], [0.5, '≤50%'], [0.7, '≤70%']], (v) => (a.healAt = v));
    seg('新裝備', a.takeNew, [[true, '只拿志願內的'], [false, '一律不拿']], (v) => (a.takeNew = v));
    seg('志願都沒出現時', a.reroll, [[true, '先用重抽'], [false, '保留重抽']], (v) => (a.reroll = v));
    seg('志願外的新裝備', a.banish, [[false, '略過'], [true, '用排除次數移除']], (v) => (a.banish = v));
    seg('最後備案', a.others, [[true, '強化其他已持有'], [false, '回血']], (v) => (a.others = v));
  }
  const part = new Set(a.on && a.byRatio ? ratioItems(w, a) : []), items = bySchool(wishItems(w), (x) => x.id), rank = new Map(a.list.map((id, k) => [id, k]));
  const sortKey = (x: WishItem): number => (x.max ? 1e6 : 0) + (rank.get(x.id) ?? 1e3);
  const section = (title: string, list: WishItem[]): void => {
    list.sort((p, q) => sortKey(p) - sortKey(q));
    const on = list.filter((x) => rank.has(x.id) && !x.max);
    box.append(el('h3', '', title));
    const g = el('div', 'wlist');
    for (const x of list) {
      const k = rank.get(x.id), pos = on.indexOf(x), r = el('div', 'wrow' + (k !== undefined && !x.max ? ' on' : '') + (x.max ? ' max' : ''));
      const swap = (o: WishItem | undefined): void => { if (!o) return; const i = a.list.indexOf(x.id), j = a.list.indexOf(o.id); a.list[i] = o.id; a.list[j] = x.id; save(); };
      const mid = el('div', 'wmid'), h = el('div', 'wname'); h.append(el('b', '', x.name), el('span', '', x.lv)); if (!BLESSINGS.some((b) => b.id === x.id)) h.append(schoolBadge(x.id)); mid.append(h, el('small', x.ready ? 'ready' : '', x.cond));
      const act = el('div', 'wact');
      if (!x.max) {
        if (k === undefined) act.classList.add('one'), act.append(btn('加入', 'btn small', () => { a.list.push(x.id); save(); }));
        else {
          const top = btn('置頂', 'btn small', () => { a.list.splice(k, 1); a.list.unshift(x.id); save(); }), up = btn('↑', 'btn small sq', () => swap(on[pos - 1])), dn = btn('↓', 'btn small sq', () => swap(on[pos + 1]));
          up.ariaLabel = '上移'; dn.ariaLabel = '下移'; up.disabled = pos <= 0; dn.disabled = pos >= on.length - 1; top.disabled = k === 0;
          act.append(top, up, dn, btn('移除', 'btn small', () => { a.list.splice(k, 1); save(); }));
        }
      }
      if (k !== undefined && part.has(x.id)) {
        const v = ratioOf(a, x.id), set = (n: number): void => { (a.ratio ??= {})[x.id] = n; save(); }, rt = el('div', 'wratio'), dn = btn('−', 'btn small sq', () => set(v - 1)), up = btn('＋', 'btn small sq', () => set(v + 1)); dn.ariaLabel = `降低${x.name}的比例`; up.ariaLabel = `提高${x.name}的比例`; dn.disabled = v <= 1; up.disabled = v >= RATIO_MAX;
        rt.append(el('span', '', '比例'), dn, el('b', '', String(v)), up, el('small', '', `目標約 Lv.${Math.round(ratioGoal(w, a, x.id))}，目前 ${itemLevel(w, x.id)}`)); mid.append(rt);
      }
      r.append(el('span', 'wrank', x.max ? 'MAX' : k === undefined ? '—' : String(k + 1)), iconEl(x.id, x.evo), mid, act); g.append(r);
    }
    box.append(g);
  };
  section('已獲得', items.filter((x) => x.owned)); section('未獲得', items.filter((x) => !x.owned));
  return box;
}

/** 對戰剔除池：點一下就不會在對戰中抽到，再點一次放回來。一般模式不受影響 */
export function poolPanel(get: () => string[], set: (v: string[]) => void): HTMLElement {
  const box = el('div', 'pool'), n = el('p', 'note'), all = [...WEAPONS, ...PASSIVES].map((x) => x.id as string);
  const cells = new Map<string, HTMLElement>(), sync = (): void => { const on = new Set(get()); for (const [id, c] of cells) { c.classList.toggle('cut', on.has(id)); c.setAttribute('aria-pressed', String(on.has(id))); } n.textContent = `只對對戰生效，會一直保留到你更改。已剔除 ${all.filter((id) => on.has(id)).length} 件，還會抽到 ${all.filter((id) => !on.has(id)).length} 件。`; };
  const cell = (x: { id: string; name: string }): HTMLElement => { const c = btn('', 'starter', () => { const l = get(); set(l.includes(x.id) ? l.filter((q) => q !== x.id) : [...l, x.id]); sync(); }); c.title = x.name; c.append(iconEl(x.id), el('b', '', x.name)); cells.set(x.id, c); return c; };
  const part = (t: string, l: HTMLElement[]): HTMLElement[] => { const g = el('div', 'starters all'); g.append(...l); return [el('h3', '', t), g]; }, bar = el('div', 'bar'); bar.append(btn('全部放回', 'btn small', () => { set([]); sync(); }));
  box.append(n, el('p', 'hint', '點一下剔除，再點一次放回。起始武器與它的進化材料不受影響；已經持有的也照常升級。'), bar, ...part('武器', schoolGroups(WEAPONS, (x) => x.id, cell)), ...part('被動', schoolGroups(PASSIVES, (x) => x.id, cell))); sync(); return box;
}
