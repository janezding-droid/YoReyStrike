/** 地方傳奇的封印地：壓力板、解封、擊敗後的獎勵與符文石陣地。 */
import { announceLegend, coopReward } from './coopHost';
import { cancelTelegraphs } from './enemyAttacks';
import { HITSTOP, MAP } from '../config/balance';
import { LEGEND, LEGEND_BASE, LEGENDS } from '../config/legends';
import type { Enemy } from './contracts';
import { dropGem, dropPickup } from './loot';
import { TAU } from './math';
import type { SealSite } from './mapGen';
import { refreshStats } from './progression';
import { hash2 } from './rng';
import { spawnLegend } from './spawn';
import { emit, type World } from './world';

/** 第 k 塊壓力板的位置；結果寫入 plate */
export const plate = { x: 0, y: 0 };
export function platePos(s: SealSite, k: number): void { const a = (k / LEGEND.plates) * TAU; plate.x = s.x + Math.cos(a) * LEGEND.plateR; plate.y = s.y + Math.sin(a) * LEGEND.plateR; }
export const platesDone = (s: SealSite): number => { let n = 0; for (let k = 0; k < LEGEND.plates; k++) if (s.mask & (1 << k)) n++; return n; };

/** 決定封印的是哪一位：這份存檔內出現次數最少者優先，相同時隨機；正在場上的盡量不重複 */
export function chooseLegend(w: World, s: SealSite): number {
  const min = Math.min(...w.born), tie = w.born.flatMap((n, i) => (n === min ? [i] : [])), free = tie.filter((i) => !w.map.sites.some((q) => q.i === i && (q.state === 1 || q.state === 3))), l = free.length ? free : tie;
  return l[(hash2(s.cx, s.cy, w.map.seed ^ 0x2545) >>> 0) % l.length];
}
/** 目前玩家附近的封印地：決定身分、踩壓力板 */
export function revealSites(w: World): void {
  const p = w.player;
  for (let j = 0; j < w.map.sites.length; j++) {
    const s = w.map.sites[j]; if (s.state !== 0) continue;
    if (s.i < 0) { if (Math.abs(p.x - s.x) > w.view.hw + LEGEND.reveal || Math.abs(p.y - s.y) > w.view.hh + LEGEND.reveal) continue; s.i = chooseLegend(w, s); w.born[s.i]++; }
    if (Math.abs(p.x - s.x) > LEGEND.plateR + 60 || Math.abs(p.y - s.y) > LEGEND.plateR + 60) continue;
    for (let k = 0; k < LEGEND.plates; k++) {
      if (s.mask & (1 << k)) continue;
      platePos(s, k);
      if ((plate.x - p.x) ** 2 + (plate.y - p.y) ** 2 > LEGEND.plateHit ** 2) continue;
      s.mask |= 1 << k; emit(w, 'plate', plate.x, plate.y, platesDone(s), LEGEND.plates, 0, 0, LEGENDS[s.i].name);
    }
    if (platesDone(s) === LEGEND.plates) { s.state = 3; s.t = LEGEND.wake; emit(w, 'legendWake', s.x, s.y, s.i, 0, 0, 0, LEGENDS[s.i].name); if (w.coop) announceLegend(w, s.i); }
  }
}
/** 封印崩解倒數與登場 */
export function wakeSites(w: World, dt: number): void {
  for (let j = 0; j < w.map.sites.length; j++) {
    const s = w.map.sites[j]; if (s.state !== 3 || (s.t -= dt) > 0) continue;
    // 同一位傳奇仍在場時先等牠倒下，專屬機制才不會互相覆蓋
    if (w.map.sites.some((q) => q !== s && q.i === s.i && q.state === 1)) { s.t = 0.5; continue; }
    if (spawnLegend(w, s.i, j, s.x, s.y)) {
      s.state = 1;
      // 機制介紹每局每位只出現一次
      const first = w.field.met & (1 << s.i) ? 0 : 1; w.field.met |= 1 << s.i; emit(w, 'bossSpawn', s.x, s.y, LEGEND_BASE + s.i, 2, first, 0, LEGENDS[s.i].name);
    } else s.t = 0.5;
  }
}
export function updateLegends(w: World, dt: number): void { w.map.scan(w.player.x, w.player.y); revealSites(w); wakeSites(w, dt); coolPlague(w, dt); }
export function coolPlague(w: World, dt: number): void { const p = w.player; if (p.plagueT > 0) p.plagueT = Math.max(0, p.plagueT - dt); }
/** 除錯用：在玩家附近的空區塊直接解封一位；同一位已在場時不重複。倒下後該處一樣化為符文石陣 */
export function summonLegend(w: World, i: number): boolean {
  const p = w.player, C = MAP.chunk, m = w.map, px = Math.floor(p.x / C), py = Math.floor(p.y / C);
  if (m.sites.some((q) => q.i === i && q.state === 1)) return false;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1], [2, 0], [0, 2], [-2, 0], [0, -2]]) {
    const cx = px + dx, cy = py + dy; if (m.sites.some((q) => q.cx === cx && q.cy === cy) || m.chunk(cx, cy).crates.some((k) => k.kind === 'shrine')) continue;
    const s: SealSite = { i, cx, cy, x: (cx + 0.5) * C, y: (cy + 0.5) * C, state: 1, mask: (1 << LEGEND.plates) - 1, t: 0, a0: 0 };
    if (!spawnLegend(w, i, m.sites.length, s.x, s.y)) return false;
    w.born[i]++; m.sites.push(s); m.dropChunk(cx, cy); emit(w, 'bossSpawn', s.x, s.y, LEGEND_BASE + i, 2, 1, 0, LEGENDS[i].name); return true;
  }
  return false;
}
/** 被黑潮燈塔吞噬（直到燈塔倒下） */
export const EATEN = 1e9;
export const eaten = (i: { offUntil?: number }): boolean => (i.offUntil ?? 0) >= EATEN;
/** 清掉虛影 */
export function clearPhantoms(w: World, order: number): void { for (const q of w.enemies.live) if (q.phantom && q.alive && q.boss === order) q.alive = false; }
/** 解除一位傳奇對場地與裝備的影響；其他還在場的傳奇不受影響 */
export function legendClear(w: World, e: Enemy): void {
  const f = w.field, id = e.bossRt!.def.id; clearPhantoms(w, e.boss);
  if (id === 'archer') f.dark = null;
  else if (id === 'hourglass') f.speed = f.stop = 0;
  else if (id === 'editor') { for (const i of w.weapons) if (!eaten(i)) i.offUntil = 0; for (const q of w.passives) q.offUntil = 0; w.offT = 0; refreshStats(w); }
  else if (id === 'walker') { w.map.seals = []; f.lock = null; f.portals = []; f.spent = []; f.portT = 0; }
  else if (id === 'lighthouse') {
    f.tide = false; for (const i of w.weapons) if (eaten(i)) i.offUntil = 0;
    for (const q of w.enemies.live) if (q.tide && q.alive) { q.alive = false; cancelTelegraphs(w, q.uid); emit(w, 'tideEnd', q.x, q.y); }
  }
}
export function legendDown(w: World, e: Enemy, value: number): void {
  const rt = e.bossRt!, L = rt.lg!, s = w.map.sites[L.site], st = w.stats, name = rt.def.name;
  if (L.fight) w.wave.legendsAlive--;
  legendClear(w, e); st.bossKills++; st.bossLifeSum += w.time - L.born; st.defeated.push(name);
  // 原封印處化為符文石陣
  s.state = 2; w.map.dropChunk(s.cx, s.cy);
  if (w.coop) { coopReward(w, e, e.boss, L.i, value, LEGEND.chests, name); return; }
  for (let i = 0; i < 16; i++) { const a = (i / 16) * TAU; dropGem(w, e.x + Math.cos(a) * 60, e.y + Math.sin(a) * 60, value / 16); }
  for (let i = 0; i < LEGEND.chests; i++) { const a = -TAU / 4 + (i / LEGEND.chests) * TAU; dropPickup(w, 'chest', e.x + Math.cos(a) * 54, e.y + Math.sin(a) * 54); }
  w.hitStop = Math.max(w.hitStop, HITSTOP.bossKill);
  emit(w, 'bossKill', e.x, e.y, e.boss, 1, 0, 0, name);
}
