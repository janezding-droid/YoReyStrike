/** 還沒取暱稱就要開始玩：先取暱稱才能繼續；取消就留在原本的畫面。 */
import { btn, el, Modal } from './dom';

export class NameModal extends Modal {
  constructor(host: HTMLElement) { super(host, 'name'); }
  /** 已有暱稱就直接繼續 */
  ask(has: boolean, save: (n: string) => void, go: () => void): void {
    if (has) { go(); return; }
    const p = el('div', 'panel narrow'), i = el('input', 'namein'), bar = el('div', 'bar'), done = (): void => { this.hide(); go(); };
    i.maxLength = 16; i.placeholder = '最多 16 個字'; i.setAttribute('aria-label', '暱稱'); const take = (): void => { const v = i.value.trim(); if (!v) { i.focus(); return; } save(v); done(); };
    i.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') take(); }); i.addEventListener('keyup', (e) => e.stopPropagation());
    bar.append(btn('取消', 'btn', () => this.hide()), btn('開始', 'btn primary', take)); p.setAttribute('role', 'alertdialog'); p.append(el('h2', '', '請輸入暱稱'), el('p', 'msg', '取好暱稱才能開始遊戲。'), i, bar); this.root.replaceChildren(p); this.show(); i.focus();
  }
  key(code: string): boolean { if (!this.open) return false; if (code === 'Escape') this.hide(); return true; }
}
