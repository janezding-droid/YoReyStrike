/** 單一按鈕的提示視窗。 */
import { btn, el, Modal } from './dom';

export class NoticeModal extends Modal {
  constructor(host: HTMLElement) { super(host, 'confirm notice'); this.root.addEventListener('pointerdown', (e) => { if (e.target === this.root) this.hide(); }); }
  say(msg: string): void {
    const p = el('div', 'panel narrow'), ok = btn('知道了', 'btn primary', () => this.hide()), bar = el('div', 'bar'); bar.append(ok);
    p.setAttribute('role', 'alertdialog'); p.append(el('p', 'msg big', msg), bar); this.root.replaceChildren(p); this.show(); ok.focus();
  }
  key(code: string): boolean { if (!this.open) return false; if (['Enter', 'NumpadEnter', 'Escape', 'Space'].includes(code)) this.hide(); return true; }
}
