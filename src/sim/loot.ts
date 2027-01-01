/** 擊殺後處理：統計、掉落、首領擊破、死亡連鎖（僅生成實體，不遞迴造成傷害）。 */
import { HITSTOP } from '../config/balance';
import { PICKUPS, GEM_VALUES } from '../config/pickups';
import { bossName } from '../config/bosses';
import { LEGEND, LEGEND_FX } from '../config/legends';
import type { Crate, Enemy, Pickup, PickupKind, WeaponInst } from './contracts';
import { isGuest, rtOf, say } from './coop';
import { coopReward } from './coopHost';
import { addXp, rollChestTier } from './progression';
import { legendClear, legendDown, noteFight } from './legends';
import { collect, mergeCell, dropIntoExisting } from './pickupsSystem';
import { PVP } from '../config/pvp';
import { isBig } from './combat';
import { gainWill } from './pvp';
import { arenaDown } from './pvpLegends';
import { bountyDown, breakRune } from './runes';
import { twinFell, twinSettle } from './twins';
import { spawnZone, spawnProjectile, spawnTide, spawnTideMob } from './spawn';
import { blinkMax, emit, minutes, type World } from './world';
import { xpValueMult } from './math';
import { Motion } from './contracts';
import { TAU } from './math';

export function gemTier(v: number): number {
  let t = 0;
  for (let i = 1; i < GEM_VALUES.length; i++) if (v >= GEM_VALUES[i]) t = i;
  return t;
}
export function dropGem(w: World, x: number, y: number, value: number): void {
  if (!(value > 0) || w.cheats.noXp) return; // 測試身分：不掉經驗
  // 合作與對戰：擊殺者立即吸取；單人達到一定等級後也直接進帳，不再鋪滿地面
  if (w.coop || w.pvp || w.host || w.level >= PICKUPS.directXp) { addXp(w, value * w.player.stats.xpMult); return; }
  const g = w.gems.acquire();
  if (!g) { dropIntoExisting(w, x, y, value); return; }
  g.x = g.px = x; g.y = g.py = y; g.value = value; g.tier = gemTier(value);
  g.state = 0; g.t = 0; g.vx = 0; g.vy = 0; g.spd = 0;
  w.gemGrid.insert(g.idx, x, y, PICKUPS.gem.radius);
  mergeCell(w, g);
}
/** nid：合作時別人掉的（已有全隊編號） */
export function dropPickup(w: World, kind: PickupKind, x: number, y: number, value = 0, nid = 0): void {
  if (w.host) { dropPickup(w.host, kind, x, y, value, nid); return; }
  if (w.cheats.noXp) return; // 測試身分：不掉任何物資
  if (kind === 'chest' && w.pvp && w.coop && !nid) { killChest(w, x, y); return; } // NvN 發育：寶箱直接歸打破的人
  if (kind === 'chest' && w.pvp && !nid && !w.field.lock) { collect(w, kind, value); return; } // 對戰：寶箱不分遠近直接到手
  // 場上道具滿了：汰換離玩家最遠的一般道具，確保寶箱與新掉落一定看得到
  const p = w.pickups.acquire() ?? recyclePickup(w);
  if (!p) { if (kind === 'chest') w.chestQueue++; return; }
  p.alive = true; p.kind = kind; p.x = x; p.y = y; p.t = 0; p.value = value; p.nid = nid;
  if (w.coop && !nid) { p.nid = (w.coop.side + 1) * 1e7 + (++rtOf(w).pid); say(w, { k: 'p+', i: p.nid, t: kind, x: Math.round(x), y: Math.round(y) }); }
  if (nid && kind === 'chest') w.wave.nextChest = Math.max(w.wave.nextChest, w.time + PICKUPS.chestGap);
}

/** 合作：擊殺掉落的寶箱直接歸擊殺者 */
export function killChest(w: World, x: number, y: number): void { if (w.coop || w.host) { w.coop?.tiers.push(rollChestTier(w)); w.chestQueue++; w.wave.nextChest = Math.max(w.wave.nextChest, w.time + PICKUPS.chestGap); } else dropPickup(w, 'chest', x, y); }
function recyclePickup(w: World): Pickup | null {
  let far: Pickup | null = null, best = -1;
  for (const q of w.pickups.live) {
    if (!q.alive) return q;
    const d = (q.x - w.player.x) ** 2 + (q.y - w.player.y) ** 2;
    if (q.kind !== 'chest' && d > best) { best = d; far = q; }
  }
  return far;
}
/** 首領倒下：牠的預警、危險區與飛行物一起消失 */
function clearOwned(w: World, e: Enemy): void {
  for (const t of w.telegraphs.live) if (t.ownerUid === e.uid) t.alive = false;
  for (const h of w.hazards.live) if (h.ownerUid === e.uid) h.alive = false;
  for (const s of w.shots.live) if (s.ownerUid === e.uid) s.alive = false;
}
/** 黑潮燈塔存在時：菁英與部分雜兵倒下後化為不死的黑潮型態（獎勵照給） */
export function tideTurn(w: World, e: Enemy): void { if (w.field.tide && !isGuest(w) && !e.tide && e.role !== 'boss' && (e.role === 'elite' || e.role === 'exElite' || w.rng.next() < LEGEND_FX.tide.mob)) spawnTideMob(w, e); }
/** 首領真正被擊敗：計入戰績並掉落經驗與寶箱 */
/** 擊殺任何首領或傳奇：補滿閃現，頭頂箭頭指向最近的地方傳奇 */
export function bossPrize(w: World): void { w.player.blinkN = blinkMax(w); w.player.blinkCd = 0; w.field.guideT = w.time + LEGEND.guide; }
function bossDown(w: World, k: number, x: number, y: number, value: number, uid = 0, ls = 0): void {
  const st = w.stats;
  st.bossKills++; st.bossLifeSum += w.time - (st.bossTimes[k] ?? w.time); st.defeated.push(bossName(k)); w.wave.defeated.push(k); bossPrize(w);
  if (w.coop) { coopReward(w, { uid, x, y }, k, -1, value, 1, bossName(k), ls); return; }
  for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU; dropGem(w, x + Math.cos(a) * 46, y + Math.sin(a) * 46, value / 12); }
  dropPickup(w, 'chest', x, y);
  w.hitStop = Math.max(w.hitStop, HITSTOP.bossKill);
  emit(w, 'bossKill', x, y, k, 0, 0, 0, bossName(k));
}
/** 與某位首領的交戰摘要 */
export const fightOf = (w: World, e: Enemy): NonNullable<World['lastBoss']> => ({ name: e.bossRt!.def.name, sec: Math.max(1, w.time - (e.bossRt!.at ?? w.time)), by: { ...e.bossRt!.by } });
/** 高等級後雞腿變少 */
const meatMul = (w: World): number => (w.level >= PICKUPS.late.lv ? PICKUPS.late.meatMul : 1);
const chestReady = (w: World): boolean => w.time >= w.wave.nextChest;
export function onEnemyKilled(w: World, e: Enemy, src: WeaponInst | null): void {
  if (e.phantom) { emit(w, 'prismHit', e.x, e.y - e.r, 24); return; }
  const H = w.host ?? w; if (w.host && e.role === 'boss') { onEnemyKilled(H, e, null); return; } // 人機打倒首領：由帶隊端結算
  if (w.pvp?.on && e.bossRt?.lg) { arenaDown(w, e); return; }
  const st = w.stats, P = PICKUPS, m = minutes(w), luck = w.player.stats.luck;
  st.kills++; tideTurn(H, e);
  if (w.pvp) gainWill(w, e.role === 'boss' ? PVP.will.boss : isBig(e) ? PVP.will.elite : PVP.will.kill);
  const kindCode = e.role === 'boss' ? 2 : e.role === 'normal' || e.role === 'exGrunt' ? 0 : 1;
  emit(H, 'kill', e.x, e.y, kindCode, e.r, e.boss, 0, e.def.id);
  const value = e.xp * w.diff.xp * xpValueMult(m) * (1 + e.density);
  if (e.bossRt) { let top = 0; for (const id in e.bossRt.by) if (e.bossRt.by[id] > top) { top = e.bossRt.by[id]; w.lastTop = id; } }
  if (e.role === 'boss' && e.bossRt) w.lastBoss = fightOf(w, e);
  if (e.bossRt?.lg && e.bossRt.lg.site >= 0) { legendDown(w, e, value); clearOwned(w, e); }
  else if (e.role === 'boss') {
    const k = e.bossRt?.order ?? 0;
    w.wave.bossesAlive--; if (e.bossRt?.lg) { noteFight(w, e); legendClear(w, e); } // 輪替傳奇
    // 雙生首領：先倒下的只化為殘魂，兩位都倒下才一起結算
    if (!twinFell(w, e, value)) { const ls = e.bossRt?.ls ?? 0; bossDown(w, k, e.x, e.y, value, e.uid, ls); const s = twinSettle(w, k); if (s) bossDown(w, s.order, s.x, s.y, s.xp, 0, ls); }
    clearOwned(w, e);
    // 黑潮燈塔存在時：獎勵照給、雙生倒數照算，但倒下的首領化為不死的黑潮型態
    if (w.field.tide && !e.bossRt?.lg && spawnTide(w, k, e.x, e.y)) emit(w, 'tideRise', e.x, e.y, k, 0, 0, 0, bossName(k));
  } else {
    dropGem(w, e.x, e.y, value);
    if (e.bounty === 2) bountyDown(w, e);
    if (e.role === 'exElite' || e.role === 'exGrunt') st.topEx = Math.max(st.topEx, e.boss);
    const chestP = e.role === 'elite' ? P.eliteChest : e.role === 'exElite' ? P.exEliteChest : e.def.ai === 'heavy' ? P.heavyChest : 0;
    const first = chestP > 0 && !w.stats.elite1; if (first) w.stats.elite1 = true; // 每局第一個精英必掉寶箱
    if (e.bounty !== 2 && chestP > 0 && (first || (chestReady(w) && w.rng.chance(chestP + luck * 0.004)))) { killChest(w, e.x, e.y); w.wave.nextChest = w.time + P.chestGap; }
    else {
      const r = w.rng.next(), d = P.enemyDrop, lk = 1 + luck * 0.02, meat = d.meat * meatMul(w), bomb = w.level >= P.late.lv ? 0 : d.bomb;
      if (r < meat * lk) dropPickup(w, 'meat', e.x, e.y);
      else if (r < (meat + bomb) * lk) dropPickup(w, 'bomb', e.x, e.y);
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

export function crateBroken(w: World, c: Crate): void {
  if (c.kind === 'shrine') { breakRune(w, c); return; }
  emit(w, 'crate', c.x, c.y, c.kind === 'jar' ? 1 : 0);
  const t = PICKUPS.crate, luck = w.player.stats.luck;
  const chest = t.chest + luck * t.chestPerLuck;
  const meat = t.meat * meatMul(w), bomb = w.level >= PICKUPS.late.lv ? 0 : t.bomb;
  // 金幣只存在於對戰（換戰意）；其他模式這一格改掉經驗
  const coin = (): void => { if (w.pvp) dropPickup(w, 'coin', c.x, c.y); else dropGem(w, c.x, c.y, PICKUPS.crateXp * xpValueMult(minutes(w))); };
  let r = w.rng.next() * (meat + t.coin + t.xp + bomb + chest);
  if ((r -= meat) < 0) dropPickup(w, 'meat', c.x, c.y);
  else if ((r -= t.coin) < 0) coin();
  else if ((r -= t.xp) < 0) dropGem(w, c.x, c.y, PICKUPS.crateXp * xpValueMult(minutes(w)));
  else if ((r -= bomb) < 0) dropPickup(w, 'bomb', c.x, c.y);
  else if (chestReady(w)) { dropPickup(w, 'chest', c.x, c.y); w.wave.nextChest = w.time + PICKUPS.chestGap; }
  else coin();
}
