/**
 * 不在局內時開著的選單：拆成純資料送出，觀看端重建成只能看的畫面。
 * 只重建白名單裡的標籤與屬性；圖示只傳代號，反饋草稿與通行字樣不傳。
 */
import { ADMIN, PLANNER } from '../net/cloud';
import { iconEl } from './dom';

/** [標籤, 樣式類別, 屬性, 內容]；字串＝文字 */
export type Shot = string | [string, string, Record<string, string>, Shot[]];
const TAGS = new Set(['div', 'span', 'p', 'b', 'i', 'u', 'em', 'small', 'h1', 'h2', 'h3', 'h4', 'button', 'input', 'textarea', 'select', 'option', 'label', 'details', 'summary', 'dl', 'dt', 'dd', 'nav', 'img', 'ul', 'li', 'strong']), ATTR = ['style', 'placeholder', 'type', 'rows'], FLAG = ['hidden', 'disabled', 'open', 'checked', 'selected'] as const;
const LIMIT = 6000;
export function shoot(ui: HTMLElement): Shot[] {
  let n = 0; const walk = (e: Element): Shot | null => {
    const tag = e.tagName.toLowerCase(), h = e as HTMLElement; if (!TAGS.has(tag) || h.hidden || ++n > LIMIT) return null; const a: Record<string, string> = {};
    for (const k of ATTR) { const v = e.getAttribute(k); if (v) a[k] = v; } for (const k of FLAG) if ((e as unknown as Record<string, unknown>)[k] === true) a[k] = '1';
    if (tag === 'img') { const k = h.dataset.ico; if (!k) return null; a.ico = k; } if (tag === 'input' || tag === 'textarea' || tag === 'select') { const v = (e as HTMLInputElement).value; if (v) a.v = e.classList.contains('fbtext') ? '（草稿內容不顯示）' : v.includes(ADMIN) || v.includes(PLANNER) ? '＊' : v; }
    const kids: Shot[] = []; if (tag !== 'textarea') for (const c of e.childNodes) { if (c.nodeType === 3) { if (c.nodeValue) kids.push(c.nodeValue); } else if (c.nodeType === 1) { const q = walk(c as Element); if (q) kids.push(q); } } return [tag, e.className, a, kids];
  };
  return [...ui.children].filter((e) => e.classList.contains('modal') && !(e as HTMLElement).hidden).map(walk).filter((q): q is Shot => q !== null);
}
export function develop(doc: Document, s: unknown, depth = 0): Node | null {
  if (typeof s === 'string') return doc.createTextNode(s); if (!Array.isArray(s) || depth > 40) return null; const [tag, cls, a, kids] = s as [unknown, unknown, Record<string, unknown>, unknown]; if (typeof tag !== 'string' || !TAGS.has(tag)) return null;
  const e = tag === 'img' ? (doc.importNode(iconEl(String(a?.ico ?? '').replace('*', ''), String(a?.ico ?? '').endsWith('*')), true) as HTMLElement) : doc.createElement(tag); e.className = String(cls ?? '');
  for (const k of ATTR) { const v = a?.[k]; if (typeof v === 'string' && !(k === 'style' && /url|expression|@import/i.test(v))) e.setAttribute(k, v.slice(0, 300)); } for (const k of FLAG) if (a?.[k] === '1') e.setAttribute(k, '');
  if (Array.isArray(kids)) for (const c of kids) { const q = develop(doc, c, depth + 1); if (q) e.append(q); } if (typeof a?.v === 'string') (e as HTMLInputElement).value = a.v; return e;
}
