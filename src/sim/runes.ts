/** 三色符文石：紫＝懸賞敵群、黃＝借武、綠＝攻擊範圍；每兩分鐘全圖刷新。 */
import { BOUNTY, RUNE_EVERY, RUNE_KINDS, runeKindOf, RUNES, SHRINE } from '../config/biomes';
import { MAP, PLAYER } from '../config/balance';
import { grantLoan, updateBoons } from './boons';
import { coinGain } from './pickupsSystem';
import type { Crate, Enemy } from './contracts';
import { dropGem, killChest } from './loot';
import { TAU } from './math';
import { idle, isGuest, say } from './coop';
import { refreshStats } from './progression';
import { spawnEnemy } from './spawn';
import { emit, type World } from './world';

export function bounty(w: World, c: { x: number; y: number }): void {
  const a0 = w.rng.angle(), n = BOUNTY.minions, g = w.tick + 1;
  for (let i = 0; i <= n; i++) {
    const lead = i === n, a = a0 + (i / n) * TAU, R = lead ? BOUNTY.leadR : BOUNTY.ringR;
    const e = spawnEnemy(w, lead ? 'heavy' : i % 2 ? 'goblin' : 'shield', c.x + Math.cos(a) * R, c.y + Math.sin(a) * R, lead ? 'elite' : 'normal');
    if (!e) continue;
    e.bounty = lead ? 2 : 1; e.group = g;
    if (lead) { e.speed = PLAYER.speed * (w.coop || w.pvp ? BOUNTY.leadSpeed : BOUNTY.leadSolo); e.dmg *= BOUNTY.leadDmg; e.hp = e.maxHp = e.maxHp * BOUNTY.leadHp; } else e.xp *= BOUNTY.minionXp;
  }
}
export function breakRune(w: World, c: Crate): void {
  let k = runeKindOf(c.v ?? 0), txt = RUNES[k].desc, got: string | null = null;
  w.map.useRune(c.x, c.y, RUNE_KINDS.indexOf(k));
  // 已持有全部武器時沒有可借的，改給攻擊範圍
  if (k === 'loan') { got = grantLoan(w); if (got) txt = got; else { k = 'range'; txt = RUNES.range.desc; } }
  if (k === 'range') { w.wideT = w.time + SHRINE.dur; refreshStats(w); }
  else if (k === 'bounty') { if (isGuest(w)) say(w, { k: 'bounty', x: c.x, y: c.y }, w.coop!.leadSide); else bounty(w, c); }
  // 同種類拾取後，本局與接下來 3 局都不再出現相關戰報（跨局計數由介面層保存，開局時寫入 field.runes）
  const i = RUNE_KINDS.indexOf(k), first = !(w.field.runes & (1 << i)); w.field.runes |= 1 << i;
  emit(w, 'shrine', c.x, c.y, i, first ? 1 : 0, 0, 0, first ? got ?? txt : '');
}
/** 懸賞敵群的首腦倒下：掉寶箱與大額經驗，小怪不必清完 */
export function bountyDown(w: World, e: Enemy): void {
  killChest(w, e.x, e.y);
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
export function updateRunes(w: World, dt: number): void {
  const ep = Math.floor(w.time / RUNE_EVERY);
  if (ep !== w.map.epoch) w.map.refreshRunes(ep);
  if (!idle(w)) touchRunes(w); updateBoons(w);
}
