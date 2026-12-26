/** 鎖敵工具：一律走空間網格。 */
import { dying } from './legendAI2';
import type { Enemy } from './contracts';
import { popBuf, pushBuf, type World } from './world';

/** 黑夜射手的黑暗：範圍內的敵人無法被索敵，已經鎖定的也會跟丟；打不死的黑潮型態也不浪費火力去鎖定。對戰的對手要在出手者的螢幕範圍內才會被鎖定 */
export const hidden = (w: World, e: Enemy): boolean => { if (e.tide || dying(e)) return true; if (e.rival >= 0 && (Math.abs(e.x - w.player.x) > w.view.hw || Math.abs(e.y - w.player.y) > w.view.hh)) return true; const k = w.field.dark; return k !== null && (e.x - k.x) ** 2 + (e.y - k.y) ** 2 < k.r * k.r; };
const RINGS = [140, 280, 460, 720];
export function nearestEnemy(w: World, x: number, y: number, range: number, skipUid = 0): Enemy | null {
  const buf = pushBuf(w);
  let best: Enemy | null = null, bd = Infinity;
  for (let k = 0; k < RINGS.length && !best; k++) {
    const R = Math.min(RINGS[k], range);
    const n = w.grid.query(x, y, R, buf);
    for (let i = 0; i < n; i++) {
      const e = w.enemies.items[buf[i]];
      if (!e.alive || e.uid === skipUid || hidden(w, e)) continue;
      const d = (e.x - x) ** 2 + (e.y - y) ** 2;
      if (d < bd) { bd = d; best = e; }
    }
    if (R >= range) break;
  }
  popBuf(w);
  return best;
}
export function randomEnemy(w: World, x: number, y: number, range: number): Enemy | null {
  const buf = pushBuf(w);
  const n = w.grid.query(x, y, range, buf);
  let r: Enemy | null = null;
  for (let k = 0; k < 4 && n > 0 && !r; k++) { const e = w.enemies.items[buf[w.rng.int(n)]]; if (e.alive && !hidden(w, e)) r = e; }
  popBuf(w);
  return r;
}
/** 價值評分：首領 > 菁英 > 高血量；加入隨機抖動讓多發攻擊分散 */
export function valuableEnemy(w: World, x: number, y: number, range: number, jitter = 0.6): Enemy | null {
  const buf = pushBuf(w);
  const n = w.grid.query(x, y, range, buf);
  let best: Enemy | null = null, bs = -1;
  const step = n > 80 ? Math.floor(n / 60) : 1;
  for (let i = 0; i < n; i += 1) {
    const e = w.enemies.items[buf[i]];
    if (!e.alive || hidden(w, e)) continue;
    const special = e.role === 'boss' ? 6 : e.role === 'elite' || e.role === 'exElite' ? 3 : 0;
    if (!special && i % step !== 0) continue;
    const s = (1 + special + e.hp / (e.maxHp + 1) + Math.min(2, e.density * 0.3)) * (1 - jitter * w.rng.next());
    if (s > bs) { bs = s; best = e; }
  }
  popBuf(w);
  return best;
}
/** 取樣數個候選點，挑周圍最擁擠者；結果寫入 out */
export const spot = { x: 0, y: 0, found: false };
export function densestSpot(w: World, x: number, y: number, range: number, r: number, samples = 5): boolean {
  const buf = pushBuf(w), cnt = pushBuf(w);
  const n = w.grid.query(x, y, range, buf);
  let best = -1;
  spot.found = false;
  for (let k = 0; k < samples && n > 0; k++) {
    const e = w.enemies.items[buf[w.rng.int(n)]];
    if (!e.alive || hidden(w, e)) continue;
    const c = w.grid.query(e.x, e.y, r, cnt);
    if (c > best) { best = c; spot.x = e.x; spot.y = e.y; spot.found = true; }
  }
  popBuf(w); popBuf(w);
  return spot.found;
}
