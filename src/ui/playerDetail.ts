/** 測試身分點開的各玩家細項：在被點的那一項下方展開，再點一次收起。 */
import type { StatTab } from '../net/tally';
import { sinceDay, lastHours, WEEK } from '../net/tally';
import { fetchPlayers, type PlayerSum } from '../net/players';
import { clock, el } from './dom';

export const hrs = (v: number): string => (v < 3600 ? `${Math.round(v / 60)} 分` : `${(v / 3600).toFixed(1)} 小時`);
type Line = { name: string; v: number; cells: string[] };
/** 讓 at 可以點開；host：細項放在哪個元素後面 */
export function expandable(at: HTMLElement, host: () => HTMLElement, head: readonly string[], pick: (l: PlayerSum[]) => Line[]): void {
  let open: HTMLElement | null = null; at.classList.add('tapme'); at.tabIndex = 0; at.setAttribute('role', 'button'); const go = (): void => {
    if (open) { open.remove(); open = null; return; } const box = (open = el('div', 'pdetail', '讀取中…')); host().after(box);
    void fetchPlayers().then((l) => { if (open !== box) return; if (!l) { box.textContent = '暫時連不上雲端。'; return; } const rows = pick(l).sort((a, b) => b.v - a.v); if (!rows.length) { box.textContent = '還沒有玩家有這項紀錄。'; return; } const row = (c: readonly string[], cls = ''): HTMLElement => { const r = el('div', 'pdrow' + cls); r.style.setProperty('--n', String(c.length - 1)); r.append(...c.map((x, i) => el(i ? 'span' : 'b', '', x))); return r; }; box.replaceChildren(row(head, ' head'), ...rows.map((r) => row([r.name, ...r.cells]))); });
  }; at.addEventListener('click', go); at.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
}
const one = (l: PlayerSum[], f: (p: PlayerSum) => number, s: (v: number) => string): Line[] => l.map((p) => ({ p, v: f(p) })).filter((x) => x.v > 0).map(({ p, v }) => ({ name: p.name, v, cells: [s(v)] }));
/** 六個模式分頁裡可以點開的項目 */
export const statLines: Record<string, (tab: StatTab, l: PlayerSum[]) => Line[]> = {
  總遊戲次數: (t, l) => one(l, (p) => p.m.tab[t]?.g ?? 0, (v) => `${v.toLocaleString()} 場`),
  總遊玩時間: (t, l) => one(l, (p) => p.m.tab[t]?.t ?? 0, hrs),
  一週內遊玩時間: (t, l) => one(l, (p) => lastHours(p.m.h?.[t], Date.now(), WEEK), hrs),
  本日遊玩時間: (t, l) => one(l, (p) => sinceDay(p.m.h?.[t], Date.now()), hrs),
  平均存活: (t, l) => one(l, (p) => { const m = p.m.tab[t]; return m?.g ? m.t / m.g : 0; }, clock),
};
export const legendLines = (id: string, name: string, l: PlayerSum[]): Line[] => l.flatMap((p) => { const q = p.m.lg?.[id], k = p.kills[name] ?? 0; if (!q && !k) return []; const b = q?.b ?? 0, o = q?.o ?? 0; return [{ name: p.name, v: b * 1000 + o + k, cells: [String(b), String(o), b ? `${Math.round((o / b) * 100)}%` : '—', String(k), q?.n ? clock(q.s / q.n) : '—'] }]; });
export const killLines = (name: string, l: PlayerSum[]): Line[] => one(l, (p) => p.kills[name] ?? 0, (v) => `${v} 次`);
