/** 分享遊戲：手機用系統分享面板，電腦複製文案與連結；都不可用時顯示可手動複製的文字。 */
import { BOSSES, TWIN_PAIRS } from '../config/bosses';
import { WEAPONS } from '../config/weapons';
import { btn, el } from './dom';

export const GAME_URL = 'https://janezding-droid.github.io/YoReyStrike/';
export const TAGLINE = '一人成軍，割穿無盡敵潮';
export const SELLING: readonly string[] = [`${WEAPONS.length} 種武器進化搭配`, `${BOSSES.length} 位首領・${TWIN_PAIRS.length} 組雙生`, '排行榜與同種子對決'];
export const SHARE_TEXT = `【右鋭特攻】${TAGLINE}！\n${WEAPONS.length} 種武器自由搭配、進化成超武，還有殺一個不夠的雙生首領。免下載，手機電腦打開就能玩，來排行榜上比誰活得久：`;

async function copy(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* 內嵌頁面或舊瀏覽器：改用選取複製 */ }
  const t = el('textarea'); t.value = text; t.style.cssText = 'position:fixed;opacity:0;top:0'; document.body.append(t); t.select();
  let ok = false; try { ok = document.execCommand('copy'); } catch { ok = false; }
  t.remove(); return ok;
}
/** 分享按鈕與回饋訊息 */
export function shareButton(): { button: HTMLElement; note: HTMLElement } {
  const note = el('div', 'sharenote'); note.setAttribute('role', 'status');
  const full = `${SHARE_TEXT}\n${GAME_URL}`;
  const run = async (): Promise<void> => {
    if (typeof navigator.share === 'function' && matchMedia('(pointer:coarse)').matches) {
      try { await navigator.share({ title: '右鋭特攻', text: SHARE_TEXT, url: GAME_URL }); return; }
      catch (e) { if ((e as Error).name === 'AbortError') return; }
    }
    if (await copy(full)) { note.replaceChildren('已複製連結與介紹，貼給朋友即可'); return; }
    const t = el('textarea', 'sharetext'); t.readOnly = true; t.value = full; t.setAttribute('aria-label', '分享文字');
    t.addEventListener('keydown', (e) => e.stopPropagation()); note.replaceChildren('請長按或全選下方文字複製', t); t.focus(); t.select();
  };
  return { button: btn('分享遊戲', 'btn small share', () => void run()), note };
}
