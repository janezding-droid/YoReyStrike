/** 分享遊戲：手機用系統分享面板，電腦複製文案與連結；都不可用時顯示可手動複製的文字。 */
import { GAME_URL } from '../config/site';
import { btn, el } from './dom';

/** 分享時附上的文字 */
const TEXT = '打開網頁就能玩的割草生存遊戲，手機電腦都可以：';
async function copy(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* 內嵌頁面或舊瀏覽器：改用選取複製 */ }
  const t = el('textarea'); t.value = text; t.style.cssText = 'position:fixed;opacity:0;top:0'; document.body.append(t); t.select();
  let ok = false; try { ok = document.execCommand('copy'); } catch { ok = false; }
  t.remove(); return ok;
}
/** 分享按鈕與回饋訊息 */
export function shareButton(): { button: HTMLElement; note: HTMLElement } {
  const note = el('div', 'sharenote'); note.setAttribute('role', 'status');
  const text = `【右鋭特攻】${TEXT}`, full = `${text}\n${GAME_URL}`;
  const run = async (): Promise<void> => {
    if (typeof navigator.share === 'function' && matchMedia('(pointer:coarse)').matches) {
      try { await navigator.share({ title: '右鋭特攻', text, url: GAME_URL }); return; }
      catch (e) { if ((e as Error).name === 'AbortError') return; }
    }
    if (await copy(full)) { note.replaceChildren('已複製連結與介紹，貼給朋友即可'); return; }
    const t = el('textarea', 'sharetext'); t.readOnly = true; t.value = full; t.setAttribute('aria-label', '分享文字');
    t.addEventListener('keydown', (e) => e.stopPropagation()); note.replaceChildren('請長按或全選下方文字複製', t); t.focus(); t.select();
  };
  return { button: btn('分享遊戲', 'btn small share', () => void run()), note };
}
