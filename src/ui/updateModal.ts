/** 有新版時立刻更新：先存好目前進度，換頁後自動接回同一局。沒有稍後或打完再說的選項。 */
import { GAME_URL } from '../config/site';
import { btn, el, Modal } from './dom';

const TRY = 'yourui-tegong-upd', BACK = 'yourui-tegong-back';
/** 同一個新版最多自動換頁幾次、每次至少隔多久：網站剛更新時可能還會拿到舊頁面，避免一直重新整理 */
const TRIES = 4, GAP = 45_000;
const read = <T>(k: string): T | null => { try { return JSON.parse(sessionStorage.getItem(k) ?? 'null') as T | null; } catch { return null; } };
const write = (k: string, v: unknown): void => { try { sessionStorage.setItem(k, JSON.stringify(v)); } catch { /* 無 */ } };
/** 更新前正在玩的那一局；讀過就清掉 */
export function takeBack(): string | null { const v = read<string>(BACK); try { sessionStorage.removeItem(BACK); } catch { /* 無 */ } return v; }

export class UpdateModal extends Modal {
  /** 已知的新版本；null＝目前是最新 */
  need: string | null = null; private going = false;
  constructor(host: HTMLElement) { super(host, 'update'); }
  get blocking(): boolean { return this.need !== null; }
  /** 能不能自動換頁：只有在遊戲網站上，換頁後才讀得到同一份存檔 */
  get auto(): boolean { return `${location.origin}${location.pathname}`.replace(/index\.html$/, '') === GAME_URL || /^(localhost|127\.0\.0\.1)$/.test(location.hostname); }
  /** 現在可以自動更新嗎（剛試過就先等一下） */
  get ready(): boolean { const t = read<{ v: string; n: number; at: number }>(TRY); return this.auto && !this.going && this.need !== null && !(t && t.v === this.need && (t.n >= TRIES || Date.now() - t.at < GAP)); }
  /** 立刻換頁；back＝更新後要接回的那一局 */
  run(back: string | null): void {
    if (!this.ready) return; this.going = true; const t = read<{ v: string; n: number }>(TRY); write(TRY, { v: this.need, n: t && t.v === this.need ? t.n + 1 : 1, at: Date.now() }); if (back) write(BACK, back);
    const p = el('div', 'panel narrow'); p.setAttribute('role', 'alertdialog'); p.append(el('h2', '', '遊戲已更新'), el('p', 'msg', back ? '進度已保存，正在載入新版。' : '正在載入新版。')); this.root.replaceChildren(p); this.show(); setTimeout(() => this.go(), 700);
  }
  /** 不能自動換頁時（不是從遊戲網站開啟，或重試多次仍是舊頁面）：請玩家按更新 */
  present(): void {
    if (!this.blocking || this.open) return; const p = el('div', 'panel narrow'), bar = el('div', 'bar'); bar.append(btn('更新', 'btn primary', () => this.go()));
    p.setAttribute('role', 'alertdialog'); p.append(el('h2', '', '遊戲已更新'), bar); this.root.replaceChildren(p); this.show();
  }
  /** 換一個網址參數，確保不是讀到快取裡的舊頁面 */
  private go(): void { const web = /^https?:$/.test(location.protocol), q = new URLSearchParams(location.search), db = q.get('db'); location.replace(`${web ? location.origin + location.pathname : GAME_URL}?${db ? `db=${encodeURIComponent(db)}&` : ''}v=${this.need}-${Date.now() % 1e6}`); }
  key(code: string): boolean { if (!this.open) return false; if (code === 'Enter' && !this.going) this.go(); return true; }
}
