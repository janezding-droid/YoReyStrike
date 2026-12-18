/** 觸控診斷面板：即時列出裝置送出的觸控訊號，用來排查平板搖桿問題。#diag 或設定中開啟。 */
import type { InputManager } from '../input/inputManager';
import type { Engine } from '../sim/engine';
import { el } from './dom';

export class InputDiag {
  readonly root = el('pre', 'idiag'); private t = 0;
  constructor(host: HTMLElement, private input: InputManager, private eng: () => Engine | null, private paused: () => boolean) { this.root.hidden = location.hash !== '#diag'; host.append(this.root); }
  toggle(): void { this.root.hidden = !this.root.hidden; }
  update(dt: number): void {
    if (this.root.hidden || (this.t += dt) < 0.1) return;
    this.t = 0;
    const d = this.input.diag, n = (k: string): number => d.n[k] ?? 0, e = this.eng(), w = e?.world;
    this.root.textContent = [
      `觸控診斷　版本 ${__BUILD__}`,
      `畫面 ${innerWidth}×${innerHeight}　${this.input.layout === 'portrait' ? '直屏' : '橫屏'}　支援觸控事件 ${d.hasTouch ? '是' : '否'}`,
      `手指　按下 ${n('t↓')}　拖動 ${n('t→')}　離開 ${n('t↑')}　取消 ${n('t✕')}`,
      `指標　按下 ${n('p↓')}　拖動 ${n('p→')}　放開 ${n('p↑')}　取消 ${n('p✕')}　失焦 ${n('blur')}`,
      `最後事件 ${d.last || '無'}`,
      `搖桿 ${this.input.stick}　可操作 ${this.input.enabled ? '是' : '否'}`,
      w ? `遊戲 ${w.phase}${this.paused() ? '（暫停）' : ''}　時間 ${w.time.toFixed(1)}　位置 ${w.player.x.toFixed(0)},${w.player.y.toFixed(0)}　輸入 ${w.input.mx.toFixed(2)},${w.input.my.toFixed(2)}` : '遊戲 未開始',
    ].join('\n');
  }
}
