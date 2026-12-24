/** 無限地圖：以 (seed, chunkX, chunkY) 確定性生成區塊；破壞狀態以位元遮罩獨立保存，區塊可安全淘汰。 */
import { MAP } from '../config/balance';
import { BIOME_SPAN, BIOMES, LANDMARK, RUNE_FNS } from '../config/biomes';
import { LEGEND, LEGENDS } from '../config/legends';
import type { Chunk, Crate, Obstacle } from './contracts';
import { hash2, SeededRng } from './rng';

const KEY_OFF = 1 << 20;
const keyOf = (cx: number, cy: number): number => (cx + KEY_OFF) * (KEY_OFF * 2) + (cy + KEY_OFF);

/** 地方傳奇的封印地。state：0 封印、3 甦醒中、1 開戰、2 已擊敗（符文石陣地）；mask＝踩過的壓力板 */
export interface SealSite { i: number; cx: number; cy: number; x: number; y: number; state: 0 | 1 | 2 | 3; mask: number; t: number; a0: number }
/** 七座封印地以黃金角散布，離起點越來越遠；順序與方位由種子決定 */
function makeSites(seed: number): SealSite[] {
  const rng = new SeededRng(seed ^ 0x3c6ef372), ids = LEGENDS.map((_, i) => i), a0 = rng.angle(), used = new Set<string>();
  for (let i = ids.length - 1; i > 0; i--) { const j = rng.int(i + 1); [ids[i], ids[j]] = [ids[j], ids[i]]; }
  return ids.map((i, k) => {
    let r = LEGEND.first + LEGEND.step * k, cx = 0, cy = 0; const a = a0 + k * 2.39996;
    do { cx = Math.round(Math.cos(a) * r); cy = Math.round(Math.sin(a) * r); r += 0.7; } while (used.has(cx + ',' + cy) || (cx === 0 && cy === 0));
    used.add(cx + ',' + cy);
    return { i, cx, cy, x: (cx + 0.5) * MAP.chunk, y: (cy + 0.5) * MAP.chunk, state: 0, mask: 0, t: 0, a0: rng.angle() };
  });
}
export class WorldMap {
  private chunks = new Map<number, Chunk>();
  private broken = new Map<number, number>();
  private last: Chunk | null = null;
  /** 符文石刷新輪次與本輪已打掉的區塊 */
  epoch = 0;
  private runeGone = new Set<number>();
  /** 最近觸發的兩個符文功能 */
  runeHist: number[] = [];
  private runeTurn = 0;
  sites: SealSite[];
  constructor(readonly seed: number) { this.sites = makeSites(seed); }
  get size(): number { return this.chunks.size; }
  chunk(cx: number, cy: number): Chunk {
    if (this.last && this.last.cx === cx && this.last.cy === cy) return this.last;
    const key = keyOf(cx, cy);
    let c = this.chunks.get(key);
    if (!c) {
      c = this.generate(cx, cy, key);
      if (this.chunks.size >= MAP.cacheChunks) this.evict(cx, cy);
      this.chunks.set(key, c);
    }
    this.last = c;
    return c;
  }
  /** 某顆符文石的功能：依權重抽，避開最近觸發的兩種 */
  private runeFn(cx: number, cy: number, bit: number): number {
    const h = hash2(cx * 8 + bit, cy, this.seed ^ 0x7e31 ^ Math.imul(this.epoch + 1, 0x9e3779b1) ^ Math.imul(this.runeTurn, 0x85ebca6b)) >>> 0;
    let sum = 0; for (let i = 0; i < RUNE_FNS.length; i++) if (!this.runeHist.includes(i)) sum += RUNE_FNS[i].w;
    let r = (h / 4294967296) * sum;
    for (let i = 0; i < RUNE_FNS.length; i++) if (!this.runeHist.includes(i) && (r -= RUNE_FNS[i].w) < 0) return i;
    return 0;
  }
  /** 新一輪：所有符文石恢復並重新決定功能 */
  refreshRunes(epoch: number): void {
    this.epoch = epoch; this.runeGone.clear();
    for (const c of this.chunks.values()) for (const k of c.crates) if (k.kind === 'shrine') { k.broken = false; k.v = this.runeFn(c.cx, c.cy, k.bit); }
  }
  /** 記下觸發的功能；場上功能相同的符文石立刻改抽，保證不與前兩個重複 */
  useRune(fn: number): void {
    this.runeHist.push(fn); if (this.runeHist.length > 2) this.runeHist.shift(); this.runeTurn++;
    for (const c of this.chunks.values()) for (const k of c.crates) if (k.kind === 'shrine' && !k.broken && this.runeHist.includes(k.v ?? 0)) k.v = this.runeFn(c.cx, c.cy, k.bit);
  }
  /** 舊存檔：補上符文輪次與封印地，並讓下一個 tick 立即刷新 */
  migrate(): void {
    if (!this.runeGone) { this.runeGone = new Set(); this.epoch = -1; }
    if (this.sites) return;
    this.sites = makeSites(this.seed); this.runeHist = []; this.runeTurn = 0; this.runeGone.clear(); this.epoch = -1;
    for (const s of this.sites) this.dropChunk(s.cx, s.cy);
  }
  /** 封印地狀態改變後重新生成該區塊 */
  dropChunk(cx: number, cy: number): void { this.chunks.delete(keyOf(cx, cy)); this.last = null; }
  private evict(cx: number, cy: number): void {
    for (const [k, c] of this.chunks) if (Math.abs(c.cx - cx) > 4 || Math.abs(c.cy - cy) > 4) this.chunks.delete(k);
  }
  private generate(cx: number, cy: number, key: number): Chunk {
    const seed = hash2(cx, cy, this.seed);
    const rng = new SeededRng(seed);
    // 低頻群落：相鄰區塊共用主色調，邊緣混合由渲染層處理
    const biome = biomeOf(cx, cy, this.seed), B = BIOMES[biome], oc = MAP.obstacleChance * B.dense, cc = MAP.crateChance * B.crates;
    const obstacles: Obstacle[] = [], crates: Crate[] = [];
    const S = MAP.chunk / MAP.slots, M = MAP.slotMargin;
    const mask = this.broken.get(key) ?? 0;
    let bit = 0;
    const site = this.sites.find((q) => q.cx === cx && q.cy === cy);
    if (site) {
      if (site.state === 2) for (let i = 0; i < LEGEND.runeStones; i++) { const a = site.a0 + (i / LEGEND.runeStones) * Math.PI * 2; crates.push({ x: site.x + Math.cos(a) * LEGEND.runeR, y: site.y + Math.sin(a) * LEGEND.runeR, r: 20, hp: 1, broken: this.runeGone.has(key * 8 + i), kind: 'shrine', bit: i, flash: 0, v: this.runeFn(cx, cy, i) }); }
      return { cx, cy, key, biome, seed, obstacles, crates };
    }
    // 地標：一圈石柱圍著符文石，柱間留有足夠通道
    if ((cx !== 0 || cy !== 0) && (hash2(cx, cy, this.seed ^ 0x1a4d) >>> 0) / 4294967296 < LANDMARK.chance) {
      const mx = (cx + 0.5) * MAP.chunk, my = (cy + 0.5) * MAP.chunk, n = LANDMARK.ringN, a0 = rng.angle(), skip = rng.int(n);
      for (let i = 0; i < n; i++) { if (i === skip) continue; const a = a0 + (i / n) * Math.PI * 2; obstacles.push({ x: mx + Math.cos(a) * LANDMARK.ringR, y: my + Math.sin(a) * LANDMARK.ringR, hw: 17, hh: 17, kind: 'pillar', v: rng.int(1024) }); }
      crates.push({ x: mx, y: my, r: 20, hp: 1, broken: this.runeGone.has(key * 8), kind: 'shrine', bit: 0, flash: 0, v: this.runeFn(cx, cy, 0) });
      return { cx, cy, key, biome, seed, obstacles, crates };
    }
    // 每個障礙都被限制在自己的 slot 內並留 margin，因此任兩障礙間距 >= 2*margin，不會封死道路
    for (let sy = 0; sy < MAP.slots; sy++) {
      for (let sx = 0; sx < MAP.slots; sx++) {
        const roll = rng.next(), a = rng.next(), b = rng.next(), v = rng.int(1024);
        const x0 = cx * MAP.chunk + sx * S, y0 = cy * MAP.chunk + sy * S;
        const mx = x0 + S / 2, my = y0 + S / 2;
        if (mx * mx + my * my < MAP.safeRadius * MAP.safeRadius) continue;
        if (roll < oc) {
          const wall = a < B.wall;
          const maxH = S / 2 - M;
          const hw = wall ? (b < 0.5 ? maxH : 13) : 17 + (v % 5);
          const hh = wall ? (b < 0.5 ? 13 : maxH) : hw;
          const jx = (a - 0.5) * 2 * (maxH - hw), jy = (b - 0.5) * 2 * (maxH - hh);
          obstacles.push({ x: mx + jx, y: my + jy, hw, hh, kind: wall ? 'wall' : 'pillar', v });
        } else if (roll < oc + cc) {
          const broken = (mask & (1 << bit)) !== 0;
          crates.push({ x: mx + (a - 0.5) * 50, y: my + (b - 0.5) * 50, r: 15, hp: MAP.crateHp, broken, kind: v % 3 === 0 ? 'jar' : 'crate', bit, flash: 0 });
          bit++;
        }
      }
    }
    return { cx, cy, key, biome, seed, obstacles, crates };
  }
  breakCrate(c: Chunk, crate: Crate): void {
    crate.broken = true;
    if (crate.kind === 'shrine') { this.runeGone.add(c.key * 8 + crate.bit); return; }
    this.broken.set(c.key, (this.broken.get(c.key) ?? 0) | (1 << crate.bit));
  }
  /** 走訪與圓相交之障礙；fn 回傳 true 則中止 */
  eachObstacle(x: number, y: number, r: number, fn: (o: Obstacle) => boolean | void): boolean {
    const C = MAP.chunk;
    const x0 = Math.floor((x - r) / C), x1 = Math.floor((x + r) / C), y0 = Math.floor((y - r) / C), y1 = Math.floor((y + r) / C);
    for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) {
      const list = this.chunk(cx, cy).obstacles;
      for (let i = 0; i < list.length; i++) {
        const o = list[i];
        if (Math.abs(x - o.x) < o.hw + r && Math.abs(y - o.y) < o.hh + r && fn(o)) return true;
      }
    }
    return false;
  }
  hitsObstacle(x: number, y: number, r: number): Obstacle | null {
    const C = MAP.chunk;
    const x0 = Math.floor((x - r) / C), x1 = Math.floor((x + r) / C), y0 = Math.floor((y - r) / C), y1 = Math.floor((y + r) / C);
    for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) {
      const list = this.chunk(cx, cy).obstacles;
      for (let i = 0; i < list.length; i++) if (circleHitsBox(x, y, r, list[i])) return list[i];
    }
    return null;
  }
}

/** 區塊所屬生態區 */
export const biomeOf = (cx: number, cy: number, seed: number): number => (hash2(Math.floor(cx / BIOME_SPAN), Math.floor(cy / BIOME_SPAN), seed ^ 0x51ed) >>> 0) % BIOMES.length;
export interface Box { x: number; y: number; hw: number; hh: number }
export function circleHitsBox(x: number, y: number, r: number, o: Box): boolean {
  const dx = Math.max(Math.abs(x - o.x) - o.hw, 0), dy = Math.max(Math.abs(y - o.y) - o.hh, 0);
  return dx * dx + dy * dy < r * r;
}
