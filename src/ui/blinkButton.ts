/** 畫面右側的閃現按鈕：顯示剩餘次數與充能進度。與左側搖桿互不干擾，可同時按。 */
import { blinkCd } from '../sim/movement';
import { blinkMax, type World } from '../sim/world';
import { el } from './dom';

export class BlinkButton {
  readonly root = el('button', 'blinkbtn'); private n = el('b', '', '2'); private sig = '';
  constructor(host: HTMLElement, fire: () => void) {
    this.root.type = 'button'; this.root.hidden = true; this.root.setAttribute('aria-label', '閃現（空白鍵）');
    const ico = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); ico.setAttribute('viewBox', '0 0 48 48'); ico.setAttribute('aria-hidden', 'true');
    ico.innerHTML = '<path d="M27 5 13 27h9l-3 16 16-24h-9l4-14z" fill="#d8f4ff" stroke="#0c0a0c" stroke-width="2.5" stroke-linejoin="round"/><path d="M4 16h7M2 25h7M5 34h6" stroke="#8fd8ff" stroke-width="3" stroke-linecap="round"/>';
    this.root.append(ico, this.n, el('span', '', '閃現'));
    // 按下就觸發；不讓事件傳到搖桿的全域監聽，否則第二根手指會把搖桿帶走
    this.root.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); fire(); this.root.classList.add('hit'); setTimeout(() => this.root.classList.remove('hit'), 120); });
    for (const t of ['pointermove', 'pointerup', 'click', 'touchstart', 'contextmenu'] as const) this.root.addEventListener(t, (e) => { e.stopPropagation(); if (t === 'contextmenu') e.preventDefault(); });
    this.root.tabIndex = -1; host.append(this.root);
  }
  /** 觀看時：對方閃現的那一刻亮一下 */
  flash(): void { this.root.classList.add('hit'); setTimeout(() => this.root.classList.remove('hit'), 160); }
  update(w: World | null): void {
    const on = !!w && w.phase === 'playing'; if (this.root.hidden === on) this.root.hidden = !on; if (!w || !on) return;
    const p = w.player, k = p.blinkN >= blinkMax(w) ? 1 : p.blinkCd / blinkCd(w), off = w.field.lock !== null, sig = `${off}|${w.cheats.blink}|${p.blinkN}|${Math.floor(k * 60)}`; if (sig === this.sig) return; this.sig = sig;
    this.n.textContent = w.cheats.blink ? '∞' : String(p.blinkN); this.root.classList.toggle('empty', p.blinkN === 0 && !w.cheats.blink); this.root.classList.toggle('ban', off); this.root.style.setProperty('--k', `${(k * 360).toFixed(0)}deg`);
  }
}
