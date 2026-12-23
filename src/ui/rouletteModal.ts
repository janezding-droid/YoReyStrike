/** 寶箱幸運轉盤：扇區比例即為當前幸運下的真實機率；可一鍵跳過。 */
import { PAL } from '../config/palette';
import { makeCanvas, TAU } from '../render/draw';
import { chestWeights } from '../sim/math';
import { closeChest } from '../sim/progression';
import type { World } from '../sim/world';
import { btn, el, Modal } from './dom';
import { choiceCard } from './levelUpModal';

const SPIN = 2.3, REVEAL = 0.28, SIZE = 300, REP = 3;
const COL: Record<number, string> = { 1: '#3a3f4c', 3: '#6a3a86', 5: '#a8761c' };
interface Sfx { tick(k: number): void; jackpot(t: number): void; prize(i: number): void; click(): void }
export class RouletteModal extends Modal {
  private w: World | null = null; private t = 0; private stage: 'spin' | 'reveal' | 'done' = 'spin'; private shown = 0; private end = 0; private last = -1;
  private segs: { a0: number; a1: number; n: 1 | 3 | 5 }[] = []; private wheel = makeCanvas(SIZE, SIZE); private disk = el('div', 'wheel'); private list = el('div', 'prizes'); private foot = el('div', 'bar'); private title = el('h2');
  constructor(host: HTMLElement, private done: () => void, private sfx: Sfx, private alwaysSkip: () => void) { super(host, 'roulette'); this.root.addEventListener('pointerdown', (e) => { if (!(e.target as HTMLElement).closest('button')) this.skip(); }); }
  present(w: World): void {
    this.w = w; this.t = 0; this.stage = 'spin'; this.shown = 0; this.last = -1;
    const c = chestWeights(w.player.stats.luck), sum = (c.one + c.three + c.five) * REP; this.segs = []; let a = 0;
    for (let r = 0; r < REP; r++) for (const [n, v] of [[1, c.one / 2], [3, c.three], [1, c.one / 2], [5, c.five]] as const) { const d = (v / sum) * TAU; this.segs.push({ a0: a, a1: a + d, n }); a += d; }
    const tier = w.chest!.tier, opts = this.segs.filter((s) => s.n === tier), s = opts[Math.floor(Math.random() * opts.length)], land = s.a0 + (s.a1 - s.a0) * (0.25 + Math.random() * 0.5);
    this.end = TAU * 5 - land; this.paintWheel();
    const wrap = el('div', 'wheelwrap'); this.disk.replaceChildren(this.wheel.cv); wrap.append(this.disk, el('div', 'pin'));
    this.title.textContent = '幸運寶箱'; this.list.replaceChildren(); this.foot.replaceChildren(btn('立即跳過', 'btn', () => this.skipNow()), btn('之後每次都立即跳過', 'btn', () => { this.alwaysSkip(); this.skipNow(); }));
    const panel = el('div', 'panel'); const tot = c.one + c.three + c.five, pc = (v: number): string => `${Math.round((v / tot) * 100)}%`;
    panel.append(this.title, el('p', 'odds', `目前幸運　1 獎 ${pc(c.one)}　3 獎 ${pc(c.three)}　5 獎 ${pc(c.five)}`), wrap, this.list, this.foot); this.root.replaceChildren(panel); this.root.classList.remove('revealed'); this.show();
  }
  private paintWheel(): void {
    const { c } = this.wheel, R = SIZE / 2; c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, SIZE, SIZE); c.translate(R, R); c.rotate(-Math.PI / 2);
    for (const s of this.segs) {
      c.beginPath(); c.moveTo(0, 0); c.arc(0, 0, R - 8, s.a0, s.a1); c.closePath(); c.fillStyle = COL[s.n]; c.fill(); c.strokeStyle = '#0c0a0c'; c.lineWidth = 3; c.stroke();
      c.save(); c.rotate((s.a0 + s.a1) / 2); c.translate(R * 0.72, 0); c.rotate(Math.PI / 2); c.fillStyle = s.n === 5 ? '#fff0b8' : '#e8dfcc'; c.font = `900 ${s.n === 5 ? 28 : 24}px "Noto Serif TC",serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; if (s.a1 - s.a0 > 0.12) c.fillText(String(s.n), 0, 0); c.restore();
    }
    c.beginPath(); c.arc(0, 0, R - 7, 0, TAU); c.strokeStyle = PAL.goldDeep; c.lineWidth = 7; c.stroke(); c.beginPath(); c.arc(0, 0, 24, 0, TAU); c.fillStyle = '#15121a'; c.fill(); c.strokeStyle = PAL.gold; c.lineWidth = 4; c.stroke();
  }
  update(dt: number): void {
    // 寶箱狀態已不存在（例如被重開或結算）時直接關閉，避免卡住
    if (this.open && !this.w?.chest) { this.hide(); return; }
    if (!this.open) return; this.t += dt;
    if (this.stage === 'spin') {
      const u = Math.min(1, this.t / SPIN), a = this.end * (1 - Math.pow(1 - u, 3.2)); this.disk.style.transform = `rotate(${a}rad)`;
      const k = Math.floor(a / 0.42); if (k !== this.last) { this.last = k; this.sfx.tick(u * 6); }
      if (u >= 1) this.reveal();
    } else if (this.stage === 'reveal' && this.t >= REVEAL) { this.t = 0; this.next(); }
  }
  private reveal(): void { const n = this.w!.chest!.tier; this.stage = 'reveal'; this.t = REVEAL; this.title.textContent = n === 5 ? '頭獎！五重恩賜' : n === 3 ? '三重恩賜' : '獲得一項恩賜'; this.root.classList.add('revealed'); this.disk.style.transform = `rotate(${this.end}rad)`; this.sfx.jackpot(n); }
  private next(): void {
    const ps = this.w!.chest!.prizes;
    if (this.shown < ps.length) { const c = ps[this.shown].choice, evo = !!this.w!.weapons.find((x) => x.id === c.id)?.evolved; this.list.append(choiceCard(c, evo, this.w!)); this.sfx.prize(this.shown); this.shown++; if (this.shown < ps.length) return; }
    this.stage = 'done'; this.foot.replaceChildren(btn('收下', 'btn primary', () => this.close()));
  }
  /** 第一次：直接開獎並列出全部；第二次：收下 */
  skip(): void { if (!this.open) return; if (this.stage === 'spin') this.reveal(); if (this.stage === 'reveal') { while ((this.stage as string) !== 'done') this.next(); this.t = 0; return; } if (this.stage === 'done' && this.t > 0.15) this.close(); }
  /** 不看開獎，直接收下 */
  skipNow(): void { if (!this.open) return; if (this.stage === 'spin') this.reveal(); while ((this.stage as string) !== 'done') this.next(); this.close(); }
  private close(): void { this.sfx.click(); this.hide(); closeChest(this.w!); this.done(); }
  key(code: string): boolean { if (!this.open || (code !== 'Space' && code !== 'Enter' && code !== 'NumpadEnter')) return false; this.skip(); return true; }
}
