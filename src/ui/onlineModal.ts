/** 標題的「在線玩家」與「觀戰」：不必開局就能看線上玩家、觀看對局（互動操作仍只在除錯分頁）。 */
import { btn, el, Modal } from './dom';
import { onlinePanel } from './gm';

/** all：完整權限；plan：看得到所有人但不能發送戰報；play：任何人都能用，只列 AI 與對戰 */
export type OnlineMode = 'all' | 'plan' | 'play';

export class OnlineModal extends Modal {
  constructor(host: HTMLElement, private watch: (pid: string, name: string, mute: boolean, own: boolean) => void) { super(host, 'online'); }
  private mode: OnlineMode = 'all';
  /** 沒指定就沿用上一次的清單（觀看結束後回到原處） */
  present(mode = this.mode): void {
    this.mode = mode;
    const p = el('div', 'panel'), body = el('div', 'body'), bar = el('div', 'bar'); body.append(onlinePanel((pid, name) => { this.hide(); this.watch(pid, name, mode !== 'all', mode !== 'play'); }, mode === 'play'));
    bar.append(btn('關閉', 'btn primary', () => this.hide())); p.append(el('h2', '', mode === 'play' ? '觀戰' : '在線玩家'), body, bar); this.root.replaceChildren(p); this.show();
  }
  /** 清空內容：線上清單的定時讀取會跟著停止 */
  override hide(): void { super.hide(); this.root.replaceChildren(); }
  key(code: string): boolean { if (!this.open) return false; if (code === 'Escape') this.hide(); return true; }
}
