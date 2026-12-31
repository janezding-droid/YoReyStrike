/** 雲端面板：封神榜、全體數據總覽、對決大廳。 */
import { HONOR } from '../config/balance';
import { DIFFICULTIES, DIFFICULTY_MAP, type DifficultyId } from '../config/difficulty';
import { LEGACY_PASSIVES, PASSIVE_MAP, type PassiveId } from '../config/passives';
import { WEAPON_MAP, type WeaponId } from '../config/weapons';
import { bySchool, SCHOOL_MAP, schoolOf, schoolRank } from '../config/schools';
import { LEGENDS } from '../config/legends';
import { short } from '../render/fxRenderer';
import { renameBoard, fetchAiRuns, fetchBoard, fetchKills, fetchOwnKills, fetchStats, flushOutbox, pendingUploads, type BoardId, type BoardRow, type ItemStat } from '../net/board';
import { PASSIVE_MAX } from '../config/passives';
import { WEAPON_MAX } from '../config/weapons';
import { fetchMine, fetchRecent, lastHours, sinceDay, type StatTab, WEEK } from '../net/tally';
import { expandable, hrs, killLines, statLines } from './playerDetail';
import { fetchWins } from '../net/teamLog';
import { legendPanel } from './legendStats';
import { teamPanel } from './teamDetail';
import { isAdmin, profile, nameLocked, setName } from '../net/cloud';
import { fetchLadder } from '../net/pvp';
import { ladderList } from './pvpLobby';
import { btn, clock, editable, el, iconEl, Modal } from './dom';

export type CloudTab = 'board' | 'stats';
type View = DifficultyId | 'honor' | 'kills' | 'pvp' | 'coop' | 'ai' | 'legends';
const pct = (a: number, b: number): string => (b > 0 ? `${((a / b) * 100).toFixed(1)}%` : '—');

/** 封神榜單人詳情：武器組合、總 DPS、對首領 DPS；舊紀錄沒有這些資料 */
function loadout(r: BoardRow): HTMLElement {
  const d = el('div', 'loadout');
  if (!r.ld || !r.ld.length) { d.append(el('p', 'note', '這筆是舊版紀錄，當時還沒有記錄武器與 DPS。')); return d; }
  const sum = el('div', 'ldsum'); sum.append(el('span', '', `總 DPS ${short(r.dps ?? 0)}`), el('span', '', `對首領 DPS ${short(r.bdps ?? 0)}`)); d.append(sum);
  const tb = el('div', 'ldtable'), head = el('div', 'ldrow head'); for (const h of ['', '武器', '等級', '總傷害', 'DPS', '對首領 DPS']) head.append(el('span', '', h)); tb.append(head);
  // 舊紀錄的 DPS 以「取得後」為分母，加總會大於總 DPS：總傷害與存活時間都在，可重算；對首領則缺少原始傷害，只能標示
  const old = Math.abs(r.ld.reduce((a, x) => a + x.dps, 0) - (r.dps ?? 0)) > Math.max(2, (r.dps ?? 0) * 0.01);
  for (const x of bySchool(r.ld, (q) => q.id)) {
    const def = WEAPON_MAP[x.id as WeaponId]; if (!def) continue;
    const q = el('div', 'ldrow'); q.append(iconEl(x.id, x.evo), el('b', '', x.evo ? def.evo.name : def.name), el('span', '', x.lv > WEAPON_MAX ? `超限 +${x.lv - WEAPON_MAX}` : `Lv.${x.lv}`), el('span', '', short(x.dmg)), el('span', '', short(old ? x.dmg / Math.max(1, r.time) : x.dps)), el('span', '', short(x.bdps) + (old ? '＊' : ''))); tb.append(q);
  }
  d.append(tb);
  if (old) d.append(el('p', 'hint', '＊這筆紀錄來自舊版：各武器的對首領 DPS 是從取得該武器後才起算，所以相加會大於上方的總對首領 DPS。其他欄位已用同一時間換算。'));
  if (r.pas?.length) { const ps = el('div', 'ldpas'); for (const p of bySchool(r.pas, (q) => q.id)) { const m = PASSIVE_MAP[p.id as PassiveId] ?? LEGACY_PASSIVES[p.id]; if (!m) continue; const c = el('span', 'chip'); c.append(iconEl(p.id), el('span', '', `${m.name} ${p.lv > PASSIVE_MAX ? `超限 +${p.lv - PASSIVE_MAX}` : `Lv.${p.lv}`}`)); ps.append(c); } d.append(ps); }
  return d;
}
export class CloudModal extends Modal {
  private tab: CloudTab = 'board'; private view: View = 'normal'; private body = el('div', 'body');
  private gen = 0; private msg = '';
  constructor(host: HTMLElement, private getDiff: () => DifficultyId, private onClose: () => void) { super(host, 'cloud'); }
  present(tab: CloudTab): void { this.tab = tab; this.view = this.getDiff(); this.render(); this.show(); void flushOutbox(); }
  close(): void { this.hide(); this.onClose(); }
  private render(): void {
    this.gen++;
    const p = el('div', 'panel wide' + (this.tab === 'stats' ? ' full' : '')), tabs = el('div', 'tabs');
    for (const [k, n] of [['board', '封神榜'], ['stats', '數據總覽']] as const) tabs.append(btn(n, 'tab' + (k === this.tab ? ' on' : ''), () => { this.tab = k; if (this.view === 'kills' || this.view === 'honor' || this.view === 'legends' || this.view === 'coop' || this.view === 'ai') this.view = this.getDiff(); this.render(); }));
    const who = el('div', 'who'), name = el('input', 'namein'); name.maxLength = 16; name.placeholder = '輸入單機暱稱（封神榜顯示）'; name.value = profile().name;
    name.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') name.blur(); });
    name.addEventListener('change', () => { const was = profile().name; name.value = setName(name.value).name; if (name.value && name.value !== was) void this.renamed(); }); if (nameLocked()) { name.disabled = true; name.title = '本局結束後才能改名'; }
    who.append(el('span', '', '暱稱'), name, btn('關閉', 'btn small', () => this.close()));
    const dr = el('div', 'diffs');
    const pick = (v: View, n: string, col = ''): void => { const q = btn(n, 'dbtn' + (v === this.view ? ' on' : ''), () => { this.view = v; this.render(); }); if (col) q.style.setProperty('--dc', col); dr.append(q); };
    for (const x of DIFFICULTIES) pick(x.id, x.name, x.color); pick('pvp', this.tab === 'board' ? '對戰積分' : '對戰', '#c08aff'); if (this.tab === 'board') { pick('kills', '擊殺總榜'); pick('honor', '榮譽榜', '#e6c25a'); } else { pick('coop', '合作', '#6ac07a'); pick('ai', 'AI', '#7ab8ff'); pick('legends', '傳奇統計'); }
    this.body = el('div', 'body');
    p.append(tabs, who, dr, this.body); this.root.replaceChildren(p);
    if (this.view === 'legends') this.body.append(legendPanel()); else if (this.tab === 'stats') void this.stats(); else if (this.view === 'kills') void this.killBoard(); else if (this.view === 'pvp') void this.ladder(); else void this.board();
  }
  private loading(): number { this.body.replaceChildren(el('p', 'note', '讀取中…')); return this.gen; }
  private fail(): void { this.body.replaceChildren(el('p', 'note', '無法連線到雲端，請確認網路後再開一次。')); }
  private async board(): Promise<void> {
    const g = this.loading(), diff = this.view as BoardId, rows = await fetchBoard(diff); if (g !== this.gen) return;
    if (!rows) return this.fail();
    const t = el('div', 'board'), n = pendingUploads();
    if (n) this.body.replaceChildren(el('p', 'note', `尚有 ${n} 局成績等待上傳，連線後會自動補傳。`)); else this.body.replaceChildren();
    if (!rows.length) { this.body.append(el('p', 'note', diff === 'honor' ? `還沒有 AI 擊敗 ${HONOR.need}。在標題按「AI」開局，打倒牠就能上榜。` : `${DIFFICULTY_MAP[diff].name}還沒有人上榜，第一名等你來拿。`)); return; }
    t.append(...this.rows(rows, true));
    if (this.msg) { this.body.append(el('p', 'note', this.msg)); this.msg = ''; }
    this.body.append(t, el('p', 'hint', (diff === 'honor' ? `AI 模式專用：固定超地獄，擊敗 ${HONOR.need} 才列入，依存活時間排名。` : '') + '點自己的暱稱可以改名；點一列可查看該玩家最佳紀錄的武器組合與 DPS。「死於」是給最後一擊的敵人，自行結束的顯示提早結算；更新前的紀錄沒有這項。'));
  }
  /** 紀錄列：點一列看武器組合與 DPS；edit＝可以點自己的暱稱改名 */
  private rows(rows: readonly BoardRow[], edit: boolean): HTMLElement[] {
    const me = profile().pid, head = el('div', 'brow head'); for (const s of ['#', '暱稱', '存活', '等級', '擊殺', '首領', '死於']) head.append(el('span', '', s));
    return [head, ...rows.map((r, i) => {
      const q = el('div', 'brow' + (r.pid === me ? ' me' : '')); q.tabIndex = 0; q.setAttribute('role', 'button'); q.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); q.click(); } });
      q.append(el('span', '', String(i + 1)), el('b', '', r.name || '無名騎士'), el('span', '', clock(r.time)), el('span', '', String(r.level)), el('span', '', r.kills.toLocaleString()), el('span', '', String(r.bosses)), el('span', 'kb', r.kb === '小怪' ? '雜兵' : r.kb || '—'));
      if (edit && r.pid === me && !nameLocked()) editable(q.children[1] as HTMLElement, (n) => { setName(n); void this.renamed(); });
      let open: HTMLElement | null = null;
      q.addEventListener('click', () => { q.blur(); if (open) { open.remove(); open = null; q.classList.remove('open'); return; } open = loadout(r); q.after(open); q.classList.add('open'); }); return q;
    })];
  }
  /** AI 分頁：昨日每一局 */
  private yesterday(): HTMLElement {
    const box = el('div'), h = el('h3', '', '昨日的每一局'), t = el('div', 'board'), note = el('p', 'hint', '讀取中…'); box.append(h, t, note);
    void fetchAiRuns().then((l) => { if (l.length) { h.textContent = `昨日的每一局（${l.length} 局）`; t.append(...this.rows(l, false)); } note.textContent = l.length ? '沒上榮譽榜的也列在這裡，新的在前；點一列看武器組合與 DPS。昨日＝前一天早上 7 點到今天早上 7 點。' : '昨日沒有 AI 模式的紀錄。昨日＝前一天早上 7 點到今天早上 7 點。'; }); return box;
  }
  /** 改名後同步到榜上 */
  private async renamed(): Promise<void> { const n = profile().name; if (!n || isAdmin()) return; const r = await renameBoard(n); if (!this.open) return; if (r.bad) this.msg = `有 ${r.bad} 筆舊版紀錄無法改名，下次刷新最佳成績時會更新。`; this.render(); }
  /** 擊殺總榜：三個難度合計，誰殺了最多玩家 */
  private async killBoard(): Promise<void> {
    const g = this.loading(), [rows, own] = await Promise.all([fetchKills(), fetchOwnKills()]); if (g !== this.gen) return;
    if (!rows) return this.fail();
    if (!rows.length) { this.body.replaceChildren(el('p', 'note', '還沒有人被擊殺過。')); return; }
    const t = el('div', 'kchart'), top = rows[0][1], legends = new Set(LEGENDS.map((x) => x.name));
    for (const [name, n] of rows) { const q = el('div', 'krow'), bar = el('i'); bar.style.width = `${(n / top) * 100}%`; bar.style.setProperty('--kc', legends.has(name) ? '#7a6ad0' : name === '精英' || name === '雜兵' ? '#6a6670' : '#a23a34'); const mine = Math.min(n, own[name] ?? 0), num = el('span', '', String(n)); if (mine) { const u = el('u'); u.style.width = `${(mine / n) * 100}%`; bar.append(u); num.append(el('em', '', `（${mine}）`)); } const nm = el('b', '', name); if (isAdmin()) expandable(nm, () => q, ['玩家', `被${name}擊殺`], (l) => killLines(name, l)); q.append(nm, bar, num); q.setAttribute('aria-label', `${name} ${n} 次${mine ? `，其中你 ${mine} 次` : ''}`); t.append(q); }
    this.body.replaceChildren(t, el('p', 'hint', '三個難度合計，從 12 月 24 日晚間的版本開始統計。紅＝首領、紫＝地方傳奇、灰＝精英與雜兵；黃色與括號內的數字是你自己被擊殺的次數。擊殺數相同時，地方傳奇在前，其次是越晚登場的首領。'));
  }
  private async stats(): Promise<void> {
    const tab: StatTab = this.view === 'pvp' ? 'pvpAll' : this.view === 'coop' ? 'coopAll' : this.view === 'ai' ? 'aiAll' : (this.view as DifficultyId), g = this.loading(), [s, near, mine] = await Promise.all([fetchStats(tab), fetchRecent(tab), fetchMine()]); if (g !== this.gen) return;
    if (!s || !s.games) { this.body.replaceChildren(el('p', 'note', this.view === 'pvp' ? '對戰尚無資料。打完一場真人對戰就會計入。' : this.view === 'coop' ? '合作尚無資料。打完一局合作就會計入。' : this.view === 'ai' ? 'AI 模式尚無資料。打完一局 AI 模式就會計入。' : `${DIFFICULTY_MAP[this.view as DifficultyId].name}尚無資料。打完一局（未使用除錯功能）就會計入。`)); return; }
    const dl = el('dl', 'stats');
    const m = mine?.tab[tab], h = mine?.h?.[tab], now = Date.now(), w0 = lastHours(h, now, WEEK), d0 = sinceDay(h, now), admin = isAdmin();
    // 第三欄＝自己的數字，沒有紀錄就留白
    const rows: [string, string, string | false | undefined][] = [
      ['總遊戲次數', s.games.toLocaleString(), m && m.g.toLocaleString()], ['總遊玩時間', hrs(s.timeSum), m && hrs(m.t)], ['一週內遊玩時間', hrs(near.week), w0 > 0 && hrs(w0)], ['本日遊玩時間', hrs(near.day), d0 > 0 && hrs(d0)],
      ['平均存活', clock(s.timeSum / s.games), m && clock(m.t / m.g)], ['平均擊殺', Math.round(s.killSum / s.games).toLocaleString(), m && Math.round(m.k / m.g).toLocaleString()], ['平均擊破首領', (s.bossSum / s.games).toFixed(1), m && (m.b / m.g).toFixed(1)], ['平均等級', (s.levelSum / s.games).toFixed(1), m && (m.l / m.g).toFixed(1)], ['提早結算比例', pct(s.early, s.games), m && pct(m.e, m.g)]];
    for (const [a, b, c] of rows) { const r = el('div'), v = el('dd', '', b); if (c) v.append(el('em', '', `(${c})`)); r.append(el('dt', '', a), v); if (admin && statLines[a]) expandable(r, () => dl, ['玩家', a], (l) => statLines[a](tab, l)); dl.append(r); }
    const table = (title: string, data: Record<string, ItemStat>, weapon: boolean): HTMLElement => {
      const box = el('div'), t = el('div', 'itable' + (weapon ? '' : ' p')), head = el('div', 'irow head');
      for (const h of weapon ? ['', '名稱', '出現', '選取率', '持有局數', '平均傷害', '進化率'] : ['', '名稱', '出現', '選取率', '持有率']) head.append(el('span', '', h));
      t.append(head);
      const rows = Object.entries(data).filter(([id]) => (weapon ? WEAPON_MAP[id as WeaponId] : PASSIVE_MAP[id as PassiveId] ?? LEGACY_PASSIVES[id])).sort((a, b) => Math.floor(schoolRank(a[0]) / 100) - Math.floor(schoolRank(b[0]) / 100) || (b[1].offer ? b[1].pick / b[1].offer : 0) - (a[1].offer ? a[1].pick / a[1].offer : 0) || b[1].own - a[1].own);
      let last: string | undefined;
      for (const [id, v] of rows) {
        const sc = schoolOf(id), sn = sc ? SCHOOL_MAP[sc].name : '通用'; if (sn !== last) { last = sn; const h2 = el('div', 'schsep', sn); if (sc) h2.style.setProperty('--sc', SCHOOL_MAP[sc].color); t.append(h2); }
        const q = el('div', 'irow'), nm = weapon ? WEAPON_MAP[id as WeaponId].name : (PASSIVE_MAP[id as PassiveId] ?? LEGACY_PASSIVES[id]).name;
        q.append(iconEl(id), el('b', '', nm), el('span', '', String(v.offer)), el('span', '', pct(v.pick, v.offer)));
        if (weapon) q.append(el('span', '', String(v.own)), el('span', '', v.own ? short(v.dmg / v.own) : '—'), el('span', '', pct(v.evo, v.own))); else q.append(el('span', '', pct(v.own, s.games)));
        t.append(q);
      }
      box.append(el('h3', '', title), t); return box;
    };
    const more: HTMLElement[] = []; if (tab === 'coopAll') { const r = el('div'), v = el('dd', '', '…'); r.append(el('dt', '', '通關次數'), v); dl.prepend(r); void fetchWins().then((n) => (v.textContent = n.toLocaleString())); let on: HTMLElement | null = null; const b = btn('詳情：撐過 30 分鐘的隊伍', 'btn small', () => { if (on) { on.remove(); on = null; } else b.after((on = teamPanel())); }); more.push(b); } if (tab === 'aiAll') more.push(this.yesterday());
    this.body.replaceChildren(dl, ...more, el('p', 'hint', `括號內是你自己的數字。本日從早上 7 點起算。${tab === 'aiAll' ? 'AI 模式每一局都計入這裡，不算進難度分頁。' : ''}${admin ? '點有底線的項目可看每位玩家的數字。' : ''}`), table('武器（選取率＝升級時出現新武器而被選走的比例）', s.w ?? {}, true), table('被動', s.p ?? {}, false));
  }
  /** 對戰模式積分與勝敗場數 */
  private async ladder(): Promise<void> {
    const g = this.loading(), rows = await fetchLadder(); if (g !== this.gen) return; if (!rows) return this.fail(); if (!rows.length) { this.body.replaceChildren(el('p', 'note', '目前還沒有對戰紀錄。')); return; }
    this.body.replaceChildren(ladderList(rows), el('p', 'hint', '依杯數排序；勝敗場數包含 1v1、NvN 與大亂鬥，大亂鬥第一名才算勝。'));
  }
  key(code: string): boolean { if (!this.open) return false; if (code === 'Escape') this.close(); return true; }
}
