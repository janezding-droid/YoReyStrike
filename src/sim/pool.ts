import type { Poolable } from './contracts';

/**
 * 泛用物件池：固定容量、預先配置、零 GC。
 * live 為緊密陣列；迭代中只標記 alive=false，於 tick 結尾 sweep() 統一回收，
 * 因此同一 tick 內槽位不會被重用，查詢結果緩衝仍然有效。
 */
export class Pool<T extends Poolable> {
  readonly items: T[];
  readonly live: T[] = [];
  private free: number[] = [];
  peak = 0;
  dropped = 0;
  constructor(readonly capacity: number, make: () => T) {
    this.items = new Array<T>(capacity);
    for (let i = 0; i < capacity; i++) {
      const it = make();
      it.idx = i; it.livePos = -1; it.alive = false;
      this.items[i] = it;
      this.free.push(capacity - 1 - i);
    }
  }
  get count(): number { return this.live.length; }
  get full(): boolean { return this.free.length === 0; }
  acquire(): T | null {
    const i = this.free.pop();
    if (i === undefined) { this.dropped++; return null; }
    const it = this.items[i];
    it.alive = true;
    it.livePos = this.live.length;
    this.live.push(it);
    if (this.live.length > this.peak) this.peak = this.live.length;
    return it;
  }
  release(it: T): void {
    if (it.livePos < 0) return;
    const last = this.live.pop() as T;
    if (last !== it) { this.live[it.livePos] = last; last.livePos = it.livePos; }
    it.livePos = -1; it.alive = false;
    this.free.push(it.idx);
  }
  /** 回收所有 alive=false 的物件 */
  sweep(onRelease?: (it: T) => void): void {
    for (let i = this.live.length - 1; i >= 0; i--) {
      const it = this.live[i];
      if (!it.alive) { onRelease?.(it); this.release(it); }
    }
  }
  clear(): void { while (this.live.length) this.release(this.live[this.live.length - 1]); }
}
