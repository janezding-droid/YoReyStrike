/** 除錯狀態與效能讀數。操作介面在 debugPanel.ts（暫停選單內），這裡只負責左下角的唯讀數字。 */
import { POOL } from '../config/balance';
import type { Renderer } from '../render/renderer';
import type { Engine } from '../sim/engine';
import type { DebugState } from './debugPanel';
import { el } from './dom';

export class DebugHud {
  readonly state: DebugState = { scale: 1, auto: false, perf: false, lod: -1 };
  private out = el('pre', 'debug'); private t = 0; private frames = 0; private fps = 0; private q0 = 0; private qps = 0; private ticks = 0;
  constructor(host: HTMLElement, private eng: () => Engine | null, private r: Renderer) { this.out.hidden = true; host.append(this.out); }
  get scale(): number { return this.state.scale; } get auto(): boolean { return this.state.auto; } set auto(v: boolean) { this.state.auto = v; }
  /** 新的一局：速度與自動遊玩回到預設，不會帶到下一局 */
  reset(): void { this.state.scale = 1; this.state.auto = false; }
  update(dt: number): void {
    this.frames++; this.t += dt; const e = this.eng(); if (e) this.ticks += e.ticks; this.r.lod.forced = this.state.lod;
    if (this.t < 0.25) return;
    this.fps = this.frames / this.t; this.frames = 0; this.t = 0; this.out.hidden = !this.state.perf || !e; if (this.out.hidden || !e) return;
    const w = e.world, q = w.grid.queries + w.gemGrid.queries + w.shotGrid.queries; this.qps = this.ticks ? (q - this.q0) / this.ticks : 0; this.q0 = q; this.ticks = 0;
    const u = (p: { count: number; peak: number }, c: number): string => `${p.count}/${c}（峰 ${p.peak}）`;
    this.out.textContent = [`FPS ${this.fps.toFixed(0)}　模擬 ${e.simMs.toFixed(2)}ms　渲染 ${this.r.renderMs.toFixed(2)}ms`, `LOD ${this.r.lod.level}（${this.r.lod.avg.toFixed(1)}ms）　密度 x${(1 + w.wave.density).toFixed(2)}　倍速 ${this.scale}x`, `敵人 ${u(w.enemies, POOL.enemies)}`, `投射物 ${u(w.projectiles, POOL.projectiles)}　區域 ${u(w.zones, POOL.zones)}`, `敵彈 ${u(w.shots, POOL.shots)}　預警 ${w.telegraphs.count}`, `寶石 ${u(w.gems, POOL.gems)}　合併 ${w.stats.gemMerges}`, `粒子 ${this.r.fx.liveParticles}/${POOL.particles}　區塊 ${w.map.size}　繪製 ${this.r.drawn}`, `網格查詢 ${this.qps.toFixed(0)}/tick　事件丟棄 ${w.evDropped}`, `畫布重建 ${this.r.restores}　繪製錯誤 ${this.r.drawErrors}`, `種子 ${w.seed}　座標 ${w.player.x.toFixed(0)},${w.player.y.toFixed(0)}`].join('\n');
  }
}
