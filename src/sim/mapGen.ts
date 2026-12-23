/** 無限地圖：以 (seed, chunkX, chunkY) 確定性生成區塊；破壞狀態以位元遮罩獨立保存，區塊可安全淘汰。 */
import { MAP } from '../config/balance';
import { BIOME_SPAN, BIOMES, LANDMARK, RUNE_KINDS } from '../config/biomes';
import type { Chunk, Crate, Obstacle } from './contracts';
import { hash2, SeededRng } from './rng';

const KEY_OFF = 1 << 20;
const keyOf = (cx: number, cy: number): number => (cx + KEY_OFF) * (KEY_OFF * 2) + (cy + KEY_OFF);

export class WorldMap {
  private chunks = new Map<number, Chunk>();
  private broken = new Map<number, number>();
  private last: Chunk | null = null;
  /** 符文石刷新輪次與本輪已打掉的區塊 */
  epoch = 0;
  private runeGone = new Set<number>();
  constructor(readonly seed: number) {}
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
  private runeKind(cx: number, cy: number): number { return (hash2(cx, cy, this.seed ^ 0x7e31 ^ Math.imul(this.epoch + 1, 0x9e3779b1)) >>> 0) % RUNE_KINDS.length; }
  /** 新一輪：所有符文石恢復並重新決定類型 */
  refreshRunes(epoch: number): void {
    this.epoch = epoch; this.runeGone.clear();
    for (const c of this.chunks.values()) for (const k of c.crates) if (k.kind === 'shrine') { k.broken = false; k.hp = LANDMARK.shrineHp; k.flash = 0; k.v = this.runeKind(c.cx, c.cy); }
  }
  /** 舊存檔沒有輪次資料：補上並讓下一個 tick 立即刷新 */
  migrate(): void { if (!this.runeGone) { this.runeGone = new Set(); this.epoch = -1; } }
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
    // 地標：一圈石柱圍著符文石，柱間留有足夠通道
    if ((cx !== 0 || cy !== 0) && (hash2(cx, cy, this.seed ^ 0x1a4d) >>> 0) / 4294967296 < LANDMARK.chance) {
      const mx = (cx + 0.5) * MAP.chunk, my = (cy + 0.5) * MAP.chunk, n = LANDMARK.ringN, a0 = rng.angle(), skip = rng.int(n);
      for (let i = 0; i < n; i++) { if (i === skip) continue; const a = a0 + (i / n) * Math.PI * 2; obstacles.push({ x: mx + Math.cos(a) * LANDMARK.ringR, y: my + Math.sin(a) * LANDMARK.ringR, hw: 17, hh: 17, kind: 'pillar', v: rng.int(1024) }); }
      crates.push({ x: mx, y: my, r: 20, hp: LANDMARK.shrineHp, broken: this.runeGone.has(key), kind: 'shrine', bit: 0, flash: 0, v: this.runeKind(cx, cy) });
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
    if (crate.kind === 'shrine') { this.runeGone.add(c.key); return; }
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
