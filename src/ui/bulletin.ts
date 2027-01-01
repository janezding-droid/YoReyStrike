/** 標題的「公告」：玩家查看；測試身分可以編輯。 */
import { isAdmin } from '../net/cloud';
import { fetchNotice, NOTICE_MAX, saveNotice, type Notice } from '../net/notice';
import { btn, el, Modal } from './dom';

export class BulletinModal extends Modal {
  constructor(host: HTMLElement, /** 看過了：記下這一則的時間 */ private seen: (at: number) => void) { super(host, 'cloud boost'); }
  key(code: string): boolean { if (!this.open) return false; if (code === 'Escape') this.hide(); return true; }
  present(msg = ''): void { if (!this.open) this.root.replaceChildren(el('div', 'panel narrow', '讀取中…')); this.show(); void fetchNotice().then((n) => { if (!this.open) return; if (n) this.seen(n.at); this.draw(n, msg); }); }
  private draw(n: Notice | null, msg: string): void {
    const p = el('div', 'panel narrow'), body = el('div', 'body'), bar = el('div', 'bar'); p.append(el('h2', '', '公告'));
    if (n?.t) { const d = new Date(n.at); body.append(el('p', 'bulletin', n.t), el('p', 'hint', `更新於 ${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`)); } else body.append(el('p', 'note', '目前沒有公告。'));
    if (isAdmin()) {
      const t = el('textarea', 'namein'), save = btn('儲存公告', 'btn primary', () => { save.disabled = true; void saveNotice(t.value.trim()).then((ok) => this.present(ok ? '已更新。' : '暫時連不上雲端，沒有儲存。')); }); t.rows = 6; t.maxLength = NOTICE_MAX; t.value = n?.t ?? ''; t.setAttribute('aria-label', '公告內容'); t.addEventListener('keydown', (e) => e.stopPropagation());
      const f = el('div', 'fxform'); f.append(el('h3', '', '編輯公告'), t, save, el('p', 'hint', '清空後儲存就會撤下。')); body.append(f);
    }
    if (msg) body.append(el('p', 'note warn', msg)); bar.append(btn('關閉', 'btn primary', () => this.hide())); p.append(body, bar); this.root.replaceChildren(p);
  }
}
