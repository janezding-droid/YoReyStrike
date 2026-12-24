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
/** 兩座封印地之間的地面刻線 */
export interface SealLink { ax: number; ay: number; bx: number; by: number }
const landmarkRoll = (cx: number, cy: number, seed: number): number => (hash2(cx, cy, seed ^ 0x1a4d) >>> 0) / 4294967296;
/** 這個區塊是否為封印地：機率為符文石地標的 perRune 倍 */
function isSite(cx: number, cy: number, seed: number): boolean {
  if (Math.max(Math.abs(cx), Math.abs(cy)) < LEGEND.away) return false;
  const u = landmarkRoll(cx, cy, seed); return u >= LANDMARK.chance && u < LANDMARK.chance * (1 + LEGEND.perRune);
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
  /** 已得知的封印地：只增不減，索引固定（傳奇以索引記住自己的封印地） */
  sites: SealSite[] = [];
  links: SealLink[] = [];
  private scanned = '';
  constructor(readonly seed: number) { this.scan(0, 0); }
  private siteAt(cx: number, cy: number): SealSite | undefined {
    const s = this.sites.find((q) => q.cx === cx && q.cy === cy); if (s || !isSite(cx, cy, this.seed)) return s;
    const h = hash2(cx, cy, this.seed ^ 0x3c6ef372) >>> 0, n: SealSite = { i: h % LEGENDS.length, cx, cy, x: (cx + 0.5) * MAP.chunk, y: (cy + 0.5) * MAP.chunk, state: 0, mask: 0, t: 0, a0: ((h >>> 8) / 16777216) * Math.PI * 2 };
    this.sites.push(n); return n;
  }
  /** 玩家換區塊時更新附近的封印地與連線；只看種子與座標，與走法無關 */
  scan(x: number, y: number): void {
    const px = Math.floor(x / MAP.chunk), py = Math.floor(y / MAP.chunk), key = px + ',' + py; if (key === this.scanned) return; this.scanned = key;
    const R = LEGEND.reach, S = LEGEND.scan, all: [number, number][] = []; this.links = [];
    for (let cy = py - R; cy <= py + R; cy++) for (let cx = px - R; cx <= px + R; cx++) if (isSite(cx, cy, this.seed)) all.push([cx, cy]);
    const mid = (c: number): number => (c + 0.5) * MAP.chunk, d2 = (a: [number, number], b: [number, number]): number => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2, had = new Set<string>();
    for (const a of all) {
      if (Math.abs(a[0] - px) > S || Math.abs(a[1] - py) > S) continue;
      this.siteAt(a[0], a[1]);
      for (const b of all.filter((q) => q !== a).sort((p, q) => d2(a, p) - d2(a, q)).slice(0, LEGEND.links)) {
        const k = a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]) ? `${a}|${b}` : `${b}|${a}`; if (had.has(k)) continue; had.add(k);
        this.links.push({ ax: mid(a[0]), ay: mid(a[1]), bx: mid(b[0]), by: mid(b[1]) });
      }
    }
  }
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
    if (this.links) return;
    // 沒有封印地，或還是每局固定七座的舊存檔：原有的封印地保留（傳奇以索引對應），再照新規則補上其他的
    if (!this.sites) { this.sites = []; this.runeHist = []; this.runeTurn = 0; this.runeGone.clear(); this.epoch = -1; }
    this.links = []; this.scanned = ''; this.chunks.clear(); this.last = null;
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
    const site = this.siteAt(cx, cy);
    if (site) {
      if (site.state === 2) for (let i = 0; i < LEGEND.runeStones; i++) { const a = site.a0 + (i / LEGEND.runeStones) * Math.PI * 2; crates.push({ x: site.x + Math.cos(a) * LEGEND.runeR, y: site.y + Math.sin(a) * LEGEND.runeR, r: 20, hp: 1, broken: this.runeGone.has(key * 8 + i), kind: 'shrine', bit: i, flash: 0, v: this.runeFn(cx, cy, i) }); }
      return { cx, cy, key, biome, seed, obstacles, crates };
    }
    // 地標：一圈石柱圍著符文石，柱間留有足夠通道
    if ((cx !== 0 || cy !== 0) && landmarkRoll(cx, cy, this.seed) < LANDMARK.chance) {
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
  /** 射線被障礙擋下的距離；skip＝離起點多近的障礙不算（首領自己踩著的） */
  rayLen(x: number, y: number, ang: number, len: number, skip: number): number {
    const dx = Math.cos(ang), dy = Math.sin(ang), C = MAP.chunk, ex = x + dx * len, ey = y + dy * len; let best = len;
    for (let cy = Math.floor(Math.min(y, ey) / C); cy <= Math.floor(Math.max(y, ey) / C); cy++) for (let cx = Math.floor(Math.min(x, ex) / C); cx <= Math.floor(Math.max(x, ex) / C); cx++) for (const o of this.chunk(cx, cy).obstacles) {
      const d = rayBox(x, y, dx, dy, o); if (d < best && d > skip) best = d;
    }
    return best;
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
/** 由 (x,y) 沿 (dx,dy) 前進多遠會撞上方框；沒撞到回傳 Infinity，起點已在框內者忽略 */
export function rayBox(x: number, y: number, dx: number, dy: number, o: Box): number {
  let lo = 0, hi = Infinity;
  for (const [p, d, c, h] of [[x, dx, o.x, o.hw], [y, dy, o.y, o.hh]] as const) {
    if (Math.abs(d) < 1e-9) { if (Math.abs(p - c) > h) return Infinity; continue; }
    const a = (c - h - p) / d, b = (c + h - p) / d; lo = Math.max(lo, Math.min(a, b)); hi = Math.min(hi, Math.max(a, b));
  }
  return hi < lo || lo <= 0 ? Infinity : lo;
}
export interface Box { x: number; y: number; hw: number; hh: number }
export function circleHitsBox(x: number, y: number, r: number, o: Box): boolean {
  const dx = Math.max(Math.abs(x - o.x) - o.hw, 0), dy = Math.max(Math.abs(y - o.y) - o.hh, 0);
  return dx * dx + dy * dy < r * r;
}
