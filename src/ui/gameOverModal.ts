/** 標題畫面與陣亡戰報。 */
import { runMeta } from './runSave';
import { BOSSES } from '../config/bosses';
import { DIFFICULTIES, DIFFICULTY_MAP, type DifficultyId } from '../config/difficulty';
import { STARTERS, WEAPON_MAP, type WeaponId } from '../config/weapons';
import { short } from '../render/fxRenderer';
import { damageRows } from '../sim/progression';
import type { World } from '../sim/world';
import type { RunRecord, Store } from './store';
import { btn, clock, el, iconEl, Modal } from './dom';

export class GameOverModal extends Modal {
  constructor(host: HTMLElement, private again: (seed?: number) => void, private title: () => void) { super(host, 'over'); }
  present(w: World, rec: { best: RunRecord | null; isBest: boolean }): void {
    const s = w.stats, p = el('div', 'panel wide'), head = el('header');
    head.append(el('h2', '', w.stats.endedEarly ? '提早結算' : '戰死沙場'), el('p', '', rec.isBest ? `${w.diff.name}新紀錄！` : rec.best ? `${w.diff.name}最佳：${clock(rec.best.time)}，擊殺 ${rec.best.kills.toLocaleString()}` : ''));
    const dl = el('dl', 'stats'), rows: [string, string][] = [['難度', w.diff.name], ['存活時間', clock(w.time)], ['等級', String(w.level)], ['擊殺總數', s.kills.toLocaleString()], ['最高連殺', String(s.bestStreak)], ['擊破首領', String(s.bossKills)], ['最高階舊王', s.topEx >= 0 ? BOSSES[s.topEx % BOSSES.length].name : '無'], ['開啟寶箱', String(s.chests)], ['分數', s.score.toLocaleString()]];
    for (const [a, b] of rows) { const r = el('div'); r.append(el('dt', '', a), el('dd', '', b)); dl.append(r); }
    const rowsD = damageRows(w), sum = rowsD.reduce((a, r) => a + r.dmg, 0) || 1, top = rowsD[0]?.dmg || 1, tb = el('div', 'dmg');
    for (const r of rowsD) { const q = el('div', 'drow'), bar = el('div', 'dbar'), f = el('i'); f.style.transform = `scaleX(${(r.dmg / top).toFixed(3)})`; bar.append(f); const mid = el('div', 'dmid'); const l = el('div', 'dl'); l.append(el('b', '', r.name), el('span', '', `${short(r.dmg)}　${((r.dmg / sum) * 100).toFixed(1)}%　DPS ${short(r.dps)}`)); mid.append(l, bar); q.append(iconEl(r.id, r.evolved), mid); tb.append(q); }
    const body = el('div', 'body'); body.append(dl); if (s.defeated.length) body.append(el('h3', '', '擊破首領'), el('p', 'names', s.defeated.join('、'))); body.append(el('h3', '', '武器傷害'), tb);
    const seed = el('div', 'seedrow'), cp = btn('複製種子碼', 'btn small', () => { void navigator.clipboard?.writeText(String(w.seed)).then(() => (cp.textContent = '已複製')).catch(() => (cp.textContent = String(w.seed))); }); seed.append(el('span', '', `種子碼 ${w.seed}`), cp); body.append(seed);
    const bar = el('div', 'bar'); bar.append(btn('再戰一場', 'btn primary', () => this.again()), btn('同種子重玩', 'btn', () => this.again(w.seed)), btn('回到標題', 'btn', () => this.title()));
    p.append(head, body, bar); this.root.replaceChildren(p); this.show();
  }
}
export class TitleModal extends Modal {
  private pick: WeaponId = STARTERS[0];
  constructor(host: HTMLElement, private store: Store, private diag: () => void, private start: (w: WeaponId, seed: string, d: DifficultyId) => void, private resume: () => void, private cloud: (t: 'board' | 'stats' | 'duel') => void) { super(host, 'title'); }
  present(keepSeed = ''): void {
    const diff = this.store.diff, p = el('div', 'titlebox'), h = el('h1'); h.append(el('span', '', '右鋭'), el('span', '', '特攻'));
    const cards = el('div', 'starters'); for (const id of STARTERS) { const c = btn('', 'starter' + (id === this.pick ? ' on' : ''), () => { this.pick = id; this.present(seed.value); }); c.append(iconEl(id), el('b', '', WEAPON_MAP[id].name)); cards.append(c); }
    const go = btn('開戰', 'btn primary big', () => this.start(this.pick, seed.value.trim(), diff)), seed = el('input', 'seedin'); seed.placeholder = '種子碼（選填）'; seed.setAttribute('aria-label', '種子碼'); seed.maxLength = 24; seed.value = keepSeed; seed.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') go.click(); });
    const dr = el('div', 'diffs'); for (const x of DIFFICULTIES) { const q = btn(x.name, 'dbtn' + (x.id === diff ? ' on' : ''), () => { const keep = seed.value; this.store.diff = x.id; this.present(keep); }); q.style.setProperty('--dc', x.color); dr.append(q); }
    const b = this.store.best(diff), best = el('p', 'best', b ? `${DIFFICULTY_MAP[diff].name}最佳 ${clock(b.time)}　Lv.${b.level}　擊殺 ${b.kills.toLocaleString()}` : '擊敗曾逼你逃命的王，再看著他們淪為雜兵。');
    p.append(h, el('p', 'desc', WEAPON_MAP[this.pick].desc), cards, dr, el('p', 'desc dd', DIFFICULTY_MAP[diff].desc), go);
    const m = runMeta();
    if (m) { const r = btn(`繼續上一局　${DIFFICULTY_MAP[m.diff].name}　${clock(m.time)}　Lv.${m.level}`, 'btn resume', () => this.resume()); p.append(r); }
    const net = el('div', 'netrow'); net.append(btn('排行榜', 'btn small', () => this.cloud('board')), btn('數據總覽', 'btn small', () => this.cloud('stats')), btn('同種子對決', 'btn small', () => this.cloud('duel')));
    p.append(net, best, seed);
    const ver = el('div', 'ver'); ver.append(el('span', '', `版本 ${__BUILD__}`), btn('觸控診斷', 'linkbtn', () => this.diag())); p.append(ver);
    const hs = this.store.history; if (hs.length > 1) { const d = el('details', 'hist'); d.append(el('summary', '', '歷史紀錄')); for (const r of hs) d.append(el('div', '', `${DIFFICULTY_MAP[r.diff ?? 'ultra'].name}　${clock(r.time)}　Lv.${r.level}　擊殺 ${r.kills.toLocaleString()}　首領 ${r.bosses}`)); p.append(d); }
    this.root.replaceChildren(p); this.show();
  }
  key(code: string): boolean { if (!this.open || (code !== 'Enter' && code !== 'Space')) return false; (this.root.querySelector('.primary') as HTMLElement).click(); return true; }
}
