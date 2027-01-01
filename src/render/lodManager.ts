/** 動態 LOD：統計近 30 幀平均耗時（毫秒），分級降載。任何等級都不影響敵方紅圈／紅線／敵彈。 */
import { LOD } from '../config/balance';
export class LodManager {
  level = 0; avg = 16;
  /** 多人模式：一律不畫光暈（混合模式） */
  plain = false;
  private buf = new Float32Array(LOD.window); private i = 0; private n = 0; private hold = 0;
  /** 連續夠快的幀數、距離上次升階的幀數、升階等待的倍數 */
  private calm = 0; private since = Infinity; private wait = 1;
  /** 手動鎖定（除錯用），-1 為自動 */
  forced = -1;
  push(ms: number): void {
    this.buf[this.i] = Math.min(200, ms); this.i = (this.i + 1) % LOD.window; this.n = Math.min(LOD.window, this.n + 1);
    let s = 0; for (let k = 0; k < this.n; k++) s += this.buf[k];
    this.avg = s / this.n; this.since++;
    if (this.forced >= 0) { this.level = this.forced; return; }
    if (this.n < LOD.window) return;
    this.calm = this.avg < LOD.down ? this.calm + 1 : 0;
    if (this.hold > 0) { this.hold--; return; }
    if (this.avg > LOD.up && this.level < LOD.maxLevel) {
      if (this.since < LOD.flap) this.wait = Math.min(LOD.backoff, this.wait * 2);
      this.level++; this.hold = LOD.holdFrames; this.since = Infinity;
    } else if (this.level > 0 && this.calm >= LOD.calm * this.wait) { this.level--; this.hold = LOD.holdFrames; this.calm = 0; this.since = 0; }
    else if (this.since > LOD.flap * 4 && this.since < Infinity) this.wait = 1;
  }
  get particleRate(): number { return LOD.particleRates[this.level]; }
  get mergeText(): boolean { return this.level >= 2; }
  get glow(): boolean { return this.level < 3 && !this.plain; }
}
