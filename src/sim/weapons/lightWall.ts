/** 庇護石柱之間的光壁：擋下雜兵與敵彈、拖慢精英；進化後另外造成傷害。 */
import type { Enemy, WeaponInst, Zone } from '../contracts';
import { clearLine, F_NOFLASH, muted, slowTo, strikeLine } from '../combat';
import { isGuest } from '../coop';
import { emit, popBuf, pushBuf, type World } from '../world';

/** 兩柱相距超過 MAX 就不相連；HULL 根以上取外圈連成凸多邊形；HALF＝光壁半寬 */
const MAX = 700, HULL = 5, HALF = 8, EVERY = 0.35;
const pts: Zone[] = [], ring: Zone[] = [];
const cross = (o: Zone, a: Zone, b: Zone): number => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
/** 凸包（單調鏈）；結果寫入 ring */
function hull(): void {
  pts.sort((a, b) => a.x - b.x || a.y - b.y); ring.length = 0;
  for (const p of pts) { while (ring.length > 1 && cross(ring[ring.length - 2], ring[ring.length - 1], p) <= 0) ring.pop(); ring.push(p); }
  const low = ring.length + 1;
  for (let k = pts.length - 2; k >= 0; k--) { while (ring.length >= low && cross(ring[ring.length - 2], ring[ring.length - 1], pts[k]) <= 0) ring.pop(); ring.push(pts[k]); }
  ring.pop();
}
export function lightWalls(w: World, i: WeaponInst, dt: number): void {
  pts.length = 0; for (const z of w.zones.live) if (z.alive && z.kind === 'pillar' && z.src === i) pts.push(z);
  if (pts.length < 2) return;
  if (pts.length >= HULL) hull(); else { ring.length = 0; for (const z of pts) ring.push(z); }
  const n = ring.length, beat = (i.n -= dt) <= 0; if (beat) i.n = EVERY;
  for (let k = 0; k < (n > 2 ? n : 1); k++) wall(w, i, ring[k], ring[(k + 1) % n], beat);
}
function wall(w: World, i: WeaponInst, a: Zone, b: Zone, beat: boolean): void {
  const dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy); if (L > MAX || L < 1) return;
  const c = dx / L, s = dy / L;
  if (beat) {
    const g = Math.atan2(dy, dx); if (i.p.link) strikeLine(w, a.x, a.y, g, L, HALF + 2, i.s.dmg * i.p.link, i, 0, undefined, F_NOFLASH);
    emit(w, 'line', a.x, a.y, L, g, i.p.link ? 9 : 5, 0, 'banner');
  }
  clearLine(w, i, a.x, a.y, b.x, b.y, HALF);
  if (muted()) return; // 重現隊友的武器時只有畫面
  const buf = pushBuf(w), m = w.grid.query((a.x + b.x) / 2, (a.y + b.y) / 2, L / 2 + 24, buf);
  for (let k = 0; k < m; k++) {
    const e = w.enemies.items[buf[k]]; if (!e.alive || e.tide || e.role === 'boss') continue;
    const u = e.x - a.x, v = e.y - a.y, along = u * c + v * s, side = v * c - u * s, gap = e.r + HALF; if (along < -e.r * 0.5 || along > L + e.r * 0.5) continue;
    const was = (e.py - a.y) * c - (e.px - a.x) * s;
    if (Math.abs(side) >= gap && (side > 0) === (was > 0)) continue;
    if (e.role === 'elite' || e.role === 'exElite' || e.def.ai === 'heavy') { slowTo(e, i.p.wallSlow, 0.3); continue; }
    block(w, e, was >= 0 ? 1 : -1, gap - Math.abs(side) * ((side > 0) === (was >= 0) ? 1 : -1), c, s);
  }
  popBuf(w);
}
/** 把雜兵推回原本那一側；合作跟隨端另以擊退回報，帶隊端才會跟著推開 */
function block(w: World, e: Enemy, dir: number, push: number, c: number, s: number): void {
  const nx = -s * dir, ny = c * dir; e.x += nx * push; e.y += ny * push;
  const vn = e.vx * nx + e.vy * ny; if (vn < 0) { e.vx -= vn * nx; e.vy -= vn * ny; }
  if (isGuest(w)) { e.kbx += nx * 45; e.kby += ny * 45; }
  w.grid.update(e.idx, e.x, e.y, e.r);
}
