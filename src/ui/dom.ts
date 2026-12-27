/** 輕量 DOM 工具與圖示快取。 */
import { BLESSING_MAP, LEGACY_PASSIVES, PASSIVE_MAP, type PassiveId } from '../config/passives';
import { PAL } from '../config/palette';
import { WEAPON_MAP, type WeaponId } from '../config/weapons';
import { GLYPHS, SHOT_GLYPHS } from '../render/glyphs';
import { makeCanvas, rgba, TAU } from '../render/draw';

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; }
export function btn(text: string, cls: string, fn: () => void): HTMLButtonElement { const b = el('button', cls, text); b.type = 'button'; b.addEventListener('click', (e) => { e.stopPropagation(); b.blur(); fn(); }); return b; }
const cache = new Map<string, string>();
/** 產生圖示 dataURL；超武帶放射底光 */
export function icon(id: string, evolved = false): string {
  const k = id + (evolved ? '*' : ''); let u = cache.get(k);
  if (u) return u;
  const w = WEAPON_MAP[id as WeaponId], col = w ? (evolved ? w.evoColor : w.color) : PASSIVE_MAP[id as PassiveId]?.color ?? LEGACY_PASSIVES[id]?.color ?? BLESSING_MAP[id]?.color ?? PAL.gold;
  const { cv, c } = makeCanvas(128, 128); c.translate(64, 64);
  if (evolved) { for (let i = 0; i < 12; i++) { c.save(); c.rotate((i / 12) * TAU); c.fillStyle = rgba(col, 0.2); c.beginPath(); c.moveTo(0, 0); c.lineTo(64, -9); c.lineTo(64, 9); c.fill(); c.restore(); } const g = c.createRadialGradient(0, 0, 6, 0, 0, 60); g.addColorStop(0, rgba(col, 0.5)); g.addColorStop(1, rgba(col, 0)); c.fillStyle = g; c.fillRect(-64, -64, 128, 128); }
  c.scale(1.9, 1.9); (id === 'war_axe' && evolved ? SHOT_GLYPHS.bone_hammer : GLYPHS[id] ?? GLYPHS.chest)(c, col);
  u = cv.toDataURL(); cache.set(k, u); return u;
}
export function iconEl(id: string, evolved = false, cls = 'ico'): HTMLImageElement { const i = el('img', cls + (evolved ? ' evo' : '')); i.src = icon(id, evolved); i.alt = ''; i.draggable = false; return i; }
export const clock = (s: number): string => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
export class Modal {
  readonly root: HTMLElement;
  constructor(host: HTMLElement, cls: string) { this.root = el('div', `modal ${cls}`); this.root.hidden = true; host.append(this.root); }
  get open(): boolean { return !this.root.hidden; }
  show(): void { this.root.hidden = false; } hide(): void { this.root.hidden = true; }
}
/** 點一下就能改的文字：Enter 或離開輸入框時送出，Esc 取消 */
export function editable(at: HTMLElement, done: (v: string) => void): void {
  at.classList.add('editable'); at.title = '點一下改名'; at.setAttribute('role', 'button');
  at.addEventListener('click', (e) => {
    e.stopPropagation(); e.preventDefault(); if (at.querySelector('input')) return;
    const was = at.textContent ?? '', i = el('input', 'namein'); i.maxLength = 16; i.value = was; i.setAttribute('aria-label', '修改暱稱'); at.replaceChildren(i); i.focus(); i.select(); let over = false;
    const end = (save: boolean): void => { if (over) return; over = true; const v = i.value.trim(); at.textContent = save && v ? v : was; if (save && v && v !== was) done(v); };
    i.addEventListener('keydown', (k) => { k.stopPropagation(); if (k.key === 'Enter') end(true); else if (k.key === 'Escape') end(false); }); i.addEventListener('keyup', (k) => k.stopPropagation()); i.addEventListener('blur', () => end(true)); i.addEventListener('click', (k) => k.stopPropagation());
  });
}
