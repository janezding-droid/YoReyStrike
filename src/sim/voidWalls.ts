/** 空間禁制：空間行者的結界把場內石頭與樹變成的紅色方塊。擋人也擋我方飛行物，首領的飛彈撞上會朝玩家彈射。 */
import { PLAYER } from '../config/balance';
import { LEGEND_FX } from '../config/legends';
import type { EnemyShot, Obstacle } from './contracts';
import { seatPos } from './coop';
import { circleHitsBox, type Box } from './mapGen';
import { emit, type World } from './world';

/** 相貼（視為同一塊）的容許間隙 */
export const JOIN = 3;
export const joined = (a: Box, b: Box): boolean => Math.abs(a.x - b.x) < a.hw + b.hw + JOIN && Math.abs(a.y - b.y) < a.hh + b.hh + JOIN;
/** 結界內玩家走得到的格子數；同時檢查各傳送門是否可達。用來避免禁制把場地隔斷 */
function reach(L: Box, walls: readonly Box[], from: { x: number; y: number }, gates: readonly { x: number; y: number }[]): { shut: number; gates: boolean } {
  const G = 16, m = LEGEND_FX.walker.pad, W = Math.max(1, Math.floor((L.hw * 2 - m * 2) / G) + 1), H = Math.max(1, Math.floor((L.hh * 2 - m * 2) / G) + 1), x0 = L.x - L.hw + m, y0 = L.y - L.hh + m, r = PLAYER.radius + 1, st = new Uint8Array(W * H), clampI = (v: number, n: number): number => Math.max(0, Math.min(n - 1, v));
  for (const o of walls) for (let j = clampI(Math.floor((o.y - o.hh - r - y0) / G), H); j <= clampI(Math.ceil((o.y + o.hh + r - y0) / G), H); j++) for (let i = clampI(Math.floor((o.x - o.hw - r - x0) / G), W); i <= clampI(Math.ceil((o.x + o.hw + r - x0) / G), W); i++) if (circleHitsBox(x0 + i * G, y0 + j * G, r, o)) st[j * W + i] = 1;
  const at = (q: { x: number; y: number }): number => clampI(Math.round((q.y - y0) / G), H) * W + clampI(Math.round((q.x - x0) / G), W), stack = [at(from)]; st[stack[0]] = 2;
  while (stack.length) { const k = stack.pop()!, i = k % W, j = (k - i) / W; for (const [u, v] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) if (u >= 0 && v >= 0 && u < W && v < H && st[v * W + u] === 0) { st[v * W + u] = 2; stack.push(v * W + u); } }
  let shut = 0; for (const v of st) if (v === 0) shut++; return { shut, gates: gates.every((g) => st[at(g)] === 2) };
}
/** 把結界內的障礙物化為禁制，不足時在它們的上下左右長到規定的最少數量。list＝結界內原有的障礙物 */
export function raiseWalls(w: World, list: readonly Obstacle[]): void {
  const F = LEGEND_FX.walker.wall, L = w.field.lock!, p = w.player, gates = w.field.portals, R = LEGEND_FX.walker.portalR + 34;
  // 壓到傳送門或玩家腳下的不轉化，直接消失
  const base = list.filter((o) => !gates.some((g) => circleHitsBox(g.x, g.y, R, o)) && !circleHitsBox(p.x, p.y, PLAYER.radius + 6, o)).map((o): Obstacle => ({ x: o.x, y: o.y, hw: o.hw, hh: o.hh, kind: 'seal', v: o.v })); while (base.length > F.most) base.splice(w.rng.int(base.length), 1); const out = base.slice(); let left = Math.max(0, F.least - base.length); const limit = reach(L, out, p, gates).shut;
  const tryAdd = (x: number, y: number, s: number): boolean => {
    const o: Obstacle = { x, y, hw: s, hh: s, kind: 'seal', v: w.rng.int(1024) }; if (Math.abs(x - L.x) > L.hw - s - 30 || Math.abs(y - L.y) > L.hh - s - 30 || circleHitsBox(p.x, p.y, F.clear, o) || gates.some((g) => circleHitsBox(g.x, g.y, R, o))) return false;
    // 不重疊；與其他禁制要嘛相貼，要嘛留得出走道
    for (const q of out) { const gx = Math.abs(x - q.x) - s - q.hw, gy = Math.abs(y - q.y) - s - q.hh, g = Math.max(gx, gy); if (g < -0.5 || (g > JOIN - 1 && g < F.gap)) return false; }
    out.push(o); const r = reach(L, out, p, gates); if (!r.gates || r.shut > limit + 2) { out.pop(); return false; } left--; return true;
  };
  for (let k = 0; k < F.tries && left > 0; k++) {
    // 前段只貼著原有的；貼不下才接在新長出來的旁邊，最後才另找空地
    const src = k < F.tries * 0.6 ? base : out;
    if (src.length && k < F.tries * 0.85) { const o = src[w.rng.int(src.length)], s = Math.max(F.min, Math.min(F.max, Math.min(o.hw, o.hh))), d = w.rng.int(4), u = d & 1 ? 1 : -1; if (d < 2) tryAdd(o.x + u * (o.hw + s), o.y + w.rng.range(-1, 1) * Math.max(0, o.hh - s), s); else tryAdd(o.x + w.rng.range(-1, 1) * Math.max(0, o.hw - s), o.y + u * (o.hh + s), s); }
    else tryAdd(L.x + w.rng.range(-0.85, 0.85) * L.hw, L.y + w.rng.range(-0.8, 0.8) * L.hh, F.max);
  }
  w.map.seals = out;
}
/** 在某處生成一塊（傳送的原處、用過的傳送門）。被佔住就往外找最近的空位；不能壓到人、傳送門，也不能把路封死。滿了先移除最舊的 */
export function addSeal(w: World, x: number, y: number): boolean {
  const F = LEGEND_FX.walker.wall, L = w.field.lock, m = w.map, p = w.player, gates = w.field.portals, R = LEGEND_FX.walker.portalR + PLAYER.radius + 6, s = F.max, foot = [p, ...w.mates]; if (!L) return false;
  const keep = m.seals.length >= F.most ? m.seals.slice(m.seals.length - F.most + 1) : m.seals, limit = reach(L, keep, p, gates);
  for (let ring = 0; ring < 5; ring++) for (let k = 0; k < (ring ? 8 : 1); k++) {
    const a = (k / 8) * Math.PI * 2 + ring * 0.4, o: Obstacle = { x: x + Math.cos(a) * ring * 16, y: y + Math.sin(a) * ring * 16, hw: s, hh: s, kind: 'seal', v: w.rng.int(1024) };
    if (Math.abs(o.x - L.x) > L.hw - s - 4 || Math.abs(o.y - L.y) > L.hh - s - 4 || foot.some((q) => circleHitsBox(q.x, q.y, PLAYER.radius + 8, o)) || gates.some((g) => circleHitsBox(g.x, g.y, R, o)) || keep.some((q) => Math.abs(o.x - q.x) < s + q.hw - 0.5 && Math.abs(o.y - q.y) < s + q.hh - 0.5)) continue;
    const l = [...keep, o], r = reach(L, l, p, gates); if ((limit.gates && !r.gates) || r.shut > limit.shut + 2) continue;
    m.seals = l; return true;
  }
  return false;
}
/** 首領的飛彈撞上禁制：玩家在撞擊面朝外的一側就朝他彈過去。回傳是否彈開 */
export function ricochet(w: World, s: EnemyShot, o: Obstacle): boolean {
  const F = LEGEND_FX.walker.wall; if (o.kind !== 'seal' || !s.heavy || s.fuse || s.hop >= F.hops) return false;
  // 撞擊面：以撞上前的位置判斷
  const ex = Math.max(Math.abs(s.px - o.x) - o.hw, 0), ey = Math.max(Math.abs(s.py - o.y) - o.hh, 0); let nx = 0, ny = 0; if (ex === 0 && ey === 0) return false; if (ex >= ey) nx = s.px >= o.x ? 1 : -1; else ny = s.py >= o.y ? 1 : -1;
  const t = seatPos(w, w.coop ? s.tgt : -1), dx = t.x - s.px, dy = t.y - s.py, d = Math.hypot(dx, dy) || 1; if ((dx * nx + dy * ny) / d < F.angle) return false;
  const v = Math.hypot(s.vx, s.vy); s.vx = (dx / d) * v; s.vy = (dy / d) * v; s.x = s.px; s.y = s.py; s.homing = s.turn = 0; s.hop++; s.life = Math.max(s.life, s.age + F.life); s.inWall = false; emit(w, 'sealHit', s.x, s.y, Math.atan2(dy, dx)); return true;
}
