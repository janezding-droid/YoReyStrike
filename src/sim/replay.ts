/**
 * 觀看用的操作紀錄：模擬是確定性的，拿到同一份世界與每個 tick 的操作，就能在另一台裝置重現完全相同的畫面。
 * 這裡只負責操作的編碼與狀態核對，不碰網路與畫面。
 */
import type { SimInput } from './contracts';
import type { World } from './world';

/** 每隔幾個 tick 核對一次狀態 */
export const MARK_EVERY = 60;
export const packInput = (i: SimInput): number => ((Math.round(i.mx * 100) + 100) * 201 + Math.round(i.my * 100) + 100) * 2 + (i.blink ? 1 : 0);
export function readInput(v: number, o: SimInput): SimInput { const q = v >> 1; o.mx = (Math.floor(q / 201) - 100) / 100; o.my = ((q % 201) - 100) / 100; o.aim = false; o.ax = 1; o.ay = 0; o.blink = (v & 1) > 0; return o; }
/** 狀態核對值：任何一處走岔，亂數狀態很快就會不同 */
export function markOf(w: World): number {
  let h = 17; const mix = (v: number): void => { h = (Math.imul(h, 31) + Math.round(v)) | 0; };
  mix(w.rng.state); mix(w.player.x * 4); mix(w.player.y * 4); mix(w.player.hp * 4); mix(w.enemies.count); mix(w.stats.kills); mix(w.level); return h;
}
/** 最近一段時間逐 tick 的操作；base＝第一筆執行前的 tick */
export class InputLog {
  base = 0; private v: number[] = [];
  constructor(private cap = 2400) {}
  get end(): number { return this.base + this.v.length; }
  clear(tick: number): void { this.base = tick; this.v.length = 0; }
  push(tick: number, i: SimInput): void { if (tick !== this.end) this.clear(tick); this.v.push(packInput(i)); if (this.v.length > this.cap) { const n = this.cap >> 2; this.v.splice(0, n); this.base += n; } }
  /** 從 tick 起的操作，連續相同的合併成 [操作, 次數, …] */
  since(tick: number): { a: number; r: number[] } {
    const a = Math.max(this.base, tick), r: number[] = [];
    for (let k = a - this.base; k < this.v.length; k++) { const n = r.length; if (n && r[n - 2] === this.v[k]) r[n - 1]++; else r.push(this.v[k], 1); }
    return { a, r };
  }
}
/** 收到的操作：依 tick 查詢 */
export class InputTape {
  private m = new Map<number, number>(); end = 0;
  clear(): void { this.m.clear(); this.end = 0; }
  add(a: number, r: readonly number[], from: number): void { let t = a; for (let i = 0; i + 1 < r.length; i += 2) for (let n = 0; n < r[i + 1]; n++, t++) if (t >= from) this.m.set(t, r[i]); this.end = Math.max(this.end, t); }
  take(tick: number): number | undefined { const v = this.m.get(tick); if (v !== undefined) this.m.delete(tick); return v; }
  /** 丟掉已經用不到的 */
  drop(before: number): void { for (const k of this.m.keys()) if (k < before) this.m.delete(k); }
}
