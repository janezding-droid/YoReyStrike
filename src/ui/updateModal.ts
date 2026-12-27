/** 舊版提示：有新版時擋住開新局與讀檔，暫停時也會提醒。更新只是換頁，存檔、成績與設定都留在原處。 */
import { GAME_URL } from '../config/site';
import { btn, el, Modal } from './dom';

export class UpdateModal extends Modal {
  /** 已知的新版本；null＝目前是最新 */
  need: string | null = null;
  /** save：換頁前先把目前這一局存好 */
  constructor(host: HTMLElement, private save: () => void) { super(host, 'update'); }
  get blocking(): boolean { return this.need !== null; }
  /** later：戰報或暫停時可以先收起（下次仍會再跳出）；標題畫面沒有這個選項 */
  present(later = ''): void {
    if (!this.blocking || this.open) return;
    const p = el('div', 'panel narrow'), bar = el('div', 'bar'); if (later) bar.append(btn(later, 'btn', () => this.hide()));
    bar.append(btn('更新', 'btn primary', () => this.go())); p.setAttribute('role', 'alertdialog'); p.append(el('h2', '', '遊戲已更新'), bar); this.root.replaceChildren(p); this.show();
  }
  private go(): void {
    this.save(); // 換一個網址參數，確保不是讀到快取裡的舊頁面
    const web = /^https?:$/.test(location.protocol); location.replace(`${web ? location.origin + location.pathname : GAME_URL}?v=${this.need}-${Date.now() % 1e6}`);
  }
  key(code: string): boolean { if (!this.open) return false; if (code === 'Enter') this.go(); return true; }
}
