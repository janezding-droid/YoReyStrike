/** 合作與 NvN 的地方傳奇壓力板：每台裝置自己判斷，任何一位認為踩滿了就直接替全隊解封。人機踩了沒有作用。 */
import { LEGEND, LEGENDS } from '../config/legends';
import { canAct, idle, say, type CoopEvent } from './coop';
import { announceLegend } from './coopHost';
import { chooseLegend, plate, platePos, platesDone } from './legends';
import type { SealSite } from './mapGen';
import { emit, type World } from './world';

const find = (w: World, cx: number, cy: number): SealSite | undefined => { w.map.chunk(cx, cy); return w.map.sites.find((s) => s.cx === cx && s.cy === cy); };
/** 踩滿六塊，或只踩滿其中一色；回傳 0 還沒、1 只有一色、2 全滿 */
const full = (s: SealSite): number => (platesDone(s) === LEGEND.plates ? 2 : LEGEND.half.sets.includes(s.mask) ? 1 : 0);
/** 真人（自己與看得到的隊友）踩板子 */
export function localPlates(w: World): void {
  const c = w.coop!, p = w.player, R = LEGEND.plateR + 60, feet: { x: number; y: number; s: number }[] = []; if (!idle(w)) feet.push({ x: p.x, y: p.y, s: c.side }); for (const m of w.mates) if (!m.bot && canAct(m)) feet.push({ x: m.x, y: m.y, s: m.side });
  for (const s of w.map.sites) {
    if (s.state !== 0) continue;
    for (const q of feet) {
      if (Math.abs(q.x - s.x) > R || Math.abs(q.y - s.y) > R) continue;
      for (let k = 0; k < LEGEND.plates; k++) {
        if (s.mask & (1 << k)) continue; platePos(s, k); if ((plate.x - q.x) ** 2 + (plate.y - q.y) ** 2 > LEGEND.plateHit ** 2) continue;
        s.mask |= 1 << k; emit(w, 'plate', plate.x, plate.y, platesDone(s), LEGEND.plates, 0, 0, s.i >= 0 ? LEGENDS[s.i].name : ''); if (q.s === c.side) say(w, { k: 'pl', x: s.cx, y: s.cy, b: k });
        const f = full(s); if (f) { ask(w, s, f, q.s); if (f === 2 || c.lead) break; }
      }
    }
    if (full(s) && w.time > (s.ask ?? 0)) ask(w, s, full(s), c.side); // 帶隊者沒收到就再說一次
  }
}
function ask(w: World, s: SealSite, f: number, by: number): void { const c = w.coop!; s.ask = w.time + 1; if (c.lead) openSite(w, s, f === 1, by); else say(w, { k: 'wake', x: s.cx, y: s.cy, h: f === 1 ? 1 : 0, b: by }, c.leadSide); }
/** 帶隊者：立刻替全隊解封 */
export function openSite(w: World, s: SealSite, half: boolean, by: number): void {
  if (s.state !== 0) return; if (s.i < 0) { s.i = chooseLegend(w, s); w.born[s.i]++; }
  s.half = half; s.state = 3; s.t = LEGEND.wake; if (!half) s.mask = (1 << LEGEND.plates) - 1; else if (!LEGEND.half.sets.includes(s.mask)) s.mask = LEGEND.half.sets[0];
  emit(w, 'legendWake', s.x, s.y, s.i, half ? 1 : 0, 0, 0, LEGENDS[s.i].name); announceLegend(w, s.i, by); say(w, { k: 'open', x: s.cx, y: s.cy, i: s.i, m: s.mask, h: half ? 1 : 0 });
}
/** 收到隊友的壓力板事件 */
export function onPlate(w: World, from: number, d: CoopEvent): void {
  const s = find(w, Number(d.x), Number(d.y)); if (!s || s.state !== 0) return;
  if (d.k === 'pl') { s.mask |= 1 << Number(d.b); if (w.coop!.lead && full(s)) openSite(w, s, full(s) === 1, from); }
  else if (d.k === 'wake') { if (w.coop!.lead) openSite(w, s, Number(d.h) > 0, Number(d.b ?? from)); }
  else if (d.k === 'open') { s.i = Number(d.i); s.mask = Number(d.m); s.half = Number(d.h) > 0; s.state = 3; s.t = LEGEND.wake; }
}
