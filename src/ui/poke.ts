/** 可以點的戰報：申請加入、房間邀請。獨立一列，不會被其他戰報蓋掉；時間到自動消失。 */
import { btn, el } from './dom';

export class Pokes {
  private root = el('div', 'pokes');
  constructor(host: HTMLElement) { this.root.setAttribute('role', 'status'); host.append(this.root); }
  show(text: string, hint: string, sec: number, go: () => void): void {
    const b = btn('', 'poke', () => { b.remove(); go(); }), bar = el('i'); bar.style.animationDuration = `${sec}s`; b.append(el('b', '', text), el('small', '', hint), bar); this.root.append(b); while (this.root.childElementCount > 3) this.root.firstElementChild!.remove(); setTimeout(() => b.remove(), sec * 1000);
  }
}
