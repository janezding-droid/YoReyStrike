/** 舊版提示：開啟遊戲、每局結束時若有新版就要求更新。 */
import { GAME_URL } from '../config/site';
import { btn, el, Modal } from './dom';

const TRIED = 'yourui-tegong-update';
const tried = (v: string): boolean => { try { return sessionStorage.getItem(TRIED) === v; } catch { return false; } };
export class UpdateModal extends Modal {
  /** 已知的新版本；null＝目前是最新 */
  need: string | null = null;
  /** 更新後仍是舊版（瀏覽器快取或離線檔案）時，允許這次先用舊版 */
  private waived = false;
  constructor(host: HTMLElement) { super(host, 'update'); }
  get blocking(): boolean { return this.need !== null && !this.waived; }
  /** later：可先看完戰報再更新 */
  present(later = false): void {
    if (!this.blocking || this.open) return;
    const v = this.need!, stuck = tried(v), p = el('div', 'panel narrow'), bar = el('div', 'bar');
    if (later) bar.append(btn('先看戰報', 'btn', () => this.hide()));
    else if (stuck) bar.append(btn('先用舊版玩', 'btn', () => { this.waived = true; this.hide(); }));
    bar.append(btn('立即更新', 'btn primary', () => this.go(v)));
    p.setAttribute('role', 'alertdialog');
    p.append(el('h2', '', '有新版本'), el('p', 'msg', `目前是 ${__BUILD__}，最新版是 ${v}。${stuck && !later ? '剛才更新後仍是舊版，可能是網站還在部署，請稍等一兩分鐘再試。' : '請更新後再繼續。'}成績、存檔與設定都會保留；新版推出超過 2 天後，舊版的成績不再列入排行榜。`), bar);
    this.root.replaceChildren(p); this.show();
  }
  private go(v: string): void {
    try { sessionStorage.setItem(TRIED, v); } catch { /* 無 */ }
    // 換一個網址參數，確保不是讀到快取裡的舊頁面
    const web = /^https?:$/.test(location.protocol); location.replace(`${web ? location.origin + location.pathname : GAME_URL}?v=${v}`);
  }
  key(code: string): boolean { if (!this.open) return false; if (code === 'Enter' && this.need) this.go(this.need); return true; }
}
