/** 觀看時的自訂戰報表單；暫停選單的分頁與畫面左下角共用同一套。 */
import { WATCH } from '../net/watch';
import { btn, el } from './dom';

export interface ReportHooks { /** 現在能不能送；不能時回傳原因 */ blocked(): string; send(t: string, hard: boolean): void; /** 還要等幾毫秒 */ wait(): number; /** 上一則的狀態 */ status(): string }
export class ReportForm {
  readonly root = el('div', 'rform'); private text = el('input', 'namein'); private hard = false; private go: HTMLButtonElement; private tip = el('p', 'note'); private sig = '';
  constructor(private h: ReportHooks, extra: HTMLElement[] = [], private sent: () => void = () => undefined) {
    const t = this.text; t.maxLength = WATCH.textMax; t.placeholder = `輸入戰報（最多 ${WATCH.textMax} 字）`; t.setAttribute('aria-label', '戰報內容');
    const seg = el('div', 'seg'), a = btn('一般', 'on', () => pick(false)), b = btn(`固定 ${WATCH.hard} 秒`, '', () => pick(true)), pick = (v: boolean): void => { this.hard = v; a.classList.toggle('on', !v); b.classList.toggle('on', v); }; seg.append(a, b);
    this.go = btn('送出', 'btn small primary', () => this.fire()); t.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter' && !e.isComposing) this.fire(); });
    const row = el('div', 'rrow'); row.append(seg, ...extra, this.go); this.root.append(t, row, this.tip, el('p', 'hint', `一般：和遊戲內的戰報一樣，會被下一則取代。固定：${WATCH.hard} 秒內不會被取代。每 ${WATCH.gap / 1000} 秒可發送一次。`)); this.tick();
  }
  focus(): void { this.text.focus(); }
  private fire(): void { const s = this.text.value.trim(); if (!s || this.h.blocked() || this.h.wait() > 0) return; this.h.send(s, this.hard); this.text.value = ''; this.tick(); this.sent(); }
  /** 每幀呼叫；內容沒變就不碰畫面 */
  tick(): void {
    const no = this.h.blocked(), s = Math.ceil(this.h.wait() / 1000), tip = no || this.h.status(), k = `${no}|${s}|${tip}`; if (k === this.sig) return; this.sig = k;
    this.go.disabled = !!no || s > 0; this.go.textContent = s > 0 ? `送出（${s}）` : '送出'; this.tip.textContent = tip; this.tip.hidden = !tip;
  }
}
