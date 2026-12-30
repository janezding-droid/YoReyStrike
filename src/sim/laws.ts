/** 五大法則壓力板：位置只看種子；帶隊者決定觸發與產怪，影響本人的效果由各自的裝置處理。人機踩了沒有作用。 */
import { LEGEND_FX } from '../config/legends';
import { LAW } from '../config/laws';
import { botSides, botWorld } from './bots';
import { idle, isGuest, say } from './coop';
import { everyone, lawSeal } from './legendAI';
import { EATEN } from './legends';
import type { WorldMap } from './mapGen';
import { TAU } from './math';
import { openChest, rollChestTier } from './progression';
import { spawnEnemy } from './spawn';
import { rollKind } from './waveDirector';
import { emit, minutes, type World } from './world';

export interface LawPlate { k: number; x: number; y: number }
const memo = new WeakMap<WorldMap, Map<number, LawPlate>>();
/** 範圍內的五大法則壓力板（含用過的）；位置第一次算好就固定，場地之後被清空也不會變 */
export function lawsIn(m: WorldMap, x0: number, y0: number, x1: number, y1: number): LawPlate[] {
  let M = memo.get(m); if (!M) memo.set(m, (M = new Map())); const o: LawPlate[] = [];
  for (const c of m.lawCells(x0, y0, x1, y1, LAW.every)) { let q = M.get(c.k); if (!q) M.set(c.k, (q = c)); o.push(q); }
  return o;
}
/** 目前有法則異常（倍速、封印、小地圖與傳送受影響） */
export const lawOn = (w: World): boolean => w.field.lawEnd.length > 0;
const active = (w: World): boolean => w.coop !== null && !w.pvp;
/** 生效：每一台裝置都會執行；side＝踩板子的人 */
export function lawBegin(w: World, k: number, side: number): void {
  const f = w.field, c = w.coop!; if (f.laws.includes(k)) return; f.laws.push(k); f.lawEnd.push(w.time + LAW.dur); f.lawP = 0;
  if (side === c.side) w.log.seals++; // 計入「解封最多地方傳奇」
  afflict(w); emit(w, 'law', w.player.x, w.player.y, LAW.dur, 0, 0, 0, LAW.name); if (isGuest(w)) return;
  for (const s of botSides(w)) afflict(botWorld(w, s)!); swarm(w);
}
function afflict(w: World): void { const p = w.player; p.plagueT = Math.max(p.plagueT, LAW.dur); p.blinkN = 0; lawSeal(w, LAW.per, LAW.dur); }
/** 帶隊者：確認這塊還沒用過就通知全隊 */
export function lawStep(w: World, k: number, side: number): void { if (w.field.laws.includes(k)) return; say(w, { k: 'law', c: k, s: side }); lawBegin(w, k, side); }
/** 每位玩家身邊補滿敵人；同場上限不夠時平均分配 */
function swarm(w: World): void {
  const l = everyone(w), n = Math.max(1, l.length), free = w.enemies.items.length - w.enemies.live.length - LAW.spare, tide = Math.min(LAW.tide, Math.floor(free / n)), mobs = Math.max(0, Math.min(LAW.mobs, Math.floor(free / n) - tide)), m = minutes(w), end = w.time + LAW.dur;
  for (const q of l) for (let i = 0; i < mobs + tide; i++) {
    let x = 0, y = 0; for (let t = 0; t < 5; t++) { const a = w.rng.angle(), r = LAW.near + (LAW.far - LAW.near) * Math.sqrt(w.rng.next()); x = q.x + Math.cos(a) * r; y = q.y + Math.sin(a) * r; if (!w.map.hitsObstacle(x, y, 14)) break; }
    const dark = i < tide, e = spawnEnemy(w, dark ? 'serf' : rollKind(w, m), x, y, 'normal'); if (!e) return; e.dieAt = end; if (dark) { e.tide = true; e.dmg *= LEGEND_FX.tide.dmg; e.xp = 0; }
  }
}
export function updateLaws(w: World, dt: number): void {
  if (!active(w)) return; const f = w.field, c = w.coop!, p = w.player, lead = !isGuest(w);
  // 踩住
  const near = idle(w) ? [] : lawsIn(w.map, p.x - LAW.r, p.y - LAW.r, p.x + LAW.r, p.y + LAW.r).filter((q) => !f.laws.includes(q.k) && (q.x - p.x) ** 2 + (q.y - p.y) ** 2 < LAW.r ** 2), q = near[0];
  if (q) { if (f.lawK !== q.k) { f.lawK = q.k; f.lawP = 0; } f.lawP += dt; if (f.lawP >= LAW.hold) { f.lawP = 0; if (lead) lawStep(w, q.k, c.side); else say(w, { k: 'lawq', c: q.k }, c.leadSide); } } else f.lawP = Math.max(0, f.lawP - dt * LAW.back);
  if (!f.lawEnd.length) return; p.blinkN = 0; for (const s of botSides(w)) botWorld(w, s)!.player.blinkN = 0;
  const sand = f.stop >= EATEN; // 枯竭沙漏在場時倍速由牠決定
  if (lead && !sand) { const F = LEGEND_FX.sand; f.lawPh = (f.lawPh + dt / (f.speed || 1)) % F.period; f.speed = (F.min + F.max) / 2 + ((F.max - F.min) / 2) * Math.sin((f.lawPh / F.period) * TAU); }
  let n = 0; while (f.lawEnd.length && f.lawEnd[0] <= w.time) { f.lawEnd.shift(); n++; } if (!n) return;
  if (lead && !sand && !f.lawEnd.length) f.speed = 0;
  for (let i = 0; i < n * LAW.chests; i++) { c.tiers.push(rollChestTier(w)); w.chestQueue++; for (const s of botSides(w)) { const g = botWorld(w, s)!; openChest(g, rollChestTier(g)); g.chest = null; g.phase = 'playing'; } }
  emit(w, 'toast', p.x, p.y, 0, 0, 0, 0, `法則恢復正常，獲得 ${n * LAW.chests} 個寶箱`);
}
