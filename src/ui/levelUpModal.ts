/** 升級三選一：1/2/3 選牌、R 重抽、X 排除模式、C 跳過。 */
import type { Choice } from '../sim/contracts';
import { banishChoice, chooseLevelUp, rerollChoices, skipLevelUp, skipPct } from '../sim/progression';
import type { World } from '../sim/world';
import { LEVELUP } from '../config/balance';
import { btn, el, iconEl, Modal } from './dom';
import { gainLines, gainText } from './gains';
import { quickEl, schoolBadge } from './schoolUi';
import { choiceDetail } from './statDetail';

export function choiceCard(c: Choice, evolved: boolean, w?: World): HTMLElement {
  const d = el('div', `card k-${c.kind}${c.enablesEvo || c.kind === 'evolve' ? ' hot' : ''}${c.isNew ? ' new' : ''}`);
  const body = el('div', 'card-b'); const tag = el('span', 'tag', c.tag); if (c.kind !== 'blessing') tag.prepend(schoolBadge(c.id));
  // 已持有的武器只列實際數值變化；新裝備與被動另附用途說明
  body.append(tag, el('h3', '', c.name)); 
  if (w) { const up = gainText(gainLines(w, c)); if (up) body.append(el('p', 'gain', up)); }
  if (!w || c.isNew || c.kind !== 'weapon') body.append(el('p', '', c.desc)); if (w) body.append(quickEl(w, c));
  if (c.enablesEvo) body.append(el('span', 'evo-hint', `湊齊配方 → ${c.enablesEvo}`));
  d.append(iconEl(c.id, evolved || c.kind === 'evolve', 'card-i'), body);
  return d;
}
export interface LevelView { choices: Choice[]; rerolls: number; banishes: number; free?: boolean; level: number; pending: number; banish: boolean }
export class LevelUpModal extends Modal {
  private w: World | null = null; private banish = false; private openedAt = 0;
  constructor(host: HTMLElement, private done: () => void, private opt: { detail: boolean }, private saveOpt: () => void, private toAuto: () => void) { super(host, 'levelup'); }
  present(w: World): void { this.w = w; this.banish = false; this.openedAt = performance.now(); this.render(); this.show(); }
  /** 觀看別人選牌：內容以對方傳來的為準 */
  mirror(w: World, v: LevelView): void { this.w = w; this.view = v; this.banish = v.banish; this.render(); this.show(); }
  get picking(): { ban: boolean; dt: boolean } { return { ban: this.banish, dt: this.opt.detail }; }
  private view: LevelView | null = null;
  private render(): void {
    const w = this.w!, v = this.view ?? { choices: w.choices, rerolls: w.rerolls, banishes: w.banishes, free: w.cheats.freeRoll, level: w.level, pending: w.pendingLevels }, cards = el('div', 'cards' + (this.banish ? ' banishing' : ''));
    v.choices.forEach((c, i) => {
      const k = choiceCard(c, !!w.weapons.find((x) => x.id === c.id)?.evolved, w); k.tabIndex = 0; k.setAttribute('role', 'button'); k.prepend(el('span', 'key', String(i + 1)));
      if (this.opt.detail) k.querySelector('.card-b')?.append(choiceDetail(w, c));
      if (this.banish && !c.isNew) k.classList.add('dim');
      k.addEventListener('click', () => this.pick(i)); cards.append(k);
    });
    const r = btn(`重抽（${v.free ? '不限' : v.rerolls}）`, 'btn', () => { if (rerollChoices(w)) {  this.render(); } }), b = btn(this.banish ? '取消排除' : `排除（${v.free ? '不限' : v.banishes}）`, 'btn' + (this.banish ? ' on' : ''), () => { if (w.cheats.freeRoll || w.banishes > 0) { this.banish = !this.banish; this.render(); } }), s = btn(`跳過，回復 ${Math.round(skipPct(w) * 100)}% 生命`, 'btn', () => { if (skipLevelUp(w)) this.finish(); }), dt = btn(this.opt.detail ? '隱藏計算方式' : '顯示計算方式', 'btn' + (this.opt.detail ? ' on' : ''), () => { this.opt.detail = !this.opt.detail; this.saveOpt(); this.render(); });
    r.disabled = !v.free && v.rerolls <= 0; b.disabled = (!v.free && v.banishes <= 0) || !v.choices.some((c) => c.isNew);
    const bar = el('div', 'bar'); bar.append(r, b, s, dt); if (v.level >= LEVELUP.autoLevel) bar.append(btn('改為依志願自動升級', 'btn', () => this.toAuto()));
    const head = el('header'); head.append(el('h2', '', `等級 ${v.level - v.pending}`), el('p', '', this.banish ? '點選一張「新」牌，本局不再出現' : v.pending > 0 ? `還有 ${v.pending} 次升級` : '選擇一項強化'));
    const panel = el('div', 'panel' + (this.opt.detail ? ' wide' : '')); panel.append(head, cards, bar); this.root.replaceChildren(panel);
  }
  private pick(i: number): void {
    // 防誤觸：剛彈出的 180ms 內忽略點擊
    if (!this.w || performance.now() - this.openedAt < 180) return;
    
    if (this.banish) { if (banishChoice(this.w, i)) { this.banish = false; this.render(); } return; }
    if (chooseLevelUp(this.w, i)) this.finish();
  }
  private finish(): void { const w = this.w!; if (w.phase === 'levelup') this.present(w); else { this.hide(); this.done(); } }
  key(code: string): boolean {
    if (!this.open || !this.w) return false;
    const n = ['Digit1', 'Digit2', 'Digit3', 'Numpad1', 'Numpad2', 'Numpad3'].indexOf(code);
    if (n >= 0) this.pick(n % 3); else if (code === 'KeyR') { if (rerollChoices(this.w)) {  this.render(); } } else if (code === 'KeyX') { if (this.w.cheats.freeRoll || this.w.banishes > 0) { this.banish = !this.banish; this.render(); } } else if (code === 'KeyC') { if (skipLevelUp(this.w)) this.finish(); } else if (code === 'KeyV') { this.opt.detail = !this.opt.detail; this.saveOpt(); this.render(); } else return false;
    return true;
  }
}
