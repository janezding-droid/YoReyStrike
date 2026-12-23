/** 意見反饋視窗：填寫、送出、檢視自己送過的內容。 */
import { cleanText, FB, FB_TYPES, flushFeedback, loadFb, saveDraft, submitFeedback, waitMs, waitText, type FbType } from '../net/feedback';
import { btn, el, Modal } from './dom';

const when = (t: number): string => { const d = new Date(t), p = (n: number): string => String(n).padStart(2, '0'); return `${d.getMonth() + 1}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}`; };
export class FeedbackModal extends Modal {
  private type: FbType = '建議'; private timer = 0;
  /** info：附帶的版本與戰局資訊 */
  constructor(host: HTMLElement, private info: () => string) { super(host, 'feedback'); }
  present(): void { this.render(''); this.show(); void flushFeedback().then(() => { if (this.open) this.list(); }); }
  close(): void { clearInterval(this.timer); this.hide(); }
  private listEl = el('div');
  private render(msg: string, good = false): void {
    clearInterval(this.timer);
    const d = loadFb(); this.type = d.type;
    const p = el('div', 'panel fb'), head = el('div', 'fbhead'); head.append(el('h2', '', '意見反饋'), btn('關閉', 'btn small', () => this.close()));
    const seg = el('div', 'seg'), ta = el('textarea', 'fbtext'), cnt = el('span', 'fbcnt'), note = el('p', 'note' + (msg && !good ? ' warn' : ''), msg); note.setAttribute('role', 'status');
    for (const t of FB_TYPES) { const b = btn(t, t === this.type ? 'on' : '', () => { this.type = t; for (const x of seg.children) x.className = x === b ? 'on' : ''; saveDraft(ta.value, t); }); seg.append(b); }
    ta.maxLength = FB.max; ta.rows = 6; ta.placeholder = '想要的功能、遇到的問題、太強或太弱的武器…'; ta.value = d.draft; ta.setAttribute('aria-label', '反饋內容');
    for (const k of ['keydown', 'keyup'] as const) ta.addEventListener(k, (e) => { e.stopPropagation(); if (k === 'keydown' && e.key === 'Escape') this.close(); });
    const send = btn('送出', 'btn primary', () => {
      send.disabled = true; send.textContent = '送出中…'; saveDraft(ta.value, this.type);
      void submitFeedback(this.type, ta.value, this.info()).then((r) => {
        const T = { sent: '已送出，謝謝你的反饋！', kept: '已保存在這台裝置，目前還連不上雲端，之後打開遊戲會自動補送。', short: `請至少寫 ${FB.min} 個字。`, wait: '', full: '瀏覽器不允許儲存資料，這則沒有送出。請離開無痕模式後再試。' }[r];
        if (this.open) this.render(T, r === 'sent' || r === 'kept');
      });
    }) as HTMLButtonElement;
    const tick = (): void => {
      const w = waitMs(loadFb().items, Date.now()), n = cleanText(ta.value).length;
      cnt.textContent = `${n}／${FB.max}`; send.disabled = w > 0; send.textContent = w > 0 ? `${waitText(w)}後可再送` : '送出';
    };
    ta.addEventListener('input', () => { saveDraft(ta.value, this.type); tick(); }); tick(); this.timer = window.setInterval(() => { if (send.textContent !== '送出中…') tick(); }, 5000);
    const bar = el('div', 'fbbar'); bar.append(cnt, send);
    p.append(head, seg, ta, bar, note, el('p', 'hint', `每 ${FB.gapMs / 60_000} 分鐘可送一則，一天最多 ${FB.perDay} 則；沒寫完的草稿會自動保留。送出時會附上暱稱、遊戲版本、螢幕大小與目前戰局，請不要填寫個人資料。`), this.listEl);
    this.list(); this.root.replaceChildren(p);
  }
  private list(): void {
    const items = loadFb().items; this.listEl.replaceChildren(); if (!items.length) return;
    const d = el('details', 'fblist'); d.append(el('summary', '', `我的反饋（${items.length}）`));
    for (const x of items) { const r = el('div', 'fbitem'), h = el('div', 'fbmeta'); h.append(el('b', '', x.type), el('span', '', when(x.at)), el('span', x.sent ? 'ok' : 'wait', x.sent ? '已送達' : '待補送')); r.append(h, el('p', '', x.text)); d.append(r); }
    this.listEl.append(d);
  }
  key(code: string): boolean { if (!this.open) return false; if (code === 'Escape') this.close(); return true; }
}
