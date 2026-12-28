/** 標題的「查看在線」：不必開局就能看線上玩家、觀看與發送戰報（互動操作仍只在除錯分頁）。 */
import { btn, el, Modal } from './dom';
import { onlinePanel } from './gm';

export class OnlineModal extends Modal {
  constructor(host: HTMLElement, private watch: (pid: string, name: string) => void) { super(host, 'online'); }
  present(): void {
    const p = el('div', 'panel'), body = el('div', 'body'), bar = el('div', 'bar'); body.append(onlinePanel((pid, name) => { this.hide(); this.watch(pid, name); }));
    bar.append(btn('關閉', 'btn primary', () => this.hide())); p.append(el('h2', '', '線上玩家'), body, bar); this.root.replaceChildren(p); this.show();
  }
  /** 清空內容：線上清單的定時讀取會跟著停止 */
  override hide(): void { super.hide(); this.root.replaceChildren(); }
  key(code: string): boolean { if (!this.open) return false; if (code === 'Escape') this.hide(); return true; }
}
