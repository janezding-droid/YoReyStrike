/** 四色符文石：紅＝懸賞敵群、藍＝借武、紫＝隨身法陣、綠＝攻擊範圍；每兩分鐘全圖刷新。 */
import { BOUNTY, CIRCLE, RUNE_EVERY, RUNE_KINDS, runeKindOf, RUNES, SHRINE } from '../config/biomes';
import { MAP } from '../config/balance';
import { grantLoan, updateBoons } from './boons';
import { coinGain } from './pickupsSystem';
import { F_DOT, F_NOCRIT, F_NOFLASH, hurtEnemy } from './combat';
import type { Crate, Enemy } from './contracts';
import { dropGem, dropPickup } from './loot';
import { calcCooldown, TAU } from './math';
import { ENEMIES } from '../config/enemies';
import { foeHp } from './threat';
import { idle, isGuest, say } from './coop';
import { refreshStats } from './progression';
import { spawnEnemy } from './spawn';
import { emit, popBuf, pushBuf, type World } from './world';

export interface RuneCircle { x: number; y: number; r: number; t: number; tickT: number }

export function bounty(w: World, c: { x: number; y: number }): void {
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
  else if (k === 'bounty') { if (isGuest(w)) say(w, { k: 'bounty', x: c.x, y: c.y }, w.coop!.leadSide); else bounty(w, c); }
  // 同種類拾取後，本局與接下來 3 局都不再出現相關戰報（跨局計數由介面層保存，開局時寫入 field.runes）
  const i = RUNE_KINDS.indexOf(k), first = !(w.field.runes & (1 << i)); w.field.runes |= 1 << i;
  emit(w, 'shrine', c.x, c.y, i, first ? 1 : 0, 0, 0, first ? got ?? txt : '');
}
/** 懸賞敵群的成員倒下：整群都倒下時掉寶箱與大額經驗 */
export function bountyDown(w: World, e: Enemy): void {
  for (const q of w.enemies.live) if (q !== e && q.alive && q.bounty && q.group === e.group) return;
  dropPickup(w, 'chest', e.x, e.y);
  for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU; dropGem(w, e.x + Math.cos(a) * 40, e.y + Math.sin(a) * 40, (w.xpNext * BOUNTY.xpLevels) / 8); }
  if (w.pvp) { emit(w, 'pickup', e.x, e.y, 0, 0, 0, 0, 'coin'); coinGain(w); }
}
/** 碰到就觸發 */
function touchRunes(w: World): void {
  const p = w.player, C = MAP.chunk, R = SHRINE.hit;
  for (let cy = Math.floor((p.y - R) / C); cy <= Math.floor((p.y + R) / C); cy++) for (let cx = Math.floor((p.x - R) / C); cx <= Math.floor((p.x + R) / C); cx++) {
    const ch = w.map.chunk(cx, cy);
    for (const k of ch.crates) if (k.kind === 'shrine' && !k.broken && (k.x - p.x) ** 2 + (k.y - p.y) ** 2 < R * R) { w.map.breakCrate(ch, k); if (w.coop) say(w, { k: 'crate', x: ch.cx, y: ch.cy, b: k.bit, s: k.v ?? 0 }); breakRune(w, k); return; }
  }
}
/** 法陣每次跳動對每個敵人的傷害：當前雜兵（農兵）生命的 200% */
export const circleHit = (w: World): number => ENEMIES.serf.hp * foeHp(w) * CIRCLE.foeHp;
/** 法陣跳動間隔：與武器相同，隨攻擊速度縮短 */
export const circleTick = (w: World): number => calcCooldown(CIRCLE.tick, w.player.stats.haste + w.buffHaste);
export function updateRunes(w: World, dt: number): void {
  const ep = Math.floor(w.time / RUNE_EVERY);
  if (ep !== w.map.epoch) w.map.refreshRunes(ep);
  if (!idle(w)) touchRunes(w); updateBoons(w);
  for (let i = w.circles.length - 1; i >= 0; i--) {
    const c = w.circles[i];
    c.t += dt; c.tickT -= dt; c.x = w.player.x; c.y = w.player.y; c.r = CIRCLE.r * w.player.stats.areaMult;
    if (c.t >= CIRCLE.dur) { w.circles.splice(i, 1); continue; }
    if (c.tickT > 0 || idle(w)) continue;
    c.tickT += circleTick(w);
    const buf = pushBuf(w), n = w.grid.query(c.x, c.y, c.r, buf);
    const hit = circleHit(w);
    for (let k = 0; k < n; k++) {
      const e = w.enemies.items[buf[k]];
      if (!e.alive) continue;
      hurtEnemy(w, e, hit, null, 0, 0, 0, F_DOT | F_NOCRIT | F_NOFLASH);
    }
    popBuf(w);
  }
}
