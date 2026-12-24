/** 符文石：祝福（隨機強化）、審判（範圍法陣）、召戰（懸賞怪），每兩分鐘全圖刷新。 */
import { BOONS, BOUNTY, CIRCLE, RUNE_EVERY, RUNE_FNS, RUNES, SHRINE, type ShrineKind } from '../config/biomes';
import { MAP } from '../config/balance';
import { grantLoan, grantSchool, updateBoons } from './boons';
import { PICKUPS } from '../config/pickups';
import { F_DOT, F_NOCRIT, F_NOFLASH, heal, hurtEnemy } from './combat';
import type { Crate, Enemy } from './contracts';
import { dropGem, dropPickup } from './loot';
import { TAU } from './math';
import { holyBomb } from './pickupsSystem';
import { spawnEnemy } from './spawn';
import { emit, popBuf, pushBuf, type World } from './world';

export interface RuneCircle { x: number; y: number; r: number; t: number; tickT: number }

/** 祝福類 */
function boon(w: World, c: Crate, k: ShrineKind): void {
  const p = w.player, got = k === 'loan' ? grantLoan(w) : k === 'school' ? grantSchool(w) : BOONS[k].desc;
  // 已持有全部武器時沒有可借的，改給怒火
  if (got === null) { boon(w, c, 'fury'); return; }
  emit(w, 'shrine', c.x, c.y, c.v ?? 0, 0, 0, 0, `${BOONS[k].name}：${got}`);
  if (k === 'loan' || k === 'school') return;
  if (k === 'aegis') w.ward = Math.max(w.ward, p.stats.maxHp * SHRINE.ward);
  else if (k === 'star') { heal(w, p.stats.maxHp * SHRINE.starHeal); holyBomb(w); }
  else { w.shrine = k; w.shrineT = w.time + SHRINE.dur; }
}
function bounty(w: World, c: Crate): void {
  const a0 = w.rng.angle(), n = BOUNTY.minions;
  for (let i = 0; i <= n; i++) {
    const lead = i === n, a = a0 + (i / n) * TAU, R = lead ? BOUNTY.leadR : BOUNTY.ringR;
    const e = spawnEnemy(w, lead ? 'heavy' : i % 2 ? 'goblin' : 'shield', c.x + Math.cos(a) * R, c.y + Math.sin(a) * R, lead ? 'elite' : 'normal');
    if (!e) continue;
    e.bounty = lead ? 2 : 1;
    if (lead) { e.hp = e.maxHp = e.maxHp * BOUNTY.leadHp; } else e.xp *= BOUNTY.minionXp;
  }
}
export function breakRune(w: World, c: Crate): void {
  const f = RUNE_FNS[c.v ?? 0] ?? RUNE_FNS[0], k = f.id;
  w.map.useRune(RUNE_FNS.indexOf(f));
  if (k !== 'circle' && k !== 'bounty') { boon(w, c, k); return; }
  emit(w, 'shrine', c.x, c.y, c.v ?? 0, 0, 0, 0, `${RUNES[k].name}：${RUNES[k].desc}`);
  if (k === 'circle') w.circles.push({ x: c.x, y: c.y, r: CIRCLE.r, t: 0, tickT: 0 }); else bounty(w, c);
}
/** 懸賞首腦倒下：寶箱或大額經驗 */
export function bountyReward(w: World, e: Enemy): void {
  if (w.rng.chance(BOUNTY.chest)) dropPickup(w, 'chest', e.x, e.y);
  else for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU; dropGem(w, e.x + Math.cos(a) * 40, e.y + Math.sin(a) * 40, (w.xpNext * BOUNTY.xpLevels) / 8); }
  emit(w, 'pickup', e.x, e.y, 0, 0, 0, 0, 'coin'); w.stats.score += PICKUPS.coin * 5;
}
/** 碰到就觸發 */
function touchRunes(w: World): void {
  const p = w.player, C = MAP.chunk, R = SHRINE.hit;
  for (let cy = Math.floor((p.y - R) / C); cy <= Math.floor((p.y + R) / C); cy++) for (let cx = Math.floor((p.x - R) / C); cx <= Math.floor((p.x + R) / C); cx++) {
    const ch = w.map.chunk(cx, cy);
    for (const k of ch.crates) if (k.kind === 'shrine' && !k.broken && (k.x - p.x) ** 2 + (k.y - p.y) ** 2 < R * R) { w.map.breakCrate(ch, k); breakRune(w, k); return; }
  }
}
export function updateRunes(w: World, dt: number): void {
  const ep = Math.floor(w.time / RUNE_EVERY);
  if (ep !== w.map.epoch) w.map.refreshRunes(ep);
  touchRunes(w); updateBoons(w);
  for (let i = w.circles.length - 1; i >= 0; i--) {
    const c = w.circles[i];
    c.t += dt; c.tickT -= dt;
    if (c.t >= CIRCLE.dur) { w.circles.splice(i, 1); continue; }
    if (c.tickT > 0) continue;
    c.tickT += CIRCLE.tick;
    const buf = pushBuf(w), n = w.grid.query(c.x, c.y, c.r, buf);
    for (let k = 0; k < n; k++) {
      const e = w.enemies.items[buf[k]];
      if (!e.alive) continue;
      const pct = e.role === 'boss' ? CIRCLE.boss : e.role === 'normal' || e.role === 'exGrunt' ? CIRCLE.grunt : CIRCLE.elite;
      hurtEnemy(w, e, e.maxHp * pct + CIRCLE.flat * w.player.stats.dmgMult, null, 0, 0, 0, F_DOT | F_NOCRIT | F_NOFLASH);
    }
    popBuf(w);
  }
}
