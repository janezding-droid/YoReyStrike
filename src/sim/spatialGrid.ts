/**
 * 固定格子空間雜湊網格（無限世界座標 → 固定桶數）。
 * - 以雙向鏈結串列存放，insert/update/remove 皆 O(1)，每幀零配置。
 * - 記錄每個實體的真實格座標，雜湊碰撞時以座標比對過濾，因此結果不重複、不遺漏。
 * - 實體以「中心點」登錄；query 會自動外擴 maxR 涵蓋大體型實體。
 */
export class SpatialGrid {
  private head: Int32Array;
  private next: Int32Array;
  private prev: Int32Array;
  private bucket: Int32Array;
  private cx: Int32Array;
  private cy: Int32Array;
  private px: Float64Array;
  private py: Float64Array;
  private pr: Float64Array;
  private mask: number;
  /** 曾登錄過的最大半徑（只增不減，reset 時歸零） */
  maxR = 0;
  queries = 0;
  constructor(readonly cell: number, capacity: number, buckets = 4096) {
    const n = 1 << Math.ceil(Math.log2(buckets));
    this.mask = n - 1;
    this.head = new Int32Array(n).fill(-1);
    this.next = new Int32Array(capacity).fill(-1);
    this.prev = new Int32Array(capacity).fill(-1);
    this.bucket = new Int32Array(capacity).fill(-1);
    this.cx = new Int32Array(capacity); this.cy = new Int32Array(capacity);
    this.px = new Float64Array(capacity); this.py = new Float64Array(capacity); this.pr = new Float64Array(capacity);
  }
  private hash(cx: number, cy: number): number {
    return (Math.imul(cx, 73856093) ^ Math.imul(cy, 19349663)) & this.mask;
  }
  has(id: number): boolean { return this.bucket[id] >= 0; }
  insert(id: number, x: number, y: number, r: number): void {
    if (this.bucket[id] >= 0) { this.update(id, x, y, r); return; }
    this.px[id] = x; this.py[id] = y; this.pr[id] = r;
    if (r > this.maxR) this.maxR = r;
    this.link(id, Math.floor(x / this.cell), Math.floor(y / this.cell));
  }
  update(id: number, x: number, y: number, r: number): void {
    if (this.bucket[id] < 0) { this.insert(id, x, y, r); return; }
    this.px[id] = x; this.py[id] = y; this.pr[id] = r;
    if (r > this.maxR) this.maxR = r;
    const cx = Math.floor(x / this.cell), cy = Math.floor(y / this.cell);
    if (cx === this.cx[id] && cy === this.cy[id]) return;
    this.unlink(id);
    this.link(id, cx, cy);
  }
  remove(id: number): void { if (this.bucket[id] >= 0) this.unlink(id); }
  clear(): void { this.head.fill(-1); this.bucket.fill(-1); this.maxR = 0; }
  private link(id: number, cx: number, cy: number): void {
    const b = this.hash(cx, cy);
    this.cx[id] = cx; this.cy[id] = cy; this.bucket[id] = b;
    const h = this.head[b];
    this.next[id] = h; this.prev[id] = -1;
    if (h >= 0) this.prev[h] = id;
    this.head[b] = id;
  }
  private unlink(id: number): void {
    const n = this.next[id], p = this.prev[id];
    if (p >= 0) this.next[p] = n; else this.head[this.bucket[id]] = n;
    if (n >= 0) this.prev[n] = p;
    this.bucket[id] = -1;
  }
  /** 圓形相交查詢：寫入 out，回傳命中數（超過 out 容量則截斷） */
  query(x: number, y: number, r: number, out: Int32Array): number {
    this.queries++;
    const R = r + this.maxR, c = this.cell;
    const x0 = Math.floor((x - R) / c), x1 = Math.floor((x + R) / c);
    const y0 = Math.floor((y - R) / c), y1 = Math.floor((y + R) / c);
    let n = 0;
    const cap = out.length;
    for (let gy = y0; gy <= y1; gy++) {
      for (let gx = x0; gx <= x1; gx++) {
        for (let id = this.head[this.hash(gx, gy)]; id >= 0; id = this.next[id]) {
          if (this.cx[id] !== gx || this.cy[id] !== gy) continue;
          const dx = this.px[id] - x, dy = this.py[id] - y, rr = r + this.pr[id];
          if (dx * dx + dy * dy <= rr * rr) { if (n >= cap) return n; out[n++] = id; }
        }
      }
    }
    return n;
  }
  /** 單格內的實體數與 id（寶石聚堆合併用） */
  cellOf(x: number, y: number, out: Int32Array): number {
    this.queries++;
    const gx = Math.floor(x / this.cell), gy = Math.floor(y / this.cell);
    let n = 0;
    for (let id = this.head[this.hash(gx, gy)]; id >= 0; id = this.next[id]) {
      if (this.cx[id] === gx && this.cy[id] === gy && n < out.length) out[n++] = id;
    }
    return n;
  }
}
