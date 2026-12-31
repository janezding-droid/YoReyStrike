/** 標題的「在線合作」：進行中與等待中的合作房。申請後要等房內玩家同意；玩過的房間與測試身分可以直接進。 */
import { ADMIN, isAdmin, profile } from '../net/cloud';
import { askJoin, enterCoop, type CoopNet } from '../net/coop';
import { fetchRooms, type OpenRoom } from '../net/party';
import { btn, clock, el, Modal } from './dom';

export class RoomsModal extends Modal {
  private timer = 0; private gen = 0; private msg = ''; private busy = false;
  constructor(host: HTMLElement, private starter: () => string, private pass: () => string, private go: (n: CoopNet) => void) { super(host, 'cloud rooms'); }
  key(code: string): boolean { if (!this.open) return false; if (code === 'Escape') this.hide(); return true; }
  override hide(): void { super.hide(); this.gen++; clearInterval(this.timer); this.busy = false; }
  present(): void { this.gen++; this.msg = ''; this.busy = false; this.root.replaceChildren(el('div', 'panel', '讀取中…')); this.show(); void this.load(); clearInterval(this.timer); this.timer = window.setInterval(() => void this.load(), 6000); }
  private async load(): Promise<void> { if (this.busy) return; const g = this.gen, l = await fetchRooms(); if (g === this.gen && this.open && !this.busy) this.draw(l ?? []); }
  private draw(l: OpenRoom[]): void {
    const p = el('div', 'panel'), body = el('div', 'body'), me = profile().pid, free = isAdmin() || this.pass().trim() === ADMIN; p.append(el('h2', '', '在線合作')); if (!l.length) body.append(el('p', 'note', '目前沒有可以加入的合作。'));
    for (const r of l) { const c = el('div', 'bounty on'), known = !r.w && r.m?.includes(me), old = r.v !== __BUILD__, b = btn(known ? '回到這一局' : free ? '直接加入' : '申請加入', 'btn small primary', () => void this.enter(r, !!known || free)); b.disabled = old; c.append(el('b', '', r.w ? '建立房間中' : `遊玩 ${clock(r.t)}`), el('p', '', r.u.map(([n, bot]) => (bot && !n.startsWith('人機') ? `${n}（人機）` : n)).join('、')), b); if (old) c.append(el('p', 'hint', '遊戲版本不同，重新整理頁面後再試。')); body.append(c); }
    if (this.msg) body.append(el('p', 'note warn', this.msg)); const bar = el('div', 'bar'); bar.append(btn('關閉', 'btn', () => this.hide())); p.append(body, bar); this.root.replaceChildren(p);
  }
  private async enter(r: OpenRoom, direct: boolean): Promise<void> {
    const g = this.gen; this.busy = true; const p = el('div', 'panel narrow'), bar = el('div', 'bar'); bar.append(btn('取消', 'btn', () => this.present())); p.append(el('p', 'msg big', direct ? '加入中…' : '已送出申請，等房內玩家同意…'), bar); this.root.replaceChildren(p);
    const why = direct ? '' : await askJoin(r.cid, () => g !== this.gen); if (g !== this.gen) return; const n = why || (await enterCoop(r.cid, this.starter())); if (g !== this.gen) { if (typeof n !== 'string') n.close(); return; }
    if (typeof n === 'string') { this.msg = n; this.busy = false; void this.load(); return; } this.hide(); this.go(n);
  }
}
