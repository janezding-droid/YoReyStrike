/** 流派顯示：標章、流派分頁、選牌時「現在 → 之後」的數值清單。 */
import { BLESSING_MAP, PASSIVE_MAP, PASSIVE_MAX, type PassiveId, type RawBonus } from '../config/passives';
import { AMP_FIT, SCHOOLS, SCHOOL_MAP, SET, schoolOf } from '../config/schools';
import { WEAPON_MAP, type WeaponDef, type WeaponId } from '../config/weapons';
import type { Choice, WStat } from '../sim/contracts';
import { weaponStatsFor } from '../sim/progression';
import { affinityText, allSets, ampBoost, modList, modsFor, modText, setScale, setState, tierText } from '../sim/schools';
import { weaponFx } from '../sim/weaponFx';
import type { World } from '../sim/world';
import { el, iconEl } from './dom';
import { fieldsOf, passiveRawAt, RAW_INFO } from './statDetail';

export function schoolBadge(id: string): HTMLElement {
  const s = schoolOf(id), b = el('span', 'badge', s ? SCHOOL_MAP[s].name : '通用'); if (s) b.style.setProperty('--sc', SCHOOL_MAP[s].color); return b;
}
type Own = { id: string; level: number };
const withLevel = (list: readonly Own[], id: string, lv: number): Own[] => { const out = list.filter((x) => x.id !== id).map((x) => ({ id: x.id, level: x.level })); if (lv > 0) out.push({ id, level: lv }); return out; };
/** 某武器在指定等級、含目前全部加成的能力與特殊效果，依顯示文字列出 */
function weaponLines(w: World, d: WeaponDef, lv: number, evo: boolean): { label: string; v: number; text: string }[] {
  const ws = withLevel(w.weapons, d.id, lv), st = w.player.stats, r = weaponStatsFor(d, lv, evo, st, modsFor(ws, w.passives, d.id, st.armor), ampBoost(allSets(ws)));
  return [...fieldsOf(d).map(([k, n, fmt]) => ({ label: n, v: r.s[k as keyof WStat], text: fmt(r.s[k as keyof WStat]) })), ...weaponFx(d, lv, r.s, r.p)];
}
const LESS = new Set(['冷卻', '打擊間隔', '震波間隔', '重新充能', '受傷反擊間隔']);
export interface Quick { label: string; now: string; next: string; good: boolean }
/** 這個選項實際改變的數值；new＝尚未持有時列出全部能力 */
export function quickLines(w: World, c: Choice): { rows: Quick[]; notes: string[] } {
  const rows: Quick[] = [], notes: string[] = [];
  const from = c.toLevel - 1;
  if (c.kind === 'weapon' || c.kind === 'evolve') {
    const d = WEAPON_MAP[c.id as WeaponId], o = w.weapons.find((x) => x.id === d.id), evolving = c.kind === 'evolve';
    const lvA = evolving ? c.toLevel : from, evoA = evolving ? false : !!o?.evolved, evoB = evolving || !!o?.evolved;
    const a = lvA > 0 ? weaponLines(w, d, lvA, evoA) : [], b = weaponLines(w, d, c.toLevel, evoB), old = new Map(a.map((x) => [x.label, x]));
    for (const x of b) { const p = old.get(x.label); if (lvA > 0 && p && p.text === x.text) continue; rows.push({ label: x.label, now: p?.text ?? '', next: x.text, good: !p || (LESS.has(x.label) ? x.v < p.v : x.v > p.v) }); }
    if (evolving) return { rows, notes };
    const sid = schoolOf(d.id);
    if (sid) {
      const A = setState(withLevel(w.weapons, d.id, from), sid), B = setState(withLevel(w.weapons, d.id, c.toLevel), sid), nm = SCHOOL_MAP[sid].name;
      if (B.n > A.n) notes.push(B.tier > A.tier ? `${nm} ${B.n} 件！啟動：${tierText(sid, B.tier as 1 | 2, B.tier === 2 ? B.lv5 : B.lv3)}` : `${nm} ${A.n} → ${B.n} 件`);
      else if (B.tier === 2 && B.lv5 > A.lv5) notes.push(`${nm}五件等級 ${A.lv5} → ${B.lv5}`); else if (B.tier >= 1 && B.lv3 > A.lv3) notes.push(`${nm}三件等級 ${A.lv3} → ${B.lv3}`);
    }
    const f = AMP_FIT[d.id];
    if (f) { const v = (lv: number): string => modText(f.stat, f.v * setScale(lv)); notes.push(`輔助${f.to === 'free' ? '通用' : SCHOOL_MAP[f.to].name}武器：${from > 0 ? `${v(from)} → ` : ''}${v(c.toLevel)}`); }
    return { rows, notes };
  }
  const give: Partial<RawBonus> = {}, raw = w.raw;
  if (c.kind === 'passive') {
    const a = passiveRawAt(c.id as PassiveId, from), b = passiveRawAt(c.id as PassiveId, c.toLevel);
    for (const k of Object.keys(b) as (keyof RawBonus)[]) if (b[k] !== a[k]) give[k] = b[k] - a[k];
  } else Object.assign(give, BLESSING_MAP[c.id].give);
  // 以目前累積值回推到「取得這一級之前」：選牌時尚未套用，轉盤顯示時已套用
  const own = c.kind === 'passive' ? w.passives.find((p) => p.id === c.id)?.level ?? 0 : w.blessings.get(c.id) ?? 0;
  const at = (lv: number): Partial<RawBonus> => { if (c.kind === 'passive') return passiveRawAt(c.id as PassiveId, lv); const g: Partial<RawBonus> = {}; for (const k of Object.keys(give) as (keyof RawBonus)[]) g[k] = give[k]! * lv; return g; };
  const curR = at(own), prevR = at(from);
  for (const k of Object.keys(give) as (keyof RawBonus)[]) {
    const I = RAW_INFO[k], v0 = raw[k] - (curR[k] ?? 0) + (prevR[k] ?? 0), v1 = v0 + give[k]!, f = I.eff ? (v: number): string => I.eff!(v, w) : I.raw;
    const cap = c.kind === 'passive' && PASSIVE_MAP[c.id as PassiveId].capped && c.toLevel >= PASSIVE_MAX + 30;
    rows.push({ label: I.label, now: f(v0), next: f(cap && I.eff && LIMITED.has(k) ? 1e6 : v1), good: true });
  }
  if (c.kind === 'passive') {
    const a = from > 0 ? affinityText(c.id, from) : null, b = affinityText(c.id, c.toLevel);
    notes.push(`${b.pair}${a ? `（原 ${a.pair.split('+')[1]}）` : ''}`, `${b.ally}${a ? `（原 ${a.ally.split('+')[1]}）` : ''}`);
  }
  return { rows, notes };
}
const LIMITED = new Set<keyof RawBonus>(['armor', 'move', 'leech', 'area', 'regen', 'regenPct', 'dodge', 'tough']);
/** 前後開頭文字相同時省略後者的（「實際 +3% → 實際 +6%」→「實際 +3% → +6%」） */
const trimSame = (a: string, b: string): string => { const m = /^[^\d+−-]+/.exec(b); return m && a.startsWith(m[0]) ? b.slice(m[0].length) : b; };
export function quickEl(w: World, c: Choice): HTMLElement {
  const q = quickLines(w, c), box = el('div', 'quick' + (q.rows.length > 5 && !q.rows[0].now ? ' two' : ''));
  for (const r of q.rows) { const x = el('div', 'qr'); x.append(el('span', '', r.label), el('b', r.good ? '' : 'bad', r.now ? `${r.now} → ${trimSame(r.now, r.next)}` : r.next)); box.append(x); }
  for (const n of q.notes) box.append(el('small', n.includes('啟動') ? 'hotnote' : '', n));
  return box;
}

/** 流派分頁 */
export function schoolPanel(w: World): HTMLElement {
  const box = el('div', 'schools'), [T3, T5] = SET.tiers;
  box.append(el('p', 'note', `同流派武器湊到 ${T3} 件、${T5} 件會啟動效果，強度取決於湊件中等級最低的那一把。通用武器不計件，但會分享目前最強流派 ${SET.freeShare * 100}% 的增益（增幅流派為 ${SET.freeShareAmp * 100}%）。`));
  const order = SCHOOLS.map((s) => ({ s, n: w.sets[s.id].n })).sort((a, b) => b.n - a.n);
  for (const { s } of order) {
    const st = w.sets[s.id], a = el('article', 'school' + (st.tier ? ' on' : '')); a.style.setProperty('--sc', s.color);
    const h = el('div', 'schh'); h.append(el('b', '', s.name), el('span', '', `${st.n}／${T5} 件`), el('small', '', s.style)); a.append(h);
    const row = el('div', 'schw');
    for (const id of s.weapons) { const o = w.weapons.find((x) => x.id === id), c = el('span', 'schi' + (o ? ' on' : '')); c.append(iconEl(id, !!o?.evolved), el('small', '', `${WEAPON_MAP[id].name}${o ? ` Lv.${o.level}` : ''}`)); row.append(c); }
    a.append(row);
    for (const t of [1, 2] as const) {
      const on = st.tier >= t, lv = on ? (t === 1 ? st.lv3 : st.lv5) : 5, d = el('p', 'scht' + (on ? ' on' : ''));
      d.append(el('b', '', `${SET.tiers[t - 1]} 件${on ? `（計算等級 ${lv}）` : '（以 Lv.5 計）'}`), el('span', '', tierText(s.id, t, lv))); a.append(d);
    }
    a.append(el('small', 'schp', `對應被動：${s.passives.map((p) => PASSIVE_MAP[p].name).join('、')}`));
    const fit = Object.entries(AMP_FIT).find(([, f]) => f!.to === s.id); if (fit) a.append(el('small', 'schp', `適合搭配：${WEAPON_MAP[fit[0] as WeaponId].name}（${modText(fit[1]!.stat, fit[1]!.v)}，Lv.5 時）`));
    box.append(a);
  }
  const g = el('div', 'owned');
  for (const i of w.weapons) { const m = modsFor(w.weapons, w.passives, i.id, w.player.stats.armor), t = modList(m), r = el('div', 'own'); r.append(iconEl(i.id, i.evolved), el('b', '', i.evolved ? i.def.evo.name : i.def.name), schoolBadge(i.id), el('small', '', t || '目前沒有流派加成')); g.append(r); }
  box.append(el('h3', '', '每把武器得到的加成'), g);
  return box;
}
/** 圖鑑用：某武器特殊效果在各階段的數值 */
export function fxSheet(d: WeaponDef, cols: { lv: number; evo: boolean }[], st: World['player']['stats']): HTMLElement | null {
  const lines = cols.map((c) => { const r = weaponStatsFor(d, c.lv, c.evo, st); return new Map(weaponFx(d, c.lv, r.s, r.p).map((x) => [x.label, x.text])); });
  const keys = [...new Set(lines.flatMap((m) => [...m.keys()]))]; if (!keys.length) return null;
  const t = el('div', 'fxs'); for (const k of keys) { const r = el('div'); r.append(el('span', '', k), el('b', '', lines.map((m) => m.get(k) ?? '—').join(' ／ '))); t.append(r); }
  return t;
}
