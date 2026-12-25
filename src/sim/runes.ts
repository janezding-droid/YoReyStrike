/** 四色符文石：紅＝懸賞敵群、藍＝借武、紫＝隨身法陣、綠＝攻擊範圍；每兩分鐘全圖刷新。 */
import { BOUNTY, CIRCLE, RUNE_EVERY, RUNE_KINDS, runeKindOf, RUNES, SHRINE } from '../config/biomes';
import { MAP } from '../config/balance';
import { grantLoan, updateBoons } from './boons';
import { coinRush } from './pickupsSystem';
import { F_DOT, F_NOCRIT, F_NOFLASH, hurtEnemy } from './combat';
import type { Crate, Enemy } from './contracts';
import { dropGem, dropPickup } from './loot';
import { TAU } from './math';
import { refreshStats } from './progression';
import { spawnEnemy } from './spawn';
import { emit, popBuf, pushBuf, type World } from './world';

export interface RuneCircle { x: number; y: number; r: number; t: number; tickT: number }

function bounty(w: World, c: Crate): void {
  const a0 = w.rng.angle(), n = BOUNTY.minions, g = w.tick + 1;
  for (let i = 0; i <= n; i++) {
    const lead = i === n, a = a0 + (i / n) * TAU, R = lead ? BOUNTY.leadR : BOUNTY.ringR;
    const e = spawnEnemy(w, lead ? 'heavy' : i % 2 ? 'goblin' : 'shield', c.x + Math.cos(a) * R, c.y + Math.sin(a) * R, lead ? 'elite' : 'normal');
    if (!e) continue;
    e.bounty = lead ? 2 : 1; e.group = g;
    if (lead) { e.hp = e.maxHp = e.maxHp * BOUNTY.leadHp; } else e.xp *= BOUNTY.minionXp;
  }
}
export function breakRune(w: World, c: Crate): void {
  let k = runeKindOf(c.v ?? 0), txt = RUNES[k].desc, got: string | null = null;
  w.map.useRune(RUNE_KINDS.indexOf(k));
  // 已持有全部武器時沒有可借的，改給攻擊範圍
  if (k === 'loan') { got = grantLoan(w); if (got) txt = got; else { k = 'range'; txt = RUNES.range.desc; } }
  if (k === 'range') { w.wideT = w.time + SHRINE.dur; refreshStats(w); }
  else if (k === 'circle') { w.circles.length = 0; w.circles.push({ x: w.player.x, y: w.player.y, r: CIRCLE.r * w.player.stats.areaMult, t: 0, tickT: 0 }); }
  else if (k === 'bounty') bounty(w, c);
  // 同種類只在本局第一次說明功能，之後只報名稱（借武仍要說借到什麼）
  const i = RUNE_KINDS.indexOf(k), first = !(w.field.runes & (1 << i)); w.field.runes |= 1 << i;
  emit(w, 'shrine', c.x, c.y, i, first ? 1 : 0, 0, 0, first ? txt : got ?? RUNES[k].name);
}
/** 懸賞敵群的成員倒下：整群都倒下時掉寶箱與大額經驗 */
export function bountyDown(w: World, e: Enemy): void {
  for (const q of w.enemies.live) if (q !== e && q.alive && q.bounty && q.group === e.group) return;
  dropPickup(w, 'chest', e.x, e.y);
  for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU; dropGem(w, e.x + Math.cos(a) * 40, e.y + Math.sin(a) * 40, (w.xpNext * BOUNTY.xpLevels) / 8); }
  emit(w, 'pickup', e.x, e.y, 0, 0, 0, 0, 'coin'); coinRush(w);
}
/** 碰到就觸發 */
function touchRunes(w: World): void {
  const p = w.player, C = MAP.chunk, R = SHRINE.hit;
  for (let cy = Math.floor((p.y - R) / C); cy <= Math.floor((p.y + R) / C); cy++) for (let cx = Math.floor((p.x - R) / C); cx <= Math.floor((p.x + R) / C); cx++) {
    const ch = w.map.chunk(cx, cy);
    for (const k of ch.crates) if (k.kind === 'shrine' && !k.broken && (k.x - p.x) ** 2 + (k.y - p.y) ** 2 < R * R) { w.map.breakCrate(ch, k); breakRune(w, k); return; }
  }
}
/** 法陣每次跳動對每個敵人的傷害：隨等級成長，但整座法陣每秒總傷害不超過目前最高 DPS 武器的 80% */
export function circleHit(w: World, n: number): number {
  let best = 0; for (const i of w.weapons) if (!i.temp) best = Math.max(best, i.dmgDone / Math.max(CIRCLE.minAge, w.time - i.gotAt));
  const lv = (CIRCLE.base + CIRCLE.perLv * w.level) * w.player.stats.dmgMult;
  return CIRCLE.tick * Math.min(lv, (best * CIRCLE.cap) / Math.max(1, n));
}
export function updateRunes(w: World, dt: number): void {
  const ep = Math.floor(w.time / RUNE_EVERY);
  if (ep !== w.map.epoch) w.map.refreshRunes(ep);
  touchRunes(w); updateBoons(w);
  for (let i = w.circles.length - 1; i >= 0; i--) {
    const c = w.circles[i];
    c.t += dt; c.tickT -= dt; c.x = w.player.x; c.y = w.player.y; c.r = CIRCLE.r * w.player.stats.areaMult;
    if (c.t >= CIRCLE.dur) { w.circles.splice(i, 1); continue; }
    if (c.tickT > 0) continue;
    c.tickT += CIRCLE.tick;
    const buf = pushBuf(w), n = w.grid.query(c.x, c.y, c.r, buf);
    const hit = circleHit(w, n);
    for (let k = 0; k < n; k++) {
      const e = w.enemies.items[buf[k]];
      if (!e.alive) continue;
      hurtEnemy(w, e, hit, null, 0, 0, 0, F_DOT | F_NOCRIT | F_NOFLASH);
    }
    popBuf(w);
  }
}
