/** 還沒取暱稱就要開始玩：提醒一次，可以當場取或跳過（同一次開啟頁面只問一次）。 */
import { btn, el, Modal } from './dom';

export class NameModal extends Modal {
  private asked = false; private go: (() => void) | null = null;
  constructor(host: HTMLElement) { super(host, 'name'); }
  /** 已有暱稱或這次已經跳過就直接繼續 */
  ask(has: boolean, save: (n: string) => void, go: () => void): void {
    if (has || this.asked) { go(); return; }
    const p = el('div', 'panel narrow'), i = el('input', 'namein'), bar = el('div', 'bar'), done = (): void => { this.asked = true; this.go = null; this.hide(); go(); };
    i.maxLength = 16; i.placeholder = '最多 16 個字'; i.setAttribute('aria-label', '暱稱'); const take = (): void => { const v = i.value.trim(); if (!v) { i.focus(); return; } save(v); done(); };
    i.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') take(); }); i.addEventListener('keyup', (e) => e.stopPropagation()); this.go = done;
    bar.append(btn('跳過', 'btn', done), btn('取暱稱', 'btn primary', take)); p.setAttribute('role', 'alertdialog'); p.append(el('h2', '', '請輸入暱稱'), i, bar); this.root.replaceChildren(p); this.show();
  }
  key(code: string): boolean { if (!this.open) return false; if (code === 'Escape') this.go?.(); return true; }
}
