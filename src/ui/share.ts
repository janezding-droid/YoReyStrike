/** 分享遊戲：手機用系統分享面板，電腦複製文案與連結；都不可用時顯示可手動複製的文字。 */
import { BOSSES } from '../config/bosses';
import { LEGENDS } from '../config/legends';
import { GAME_URL } from '../config/site';
import { WEAPONS } from '../config/weapons';
import { btn, el } from './dom';

export const SELLING: readonly string[] = [`${WEAPONS.length} 種武器進化搭配`, `${BOSSES.length} 位首領・${LEGENDS.length} 位地方傳奇`, '排行榜與同種子對決'];
/** 首頁標語與對應的分享文案：每次回到首頁隨機挑一組。text 之後會接上連結 */
export const PROMOS: readonly { tag: string; text: string }[] = [
  { tag: '一人成軍，割穿無盡敵潮', text: `一人成軍，割穿無盡敵潮！${WEAPONS.length} 種武器自由搭配進化，手機電腦打開就能玩。揪隔壁學校的朋友來比誰活得久：` },
  { tag: '你們學校，誰能撐過十分鐘？', text: '你們學校有人能撐過十分鐘嗎？免下載的割草生存遊戲，傳給別校的朋友，排行榜上見真章：' },
  { tag: '七位地方傳奇，等你解封', text: '地圖上封印著七位地方傳奇，踩滿八塊壓力板才能開戰。看到藍色攻擊別動，動了就中招。找別校的朋友一起來挑戰：' },
  { tag: '殺一個不夠，雙生首領會復活', text: '打倒一個，另一個五秒內沒解決就會復活！雙生首領挑戰，傳給別校最會打遊戲的那個人：' },
  { tag: '同一個種子，看誰走得更遠', text: '同種子對決：一樣的地圖、一樣的怪，輸了沒藉口。約一個不同學校的朋友來單挑：' },
  { tag: '下課十分鐘，剛好一局', text: '下課十分鐘剛好一局，不用下載、不用註冊。你們班玩完，記得傳給隔壁學校：' },
  { tag: '今天的榜首，是哪間學校？', text: '排行榜現在有名字，還沒有你的學校。暱稱記得加上校名，叫朋友來搶榜：' },
  { tag: '昨天的王，今天的雜兵', text: '曾經把你追著打的首領，之後會變成被你一刀掃倒的雜兵。這種爽感要傳給別校的朋友一起體驗：' },
];
async function copy(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* 內嵌頁面或舊瀏覽器：改用選取複製 */ }
  const t = el('textarea'); t.value = text; t.style.cssText = 'position:fixed;opacity:0;top:0'; document.body.append(t); t.select();
  let ok = false; try { ok = document.execCommand('copy'); } catch { ok = false; }
  t.remove(); return ok;
}
/** 分享按鈕與回饋訊息 */
export function shareButton(promo: { tag: string; text: string }): { button: HTMLElement; note: HTMLElement } {
  const note = el('div', 'sharenote'); note.setAttribute('role', 'status');
  const text = `【右鋭特攻】${promo.text}`, full = `${text}\n${GAME_URL}`;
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
