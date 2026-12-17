/** 動態 LOD：統計近 30 幀平均耗時，分級降載。任何等級都不影響敵方紅圈／紅線／敵彈。 */
import { LOD } from '../config/balance';
export class LodManager {
  level = 0; avg = 16;
  private buf = new Float32Array(LOD.window); private i = 0; private n = 0; private hold = 0;
  /** 手動鎖定（除錯用），-1 為自動 */
  forced = -1;
  push(ms: number): void {
    this.buf[this.i] = Math.min(200, ms); this.i = (this.i + 1) % LOD.window; this.n = Math.min(LOD.window, this.n + 1);
    let s = 0; for (let k = 0; k < this.n; k++) s += this.buf[k];
    this.avg = s / this.n;
    if (this.forced >= 0) { this.level = this.forced; return; }
    if (this.hold > 0) { this.hold--; return; }
    if (this.n < LOD.window) return;
    if (this.avg > LOD.up && this.level < LOD.maxLevel) { this.level++; this.hold = LOD.holdFrames; }
    else if (this.avg < LOD.down && this.level > 0) { this.level--; this.hold = LOD.holdFrames * 3; }
  }
  get particleRate(): number { return LOD.particleRates[this.level]; }
  get mergeText(): boolean { return this.level >= 2; }
  get glow(): boolean { return this.level < 3; }
}
