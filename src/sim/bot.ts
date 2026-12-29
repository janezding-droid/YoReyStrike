/** 自動試玩 bot：方向取樣走位 + 簡易選牌。供 CLI 模擬與除錯「自動遊玩」使用。 */
import { PLAYER } from '../config/balance';
import type { Choice, SimInput } from './contracts';
import { inTelegraph } from './enemyAttacks';
import { TAU } from './math';
import { popBuf, pushBuf, type World } from './world';
import { closeChest, chooseLevelUp } from './progression';

const DIRS = 16;
export class Bot {
  input: SimInput = { mx: 0, my: 0, aim: false, ax: 1, ay: 0 };
  private cool = 0;
  /** 合作人機：想靠近的位置、多近就算到、吸引力 */ goal: { x: number; y: number; r: number; k: number } | null = null;
  /** skill 0..1：反應間隔（越低越笨） */
  constructor(private every = 6) {}
  think(w: World): SimInput {
    if (this.cool-- > 0) return this.input;
    this.cool = this.every;
    const p = w.player, sp = p.stats.moveSpeed;
    let best = -Infinity, bx = 0, by = 0;
    const buf = pushBuf(w), sb = pushBuf(w);
    const n = w.grid.query(p.x, p.y, 230, buf), ns = w.shotGrid.query(p.x, p.y, 170, sb);
    let gx = 0, gy = 0, gw = 0;
    for (const g of w.gems.live) { const d = Math.hypot(g.x - p.x, g.y - p.y); if (d < 500) { const k = (1 + g.tier) / (60 + d); gx += ((g.x - p.x) / (d + 1)) * k; gy += ((g.y - p.y) / (d + 1)) * k; gw += k; } }
    for (const g of w.pickups.live) { const d = Math.hypot(g.x - p.x, g.y - p.y); if (d < 700) { const k = (g.kind === 'chest' ? 12 : g.kind === 'meat' && p.hp < p.stats.maxHp * 0.6 ? 14 : 4) / (60 + d); gx += ((g.x - p.x) / (d + 1)) * k; gy += ((g.y - p.y) / (d + 1)) * k; gw += k; } }
    { const ch = w.map.chunk(Math.floor(p.x / 512), Math.floor(p.y / 512)); for (const c of ch.crates) if (c.kind === 'shrine' && !c.broken) { const d = Math.hypot(c.x - p.x, c.y - p.y), k = 10 / (60 + d); { gx += ((c.x - p.x) / (d + 1)) * k; gy += ((c.y - p.y) / (d + 1)) * k; gw += k; } } }
    if (gw > 0) { gx /= gw; gy /= gw; }
    if (this.goal) { const q = this.goal, dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy) || 1, k = q.k * Math.max(0, Math.min(1, (d - q.r) / 160)); gx += (dx / d) * k; gy += (dy / d) * k; }
    for (let i = 0; i <= DIRS; i++) {
      const mx = i === DIRS ? 0 : Math.cos((i / DIRS) * TAU), my = i === DIRS ? 0 : Math.sin((i / DIRS) * TAU);
      let s = (mx * gx + my * gy) * 1.2 + (mx * this.input.mx + my * this.input.my) * 0.25;
      for (const T of [0.15, 0.4, 0.8]) {
        const x = p.x + mx * sp * T, y = p.y + my * sp * T;
        if (w.map.hitsObstacle(x, y, PLAYER.radius)) s -= 2.5;
        for (let k = 0; k < n; k++) {
          const e = w.enemies.items[buf[k]], d = Math.hypot(e.x + e.vx * T - x, e.y + e.vy * T - y) - e.r - PLAYER.radius;
          if (d < 4) s -= 5 / (0.4 + T); else if (d < 70) s -= (0.5 * (70 - d)) / 70;
        }
        for (let k = 0; k < ns; k++) { const b = w.shots.items[sb[k]], d = Math.hypot(b.x + b.vx * T - x, b.y + b.vy * T - y) - b.r - PLAYER.radius; if (d < 8) s -= 6; }
        for (const t of w.telegraphs.live) { const left = t.dur - t.t; if ((t.dmg > 0 || t.arrow) && !(t.blue && i === DIRS) && left < 1 && inTelegraph(t, x, y, PLAYER.radius + 4)) s -= T >= left * 0.7 ? 9 : 2; }
        // 藍技能：站定最安全
        for (const h of w.hazards.live) if (h.blue && i < DIRS) s -= 3; else if (h.kind === 'pool' && Math.hypot(h.x - x, h.y - y) < h.r + PLAYER.radius) s -= 8;
      }
      if (s > best) { best = s; bx = mx; by = my; }
    }
    popBuf(w); popBuf(w);
    this.input.mx = bx; this.input.my = by;
    return this.input;
  }
  /** 處理升級／寶箱畫面 */
  resolve(w: World): void {
    if (w.phase === 'chest') closeChest(w);
    else if (w.phase === 'levelup') {
      let bi = 0, bs = -1;
      w.choices.forEach((c, i) => { const s = this.score(w, c); if (s > bs) { bs = s; bi = i; } });
      chooseLevelUp(w, bi);
    }
  }
  score(w: World, c: Choice): number {
    if (c.enablesEvo) return 100;
    if (c.kind === 'weapon') {
      if (c.isNew) return w.weapons.length < 3 ? 80 : w.weapons.length < 8 ? 58 : 39;
      return c.toLevel <= 5 ? 70 + c.toLevel : 40;
    }
    if (c.kind === 'passive') {
      const pair = w.weapons.some((i) => !i.evolved && i.def.evo.passive === c.id);
      return c.isNew ? (pair ? 72 : 44) : c.toLevel <= 5 ? 45 : 32;
    }
    return 35;
  }
}
