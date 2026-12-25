/** 雲端面板：排行榜、全體數據總覽、對決大廳。 */
import { DIFFICULTIES, DIFFICULTY_MAP, type DifficultyId } from '../config/difficulty';
import { LEGACY_PASSIVES, PASSIVE_MAP, type PassiveId } from '../config/passives';
import { WEAPON_MAP, type WeaponId } from '../config/weapons';
import { bySchool, SCHOOL_MAP, schoolOf, schoolRank } from '../config/schools';
import { LEGENDS } from '../config/legends';
import { short } from '../render/fxRenderer';
import { fetchBoard, fetchKills, fetchOwnKills, fetchStats, flushOutbox, pendingUploads, type BoardRow, type ItemStat } from '../net/board';
import { PASSIVE_MAX } from '../config/passives';
import { WEAPON_MAX } from '../config/weapons';
import { cleanName, profile, nameLocked, setName } from '../net/cloud';
import { createDuel, DUEL, joinDuel, quickMatch, type Duel } from '../net/duel';
import { btn, clock, el, iconEl, Modal } from './dom';

export type CloudTab = 'board' | 'stats' | 'duel';
const pct = (a: number, b: number): string => (b > 0 ? `${((a / b) * 100).toFixed(1)}%` : '—');

/** 排行榜單人詳情：武器組合、總 DPS、對首領 DPS；舊紀錄沒有這些資料 */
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
  private tab: CloudTab = 'board'; private diff: DifficultyId = 'normal'; private kills = false; private body = el('div', 'body');
  private lobby: Duel | null = null; private timer = 0; private gen = 0;
  constructor(host: HTMLElement, private getDiff: () => DifficultyId, private getStarter: () => WeaponId, private onDuel: (d: Duel) => void, private onClose: () => void) { super(host, 'cloud'); }
  present(tab: CloudTab): void { this.tab = tab; this.diff = this.getDiff(); this.render(); this.show(); void flushOutbox(); }
  close(): void { void this.cancelLobby(); this.hide(); this.onClose(); }
  private render(): void {
    this.gen++;
    const p = el('div', 'panel wide'), tabs = el('div', 'tabs');
    for (const [k, n] of [['board', '排行榜'], ['stats', '數據總覽'], ['duel', '同種子對決']] as const) tabs.append(btn(n, 'tab' + (k === this.tab ? ' on' : ''), () => { if (this.lobby && k !== 'duel') return; this.tab = k; this.render(); }));
    const who = el('div', 'who'), name = el('input', 'namein'); name.maxLength = 16; name.placeholder = '輸入暱稱（排行榜與對決顯示）'; name.value = profile().name;
    name.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') name.blur(); });
    name.addEventListener('change', () => { name.value = setName(name.value).name; }); if (nameLocked()) { name.disabled = true; name.title = '本局結束後才能改名'; }
    who.append(el('span', '', '暱稱'), name, btn('關閉', 'btn small', () => this.close()));
    const dr = el('div', 'diffs');
    if (this.tab !== 'duel' || !this.lobby) for (const x of DIFFICULTIES) { const q = btn(x.name, 'dbtn' + (x.id === this.diff && !(this.kills && this.tab === 'board') ? ' on' : ''), () => { this.diff = x.id; this.kills = false; this.render(); }); q.style.setProperty('--dc', x.color); dr.append(q); }
    if (this.tab === 'board') dr.append(btn('擊殺總榜', 'dbtn' + (this.kills ? ' on' : ''), () => { this.kills = true; this.render(); }));
    this.body = el('div', 'body');
    p.append(tabs, who, dr, this.body); this.root.replaceChildren(p);
    if (this.tab === 'board') void (this.kills ? this.killBoard() : this.board()); else if (this.tab === 'stats') void this.stats(); else this.duel();
  }
  private loading(): number { this.body.replaceChildren(el('p', 'note', '讀取中…')); return this.gen; }
  private fail(): void { this.body.replaceChildren(el('p', 'note', '無法連線到雲端，請確認網路後再開一次。')); }
  private async board(): Promise<void> {
    const g = this.loading(), rows = await fetchBoard(this.diff); if (g !== this.gen) return;
    if (!rows) return this.fail();
    const me = profile().pid, t = el('div', 'board'), n = pendingUploads();
    if (n) this.body.replaceChildren(el('p', 'note', `尚有 ${n} 局成績等待上傳，連線後會自動補傳。`)); else this.body.replaceChildren();
    if (!rows.length) { this.body.append(el('p', 'note', `${DIFFICULTY_MAP[this.diff].name}還沒有人上榜，第一名等你來拿。`)); return; }
    const head = el('div', 'brow head'); for (const s of ['#', '暱稱', '存活', '等級', '擊殺', '首領', '死於']) head.append(el('span', '', s)); t.append(head);
    rows.forEach((r, i) => {
      const q = el('button', 'brow' + (r.pid === me ? ' me' : '')); q.type = 'button';
      q.append(el('span', '', String(i + 1)), el('b', '', r.name || '無名騎士'), el('span', '', clock(r.time)), el('span', '', String(r.level)), el('span', '', r.kills.toLocaleString()), el('span', '', String(r.bosses)), el('span', 'kb', r.kb === '小怪' ? '雜兵' : r.kb || '—'));
      let open: HTMLElement | null = null;
      q.addEventListener('click', () => { q.blur(); if (open) { open.remove(); open = null; q.classList.remove('open'); return; } open = loadout(r); q.after(open); q.classList.add('open'); });
      t.append(q);
    });
    this.body.append(t, el('p', 'hint', '點一列可查看該玩家最佳紀錄的武器組合與 DPS。「死於」是給最後一擊的敵人，自行結束的顯示提早結算；更新前的紀錄沒有這項。'));
  }
  /** 擊殺總榜：三個難度合計，誰殺了最多玩家 */
  private async killBoard(): Promise<void> {
    const g = this.loading(), [rows, own] = await Promise.all([fetchKills(), fetchOwnKills()]); if (g !== this.gen) return;
    if (!rows) return this.fail();
    if (!rows.length) { this.body.replaceChildren(el('p', 'note', '還沒有人被擊殺過。')); return; }
    const t = el('div', 'kchart'), top = rows[0][1], legends = new Set(LEGENDS.map((x) => x.name));
    for (const [name, n] of rows) { const q = el('div', 'krow'), bar = el('i'); bar.style.width = `${(n / top) * 100}%`; bar.style.setProperty('--kc', legends.has(name) ? '#7a6ad0' : name === '精英' || name === '雜兵' ? '#6a6670' : '#a23a34'); const mine = Math.min(n, own[name] ?? 0), num = el('span', '', String(n)); if (mine) { const u = el('u'); u.style.width = `${(mine / n) * 100}%`; bar.append(u); num.append(el('em', '', `（${mine}）`)); } q.append(el('b', '', name), bar, num); q.setAttribute('aria-label', `${name} ${n} 次${mine ? `，其中你 ${mine} 次` : ''}`); t.append(q); }
    this.body.replaceChildren(t, el('p', 'hint', '三個難度合計，從 12 月 24 日晚間的版本開始統計。紅＝首領、紫＝地方傳奇、灰＝精英與雜兵；黃色與括號內的數字是你自己被擊殺的次數。'));
  }
  private async stats(): Promise<void> {
    const g = this.loading(), s = await fetchStats(this.diff); if (g !== this.gen) return;
    if (!s || !s.games) { this.body.replaceChildren(el('p', 'note', `${DIFFICULTY_MAP[this.diff].name}尚無資料。打完一局（未使用除錯功能）就會計入。`)); return; }
    const dl = el('dl', 'stats');
    for (const [a, b] of [['總遊戲次數', s.games.toLocaleString()], ['總遊玩時間', `${(s.timeSum / 3600).toFixed(1)} 小時`], ['平均存活', clock(s.timeSum / s.games)], ['平均擊殺', Math.round(s.killSum / s.games).toLocaleString()], ['平均擊破首領', (s.bossSum / s.games).toFixed(1)], ['平均等級', (s.levelSum / s.games).toFixed(1)], ['提早結算比例', pct(s.early, s.games)]]) { const r = el('div'); r.append(el('dt', '', a), el('dd', '', b)); dl.append(r); }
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
    this.body.replaceChildren(dl, table('武器（選取率＝升級時出現新武器而被選走的比例）', s.w ?? {}, true), table('被動', s.p ?? {}, false));
  }
  // ── 對決大廳 ──
  private duel(): void {
    const b = this.body;
    if (this.lobby) { this.lobbyView(); return; }
    const info = el('p', 'note', `兩人用同一個種子、同難度（${DIFFICULTY_MAP[this.diff].name}）、同起始武器同時開打，畫面上方即時顯示對手戰況。存活較久者勝，同秒比擊殺。`);
    const code = el('input', 'namein'); code.placeholder = '輸入對方的房間代碼'; code.maxLength = 8; code.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') join.click(); });
    const msg = el('p', 'note warn');
    const need = (): boolean => { if (cleanName(profile().name)) return true; msg.textContent = '請先在上方輸入暱稱。'; return false; };
    const busy = (t: string): void => { msg.textContent = t; for (const x of b.querySelectorAll('button')) (x as HTMLButtonElement).disabled = true; };
    const done = (d: Duel | string | null): void => {
      for (const x of b.querySelectorAll('button')) (x as HTMLButtonElement).disabled = false;
      if (!d || typeof d === 'string') { msg.textContent = typeof d === 'string' ? d : '無法連線到雲端，請稍後再試。'; return; }
      this.lobby = d; this.render(); this.poll();
    };
    const create = btn('建立房間', 'btn primary', () => { if (need()) { busy('建立中…'); void createDuel(this.diff, this.getStarter(), false).then(done); } });
    const quick = btn('隨機配對', 'btn', () => { if (need()) { busy('尋找對手中…'); void quickMatch(this.diff, this.getStarter()).then(done); } });
    const join = btn('加入', 'btn', () => { if (need()) { busy('加入中…'); void joinDuel(code.value).then(done); } });
    const row1 = el('div', 'bar'), row2 = el('div', 'bar'); row1.append(create, quick); row2.append(code, join);
    b.replaceChildren(info, row1, row2, msg);
  }
  private lobbyView(): void {
    const d = this.lobby; if (!d) return;
    const D = d.data, st = el('div', 'lobby');
    if (!D) { st.append(el('p', 'note', '連線中…')); }
    else if (D.state === 'gone') { st.append(el('p', 'note', '房間已關閉。')); }
    else if (!d.startAt) {
      st.append(el('p', 'note', D.state === 'open' ? '隨機配對中，等待其他玩家加入…' : '把這個代碼告訴對手：'), el('div', 'code', d.code), el('p', 'note', `${DIFFICULTY_MAP[D.diff].name}　起始武器 ${WEAPON_MAP[D.starter].name}`));
    } else st.append(el('p', 'note', `已配對：${d.oppName}`), el('div', 'code', '準備開打'));
    if (d.error) st.append(el('p', 'note warn', d.error));
    st.append(btn('取消', 'btn', () => { void this.cancelLobby(); this.render(); }));
    this.body.replaceChildren(st);
  }
  private poll(): void {
    clearTimeout(this.timer);
    const d = this.lobby; if (!d) return;
    void d.sync().then(() => {
      if (this.lobby !== d) return;
      if (d.startAt && d.data?.g) { this.lobby = null; this.hide(); this.onDuel(d); return; }
      if (d.data && d.data.state === 'open' && d.now() - d.data.created > DUEL.openMaxAge * 3) d.error = '目前沒有其他人在配對，可以改用「建立房間」把代碼傳給朋友。';
      if (this.tab === 'duel' && this.open) this.lobbyView();
      this.timer = window.setTimeout(() => this.poll(), DUEL.poll);
    });
  }
  private async cancelLobby(): Promise<void> { const d = this.lobby; this.lobby = null; clearTimeout(this.timer); if (d) await d.leave(); }
  key(code: string): boolean { if (!this.open) return false; if (code === 'Escape') this.close(); return true; }
}
