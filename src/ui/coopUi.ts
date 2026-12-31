/** 合作模式的介面：局內隊友列（方位、距離、點名字傳送）與大廳（開房、加入、繼續）。 */
import { COOP } from '../config/coop';
import { SIDE_COLORS } from '../config/pvp';
import { ALL_STARTS, WEAPON_MAP, type WeaponId } from '../config/weapons';
import { cleanName, profile, setName } from '../net/cloud';
import { botRoom, createCoop, joinCoop, seats, type CoopNet } from '../net/coop';
import { newAsks, PARTY } from '../net/party';
import { invitePanel } from './invite';
import { coopWarp, mateOf, reviveSec } from '../sim/coop';
import { fxNow } from './boost';
import type { World } from '../sim/world';
import type { CoopGame } from './coopGame';
import { CoopChat } from './coopChat';
import { btn, clock, el, Modal } from './dom';
import { runMeta } from './runSave';

export class CoopHud {
  readonly root = el('div', 'coophud'); private note = el('div', 'coopdown'); readonly chat: CoopChat; private game: CoopGame | null = null; private w: World | null = null; private t = 0; private rows = new Map<number, { b: HTMLButtonElement; nm: HTMLElement; arr: HTMLElement; d: HTMLElement; hp: HTMLElement; s: HTMLElement }>();
  constructor(host: HTMLElement, private say: (t: string) => void) { this.root.hidden = this.note.hidden = true; this.chat = new CoopChat(host, say); host.append(this.root, this.note); }
  start(g: CoopGame): void { this.game = g; this.t = 1; this.rows.clear(); this.root.classList.remove('many'); this.root.replaceChildren(...(g.net.cid === 'team' ? [] : [el('small', 'coopcode', `房號 ${g.net.data.code}`)]), this.chat.bar); this.root.hidden = false; this.chat.start(g); document.body.dataset.coop = '1'; }
  stop(): void { this.chat.stop(); this.game = null; this.w = null; this.root.hidden = this.note.hidden = true; delete document.body.dataset.coop; }
  update(w: World, dt: number): void {
    const g = this.game, c = w.coop; if (!g || !c) return; this.w = w; this.chat.update(w); if ((this.t += dt) < 0.12) return; this.t = 0; const d = g.net.data;
    for (const i of seats(d)) {
      if (i === c.side) continue; let r = this.rows.get(i);
      if (!r) { const b = btn('', 'coopchip', () => { const why = this.w ? coopWarp(this.w, i) : ''; if (why) this.say(why); }), arr = el('i', 'arr', '➤'), t = el('span'), hp = el('u'), bar = el('div', 'cb'), s = el('small'); b.style.setProperty('--pc', SIDE_COLORS[i]); b.title = '點一下傳送到他身旁'; bar.append(hp); const nm = el('b', '', d.u[i].name); t.append(nm, s); b.append(arr, t, bar); this.root.insertBefore(b, this.chat.bar); r = { b, nm, arr, d: t, hp, s }; this.rows.set(i, r); this.root.classList.toggle('many', this.rows.size > 5); }
      if (r.nm.textContent !== d.u[i].name) r.nm.textContent = d.u[i].name; const m = mateOf(w, i), on = !!m; r.b.classList.toggle('off', !on || !!m?.down || !!m?.hold);
      if (!m) { r.s.textContent = d.q?.[i] ? '已退出' : '離線'; r.arr.style.visibility = 'hidden'; r.hp.style.width = '0%'; continue; }
      const dx = m.x - w.player.x, dy = m.y - w.player.y; r.arr.style.visibility = ''; r.arr.style.transform = `rotate(${Math.atan2(dy, dx).toFixed(2)}rad)`; r.hp.style.width = `${Math.max(0, Math.min(100, m.hp * 100))}%`;
      r.s.textContent = `${this.rows.size > 5 ? '' : `Lv.${m.lv}　`}${m.down ? '倒下' : m.hold ? '暫停' : `${Math.round(Math.hypot(dx, dy) / 10)} 步`}`;
    }
    this.note.hidden = !c.down; if (c.down) this.note.textContent = `武器暫時停用。隊友進圈 ${+reviveSec(w).toFixed(1)} 秒可救起你，兩人快一倍。${c.res > 0 ? `　${Math.min(100, Math.round((c.res / reviveSec(w)) * 100))}%` : ''}`;
  }
}
export class CoopLobby extends Modal {
  private body = el('div', 'body'); private room: CoopNet | null = null; private timer = 0; private gen = 0; private msg = ''; private sig = ''; private inv: HTMLElement | null = null; private fx: HTMLElement | null = null; private enter: (t: string, f: () => Promise<CoopNet | string>) => void = () => undefined;
  constructor(host: HTMLElement, private starter: () => WeaponId, private go: (n: CoopNet) => void, private resume: () => Promise<string>, private onClose: () => void, /** 等待室裡有人申請加入 */ private ask: (name: string, yes: () => void) => void) { super(host, 'cloud'); }
  present(msg = ''): void { this.msg = msg; this.fx = null; this.render(); this.show(); }
  /** 正在等待室裡 */
  get busyRoom(): boolean { return this.open && this.room !== null; }
  /** 直接用房號加入（收到邀請） */
  join(code: string): void { this.present(); this.enter('加入中…', () => joinCoop(code, this.starter())); }
  /** 已經坐進某個等待室（由「在線合作」申請成功） */
  adopt(n: CoopNet): void { this.present(); this.seat(n); }
  private seat(x: CoopNet): void { this.msg = ''; this.room = x; this.listAt = 0; this.asked.clear(); this.inv = invitePanel('coop', x.data.code, () => seats(x.data).map((i) => x.data.u[i].pid)); this.render(); clearInterval(this.timer); this.timer = window.setInterval(() => this.tick(), 300); }
  private listAt = 0; private asked = new Map<string, number>();
  close(): void { this.drop(); this.hide(); this.onClose(); }
  key(code: string): boolean { if (!this.open) return false; if (code === 'Escape') this.close(); return true; }
  private drop(): void { clearInterval(this.timer); const r = this.room; this.room = null; if (r) void r.leaveLobby(); }
  private render(): void {
    this.gen++; const p = el('div', 'panel wide'), who = el('div', 'who'), name = el('input', 'namein'); name.maxLength = 16; name.placeholder = '輸入暱稱（隊友看得到）'; name.value = profile().name; name.setAttribute('aria-label', '暱稱'); // 合作的暱稱隨時能改（在等待室裡也行），不受單機那一局的鎖定影響
    name.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') name.blur(); }); name.addEventListener('change', () => { if (!cleanName(name.value)) { name.value = profile().name; return; } name.value = setName(name.value, true).name; void this.room?.rename(); }); who.append(el('span', '', '暱稱'), name, btn('關閉', 'btn small', () => this.close()));
    this.body = el('div', 'body'); p.append(el('h2', '', '合作模式'), who, this.body); this.root.replaceChildren(p); this.sig = ''; if (this.room) this.waiting(); else this.menu();
  }
  private menu(): void {
    const b = this.body, m = runMeta('coop'), note = el('p', 'note warn', this.msg), lock = (): void => { for (const x of b.querySelectorAll('button')) (x as HTMLButtonElement).disabled = true; };
    const run = (this.enter = (t: string, f: () => Promise<CoopNet | string>): void => {
      if (!cleanName(profile().name)) { note.textContent = '請先在上方輸入暱稱。'; return; } note.textContent = t; lock(); const gen = this.gen;
      void f().then((x) => { if (gen !== this.gen || !this.open) { if (typeof x !== 'string') void x.leaveLobby(); return; } if (typeof x === 'string') { this.msg = x; this.render(); return; } this.seat(x); });
    });
    const warn = m ? '開新的合作局會覆蓋目前的合作存檔。' : '';
    const code = el('input', 'namein'); code.placeholder = '三位數房號'; code.maxLength = 3; code.inputMode = 'numeric'; code.setAttribute('aria-label', '房號'); const join = btn('加入', 'btn', () => run('加入中…', () => joinCoop(code.value, this.starter()))); code.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') join.click(); });
    const r1 = el('div', 'bar'), r2 = el('div', 'bar'); r1.append(btn('建立房間', 'btn primary', () => run('建立中…', () => createCoop(this.starter())))); r2.append(code, join);
    const back = m ? [btn(`繼續合作　${clock(m.time)}　Lv.${m.level}${m.who ? `　隊友：${m.who}` : ''}`, 'btn resume', () => { note.textContent = '連線中…'; lock(); void this.resume().then((t) => { if (t) { this.msg = t; this.render(); } }); })] : [];
    b.replaceChildren(...back, el('p', 'note', `超地獄難度，${COOP.min}～${COOP.max} 人（含人機）。開打後也能用房號加入。起始武器：${WEAPON_MAP[this.starter()].name}（在標題畫面更換）。${warn}`), r1, r2, note,
      el('p', 'hint', `全隊在同一片戰場。擊殺小怪的人拿到經驗；首領與地方傳奇的經驗、寶箱每個人都有完整一份，獎數相同。擊殺掉落的寶箱歸擊殺的人。守護類被動（不滅誓約除外）、赤血聖杯、禦守胸甲、疾行皮靴、幸運四葉徽與流派件數全隊共用；守護類武器自己每升 ${COOP.shareEvery} 級，隊友也多 1 級（不足也算 1 級），進化要靠自己。新武器不會抽到隊友已有的。首領與傳奇的生命等於人數倍。首領登場時離得遠的人會傳送到一位玩家身邊。暫停與選牌時不會被攻擊，但也不能出手。隊友倒下時進到圈內 ${COOP.reviveSec} 秒可救起，會分出一半生命；兩人一起救快一倍。擊敗全部一階首領即通關。中途離開或斷線會由人機代打，之後可以回來接手。人機開局時最多和真人一樣多。成績不計入封神榜。`));
  }
  private tick(): void {
    const r = this.room; if (!r) return;
    if (r.data.state === 'coop') { clearInterval(this.timer); this.room = null; this.hide(); this.go(r); return; }
    if (r.data.state === 'over') { clearInterval(this.timer); r.close(); this.room = null; this.msg = '這一局已經結束了。'; this.render(); return; }
    if (r.data.state === 'gone') { clearInterval(this.timer); r.close(); this.room = null; this.msg = '房主已離開，房間關閉。'; this.render(); return; }
    // 等待中也會列在「在線合作」：房主更新清單，每個人都能同意申請
    const now = r.now(); if (r.side === 0 && now > this.listAt) { this.listAt = now + PARTY.list; r.announce(0); } for (const [pid, n] of newAsks(r.data.a, now, this.asked)) this.ask(n, () => r.approve(pid));
    this.waiting();
  }
  private waiting(): void {
    const r = this.room!, d = r.data, sig = JSON.stringify(d.u) + r.error; if (sig === this.sig) return; this.sig = sig; const st = el('div', 'lobby'), l = el('div', 'pvprank'), on = seats(d);
    st.append(el('p', 'note', `${on.length}／${COOP.max} 人　把房號告訴朋友，或讓他從「在線合作」申請加入：`), el('div', 'code', d.code));
    for (const i of on) { const q = el('div', 'pvprow wait'); q.style.setProperty('--pc', SIDE_COLORS[i]); q.append(el('b', 'no', String(i + 1)), el('span', 'nm', d.u[i].name + (i === r.side ? '（你）' : '')), el('span', '', WEAPON_MAP[d.u[i].starter as WeaponId]?.name ?? '')); if (d.u[i].bot) q.append(btn('移除', 'btn small', () => void r.dropBot(i))); l.append(q); } st.append(l); if (r.error) st.append(el('p', 'note warn', r.error));
    const bar = el('div', 'bar'), add = btn('加入人機', 'btn', () => { add.disabled = true; void r.addBot(ALL_STARTS).then((t) => { if (t) this.msg = t; this.sig = ''; if (this.room === r) this.waiting(); }); }); add.disabled = on.length >= COOP.max || on.filter((i) => d.u[i].bot).length >= botRoom(d); bar.append(add); if (r.side === 0) { const go = btn(on.length < COOP.min ? '等待隊友加入…' : `開始（${on.length} 人）`, 'btn primary', () => { go.disabled = true; void r.begin(); }); go.disabled = on.length < COOP.min; bar.append(go); } else st.append(el('p', 'note', '等房主開始…')); bar.append(btn('離開房間', 'btn', () => { this.drop(); this.render(); })); st.append(bar); if (this.msg) st.append(el('p', 'note warn', this.msg)); this.fx ??= fxNow('coop'); if (this.inv) st.append(this.inv); st.append(this.fx); this.body.replaceChildren(st);
  }
}
