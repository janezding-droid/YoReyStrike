/** 頁內確認視窗（不用瀏覽器 confirm，iframe 與手機都能正常顯示）。Enter 確定、Esc 取消。 */
import { btn, el, Modal } from './dom';

export class ConfirmModal extends Modal {
  private ok: (() => void) | null = null;
  constructor(host: HTMLElement) { super(host, 'confirm'); this.root.addEventListener('pointerdown', (e) => { if (e.target === this.root) this.cancel(); }); }
  ask(title: string, msg: string, okText: string, onOk: () => void): void {
    this.ok = onOk;
    const p = el('div', 'panel narrow'), bar = el('div', 'bar'), yes = btn(okText, 'btn primary', () => this.accept());
    bar.append(btn('取消', 'btn', () => this.cancel()), yes);
    p.setAttribute('role', 'alertdialog'); p.append(el('h2', '', title), el('p', 'msg', msg), bar);
    this.root.replaceChildren(p); this.show(); yes.focus();
  }
  private accept(): void { const f = this.ok; this.ok = null; this.hide(); f?.(); }
  private cancel(): void { this.ok = null; this.hide(); }
  key(code: string): boolean {
    if (!this.open) return false;
    if (code === 'Enter' || code === 'NumpadEnter') this.accept(); else if (code === 'Escape') this.cancel();
    return true;
  }
}
