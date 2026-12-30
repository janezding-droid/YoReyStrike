/** 無限地圖：以 (seed, chunkX, chunkY) 確定性生成區塊；破壞狀態以位元遮罩獨立保存，區塊可安全淘汰。 */
import { MAP } from '../config/balance';
import { BIOME_SPAN, BIOMES, LANDMARK, RUNE_KINDS } from '../config/biomes';
import { LEGEND } from '../config/legends';
import type { Chunk, Crate, Obstacle } from './contracts';
import { hash2, SeededRng } from './rng';

const KEY_OFF = 1 << 20;
const keyOf = (cx: number, cy: number): number => (cx + KEY_OFF) * (KEY_OFF * 2) + (cy + KEY_OFF);

/** 地方傳奇的封印地。i：哪一位，-1＝玩家還沒靠近、尚未決定；state：0 封印、3 甦醒中、1 開戰、2 已擊敗（化為符文石陣；half 則只剩空地）；mask＝踩過的壓力板 */
export interface SealSite { i: number; cx: number; cy: number; x: number; y: number; state: 0 | 1 | 2 | 3; mask: number; t: number; a0: number; /** 只踩滿一種顏色而提前掙脫 */ half?: boolean; /** 合作：下次可以再通知帶隊者解封的時間 */ ask?: number }
/** 兩座封印地之間的地面刻線 */
export interface SealLink { ax: number; ay: number; bx: number; by: number }
interface Special { cx: number; cy: number; site: boolean }
const mod = (a: number, n: number): number => ((a % n) + n) % n;
/** 出生點旁的兩種排法：at＝其中一座封印地的區塊（另一座與它對稱）、cells＝兩座所在的地標格、rune＝符文石的區塊 */
const HOME: readonly { at: readonly (readonly [number, number])[]; cells: readonly (readonly [number, number])[]; rune: readonly (readonly [number, number])[] }[] = [
  { at: [[-2, 0], [-2, 1], [-1, 1]], cells: [[-1, 0], [0, -1]], rune: [[1, 0], [0, 1], [1, 1]] },
  { at: [[-2, -1], [-2, -2], [-1, -2]], cells: [[-1, -1], [0, 0]], rune: [[1, -1], [0, -2], [1, -2]] },
];
/**
 * 地標格 (gx, gy) 的內容：每格恰有一個地標，因此符文石與封印地彼此都保有間距。
 * 封印地落在斜格點上（每 perRune+1 格一座），再向右、向下各隨機偏移 0–1 格，密度固定又不會排成直線。
 */
function specialAt(gx: number, gy: number, seed: number): Special {
  const h = hash2(gx, gy, seed ^ 0x1a4d) >>> 0, C = LANDMARK.cell, J = LANDMARK.jitter, M = LEGEND.perRune + 1, k = seed & 1 ? 3 : M - 3, o = (hash2(7, 11, seed ^ 0x6b5f) >>> 0) % M;
  let cx = gx * C + (h % J), cy = gy * C + ((h >>> 8) % J), site = false;
  // 出生點旁：兩座封印地以出生點為中心互相對稱，連線必定穿過出生時的畫面；另有一顆符文石
  const q = hash2(3, 5, seed ^ 0x77a1) >>> 0, H = HOME[q % 2], [ax, ay] = H.at[(q >>> 4) % H.at.length], near = (x: number, y: number): boolean => (Math.abs(x - ax) < 2 && Math.abs(y - ay) < 2) || (Math.abs(x + ax + 1) < 2 && Math.abs(y + ay + 1) < 2), rune = H.rune.filter(([x, y]) => !near(x, y));
  for (const [x, y, is] of [[ax, ay, true], [-ax - 1, -ay - 1, true], [...rune[(q >>> 8) % rune.length], false]] as const) if (gx === Math.floor(x / C) && gy === Math.floor(y / C)) return { cx: x, cy: y, site: is };
  if (near(cx, cy)) { if (h % J === 0) cx++; if ((h >>> 8) % J === 0) cy++; } // 緊貼出生點封印地的讓開一格
  if (H.cells.some(([x, y]) => Math.max(Math.abs(gx - x), Math.abs(gy - y)) <= LEGEND.homeGap)) return { cx, cy, site };
  if (Math.max(Math.abs(cx), Math.abs(cy)) >= LEGEND.away) for (let j = 0; j < 4 && !site; j++) {
    const bx = gx - (j & 1), by = gy - (j >> 1);
    site = mod(bx + k * by + o, M) === 0 && (hash2(bx, by, seed ^ 0x3c6ef372) >>> 0) % 4 === j;
  }
  return { cx, cy, site };
}
type Cell = [number, number];
/** 地標的推算結果只看種子，重複使用；不放進地圖物件，存檔才不會變大 */
interface Memo { sp: Map<number, Special>; ln: Map<number, SealLink[]>; rune: Map<number, Special | null> }
const memos = new Map<number, Memo>();
function memoOf(seed: number): Memo { let m = memos.get(seed); if (!m) { if (memos.size > 3) memos.delete(memos.keys().next().value!); memos.set(seed, (m = { sp: new Map(), ln: new Map(), rune: new Map() })); } return m; }
function rawSpecial(gx: number, gy: number, seed: number): Special { const m = memoOf(seed).sp, k = keyOf(gx, gy); let q = m.get(k); if (!q) { if (m.size > 20000) m.clear(); m.set(k, (q = specialAt(gx, gy, seed))); } return q; }
/** (cx, cy) 周圍 R 個區塊內的封印地 */
function sitesNear(cx: number, cy: number, R: number, seed: number): Cell[] { const o: Cell[] = [], g = LANDMARK.cell; for (let gy = Math.floor((cy - R) / g); gy <= Math.floor((cy + R) / g); gy++) for (let gx = Math.floor((cx - R) / g); gx <= Math.floor((cx + R) / g); gx++) { const q = rawSpecial(gx, gy, seed); if (q.site) o.push([q.cx, q.cy]); } return o; }
const midOf = (c: number): number => (c + 0.5) * MAP.chunk;
/** 某座封印地連出去的線：連到最近的幾座 */
function linksOf(a: Cell, seed: number): SealLink[] {
  const m = memoOf(seed).ln, k = keyOf(a[0], a[1]); let l = m.get(k); if (l) return l; const d = (p: Cell): number => (a[0] - p[0]) ** 2 + (a[1] - p[1]) ** 2;
  l = sitesNear(a[0], a[1], LEGEND.reach - LEGEND.scan, seed).filter((q) => q[0] !== a[0] || q[1] !== a[1]).sort((p, q) => d(p) - d(q) || p[0] - q[0] || p[1] - q[1]).slice(0, LEGEND.links).map((b) => { const [p, q] = a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]) ? [a, b] : [b, a]; return { ax: midOf(p[0]), ay: midOf(p[1]), bx: midOf(q[0]), by: midOf(q[1]) }; });
  if (m.size > 4000) m.clear(); m.set(k, l); return l;
}
/** 每格的地標。符文石不得落在封印地的連線上：同一格內換個位置，都不行就不放 */
function landmark(gx: number, gy: number, seed: number): Special | null {
  const q = rawSpecial(gx, gy, seed); if (q.site) return q; const m = memoOf(seed).rune, k = keyOf(gx, gy), had = m.get(k); if (had !== undefined) return had;
  const lines = sitesNear(q.cx, q.cy, LEGEND.reach - LEGEND.scan, seed).flatMap((a) => linksOf(a, seed)), C = LANDMARK.cell, x0 = gx * C, y0 = gy * C, free = (cx: number, cy: number): boolean => !lines.some((l) => segHitsBox(l, { x: midOf(cx), y: midOf(cy), hw: LANDMARK.off, hh: LANDMARK.off }, 0));
  let r: Special | null = null; const i0 = q.cx - x0 + (q.cy - y0) * C;
  for (let i = 0; i < C * C && !r; i++) { const j = (i0 + i) % (C * C), cx = x0 + (j % C), cy = y0 + Math.floor(j / C); if (i && (cx - x0 > 1 || cy - y0 > 1)) continue; if (cx === 0 && cy === 0) continue; if (free(cx, cy)) r = { cx, cy, site: false }; }
  if (m.size > 8000) m.clear(); m.set(k, r); return r;
}
/** 這個區塊的地標；沒有則為 null */
function specialOf(cx: number, cy: number, seed: number): Special | null {
  if (cx === 0 && cy === 0) return null;
  const s = landmark(Math.floor(cx / LANDMARK.cell), Math.floor(cy / LANDMARK.cell), seed); return s && s.cx === cx && s.cy === cy ? s : null;
}
/** 地標生成規則的版本 */
const GEN = 6;
export class WorldMap {
  private chunks = new Map<number, Chunk>();
  private broken = new Map<number, number>();
  private last: Chunk | null = null;
  /** 符文石刷新輪次與本輪已打掉的區塊 */
  epoch = 0;
  private runeGone = new Set<number>();
  /** 各位置上一顆被用掉的符文石是哪一種（鍵＝區塊） */
  runeUsed = new Map<number, number>();
  /** 已得知的封印地：只增不減，索引固定（傳奇以索引記住自己的封印地） */
  sites: SealSite[] = [];
  links: SealLink[] = [];
  private scanned = '';
  /** 地標生成規則的版本：舊存檔沒有或不同時重算 */
  gen = GEN;
  /** 被空間行者清空的範圍：不再生成石頭、樹與符文石（傳奇倒下後形成的符文石陣除外） */
  voids: Box[] = [];
  /** 空間禁制（空間行者在場時才有） */
  seals: Obstacle[] = [];
  /** 範圍內的石頭與樹 */
  within(b: Box): Obstacle[] { const C = MAP.chunk, l: Obstacle[] = []; for (let cy = Math.floor((b.y - b.hh) / C); cy <= Math.floor((b.y + b.hh) / C); cy++) for (let cx = Math.floor((b.x - b.hw) / C); cx <= Math.floor((b.x + b.hw) / C); cx++) for (const o of this.chunk(cx, cy).obstacles) if (Math.abs(o.x - b.x) < b.hw + o.hw && Math.abs(o.y - b.y) < b.hh + o.hh) l.push(o); return l; }
  constructor(readonly seed: number) { this.scan(0, 0); }
  private siteAt(cx: number, cy: number): SealSite | undefined {
    const s = this.sites.find((q) => q.cx === cx && q.cy === cy); if (s || !specialOf(cx, cy, this.seed)?.site) return s;
    const n: SealSite = { i: -1, cx, cy, x: (cx + 0.5) * MAP.chunk, y: (cy + 0.5) * MAP.chunk, state: 0, mask: 0, t: 0, a0: 0 };
    this.sites.push(n); return n;
  }
  /** 玩家換區塊時更新附近的封印地與連線；只看種子與座標，與走法無關。more＝其他玩家的位置（合作） */
  scan(x: number, y: number, more: readonly { x: number; y: number }[] = []): void {
    const C = MAP.chunk, at = (q: { x: number; y: number }): string => Math.floor(q.x / C) + ',' + Math.floor(q.y / C), keys = [at({ x, y })]; for (const q of more) { const k = at(q); if (!keys.includes(k)) keys.push(k); }
    const key = keys.join('|'); if (key === this.scanned) return; this.scanned = key; this.links = []; const had = new Set<string>(); for (const k of keys) { const [px, py] = k.split(',').map(Number); this.scanAt(px, py, had); }
  }
  private scanAt(px: number, py: number, had: Set<string>): void {
    const S = LEGEND.scan;
    for (const a of sitesNear(px, py, S, this.seed)) {
      if (Math.abs(a[0] - px) > S || Math.abs(a[1] - py) > S) continue;
      this.siteAt(a[0], a[1]);
      for (const l of linksOf(a, this.seed)) { const k = `${l.ax},${l.ay}|${l.bx},${l.by}`; if (had.has(k)) continue; had.add(k); this.links.push(l); }
    }
  }
  /** 這個區塊原本就有地標（符文石或封印地）；只看種子 */
  marked(cx: number, cy: number): boolean { return specialOf(cx, cy, this.seed) !== null; }
  get size(): number { return this.chunks.size; }
  chunk(cx: number, cy: number): Chunk {
    if (this.last && this.last.cx === cx && this.last.cy === cy) return this.last;
    const key = keyOf(cx, cy);
    let c = this.chunks.get(key);
    if (!c) {
      c = this.empty(this.generate(cx, cy, key));
      if (this.chunks.size >= MAP.cacheChunks) this.evict(cx, cy);
      this.chunks.set(key, c);
    }
    this.last = c;
    return c;
  }
  /** 某顆符文石的功能：避開這個位置上一顆被用掉的那一種，其餘均等；與其他位置無關 */
  private runeFn(cx: number, cy: number, bit: number): number {
    const h = hash2(cx * 8 + bit, cy, this.seed ^ 0x7e31 ^ Math.imul(this.epoch + 1, 0x9e3779b1)) >>> 0, ban = this.runeUsed.get(keyOf(cx, cy)) ?? -1;
    let r = h % (RUNE_KINDS.length - (ban >= 0 ? 1 : 0));
    for (let i = 0; i < RUNE_KINDS.length; i++) if (i !== ban && r-- === 0) return i;
    return 0;
  }
  /** 新一輪：所有符文石恢復並重新決定功能 */
  refreshRunes(epoch: number): void {
    this.epoch = epoch; this.runeGone.clear();
    for (const c of this.chunks.values()) for (const k of c.crates) if (k.kind === 'shrine') { k.broken = false; k.v = this.runeFn(c.cx, c.cy, k.bit); }
  }
  /** 記下 (x, y) 這個位置被用掉的是哪一種 */
  useRune(x: number, y: number, fn: number): void { this.runeUsed.set(keyOf(Math.floor(x / MAP.chunk), Math.floor(y / MAP.chunk)), fn); }
  /** 合作：與帶隊者的紀錄對齊，全隊看到的符文石功能才會相同 */
  runeLog(): number[] { return [...this.runeUsed].slice(-150).flat(); }
  syncRunes(l: readonly number[]): void {
    let n = false; for (let i = 0; i + 1 < l.length; i += 2) if (this.runeUsed.get(l[i]) !== l[i + 1]) { this.runeUsed.set(l[i], l[i + 1]); n = true; }
    if (n) for (const c of this.chunks.values()) for (const k of c.crates) if (k.kind === 'shrine' && !k.broken) k.v = this.runeFn(c.cx, c.cy, k.bit);
  }
  /** 小地圖：範圍內還沒被用掉的符文石；不生成區塊 */
  runesIn(x0: number, y0: number, x1: number, y1: number): { x: number; y: number; v: number }[] {
    const o: { x: number; y: number; v: number }[] = [], C = MAP.chunk, g = LANDMARK.cell * C;
    const add = (cx: number, cy: number): void => { const x = midOf(cx), y = midOf(cy); if (x < x0 || x > x1 || y < y0 || y > y1 || this.runeGone.has(keyOf(cx, cy) * 8)) return; o.push({ x, y, v: this.runeFn(cx, cy, 0) }); };
    for (let gy = Math.floor(y0 / g); gy <= Math.floor(y1 / g); gy++) for (let gx = Math.floor(x0 / g); gx <= Math.floor(x1 / g); gx++) { const q = landmark(gx, gy, this.seed); if (q && !q.site && !(q.cx === 0 && q.cy === 0) && !this.voids.some((v) => Math.abs(midOf(q.cx) - v.x) < v.hw && Math.abs(midOf(q.cy) - v.y) < v.hh)) add(q.cx, q.cy); }
    for (const q of this.sites) if (q.state === 2 && !q.half) add(q.cx, q.cy); return o;
  }
  /** 五大法則壓力板：每 every 顆符文石挑一顆，在同一格的另一端找一塊沒有障礙物的地方；只看種子 */
  lawCells(x0: number, y0: number, x1: number, y1: number, every: number): { k: number; x: number; y: number }[] {
    const o: { k: number; x: number; y: number }[] = [], C = MAP.chunk, n = LANDMARK.cell, g = n * C;
    for (let gy = Math.floor(y0 / g); gy <= Math.floor(y1 / g); gy++) for (let gx = Math.floor(x0 / g); gx <= Math.floor(x1 / g); gx++) {
      if ((hash2(gx, gy, this.seed ^ 0x51a7) >>> 0) % every !== 0 || Math.max(Math.abs(gx), Math.abs(gy)) < 1) continue; const q = landmark(gx, gy, this.seed); if (!q || q.site) continue;
      const cx = gx * n + n - 1, cy = gy * n + n - 1; if (this.marked(cx, cy)) continue; let x = midOf(cx), y = midOf(cy); for (let i = 0; i < 25 && this.hitsObstacle(x, y, 90); i++) { x = midOf(cx) + ((i % 5) - 2) * 70; y = midOf(cy) + (Math.floor(i / 5) - 2) * 70; }
      if (x < x0 || x > x1 || y < y0 || y > y1) continue; o.push({ k: gx * 100003 + gy, x, y });
    }
    return o;
  }
  /**
   * 舊存檔：地標改用新規則重算，並讓下一個 tick 立即刷新符文石。
   * keep＝場上傳奇仍在使用的封印地索引；回傳舊索引 → 新索引，不需處理時為 null
   */
  migrate(keep: ReadonlySet<number>): Map<number, number> | null {
    if (this.gen === GEN) return null;
    const old = this.sites ?? [], to = new Map<number, number>(); this.sites = [];
    old.forEach((s, k) => { if (keep.has(k)) { to.set(k, this.sites.length); this.sites.push(s); } });
    this.gen = GEN; this.runeGone = new Set(); this.runeUsed = new Map(); this.epoch = -1; this.links = []; this.scanned = ''; this.chunks.clear(); this.last = null;
    return to;
  }
  /** 清空一塊範圍（含已生成的區塊） */
  clearBox(b: Box): void { this.voids.push(b); for (const c of this.chunks.values()) this.empty(c); }
  private empty(c: Chunk): Chunk {
    if (!this.voids.length || this.sites.some((s) => s.cx === c.cx && s.cy === c.cy && s.state === 2)) return c;
    const hit = (x: number, y: number, hw: number, hh: number, rock = false): boolean => this.voids.some((v) => !(rock && v.keep) && Math.abs(x - v.x) < v.hw + hw && Math.abs(y - v.y) < v.hh + hh);
    c.obstacles = c.obstacles.filter((o) => !hit(o.x, o.y, o.hw, o.hh, true)); c.crates = c.crates.filter((k) => (k.kind === 'shrine' ? !hit(k.x, k.y, k.r, k.r) : !this.voids.some((v) => v.keep && Math.abs(k.x - v.x) < v.hw && Math.abs(k.y - v.y) < v.hh))); return c;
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
    if (site && (site.state !== 2 || site.half)) return { cx, cy, key, biome, seed, obstacles, crates };
    // 地標：一圈石柱圍著符文石，柱間留有足夠通道。擊敗傳奇後，原封印處也變成同樣的符文石陣
    if (site || specialOf(cx, cy, this.seed)) {
      const mx = (cx + 0.5) * MAP.chunk, my = (cy + 0.5) * MAP.chunk, n = LANDMARK.ringN, a0 = rng.angle(), skip = rng.int(n);
      for (let i = 0; i < n; i++) { if (i === skip) continue; const a = a0 + (i / n) * Math.PI * 2; obstacles.push({ x: mx + Math.cos(a) * LANDMARK.ringR, y: my + Math.sin(a) * LANDMARK.ringR, hw: 17, hh: 17, kind: 'pillar', v: rng.int(1024) }); }
      crates.push({ x: mx, y: my, r: 20, hp: 1, broken: this.runeGone.has(key * 8), kind: 'shrine', bit: 0, flash: 0, v: this.runeFn(cx, cy, 0) });
      return { cx, cy, key, biome, seed, obstacles: this.clearLinks(cx, cy, obstacles), crates };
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
    return { cx, cy, key, biome, seed, obstacles: this.clearLinks(cx, cy, obstacles), crates };
  }
  /** 封印地連線經過的地方不留石頭與樹 */
  private clearLinks(cx: number, cy: number, list: Obstacle[]): Obstacle[] {
    const C = MAP.chunk, box = { x: (cx + 0.5) * C, y: (cy + 0.5) * C, hw: C / 2, hh: C / 2 }, near = this.links.filter((l) => segHitsBox(l, box, LEGEND.linkClear));
    return near.length ? list.filter((o) => !near.some((l) => segHitsBox(l, o, LEGEND.linkClear))) : list;
  }
  breakCrate(c: Chunk, crate: Crate): void {
    crate.broken = true;
    if (crate.kind === 'shrine') { this.runeGone.add(c.key * 8 + crate.bit); return; }
    this.broken.set(c.key, (this.broken.get(c.key) ?? 0) | (1 << crate.bit));
  }
  /** 走訪與圓相交之障礙；fn 回傳 true 則中止 */
  eachObstacle(x: number, y: number, r: number, fn: (o: Obstacle) => boolean | void): boolean {
    for (const o of this.seals) if (Math.abs(x - o.x) < o.hw + r && Math.abs(y - o.y) < o.hh + r && fn(o)) return true;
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
    const dx = Math.cos(ang), dy = Math.sin(ang), C = MAP.chunk, ex = x + dx * len, ey = y + dy * len; let best = len; for (const o of this.seals) { const d = rayBox(x, y, dx, dy, o); if (d < best && d > skip) best = d; }
    for (let cy = Math.floor(Math.min(y, ey) / C); cy <= Math.floor(Math.max(y, ey) / C); cy++) for (let cx = Math.floor(Math.min(x, ex) / C); cx <= Math.floor(Math.max(x, ex) / C); cx++) for (const o of this.chunk(cx, cy).obstacles) {
      const d = rayBox(x, y, dx, dy, o); if (d < best && d > skip) best = d;
    }
    return best;
  }
  hitsObstacle(x: number, y: number, r: number): Obstacle | null {
    for (const o of this.seals) if (circleHitsBox(x, y, r, o)) return o;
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
/** 線段是否穿過（外擴 pad 的）方框 */
export function segHitsBox(l: SealLink, o: Box, pad: number): boolean {
  let lo = 0, hi = 1;
  for (const [p, d, c, h] of [[l.ax, l.bx - l.ax, o.x, o.hw + pad], [l.ay, l.by - l.ay, o.y, o.hh + pad]] as const) {
    if (Math.abs(d) < 1e-9) { if (Math.abs(p - c) > h) return false; continue; }
    const a = (c - h - p) / d, b = (c + h - p) / d; lo = Math.max(lo, Math.min(a, b)); hi = Math.min(hi, Math.max(a, b));
  }
  return hi >= lo;
}
/** keep：只清掉可破壞物與符文石，保留石頭與樹（決鬥場用） */
export interface Box { x: number; y: number; hw: number; hh: number; keep?: boolean }
export function circleHitsBox(x: number, y: number, r: number, o: Box): boolean {
  const dx = Math.max(Math.abs(x - o.x) - o.hw, 0), dy = Math.max(Math.abs(y - o.y) - o.hh, 0);
  return dx * dx + dy * dy < r * r;
}
