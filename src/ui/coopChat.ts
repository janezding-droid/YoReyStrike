/** 合作模式的通訊：快捷訊息、文字輸入、麥克風開關與訊息列。 */
import { QUICK } from '../config/coop';
import { SIDE_COLORS } from '../config/pvp';
import type { World } from '../sim/world';
import type { CoopGame } from './coopGame';
import { btn, el } from './dom';

const KEEP = 9000;
export class CoopChat {
  private log = el('div', 'cchatlog'); private box = el('div', 'cchatbox'); private inp = el('input', 'namein'); private open: HTMLButtonElement; private mic: HTMLButtonElement; private game: CoopGame | null = null; private w: World | null = null; readonly bar = el('div', 'cchatbar');
  constructor(host: HTMLElement, private say: (t: string) => void) {
    this.open = btn('傳訊', 'cbtn', () => this.toggle()); this.mic = btn('語音：關', 'cbtn', () => void this.voice()); this.bar.append(this.open, this.mic);
    this.inp.maxLength = 60; this.inp.placeholder = '輸入訊息'; this.inp.setAttribute('aria-label', '訊息'); for (const k of ['keydown', 'keyup'] as const) this.inp.addEventListener(k, (e) => { e.stopPropagation(); if (k === 'keydown' && e.key === 'Enter' && !e.isComposing) this.send(this.inp.value); if (e.key === 'Escape') this.toggle(false); });
    const q = el('div', 'cquick'); for (const t of QUICK) q.append(btn(t, 'cbtn', () => this.send(t))); const r = el('div', 'crow'); r.append(this.inp, btn('送出', 'btn small primary', () => this.send(this.inp.value))); this.box.append(q, r); this.box.hidden = true; this.log.hidden = this.bar.hidden = true; host.append(this.log, this.box);
  }
  start(g: CoopGame): void { this.game = g; this.log.replaceChildren(); this.log.hidden = this.bar.hidden = false; this.toggle(false); this.paint(); }
  stop(): void { this.game = null; this.log.hidden = this.box.hidden = this.bar.hidden = true; }
  update(w: World): void { this.w = w; }
  toggle(on = this.box.hidden): void { this.box.hidden = !on; this.open.classList.toggle('on', on); if (on && matchMedia('(pointer:fine)').matches) this.inp.focus(); else this.inp.blur(); }
  private send(t: string): void { if (!this.game || !this.w || !t.trim()) return; if (this.game.chat(this.w, t)) { this.inp.value = ''; this.toggle(false); } }
  /** 顯示一則訊息；一律以純文字呈現 */
  push(side: number, name: string, text: string): void {
    const d = el('div', 'cmsg'), b = el('b', '', name + '：'); b.style.color = SIDE_COLORS[side] ?? '#fff'; d.append(b, el('span', '', text)); this.log.append(d); while (this.log.childElementCount > 5) this.log.firstElementChild!.remove(); setTimeout(() => d.remove(), KEEP);
  }
  private paint(): void { const on = !!this.game?.net.talking; this.mic.textContent = on ? '語音：開' : '語音：關'; this.mic.classList.toggle('on', on); }
  private async voice(): Promise<void> {
    const g = this.game; if (!g || !this.w) return; const N = g.net, on = !N.talking; if (on && !this.w.mates.some((m) => N.linked(m.side))) { this.say('目前與隊友走雲端連線，只能用文字，不能語音'); return; }
    this.mic.disabled = true; const why = await N.talk(on); this.mic.disabled = false; if (why) this.say(why); else if (on) this.say('麥克風已開，隊友聽得到你'); this.paint();
  }
}
