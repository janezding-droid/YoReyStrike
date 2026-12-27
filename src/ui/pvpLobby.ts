/** 對戰大廳：選人數、隨機配對、開房與加入、練習場；段位排行與規則說明。 */
import { ELO, MODE_NAME, PVP, SHOP, SIDE_COLORS, TIERS, type PvpMode } from '../config/pvp';
import { WEAPON_MAP, type WeaponId } from '../config/weapons';
import { cleanName, profile, pvpName, setPvpName } from '../net/cloud';
import { createPvp, fetchLadder, joinPvp, keyName, myRecord, quickPvp, type PvpLink, type LadderRow, type PvpNet, type PvpRecord } from '../net/pvp';
import { PvpBots } from '../net/pvpBots';
import { sidesOf, teamOf, tierOf, tierText } from '../sim/pvpRules';
import { btn, editable, el, Modal } from './dom';

/** 對戰段位表：名字 段位 杯數 勝敗（大廳與封神榜共用） */
export function ladderList(rows: LadderRow[]): HTMLElement {
  const l = el('div', 'pvprank'), me = profile().pid; rows.slice(0, 100).forEach((r, i) => { const q = el('div', 'pvprow ladder' + (r.pid === me ? ' me' : '')), t = el('span', 'tier', tierText(r.elo)), nm = el('span', 'nm', r.name); if (r.pid === me) editable(nm, (n) => { nm.textContent = setPvpName(n) || r.name; }); t.style.color = tierOf(r.elo).color; q.append(el('b', 'no', String(i + 1)), nm, t, el('span', 'elo', `${r.elo}杯`), el('span', '', `${r.w}勝${r.g - r.w}敗`)); l.append(q); });
  return l;
}
type Tab = 'play' | 'ladder' | 'rule';
const FFA = Array.from({ length: PVP.ffaMax - PVP.ffaMin + 1 }, (_, i) => PVP.ffaMin + i);
const rate = (g = 0, w = 0): string => (g ? `${Math.round((100 * w) / g)}%` : '—');
let mode: PvpMode = 'duel', ffaN = 3;
const size = (): number => (mode === 'duel' ? 2 : mode === 'team' ? 4 : ffaN);
const label = (m: PvpMode, n: number): string => (m === 'ffa' ? `${n} 人${MODE_NAME.ffa}` : MODE_NAME[m]);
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
    const who = el('div', 'who'), name = el('input', 'namein'); name.maxLength = 16; name.placeholder = '輸入對戰暱稱（與單機分開）'; name.value = pvpName(); name.setAttribute('aria-label', '對戰暱稱'); name.disabled = !!this.room;
    name.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') name.blur(); }); name.addEventListener('change', () => { name.value = setPvpName(name.value); });
    who.append(el('span', '', '對戰暱稱'), name, btn('關閉', 'btn small', () => this.close())); this.body = el('div', 'body'); p.append(tabs, who, this.body); this.root.replaceChildren(p);
    if (this.room) this.waiting(); else if (this.tab === 'play') this.play(); else if (this.tab === 'ladder') void this.ladder(); else this.rules();
  }
  private play(): void {
    const b = this.body, r = this.rec, card = el('div', 'pvpcard');
    if (r) { const t = el('b', 'tier', tierText(r.elo)); t.style.color = tierOf(r.elo).color; card.append(t, el('span', '', `${r.elo} 杯`), el('span', '', `${r.g} 場 ${r.w} 勝`), el('span', '', `勝率 ${rate(r.g, r.w)}`)); for (const [n, q] of Object.entries(r.m ?? {})) { if (q) card.append(el('small', '', `${keyName(n)} ${q.g} 場 勝率 ${rate(q.g, q.w)}`)); } } else card.append(el('span', '', '讀取戰績中…'));
    const g = el('div', 'seg big'); for (const n of ['duel', 'team', 'ffa'] as const) g.append(btn(MODE_NAME[n], n === mode ? 'on' : '', () => { mode = n; this.render(); }));
    const g2 = el('div', 'seg'); g2.hidden = mode !== 'ffa'; for (const n of FFA) g2.append(btn(`${n} 人`, n === ffaN ? 'on' : '', () => { ffaN = n; this.render(); }));
    const note = el('p', 'note warn', this.msg), need = (): boolean => { if (cleanName(pvpName())) return true; note.textContent = '請先在上方輸入對戰暱稱。'; return false; };
    const run = (t: string, f: () => Promise<PvpNet | string>): void => { if (!need()) return; note.textContent = t; for (const x of b.querySelectorAll('button')) (x as HTMLButtonElement).disabled = true; const gen = this.gen; this.busy = true; void f().then((x) => { this.busy = false; if (gen !== this.gen || !this.open) { if (typeof x !== 'string') void x.leaveLobby(); return; } if (typeof x === 'string') { this.msg = x; this.render(); return; } this.msg = ''; this.room = x; this.render(); this.timer = window.setInterval(() => this.tick(), 300); }); };
    const code = el('input', 'namein'); code.placeholder = '三位數房號'; code.maxLength = 3; code.inputMode = 'numeric'; code.setAttribute('aria-label', '房號'); code.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') join.click(); });
    const join = btn('加入', 'btn', () => run('加入中…', () => joinPvp(code.value, this.starter()))), r1 = el('div', 'bar'), r2 = el('div', 'bar');
    r1.append(btn('隨機配對', 'btn primary', () => run('尋找對手中…', () => quickPvp(mode, size(), this.starter()))), btn('建立房間', 'btn', () => run('建立中…', () => createPvp(mode, size(), this.starter(), false))), btn('練習場（對電腦）', 'btn', () => { this.hide(); this.go(new PvpBots(mode, size(), this.starter())); })); r2.append(code, join);
    b.replaceChildren(card, g, g2, el('p', 'note', `超地獄難度。起始武器：${WEAPON_MAP[this.starter()].name}（在標題畫面更換）。最多五輪「清怪 → 決鬥」，約 6～9 分鐘。`), r1, r2, note);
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
    const st = el('div', 'lobby'), l = el('div', 'pvprank'); st.append(el('p', 'note', d.state === 'pvpopen' ? `${label(d.mode, d.n)} 配對中，人到齊自動開打。也可以把房號給朋友：` : `${label(d.mode, d.n)}　把房號告訴朋友，人到齊自動開打：`), el('div', 'code', r.code));
    const seat = (i: number): string => (d.mode === 'team' ? (teamOf(d, i) ? '乙' : '甲') : String(i + 1));
    for (const i of sidesOf(d)) { const u = d.u?.[i], q = el('div', 'pvprow wait'); q.style.setProperty('--pc', SIDE_COLORS[i]); if (u) { const t = el('span', 'tier', tierText(u.elo)); t.style.color = tierOf(u.elo).color; q.append(el('b', 'no', seat(i)), el('span', 'nm', u.name + (i === r.side ? '（你）' : '')), t, el('span', 'elo', `${u.elo}杯`)); } else q.append(el('b', 'no', seat(i)), el('span', 'nm', '等待加入…')); l.append(q); }
    st.append(l); if (r.error) st.append(el('p', 'note warn', r.error)); st.append(btn('離開房間', 'btn', () => { this.drop(); this.waitSig = ''; this.render(); })); this.body.replaceChildren(st);
  }
  private async ladder(): Promise<void> {
    const g = this.gen, b = this.body; b.replaceChildren(el('p', 'note', '讀取中…')); const rows = await fetchLadder(); if (g !== this.gen) return;
    if (!rows || !rows.length) { b.replaceChildren(el('p', 'note', '目前還沒有對戰紀錄，或暫時連不上雲端。')); return; }
    b.replaceChildren(ladderList(rows), el('p', 'hint', `段位：${TIERS.map((t) => `${t.name} ${t.min || ''}`.trim()).join('、')}。`));
  }
  private rules(): void {
    const s = (x: number): string => `${x / 1000} 秒`, d = el('dl', 'glossary');
    for (const [a, t] of [
      ['流程', `一律超地獄難度。先在自己的獵場清怪 ${s(PVP.firstHunt)}，之後每 ${s(PVP.hunt)}全員被傳進同一座決鬥場打 ${s(PVP.clash)}，最多 ${PVP.rounds} 輪。所有人的地圖相同，第幾個寶箱開出幾獎也相同。`],
      ['勝負', `1v1 與 2v2 先贏 ${PVP.goal} 輪獲勝；2v2 看全隊誰撐得久、剩餘生命多。大亂鬥每輪贏過一人得 1 分，先到（人數−1）×${PVP.goal} 分或五輪後依總分排名。`],
      ['決鬥', '你的武器會自動攻擊對手，真的打中才算；「對首領傷害」有效，符文石的效果不能帶進場。你看到的劍氣、箭矢、法陣都是對手真正的武器打出來的，碰到才會受傷，走位或閃現可以躲；腳下的色環是他的座位顏色。自動索敵只會鎖定螢幕範圍內的對手。進場生命＝在獵場剩下的比例（至少一半）。'],
      ['瘟疫醫生', '站在場地正中央，不會動也打不倒，會對所有人施放相同的攻擊（綠色）。藍色擴散環站著不動就沒事。'],
      ['獎池', `開打前各自下注杯數：雙方越接近下得越平均，勝算高的一方下得多。前 ${ELO.fresh} 場升降較快，${ELO.high} 杯以上較慢。勝方全拿；大亂鬥依名次分配。`],
      ['賽點', `2 比 2 時可以加注：先按的一方追加 ${PVP.raise[0]}% 或 ${PVP.raise[1]}%，另一方只需跟一半。期間倍速每秒在 ${PVP.rateMin}～${PVP.rateMax} 之間跳動，所有人相同。`],
      ['看裝備', '獵場中可隨時點「看對手裝備」；決鬥開始前會自動亮出對手的武器、被動與等級。'],
      ['戰意', `擊殺 +${PVP.will.kill}、精英 +${PVP.will.elite}、首領 +${PVP.will.boss}、金幣 +${PVP.will.coin}；在獵場倒下會失去一半。${SHOP.map((x) => `${x.name}（${x.cost}）：${x.desc}`).join('；')}。每輪勝方搶走對手 ${PVP.will.steal * 100}% 的戰意，敗方得到 ${PVP.comeback}。`],
      ['目標', '點上方的對手可以指定派兵與詛咒的對象，沒指定就是目前領先的對手。'],
    ]) { const r = el('div'); r.append(el('dt', '', a), el('dd', '', t)); d.append(r); }
    this.body.replaceChildren(d);
  }
}
