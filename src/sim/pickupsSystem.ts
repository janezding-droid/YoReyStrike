/** 寶石聚堆合併、磁吸加速弧線、道具效果。 */
import { BLINK, CAPS, HITSTOP, PLAYER } from '../config/balance';
import { LEGEND_FX } from '../config/legends';
import { PICKUPS } from '../config/pickups';
import { PVP } from '../config/pvp';
import type { Gem } from './contracts';
import { F_NOCRIT, heal, hurtEnemy } from './combat';
import { gemTier } from './loot';
import { say } from './coop';
import { addXp, rollChestTier } from './progression';
import { emit, minutes, popBuf, pushBuf, type World } from './world';

const cellBuf = new Int32Array(64);

function absorb(w: World, into: Gem, g: Gem): void {
  into.value += g.value; into.tier = gemTier(into.value);
  g.value = 0; g.alive = false;
  w.gemGrid.remove(g.idx);
  w.stats.gemMerges++;
}
/** 單一 48px 格內靜置寶石 >= N 顆 → 原地合併進 g（總值不變） */
export function mergeCell(w: World, g: Gem): void {
  const n = w.gemGrid.cellOf(g.x, g.y, cellBuf);
  if (n < CAPS.gemCellMerge) return;
  for (let i = 0; i < n; i++) {
    const o = w.gems.items[cellBuf[i]];
    if (o !== g && o.alive && o.state === 0) absorb(w, g, o);
  }
}
/** 池滿時的保底：直接把經驗值加到現存寶石，確保 100% 不遺失 */
export function dropIntoExisting(w: World, x: number, y: number, value: number): void {
  const buf = pushBuf(w);
  const n = w.gemGrid.query(x, y, 200, buf);
  let g: Gem | null = null;
  for (let i = 0; i < n && !g; i++) if (w.gems.items[buf[i]].alive) g = w.gems.items[buf[i]];
  popBuf(w);
  for (let i = 0; i < w.gems.live.length && !g; i++) if (w.gems.live[i].alive) g = w.gems.live[i];
  if (g) { g.value += value; g.tier = gemTier(g.value); } else addXp(w, value);
}
function aliveGems(w: World): number { let n = 0; for (const g of w.gems.live) if (g.alive) n++; return n; }
/** 全場超過軟上限：以逐漸擴大的半徑聚合，直到回到上限內 */
export function mergeOverflow(w: World): void {
  let count = aliveGems(w);
  for (let r = 90; count > CAPS.gemsSoft && r < 6000; r *= 2) {
    const live = w.gems.live;
    for (let i = 0; i < live.length && count > CAPS.gemsSoft; i++) {
      const g = live[i];
      if (!g.alive || g.state !== 0) continue;
      const buf = pushBuf(w);
      const n = w.gemGrid.query(g.x, g.y, r, buf);
      for (let k = 0; k < n && count > CAPS.gemsSoft; k++) {
        const o = w.gems.items[buf[k]];
        if (o !== g && o.alive && o.state === 0) { absorb(w, g, o); count--; }
      }
      popBuf(w);
    }
  }
}

export function updatePickups(w: World, dt: number): void {
  const p = w.player, G = PICKUPS.gem, R = p.stats.pickupRadius;
  if (w.gems.count > CAPS.gemsSoft) mergeOverflow(w);
  if (w.field.lock) repel(w, dt);
  else {
    const buf = pushBuf(w), n = w.gemGrid.query(p.x, p.y, R, buf);
    for (let i = 0; i < n; i++) { const g = w.gems.items[buf[i]]; if (g.alive && g.state === 0) attract(w, g); }
    popBuf(w);
  }
  for (const g of w.gems.live) {
    if (!g.alive) continue;
    g.px = g.x; g.py = g.y;
    if (g.state === 0) { g.t += dt; continue; }
    const dx = p.x - g.x, dy = p.y - g.y, d = Math.hypot(dx, dy) || 1;
    g.t += dt;
    if (g.state === 1) {
      g.x += g.vx * dt; g.y += g.vy * dt;
      if (g.t >= G.recoilT) { g.state = 2; g.spd = G.startSpeed; }
    } else {
      g.spd = Math.min(G.maxSpeed, g.spd + G.accel * dt);
      // 切線分量隨時間衰減 → 弧線收束
      const k = Math.max(0, 0.7 - g.t * 1.6), tx = -dy / d, ty = dx / d, sgn = g.idx & 1 ? 1 : -1;
      const step = Math.min(d, g.spd * dt);
      g.x += (dx / d + tx * k * sgn) * step; g.y += (dy / d + ty * k * sgn) * step;
      if (d < G.catchR + PLAYER.radius * 0.5) {
        g.alive = false;
        emit(w, 'gem', g.x, g.y, g.tier, g.value);
        addXp(w, g.value * p.stats.xpMult);
      }
    }
  }
  for (const it of w.pickups.live) {
    if (!it.alive) continue;
    it.t += dt;
    const dx = p.x - it.x, dy = p.y - it.y, d = Math.hypot(dx, dy);
    if (w.field.lock && it.kind === 'chest') continue; // 結界內的寶箱由 repel 推開
    if (d < (it.kind === 'chest' ? PICKUPS.chestPull : PICKUPS.pull) && d > 1) { const s = Math.min(d, 260 * dt); it.x += (dx / d) * s; it.y += (dy / d) * s; }
    if (d < PICKUPS.itemRadius + PLAYER.radius) { it.alive = false; if (it.nid) say(w, { k: 'p-', i: it.nid }); collect(w, it.kind, it.value); }
  }
}
/** 空間行者的反吸取：以玩家為圓心把經驗與寶箱推開，結界內拿不到 */
function repel(w: World, dt: number): void {
  const p = w.player, F = LEGEND_FX.walker, L = w.field.lock!;
  const push = (o: { x: number; y: number }): boolean => {
    const dx = o.x - p.x, dy = o.y - p.y, d = Math.hypot(dx, dy); if (d >= F.pushR) return false;
    const a = d > 0.5 ? Math.atan2(dy, dx) : w.rng.angle(), s = F.push * dt * (1.6 - d / F.pushR);
    o.x += Math.cos(a) * s; o.y += Math.sin(a) * s;
    // 被逼到牆邊時沿牆滑開，不會卡進角落
    if (Math.abs(o.x - L.x) > L.hw - 16) { o.x = L.x + Math.sign(o.x - L.x) * (L.hw - 16); o.y += Math.sign(dy || 1) * s; }
    if (Math.abs(o.y - L.y) > L.hh - 16) { o.y = L.y + Math.sign(o.y - L.y) * (L.hh - 16); o.x += Math.sign(dx || 1) * s; }
    return true;
  };
  for (const g of w.gems.live) { if (!g.alive) continue; if (g.state !== 0) { g.state = 0; g.vx = g.vy = g.spd = 0; w.gemGrid.insert(g.idx, g.x, g.y, PICKUPS.gem.radius); } if (push(g)) w.gemGrid.update(g.idx, g.x, g.y, PICKUPS.gem.radius); }
  for (const it of w.pickups.live) if (it.alive && it.kind === 'chest') push(it);
}
/** 閃現掃過的掉落物：經驗飛過來，道具與寶箱直接拿到 */
export function sweepPath(w: World, x0: number, y0: number, x1: number, y1: number): void {
  const dx = x1 - x0, dy = y1 - y0, L2 = dx * dx + dy * dy || 1, R = BLINK.sweep * BLINK.sweep;
  const near = (o: { x: number; y: number }): boolean => { const k = Math.max(0, Math.min(1, ((o.x - x0) * dx + (o.y - y0) * dy) / L2)); return (o.x - x0 - dx * k) ** 2 + (o.y - y0 - dy * k) ** 2 < R; };
  for (const g of w.gems.live) if (g.alive && g.state === 0 && near(g)) attract(w, g);
  for (const it of w.pickups.live) if (it.alive && near(it)) { it.alive = false; if (it.nid) say(w, { k: 'p-', i: it.nid }); collect(w, it.kind, it.value); }
}
/** 首領登場前：單機是全場經驗飛過來；多人直接入帳，不必等它飛 */
export function attractAll(w: World): void { if (!w.coop && !w.pvp) { for (const g of w.gems.live) if (g.alive && g.state === 0) attract(w, g); return; } let v = 0; for (const g of w.gems.live) if (g.alive) { v += g.value; g.alive = false; w.gemGrid.remove(g.idx); } if (v > 0) { emit(w, 'gem', w.player.x, w.player.y, gemTier(v), v); addXp(w, v * w.player.stats.xpMult); } }
/** 首領登場當下：全圖寶箱直接到手 */
export function attractChests(w: World): void { for (const p of w.pickups.live) if (p.alive && p.kind === 'chest') { p.alive = false; if (p.nid) say(w, { k: 'p-', i: p.nid }); collect(w, 'chest', p.value); } }
export function attract(w: World, g: Gem): void {
  const p = w.player, dx = g.x - p.x, dy = g.y - p.y, d = Math.hypot(dx, dy) || 1;
  g.state = 1; g.t = 0;
  g.vx = (dx / d) * PICKUPS.gem.recoil; g.vy = (dy / d) * PICKUPS.gem.recoil;
  w.gemGrid.remove(g.idx);
}
/** 金幣只在對戰出現：換成戰意 */
export function coinGain(w: World): void { if (w.pvp) w.pvp.will += PVP.will.coin; }
export function collect(w: World, kind: string, value: number): void {
  const p = w.player;
  emit(w, 'pickup', p.x, p.y, value, 0, 0, 0, kind);
  switch (kind) {
    case 'meat': heal(w, p.stats.maxHp * PICKUPS.meatHeal); break;
    case 'coin': coinGain(w); break;
    case 'bomb': holyBomb(w); if (w.coop) say(w, { k: 'bomb' }); break; // 合作：每位隊友的位置也各引爆一次
    case 'chest': if (w.coop) w.coop.tiers.push(rollChestTier(w)); w.chestQueue++; break;
  }
}
/** 聖炎炸彈：全螢幕高傷；對首領為百分比且有固定上限 */
export function holyBomb(w: World): void {
  const p = w.player, B = PICKUPS.bomb, flat = (B.dmgBase + B.perMin * minutes(w)) * p.stats.dmgMult;
  const buf = pushBuf(w);
  const n = w.grid.query(p.x, p.y, B.r, buf);
  for (let i = 0; i < n; i++) {
    const e = w.enemies.items[buf[i]];
    if (!e.alive) continue;
    const d = Math.hypot(e.x - p.x, e.y - p.y) || 1;
    const dmg = e.role === 'boss' ? Math.min(e.maxHp * B.bossPct, flat * B.bossCapMul) : flat;
    hurtEnemy(w, e, dmg, null, 260, (e.x - p.x) / d, (e.y - p.y) / d, F_NOCRIT);
  }
  popBuf(w);
  for (const s of w.shots.live) s.alive = false;
  w.hitStop = Math.max(w.hitStop, HITSTOP.bomb);
  emit(w, 'bomb', p.x, p.y);
}
