/**
 * 觀看時重現對方正開著的面板：升級三選一、暫停選單、陣亡戰報。
 * 放在與對方畫面同尺寸的 iframe 裡再縮放，排版（媒體查詢）才會和對方看到的一致；只能看，不能按。
 */
import type { Choice } from '../sim/contracts';
import type { World } from '../sim/world';
import { el } from './dom';
import { GameOverModal } from './gameOverModal';
import { LevelUpModal } from './levelUpModal';
import { develop } from './menuShot';
import { PauseModal, type PauseState, type Settings } from './pauseCodexModal';

/** 對方目前的面板；y＝捲動比例 */
export type Panel =
  | { k: 'lv'; c: Choice[]; rr: number; bn: number; lv: number; pn: number; ban: boolean; dt: boolean; y: number }
  | { k: 'ps'; p: PauseState; s: Partial<Settings>; gt: boolean; y: number }
  | { k: 'ov'; shame: boolean; y: number };
const scroller = (root: HTMLElement): HTMLElement | null => [root, ...root.querySelectorAll<HTMLElement>('.panel,.body')].reverse().find((e) => e.scrollHeight > e.clientHeight + 2 && getComputedStyle(e).overflowY !== 'visible') ?? null;
/** 面板捲到哪裡（0–1） */
export function scrollAt(root: HTMLElement): number { const s = scroller(root); return s ? Math.round((s.scrollTop / Math.max(1, s.scrollHeight - s.clientHeight)) * 1000) / 1000 : 0; }
/** 選單更新時保留觀看者自己的捲動位置 */
function scrollTops(root: HTMLElement, set?: number[]): number[] { return [...root.querySelectorAll<HTMLElement>('.modal,.panel,.body')].map((e, i) => { if (set?.[i]) e.scrollTop = set[i]; return e.scrollTop; }); }
/** 縮到比這更小字就看不清：改用較窄的版面 */
const MIN_SCALE = 0.6, /** 直向時留給上方血量與裝備列 */ HEAD = 132, no = (): void => undefined;
interface Kit { doc: Document; lv: LevelUpModal; ps: PauseModal; ov: GameOverModal; set: Settings; menu: HTMLElement }
export class Mirror {
  readonly root = el('iframe', 'mirror'); private kit: Kit | null = null; private sig = ''; private w: World | null = null; private geo = '';
  constructor() { this.root.hidden = true; this.root.tabIndex = -1; this.root.title = '對方的面板'; this.root.srcdoc = '<!DOCTYPE html><html lang="zh-Hant"><body><div id="ui"></div></body></html>'; this.root.addEventListener('load', () => this.build()); }
  private build(): void {
    const doc = this.root.contentDocument, ui = doc?.getElementById('ui'); if (!doc || !ui) return;
    for (const s of document.querySelectorAll('style,link[rel=stylesheet]')) doc.head.append(doc.importNode(s, true)); doc.documentElement.style.background = doc.body.style.background = 'transparent'; // 樣式表給 html 與 body 都鋪了底色，兩層都要透明，否則會整片蓋住戰場
    const set = {} as Settings, off = { state: {}, resume: no, watch: no } as never;
    const menu = doc.createElement('div'); menu.hidden = true; ui.append(menu); this.kit = { doc, menu, set, lv: new LevelUpModal(ui, no, set, no, no), ps: new PauseModal(ui, { resume: no, quit: no, endRun: no, settings: set, apply: no, debug: off, diag: no }), ov: new GameOverModal(ui, no, no) }; this.sig = this.geo = '';
  }
  /** 是否正在顯示 */
  get on(): boolean { return !this.root.hidden; }
  hide(): void { if (this.on) { this.root.hidden = true; this.root.classList.remove('live'); this.sig = ''; } }
  private shot: unknown[] | null = null;
  /** 不在局內時對方開著的選單：用自己的螢幕尺寸排版 */
  menu(l: unknown[], foot: number): void {
    const K = this.kit; if (!K) return; const W = innerWidth, H = innerHeight - foot, geo = `m${W},${H}`; if (geo !== this.geo) { this.geo = geo; const st = this.root.style; st.width = `${W}px`; st.height = `${H}px`; st.transform = 'none'; K.doc.body.dataset.layout = H > W ? 'portrait' : 'landscape'; }
    this.root.hidden = false; this.root.classList.add('live'); if (this.shot === l && !K.menu.hidden) return; this.shot = l; this.sig = ''; for (const m of [K.lv, K.ps, K.ov]) m.hide(); const at = scrollTops(K.menu); K.menu.replaceChildren(...l.map((q) => develop(K.doc, q)).filter((q): q is Node => q !== null)); K.menu.hidden = false; scrollTops(K.menu, at);
  }
  /** 在 box（觀看區）內顯示；foot＝底部留給觀看按鈕的高度 */
  show(p: Panel, w: World, box: { x: number; y: number; w: number; h: number }, z: [number, number], foot: number): void {
    const K = this.kit; if (!K || (p.k === 'ov' && w.phase !== 'gameover')) { this.hide(); return; }
    // 一般情況照對方的長寬比；自己的螢幕太小時（例如手機直向看電腦玩家）改用整個螢幕，字才看得清
    const vw = innerWidth, vh = innerHeight, keep = Math.max(0, foot - (vh - box.y - box.h)), k = Math.min(box.w / z[0], (box.h - keep) / z[1]), tiny = k < MIN_SCALE, top = tiny ? (vh > vw ? HEAD : 0) : box.y, low = vh > vw ? foot + 34 : foot;
    const s = tiny ? MIN_SCALE : k, W = Math.round(tiny ? vw / s : z[0]), H = Math.round(tiny ? (vh - top - low) / s : z[1]), left = tiny ? 0 : box.x + (box.w - W * s) / 2, geo = [W, H, s, left, top].map((v) => Math.round(v * 1000) / 1000).join();
    if (geo !== this.geo) { this.geo = geo; const st = this.root.style; st.width = `${W}px`; st.height = `${H}px`; st.transform = `translate(${left}px,${top}px) scale(${s})`; K.doc.body.dataset.layout = H > W ? 'portrait' : 'landscape'; }
    this.root.hidden = false; const root = p.k === 'lv' ? K.lv.root : p.k === 'ps' ? K.ps.root : K.ov.root, { y, ...rest } = p, sig = JSON.stringify(rest);
    if (sig !== this.sig || w !== this.w) {
      this.sig = sig; this.w = w; K.menu.hidden = true; this.root.classList.remove('live'); for (const m of [K.lv, K.ps, K.ov]) if (m.root !== root) m.hide();
      if (p.k === 'lv') { K.set.detail = p.dt; K.lv.mirror(w, { choices: p.c, rerolls: p.rr, banishes: p.bn, free: w.cheats.freeRoll, level: p.lv, pending: p.pn, banish: p.ban }); }
      else if (p.k === 'ps') { Object.assign(K.set, p.s); K.ps.mirror(w, p.p, p.gt); }
      else if (p.shame) K.ov.shame(); else K.ov.present(w, { best: null, isBest: false });
    }
    const sc = scroller(root); if (sc) { const top = y * (sc.scrollHeight - sc.clientHeight); if (Math.abs(sc.scrollTop - top) > 1.5) sc.scrollTop = top; }
  }
}
