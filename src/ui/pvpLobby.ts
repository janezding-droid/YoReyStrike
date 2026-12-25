/** 對戰大廳：選人數、隨機配對、開房與加入、練習場；段位排行與規則說明。 */
import { PVP, SHOP, SIDE_COLORS, TIERS } from '../config/pvp';
import { WEAPON_MAP, type WeaponId } from '../config/weapons';
import { cleanName, nameLocked, profile, setName } from '../net/cloud';
import { createPvp, fetchLadder, joinPvp, myRecord, quickPvp, type PvpLink, type PvpNet, type PvpRecord } from '../net/pvp';
import { PvpBots } from '../net/pvpBots';
import { sidesOf, tierOf, tierText } from '../sim/pvpRules';
import { btn, el, Modal } from './dom';

type Tab = 'play' | 'ladder' | 'rule';
const NAMES: Record<number, string> = { 2: '1v1', 3: '1v1v1', 4: '1v1v1v1' };
const rate = (g = 0, w = 0): string => (g ? `${Math.round((100 * w) / g)}%` : '—');
let size = 2;
export class PvpLobby extends Modal {
  private tab: Tab = 'play'; private body = el('div', 'body'); private room: PvpNet | null = null; private timer = 0; private gen = 0; private rec: PvpRecord | null = null; private busy = false; private msg = '';
  constructor(host: HTMLElement, private starter: () => WeaponId, private go: (l: PvpLink) => void, private onClose: () => void) { super(host, 'cloud'); }
  present(tab: Tab = 'play'): void { this.tab = tab; this.msg = ''; this.rec = null; this.render(); this.show(); void myRecord().then((r) => { this.rec = r; if (this.open && !this.room && !this.busy && this.tab === 'play') this.render(); }); }
  close(): void { this.drop(); this.hide(); this.onClose(); }
  key(code: string): boolean { if (!this.open) return false; if (code === 'Escape') this.close(); return true; }
  private drop(): void { clearInterval(this.timer); const r = this.room; this.room = null; if (r) void r.leaveLobby(); }
  private render(): void {
    this.gen++; const p = el('div', 'panel wide'), tabs = el('nav', 'tabs');
    for (const [k, n] of [['play', '對戰'], ['ladder', '段位排行'], ['rule', '規則']] as const) tabs.append(btn(n, 'tab' + (k === this.tab ? ' on' : ''), () => { if (!this.room) { this.tab = k; this.render(); } }));
    const who = el('div', 'who'), name = el('input', 'namein'); name.maxLength = 16; name.placeholder = '輸入暱稱（對手看得到）'; name.value = profile().name; name.setAttribute('aria-label', '暱稱'); name.disabled = nameLocked() || !!this.room;
    name.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') name.blur(); }); name.addEventListener('change', () => { name.value = setName(name.value).name; });
    who.append(el('span', '', '暱稱'), name, btn('關閉', 'btn small', () => this.close())); this.body = el('div', 'body'); p.append(tabs, who, this.body); this.root.replaceChildren(p);
    if (this.room) this.waiting(); else if (this.tab === 'play') this.play(); else if (this.tab === 'ladder') void this.ladder(); else this.rules();
  }
  private play(): void {
    const b = this.body, r = this.rec, card = el('div', 'pvpcard');
    if (r) { const t = el('b', 'tier', tierText(r.elo)); t.style.color = tierOf(r.elo).color; card.append(t, el('span', '', `Elo ${r.elo}`), el('span', '', `${r.g} 場 ${r.w} 勝`), el('span', '', `勝率 ${rate(r.g, r.w)}`)); for (const n of [2, 3, 4]) { const q = r.m?.[n]; if (q) card.append(el('small', '', `${NAMES[n]} ${q.g} 場 勝率 ${rate(q.g, q.w)}`)); } } else card.append(el('span', '', '讀取戰績中…'));
    const g = el('div', 'seg big'); for (const n of [2, 3, 4]) g.append(btn(NAMES[n], n === size ? 'on' : '', () => { size = n; this.render(); }));
    const note = el('p', 'note warn', this.msg), need = (): boolean => { if (cleanName(profile().name)) return true; note.textContent = '請先在上方輸入暱稱。'; return false; };
    const run = (t: string, f: () => Promise<PvpNet | string>): void => { if (!need()) return; note.textContent = t; for (const x of b.querySelectorAll('button')) (x as HTMLButtonElement).disabled = true; const gen = this.gen; this.busy = true; void f().then((x) => { this.busy = false; if (gen !== this.gen || !this.open) { if (typeof x !== 'string') void x.leaveLobby(); return; } if (typeof x === 'string') { this.msg = x; this.render(); return; } this.msg = ''; this.room = x; this.render(); this.timer = window.setInterval(() => this.tick(), 300); }); };
    const code = el('input', 'namein'); code.placeholder = '輸入房間代碼'; code.maxLength = 8; code.setAttribute('aria-label', '房間代碼'); code.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') join.click(); });
    const join = btn('加入', 'btn', () => run('加入中…', () => joinPvp(code.value, this.starter()))), r1 = el('div', 'bar'), r2 = el('div', 'bar');
    r1.append(btn('隨機配對', 'btn primary', () => run('尋找對手中…', () => quickPvp(size, this.starter()))), btn('建立房間', 'btn', () => run('建立中…', () => createPvp(size, this.starter(), false))), btn('練習場（對電腦）', 'btn', () => { this.hide(); this.go(new PvpBots(size, this.starter())); })); r2.append(code, join);
    b.replaceChildren(card, g, el('p', 'note', `起始武器：${WEAPON_MAP[this.starter()].name}（在標題畫面更換）。五輪「清怪 → 決鬥」，約 ${size === 2 ? '5～8' : '7～8'} 分鐘。`), r1, r2, note);
  }
  private tick(): void {
    const r = this.room; if (!r) return;
    if (r.startAt) { clearInterval(this.timer); this.room = null; this.hide(); this.go(r); return; }
    if (r.data.state === 'gone') { clearInterval(this.timer); r.close(); this.room = null; this.msg = '房主已離開，房間關閉。'; this.render(); return; }
    this.waiting();
  }
  private waitSig = '';
  private waiting(): void {
    const r = this.room!, d = r.data, sig = JSON.stringify(d.u) + r.error; if (sig === this.waitSig && this.body.childElementCount) return; this.waitSig = sig;
    const st = el('div', 'lobby'), l = el('div', 'pvprank'); st.append(el('p', 'note', d.state === 'pvpopen' ? `${NAMES[d.n]} 配對中，人到齊自動開打。也可以把代碼給朋友：` : `${NAMES[d.n]}　把代碼告訴朋友，人到齊自動開打：`), el('div', 'code', r.code));
    for (const i of sidesOf(d)) { const u = d.u?.[i], q = el('div', 'pvprow wait'); q.style.setProperty('--pc', SIDE_COLORS[i]); if (u) { const t = el('span', 'tier', tierText(u.elo)); t.style.color = tierOf(u.elo).color; q.append(el('b', 'no', String(i + 1)), el('span', 'nm', u.name + (i === r.side ? '（你）' : '')), t, el('span', 'elo', `Elo ${u.elo}`)); } else q.append(el('b', 'no', String(i + 1)), el('span', 'nm', '等待加入…')); l.append(q); }
    st.append(l); if (r.error) st.append(el('p', 'note warn', r.error)); st.append(btn('離開房間', 'btn', () => { this.drop(); this.waitSig = ''; this.render(); })); this.body.replaceChildren(st);
  }
  private async ladder(): Promise<void> {
    const g = this.gen, b = this.body; b.replaceChildren(el('p', 'note', '讀取中…')); const rows = await fetchLadder(); if (g !== this.gen) return;
    if (!rows || !rows.length) { b.replaceChildren(el('p', 'note', '目前還沒有對戰紀錄，或暫時連不上雲端。')); return; }
    const l = el('div', 'pvprank'), me = profile().pid; rows.slice(0, 100).forEach((r, i) => { const q = el('div', 'pvprow ladder' + (r.pid === me ? ' me' : '')), t = el('span', 'tier', tierText(r.elo)); t.style.color = tierOf(r.elo).color; q.append(el('b', 'no', String(i + 1)), el('span', 'nm', r.name), t, el('span', 'elo', String(r.elo)), el('span', '', `${r.g} 場 ${r.w} 勝`), el('span', '', `勝率 ${rate(r.g, r.w)}`)); l.append(q); });
    b.replaceChildren(l, el('p', 'hint', `段位：${TIERS.map((t) => `${t.name} ${t.min || ''}`.trim()).join('、')}。前 10 場變動較大，方便快速定位。`));
  }
  private rules(): void {
    const s = (x: number): string => `${x / 1000} 秒`, d = el('dl', 'glossary');
    for (const [a, t] of [
      ['流程', `先在自己的獵場清怪 ${s(PVP.firstHunt)}，之後每 ${s(PVP.hunt)}全員被傳進同一座決鬥場打 ${s(PVP.clash)}，共 ${PVP.rounds} 輪。經驗是一般模式的 ${PVP.xp} 倍。`],
      ['得分', `每輪比誰撐得久、剩餘生命多，贏過一人得 1 分；在獵場倒下扣 1 分，原地重生。達到（人數−1）×${PVP.goal} 分提前獲勝，否則 ${PVP.rounds} 輪後比總分。`],
      ['決鬥', '你的武器會自動攻擊對手，真的打中才算；石頭與樹能擋。對手的主要流派會化成彈幕朝你襲來，走位或閃現可以躲。進場生命＝在獵場剩下的比例（至少一半），所以別殘血進場。最後 12 秒傷害逐漸加倍。'],
      ['戰意', `擊殺 +${PVP.will.kill}、精英 +${PVP.will.elite}、首領 +${PVP.will.boss}、金幣 +${PVP.will.coin}。${SHOP.map((x) => `${x.name}（${x.cost}）：${x.desc}`).join('；')}。`],
      ['逆轉', `每輪第一名搶走其他人 ${PVP.will.steal * 100}% 的戰意；最後一名得到一個 ${PVP.comeback} 獎寶箱。先倒下的人也會先回獵場繼續養成。`],
      ['目標', '點上方的對手可以指定派兵與詛咒的對象，沒指定就是目前分數最高的人。'],
    ]) { const r = el('div'); r.append(el('dt', '', a), el('dd', '', t)); d.append(r); }
    this.body.replaceChildren(d);
  }
}
