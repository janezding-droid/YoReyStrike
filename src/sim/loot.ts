/** 擊殺後處理：統計、掉落、連殺、首領擊破、死亡連鎖（僅生成實體，不遞迴造成傷害）。 */
import { HITSTOP, SLOTS, STREAK } from '../config/balance';
import { PICKUPS, GEM_VALUES } from '../config/pickups';
import { SHRINE, SHRINES, SHRINE_KINDS } from '../config/biomes';
import { bossName } from '../config/bosses';
import type { Crate, Enemy, Pickup, PickupKind, WeaponInst } from './contracts';
import { slotBreak, SLOTTED } from './progression';
import { attract, holyBomb, mergeCell, dropIntoExisting } from './pickupsSystem';
import { spawnZone, spawnProjectile } from './spawn';
import { emit, minutes, type World } from './world';
import { xpValueMult } from './math';
import { Motion } from './contracts';
import { TAU } from './math';

export function gemTier(v: number): number {
  let t = 0;
  for (let i = 1; i < GEM_VALUES.length; i++) if (v >= GEM_VALUES[i]) t = i;
  return t;
}
export function dropGem(w: World, x: number, y: number, value: number): void {
  if (!(value > 0)) return;
  const g = w.gems.acquire();
  if (!g) { dropIntoExisting(w, x, y, value); return; }
  g.x = g.px = x; g.y = g.py = y; g.value = value; g.tier = gemTier(value);
  g.state = 0; g.t = 0; g.vx = 0; g.vy = 0; g.spd = 0;
  w.gemGrid.insert(g.idx, x, y, PICKUPS.gem.radius);
  mergeCell(w, g);
}
export function dropPickup(w: World, kind: PickupKind, x: number, y: number, value = 0): void {
  // 場上道具滿了：汰換離玩家最遠的一般道具，確保寶箱與新掉落一定看得到
  const p = w.pickups.acquire() ?? recyclePickup(w);
  if (!p) { if (kind === 'chest') w.chestQueue++; return; }
  p.alive = true; p.kind = kind; p.x = x; p.y = y; p.t = 0; p.value = value;
}

function recyclePickup(w: World): Pickup | null {
  let far: Pickup | null = null, best = -1;
  for (const q of w.pickups.live) {
    if (!q.alive) return q;
    const d = (q.x - w.player.x) ** 2 + (q.y - w.player.y) ** 2;
    if (q.kind !== 'chest' && d > best) { best = d; far = q; }
  }
  return far;
}
const chestReady = (w: World): boolean => w.time >= w.wave.nextChest;
export function onEnemyKilled(w: World, e: Enemy, src: WeaponInst | null): void {
  const st = w.stats, P = PICKUPS, m = minutes(w), luck = w.player.stats.luck;
  st.kills++; st.streak++; st.streakT = STREAK.window;
  if (st.streak > st.bestStreak) st.bestStreak = st.streak;
  st.score += Math.round(10 * (1 + e.density) * (e.role === 'normal' ? 1 : e.role === 'boss' ? 100 : 5));
  const kindCode = e.role === 'boss' ? 2 : e.role === 'normal' || e.role === 'exGrunt' ? 0 : 1;
  emit(w, 'kill', e.x, e.y, kindCode, e.r, e.boss, st.streak, e.def.id);
  const value = e.xp * w.diff.xp * xpValueMult(m) * (1 + e.density);
  if (e.role === 'boss') {
    const k = e.bossRt?.order ?? 0;
    st.bossKills++; st.bossLifeSum += w.time - (st.bossTimes[k] ?? w.time); st.defeated.push(bossName(k)); w.wave.defeated.push(k); w.wave.bossesAlive--;
    for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU; dropGem(w, e.x + Math.cos(a) * 46, e.y + Math.sin(a) * 46, value / 12); }
    dropPickup(w, 'chest', e.x, e.y);
    w.hitStop = Math.max(w.hitStop, HITSTOP.bossKill);
    emit(w, 'bossKill', e.x, e.y, k, 0, 0, 0, bossName(k));
    if (SLOTTED && SLOTS.bossMilestones.includes(st.bossKills)) slotBreak(w, `擊敗第 ${st.bossKills} 位首領`);
    for (const t of w.telegraphs.live) if (t.ownerUid === e.uid) t.alive = false;
    for (const h of w.hazards.live) if (h.ownerUid === e.uid) h.alive = false;
    for (const s of w.shots.live) if (s.ownerUid === e.uid) s.alive = false;
  } else {
    dropGem(w, e.x, e.y, value);
    if (e.role === 'exElite' || e.role === 'exGrunt') st.topEx = Math.max(st.topEx, e.boss);
    const chestP = e.role === 'elite' ? P.eliteChest : e.role === 'exElite' ? P.exEliteChest : e.def.ai === 'heavy' ? P.heavyChest : 0;
    if (chestP > 0 && chestReady(w) && w.rng.chance(chestP + luck * 0.004)) { dropPickup(w, 'chest', e.x, e.y); w.wave.nextChest = w.time + P.chestGap; }
    else {
      const r = w.rng.next(), d = P.enemyDrop, lk = 1 + luck * 0.02;
      if (r < d.meat * lk) dropPickup(w, 'meat', e.x, e.y);
      else if (r < (d.meat + d.magnet) * lk) dropPickup(w, 'magnet', e.x, e.y);
      else if (r < (d.meat + d.magnet + d.bomb) * lk) dropPickup(w, 'bomb', e.x, e.y);
    }
  }
  // 黑死瘴域：帶疫死亡 → 傳染毒霧
  const ps = e.poisonSrc;
  if (e.poisonT > 0 && ps && ps.evolved && ps.p.contagion && w.zones.count < 180) {
    const z = spawnZone(w, 'poison', e.x, e.y, ps.s.radius * 0.5, 1.4, ps.s.dmg * 0.7, ps);
    if (z) { z.tick = 0.5; z.r1 = z.r; z.b = 1; }
  }
  // 永冬封魂印：凍結死亡 → 冰錐
  if (e.frozen) {
    const fr = w.weapons.find(isEvolvedFrost);
    if (fr && w.projectiles.count < 500) {
      const n = fr.p.shards, a0 = w.rng.angle();
      for (let i = 0; i < n; i++) {
        const a = a0 + (i / n) * TAU;
        const p = spawnProjectile(w, 'ice_shard', Motion.Linear, e.x, e.y, Math.cos(a) * 420, Math.sin(a) * 420, fr);
        if (p) { p.r = 7; p.dmg = fr.s.dmg * fr.p.shardDmg; p.pierce = 1; p.life = 0.55; p.kb = 20; p.ang = a; }
      }
    }
  }
  if (src && src.id === 'executioner_axe' && src.evolved) src.n++;
}
const isEvolvedFrost = (x: WeaponInst): boolean => x.id === 'frost_rune' && x.evolved;

/** 祭壇：擊破後立刻給予短時間強化 */
function shrine(w: World, c: Crate): void {
  const k = SHRINE_KINDS[(c.v ?? 0) % SHRINE_KINDS.length], p = w.player;
  emit(w, 'shrine', c.x, c.y, c.v ?? 0, 0, 0, 0, `${SHRINES[k].name}：${SHRINES[k].desc}`);
  if (k === 'aegis') w.ward = Math.max(w.ward, p.stats.maxHp * SHRINE.ward);
  else if (k === 'star') { for (const g of w.gems.live) if (g.alive && g.state === 0) attract(w, g); holyBomb(w); }
  else { w.shrine = k; w.shrineT = w.time + SHRINE.dur; }
}
export function crateBroken(w: World, c: Crate): void {
  if (c.kind === 'shrine') { shrine(w, c); return; }
  emit(w, 'crate', c.x, c.y, c.kind === 'jar' ? 1 : 0);
  const t = PICKUPS.crate, luck = w.player.stats.luck;
  const chest = t.chest + luck * t.chestPerLuck;
  let r = w.rng.next() * (t.meat + t.coin + t.xp + t.magnet + t.bomb + chest);
  if ((r -= t.meat) < 0) dropPickup(w, 'meat', c.x, c.y);
  else if ((r -= t.coin) < 0) dropPickup(w, 'coin', c.x, c.y, PICKUPS.coin);
  else if ((r -= t.xp) < 0) dropGem(w, c.x, c.y, PICKUPS.crateXp * xpValueMult(minutes(w)));
  else if ((r -= t.magnet) < 0) dropPickup(w, 'magnet', c.x, c.y);
  else if ((r -= t.bomb) < 0) dropPickup(w, 'bomb', c.x, c.y);
  else if (chestReady(w)) { dropPickup(w, 'chest', c.x, c.y); w.wave.nextChest = w.time + PICKUPS.chestGap; }
  else dropPickup(w, 'coin', c.x, c.y, PICKUPS.coin * 3);
}
