/** 空間行者的三座傳送門：踏進一座就隨機到另外兩座之一；用過的兩座消失並補上新的，原處在人離開後變成空間禁制。 */
import { PLAYER } from '../config/balance';
import { LEGEND_FX } from '../config/legends';
import { circleHitsBox } from './mapGen';
import { isGuest, packWalls, say } from './coop';
import { addSeal } from './voidWalls';
import { emit, type World } from './world';

interface Vec { x: number; y: number }
const same = (a: Vec, b: Vec): boolean => Math.abs(a.x - b.x) < 2 && Math.abs(a.y - b.y) < 2;
const near = (a: Vec, b: Vec, r: number): boolean => (a.x - b.x) ** 2 + (a.y - b.y) ** 2 < r * r;
/** 補到三座：離玩家、彼此與禁制都要有距離；場地太擠時逐步放寬 */
export function fillGates(w: World): void {
  const F = LEGEND_FX.walker, f = w.field, L = f.lock; if (!L || isGuest(w)) return;
  const R = F.portalR + 34, foot = [w.player, ...w.mates], mx = L.hw - R - 12, my = L.hh - R - 12;
  for (let k = 0; f.portals.length < F.gates && k < F.gateTries; k++) {
    const ease = 1 - 0.75 * (k / F.gateTries), q = { x: L.x + w.rng.range(-mx, mx), y: L.y + w.rng.range(-my, my) };
    if (foot.some((p) => near(p, q, F.gateAway * ease)) || f.portals.some((p) => near(p, q, F.gateGap * ease)) || f.spent.some((p) => near(p, q, R * 2 * ease)) || w.map.seals.some((o) => circleHitsBox(q.x, q.y, F.portalR + 34 * ease, o))) continue;
    f.portals.push(q);
  }
}
/** 這兩座用過了：帶隊端移除、排入「離開後變成禁制」並補兩座新的 */
export function spendGates(w: World, a: Vec, b: Vec): void {
  const f = w.field, was = f.portals.length; f.portals = f.portals.filter((q) => !same(q, a) && !same(q, b)); if (f.portals.length === was) return;
  f.spent.push({ x: a.x, y: a.y }, { x: b.x, y: b.y }); fillGates(w);
}
/** 每 tick：玩家踏上傳送門就換位置（合作時每個人各自判定） */
export function portals(w: World, dt: number): void {
  const F = LEGEND_FX.walker, f = w.field, p = w.player; if (f.portT > 0) { f.portT -= dt; return; } if (f.portals.length < 2) return;
  const k = f.portals.findIndex((q) => near(p, q, F.portalR)); if (k < 0) return;
  const from = f.portals[k], rest = f.portals.filter((_, i) => i !== k), to = rest[w.rng.int(rest.length)], x = p.x, y = p.y;
  p.x = p.px = to.x; p.y = p.py = to.y; p.pushX = p.pushY = 0; f.portT = F.portalCd; emit(w, 'warp', x, y, p.x, p.y);
  if (isGuest(w)) { f.portals = f.portals.filter((q) => q !== from && q !== to); say(w, { k: 'gate', l: [from.x, from.y, to.x, to.y] }, w.coop!.leadSide); } else spendGates(w, from, to);
}
/** 用過的傳送門：全員離開後變成禁制（帶隊端） */
export function settleGates(w: World): void {
  const F = LEGEND_FX.walker, f = w.field; if (!f.lock) return; fillGates(w); if (!f.spent.length) return;
  const r = F.portalR + PLAYER.radius + 14, foot = [w.player, ...w.mates]; let n = 0;
  f.spent = f.spent.filter((q) => { if (foot.some((p) => near(p, q, r))) return true; if (addSeal(w, q.x, q.y)) n++; return false; });
  if (n) tellSeals(w);
}
export const tellSeals = (w: World): void => { if (w.coop) say(w, { k: 'seal', l: packWalls(w) }); };
