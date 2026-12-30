/** 對戰大廳：選人數、開房與加入、練習場；段位排行與規則說明。 */
import { COOP } from '../config/coop';
import { ELO, modeName, PVP, SHOP, SIDE_COLORS, TEAM_NAMES, TIERS, type PvpMode } from '../config/pvp';
import { ALL_STARTS, WEAPON_MAP, type WeaponId } from '../config/weapons';
import { cleanName, profile, pvpName, setPvpName } from '../net/cloud';
import { createPvp, fetchLadder, joinPvp, keyName, myRecord, notReady, type PvpLink, type LadderRow, type PvpNet, type PvpRecord } from '../net/pvp';
import { PvpBots } from '../net/pvpBots';
import { sidesOf, teamOf, tierOf, tierText } from '../sim/pvpRules';
import { btn, editable, el, Modal } from './dom';
import { fxNow } from './boost';
import { invitePanel } from './invite';

/** 對戰段位表：名字 段位 杯數 勝敗（大廳與封神榜共用） */
export function ladderList(rows: LadderRow[]): HTMLElement {
  const l = el('div', 'pvprank'), me = profile().pid; rows.slice(0, 100).forEach((r, i) => { const q = el('div', 'pvprow ladder' + (r.pid === me ? ' me' : '')), t = el('span', 'tier', tierText(r.elo)), nm = el('span', 'nm', r.name); if (r.pid === me) editable(nm, (n) => { nm.textContent = setPvpName(n) || r.name; }); t.style.color = tierOf(r.elo).color; q.append(el('b', 'no', String(i + 1)), nm, t, el('span', 'elo', `${r.elo}杯`), el('span', '', `${r.w}勝${r.g - r.w}敗`)); l.append(q); });
  return l;
}
type Tab = 'play' | 'pool' | 'ladder' | 'rule';
const rate = (g = 0, w = 0): string => (g ? `${Math.round((100 * w) / g)}%` : '—');
let mode: PvpMode = 'duel', pracN = 4;
/** 房間容量：1v1 固定兩人，其餘最多 PVP.max */
const size = (): number => (mode === 'duel' ? 2 : PVP.max);
/** 練習場人數（含自己） */
const sizes = (): readonly number[] => (mode === 'duel' ? [2] : mode === 'team' ? [4, 6, 8, 10] : [3, 4, 6, 8, 10]);
const HINT: Record<PvpMode, string> = { duel: '兩位真人到齊就自動開打。', team: '自由選隊，兩隊人數相同、每隊至少一位真人就能開打；人不夠可以加入人機。發育階段全隊同一張地圖，決鬥整隊一起上。', ffa: `最多 ${PVP.max} 人，房主想開就開；人不夠可以加入人機，人機不計分也不下注。` };
export class PvpLobby extends Modal {
  private tab: Tab = 'play'; private body = el('div', 'body'); private room: PvpNet | null = null; private timer = 0; private gen = 0; private rec: PvpRecord | null = null; private busy = false; private msg = ''; private inv: HTMLElement | null = null; private fx: HTMLElement | null = null; private enter: (t: string, f: () => Promise<PvpNet | string>) => void = () => undefined;
  constructor(host: HTMLElement, private starter: () => WeaponId, private go: (l: PvpLink) => void, private onClose: () => void, private pool: () => HTMLElement) { super(host, 'cloud'); }
  present(tab: Tab = 'play'): void { this.tab = tab; this.fx = null; this.msg = ''; this.rec = null; this.render(); this.show(); void myRecord().then((r) => { this.rec = r; if (this.open && !this.room && !this.busy && this.tab === 'play') this.render(); }); }
  /** 正在等待室裡 */
  get busyRoom(): boolean { return this.open && this.room !== null; }
  /** 直接用房號加入（收到邀請） */
  join(code: string): void { this.present(); this.enter('加入中…', () => joinPvp(code, this.starter())); }
  close(): void { this.drop(); this.hide(); this.onClose(); }
  key(code: string): boolean { if (!this.open) return false; if (code === 'Escape') this.close(); return true; }
  private drop(): void { clearInterval(this.timer); const r = this.room; this.room = null; if (r) void r.leaveLobby(); }
  private render(): void {
    this.gen++; const p = el('div', 'panel wide'), tabs = el('nav', 'tabs');
    for (const [k, n] of [['play', '對戰'], ['pool', '剔除池'], ['ladder', '段位排行'], ['rule', '規則']] as const) tabs.append(btn(n, 'tab' + (k === this.tab ? ' on' : ''), () => { if (!this.room) { this.tab = k; this.render(); } }));
    const who = el('div', 'who'), name = el('input', 'namein'); name.maxLength = 16; name.placeholder = '輸入對戰暱稱（與單機分開）'; name.value = pvpName(); name.setAttribute('aria-label', '對戰暱稱'); name.disabled = !!this.room;
    name.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') name.blur(); }); name.addEventListener('change', () => { name.value = setPvpName(name.value); });
    who.append(el('span', '', '對戰暱稱'), name, btn('關閉', 'btn small', () => this.close())); this.body = el('div', 'body'); p.append(tabs, who, this.body); this.root.replaceChildren(p);
    if (this.room) this.waiting(); else if (this.tab === 'play') this.play(); else if (this.tab === 'pool') this.body.append(this.pool()); else if (this.tab === 'ladder') void this.ladder(); else this.rules();
  }
  private play(): void {
    const b = this.body, r = this.rec, card = el('div', 'pvpcard');
    if (r) { const t = el('b', 'tier', tierText(r.elo)); t.style.color = tierOf(r.elo).color; card.append(t, el('span', '', `${r.elo} 杯`), el('span', '', `${r.g} 場 ${r.w} 勝`), el('span', '', `勝率 ${rate(r.g, r.w)}`)); for (const [n, q] of Object.entries(r.m ?? {})) { if (q) card.append(el('small', '', `${keyName(n)} ${q.g} 場 勝率 ${rate(q.g, q.w)}`)); } } else card.append(el('span', '', '讀取戰績中…'));
    const g = el('div', 'seg big'); for (const m of ['duel', 'team', 'ffa'] as const) g.append(btn(modeName(m, 0), m === mode ? 'on' : '', () => { mode = m; this.render(); }));
    if (!sizes().includes(pracN)) pracN = sizes()[0]; const g2 = el('select', 'pracn'); g2.setAttribute('aria-label', '練習場人數'); for (const n of sizes()) { const o = el('option', '', mode === 'team' ? modeName('team', n) : `${n} 人`); o.value = String(n); o.selected = n === pracN; g2.append(o); } g2.addEventListener('change', () => (pracN = Number(g2.value))); g2.hidden = mode === 'duel';
    const note = el('p', 'note warn', this.msg), need = (): boolean => { if (cleanName(pvpName())) return true; note.textContent = '請先在上方輸入對戰暱稱。'; return false; };
    const run = (this.enter = (t: string, f: () => Promise<PvpNet | string>): void => { if (!need()) return; note.textContent = t; for (const x of b.querySelectorAll('button')) (x as HTMLButtonElement).disabled = true; const gen = this.gen; this.busy = true; void f().then((x) => { this.busy = false; if (gen !== this.gen || !this.open) { if (typeof x !== 'string') void x.leaveLobby(); return; } if (typeof x === 'string') { this.msg = x; this.render(); return; } this.msg = ''; this.room = x; this.inv = invitePanel('pvp', x.code, () => Object.values(x.data.u).map((u) => u.pid)); this.render(); this.timer = window.setInterval(() => this.tick(), 300); }); });
    const code = el('input', 'namein'); code.placeholder = '三位數房號'; code.maxLength = 3; code.inputMode = 'numeric'; code.setAttribute('aria-label', '房號'); code.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') join.click(); });
    const join = btn('加入', 'btn', () => run('加入中…', () => joinPvp(code.value, this.starter()))), r1 = el('div', 'bar'), r2 = el('div', 'bar');
    r1.append(btn('建立房間', 'btn primary', () => run('建立中…', () => createPvp(mode, size(), this.starter()))), btn('練習場（對電腦）', 'btn', () => { this.hide(); this.go(new PvpBots(mode, mode === 'duel' ? 2 : pracN, this.starter())); }), g2); r2.append(code, join);
    b.replaceChildren(card, g, el('p', 'note', HINT[mode]), el('p', 'note', `超地獄難度。起始武器：${WEAPON_MAP[this.starter()].name}（在標題畫面更換）。最多五輪「清怪 → 決鬥」，約 6～9 分鐘。`), r1, r2, note);
  }
  private tick(): void {
    const r = this.room; if (!r) return;
    if (r.startAt) { r.reseat(); clearInterval(this.timer); this.room = null; this.hide(); this.go(r); return; }
    if (r.data.state === 'gone') { clearInterval(this.timer); r.close(); this.room = null; this.msg = '房主已離開，房間關閉。'; this.render(); return; }
    this.waiting();
  }
  private waitSig = '';
  /** 等待室裡的操作：送出後立刻重畫；失敗顯示原因 */
  private act(b: HTMLButtonElement, f: (r: PvpNet) => Promise<string>): void { const r = this.room; if (!r) return; b.disabled = true; void f(r).then((t) => { this.msg = t; this.waitSig = ''; if (this.room === r && !r.startAt) this.waiting(); }); }
  private waiting(): void {
    const r = this.room!, d = r.data, sig = JSON.stringify(d.u) + r.error + this.msg; if (sig === this.waitSig && this.body.childElementCount) return; this.waitSig = sig;
    const st = el('div', 'lobby'), l = el('div', 'pvprank'); const us = sidesOf(d).filter((i) => !!d.u?.[i]), open = d.mode !== 'duel'; st.append(el('p', 'note', open ? `${modeName(d.mode, 0)}　${us.length}／${d.n} 人　把房號告訴朋友：` : `${modeName(d.mode, 2)}　把房號告訴朋友，人到齊自動開打：`), el('div', 'code', r.code));
    const row = (i: number, no: string): HTMLElement => { const u = d.u?.[i], q = el('div', 'pvprow wait'); q.style.setProperty('--pc', SIDE_COLORS[i]); if (u) { const t = el('span', 'tier', tierText(u.elo)); t.style.color = tierOf(u.elo).color; if (u.bot) { const x = btn('移除', 'btn small', () => this.act(x, (n) => n.dropBot(i))); q.append(el('b', 'no', no), el('span', 'nm', u.name), el('span', '', '人機'), x); } else q.append(el('b', 'no', no), el('span', 'nm', u.name + (i === r.side ? '（你）' : '')), t, el('span', 'elo', `${u.elo}杯`)); } else q.append(el('b', 'no', no), el('span', 'nm', '等待加入…')); return q; };
    if (d.mode === 'team') for (const t of [0, 1]) {
      const in_ = us.filter((i) => teamOf(d, i) === t), h = el('div', 'teamhead'), go = btn('加入這隊', 'btn small', () => this.act(go, (n) => n.pickTeam(t))), add = btn('加入人機', 'btn small', () => this.act(add, (n) => n.addBot(ALL_STARTS, t))); go.hidden = teamOf(d, r.side) === t; add.disabled = us.length >= d.n; h.append(el('b', '', `${TEAM_NAMES[t]}　${in_.length} 人`), go, add); l.append(h, ...in_.map((i, k) => row(i, String(k + 1))));
    } else { l.append(...(open ? us : sidesOf(d)).map((i, k) => row(i, String(k + 1)))); }
    st.append(l); if (d.mode === 'ffa') { const add = btn('加入人機', 'btn', () => this.act(add, (n) => n.addBot(ALL_STARTS))); add.disabled = us.length >= d.n; st.append(add); }
    if (open) { const why = notReady(d); if (r.side === 0) { const go = btn(why || `開始（${us.length} 人）`, 'btn primary', () => this.act(go, (n) => n.begin())); go.disabled = !!why; st.append(go); } else st.append(el('p', 'note', why || '等房主開始…')); } if (this.msg) st.append(el('p', 'note warn', this.msg)); if (r.error) st.append(el('p', 'note warn', r.error)); st.append(btn('離開房間', 'btn', () => { this.drop(); this.msg = ''; this.waitSig = ''; this.render(); })); this.fx ??= fxNow('pvp'); if (this.inv) st.append(this.inv); st.append(this.fx); this.body.replaceChildren(st);
  }
  private async ladder(): Promise<void> {
    const g = this.gen, b = this.body; b.replaceChildren(el('p', 'note', '讀取中…')); const rows = await fetchLadder(); if (g !== this.gen) return;
    if (!rows || !rows.length) { b.replaceChildren(el('p', 'note', '目前還沒有對戰紀錄，或暫時連不上雲端。')); return; }
    b.replaceChildren(ladderList(rows), el('p', 'hint', `段位：${TIERS.map((t) => `${t.name} ${t.min || ''}`.trim()).join('、')}。`));
  }
  private rules(): void {
    const s = (x: number): string => `${x / 1000} 秒`, d = el('dl', 'glossary');
    for (const [a, t] of [
      ['流程', `一律超地獄難度，從第一位首領（右鋭）登場的時刻開始；首領生命 ${PVP.bossHp * 100}%（NvN 改為雜兵以外的敵人生命 100%＋隊上每人 ${COOP.hpPer * 100}%），雜兵與精英移速 ${PVP.mobSpeed * 100}%。起始武器直接是進化＋超限 1 級，之後新拿的武器從 Lv.${PVP.newLv} 開始。先在自己的獵場清怪 ${s(PVP.firstHunt)}，之後每 ${s(PVP.hunt)}全員被傳進同一座決鬥場打 ${s(PVP.clash)}，最多 ${PVP.rounds} 輪。所有人的地圖相同，第幾個寶箱開出幾獎也相同。`],
      ['勝負', `1v1 與 NvN 先贏 ${PVP.goal} 輪獲勝；NvN 看全隊誰撐得久、剩餘生命多。大亂鬥每輪贏過一位真人得 1 分，先到（真人數−1）×${PVP.goal} 分或五輪後依總分排名。決鬥前每倒下一次扣自己 ${PVP.downPts} 分；NvN 最後以全隊個人分數相加分勝負。`],
      ['NvN', `發育階段全隊同一張地圖：倒下扣自己 ${PVP.downPts} 分並等隊友救；沒救起來就以半血進決鬥。新武器不會抽到隊友已有的，守護類被動全隊共用；守護類武器自己每升 ${COOP.shareEvery} 級，隊友也多 1 級，進化要靠自己。決鬥時全隊從同一點進場，同一種武器的攔截額度也全隊共用；倒下的人等這一輪結束再一起回獵場。`],
      ['人機', `大亂鬥與 NvN 人不夠時可以加入，最多 ${PVP.max} 人；房間滿了有真人要進來會自動讓位。人機不計分、不下注。場上只剩你一位真人時，暫停或選牌會讓整場停住。`],
      ['決鬥', '你的武器會自動攻擊對手，真的打中才算；「對首領傷害」有效，符文石的效果不能帶進場。你看到的劍氣、箭矢、法陣都是對手真正的武器打出來的，碰到才會受傷，走位或閃現可以躲；腳下的色環是他的座位顏色。自動索敵只會鎖定螢幕範圍內的對手。進場時一律滿血。'],
      ['瘟疫醫生', '站在場地正中央，不會動也打不倒，會對所有人施放相同的攻擊（綠色）。藍色擴散環站著不動就沒事。'],
      ['獎池', `開打前各自下注杯數：雙方越接近下得越平均，勝算高的一方下得多。前 ${ELO.fresh} 場升降較快，${ELO.high} 杯以上較慢。勝方全拿；大亂鬥依名次分配。`],
      ['賽點', `2 比 2 時可以加注：先按的一方追加 ${PVP.raise[0]}% 或 ${PVP.raise[1]}%，另一方只需跟一半。期間倍速每秒在 ${PVP.rateMin}～${PVP.rateMax} 之間跳動，所有人相同。`],
      ['看裝備', `每輪決鬥開始前與結束後各有 ${s(PVP.glance)}顯示比分與「看對手裝備」；平時可在暫停選單的「戰況」查看。`],
      ['回復', `每秒自然回復 ${PVP.regen} 點生命，決鬥中也有效。`],
      ['地方傳奇', `生命為一般首領的 ${PVP.legendHp} 倍，沒有死前鎖血，多掉 ${PVP.legendChest} 個寶箱。影響只作用在解封的人身上。`],
      ['剔除池', '在「剔除池」或暫停選單的「志願」刪掉不想抽到的武器與被動，只對對戰生效，會一直保留到你更改。'],
      ['戰意', `擊殺 +${PVP.will.kill}、精英 +${PVP.will.elite}、首領 +${PVP.will.boss}、金幣 +${PVP.will.coin}。${SHOP.map((x) => `${x.name}（${x.cost}）：${x.desc}`).join('；')}。每輪勝方搶走對手 ${PVP.will.steal * 100}% 的戰意，敗方得到 ${PVP.comeback}。`],
      ['目標', '對手不只一人時，用商店上方的「目標」切換派兵與詛咒的對象，沒指定就是目前領先的對手。'],
    ]) { const r = el('div'); r.append(el('dt', '', a), el('dd', '', t)); d.append(r); }
    this.body.replaceChildren(d);
  }
}
