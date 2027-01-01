import { describe, expect, it } from 'vitest';
import type { Crate } from '../src/sim/contracts';
import { RUNE_EVERY, RUNE_KINDS, runeKindOf, type RuneKind } from '../src/config/biomes';
import { BOSSES, bossName, rosterId, TWIN, TWIN_PAIRS } from '../src/config/bosses';
import { WAVES } from '../src/config/waves';
import { WEAPONS } from '../src/config/weapons';
import { hitCrates, hurtEnemy } from '../src/sim/combat';
import { createWorld, step } from '../src/sim/engine';
import { crateBroken, dropGem, dropPickup } from '../src/sim/loot';
import { segHitsBox, WorldMap } from '../src/sim/mapGen';
import { BLINK, PLAYER } from '../src/config/balance';
import { candidates, damageRows, evolve, grantPassive, grantWeapon, findWeapon } from '../src/sim/progression';
import { loadWorld, saveWorld } from '../src/sim/saveState';
import { spawnBoss, spawnEnemy } from '../src/sim/spawn';
import { soulHold, spawnTwins, twinPartner } from '../src/sim/twins';
import type { World } from '../src/sim/world';

const still = { mx: 0, my: 0, aim: false, ax: 1, ay: 0 };
const quiet = (): World => { const w = createWorld(7, 'knight_sword', 'normal'); w.cheats.noSpawn = true; w.cheats.god = true; w.weapons.length = 0; return w; };
const run = (w: World, s: number): void => { for (let i = 0; i < s * 60; i++) { w.evN = 0; step(w, still); w.phase = 'playing'; w.pendingLevels = 0; w.chestQueue = 0; } };
const slay = (w: World, order: number): void => { const e = w.enemies.live.find((x) => x.alive && x.role === 'boss' && x.boss === order)!; e.bossRt!.grey = 0; hurtEnemy(w, e, 1e12, null, 0, 0, 0, 4); };
const alive = (w: World, order: number) => w.enemies.live.find((x) => x.alive && x.role === 'boss' && x.boss === order);
const stone = (v: number) => ({ x: 0, y: 0, r: 20, hp: 0, broken: true, kind: 'shrine' as const, bit: 0, flash: 0, v });

describe('雙生首領', () => {
  it('具名四組與輪替兩組相鄰、名字正確', () => {
    const nm = TWIN_PAIRS.map(([a, b]) => { let i = 0; while (rosterId(i) !== a) i++; expect(rosterId(i + 1)).toBe(b); expect(twinPartner(i)).toBe(i + 1); expect(twinPartner(i + 1)).toBe(-1); return bossName(i) + bossName(i + 1); });
    expect(nm).toEqual(['峻欽勁樺', '哨虞哨騎', '郡埕辛符', '陰嚎鷹橡', '枯藤老樹廚餘飛鳥', '逆編輯者空間行者']); expect(BOSSES[BOSSES.length - 1].id).toBe('yingxiang'); expect(BOSSES.length).toBe(30);
  });
  it('逾時依序以 50%、25% 復活，兩次後不再復活；獎勵只在真正擊敗時給', () => {
    const w = quiet(), a = 11; spawnTwins(w, a, 300, 0, -300, 0); expect(w.wave.bossesAlive).toBe(2); const hp = alive(w, a)!.maxHp;
    slay(w, a); expect(w.stats.bossKills).toBe(0); expect(w.twins[0].soul!.total).toBe(TWIN.window); run(w, TWIN.window - 0.5); expect(alive(w, a)).toBeUndefined(); run(w, 1);
    expect(alive(w, a)!.hp).toBeCloseTo(hp * 0.5, 3); expect(alive(w, a)!.maxHp).toBeCloseTo(hp, 3);
    slay(w, a + 1); run(w, TWIN.window + 0.5); expect(alive(w, a + 1)!.hp).toBeCloseTo(hp * 0.25 * (alive(w, a + 1)!.maxHp / hp), 3); expect(w.stats.bossKills).toBe(0);
    slay(w, a); expect(w.stats.bossKills).toBe(1); run(w, 30); expect(alive(w, a)).toBeUndefined(); slay(w, a + 1); expect(w.stats.bossKills).toBe(2); expect(w.twins.length).toBe(0); expect(w.wave.bossesAlive).toBe(0);
  });
  it('限時內擊殺另一位：兩位一起結算；殘魂狀態可存讀', () => {
    const w = quiet(); spawnTwins(w, 11, 300, 0, -300, 0); slay(w, 11); run(w, 5);
    const r = loadWorld(saveWorld(w)); expect(r.twins[0].soul!.left).toBeCloseTo(w.twins[0].soul!.left, 6);
    slay(r, 12); expect(r.stats.bossKills).toBe(2); expect(r.wave.defeated).toEqual([12, 11]); run(r, 30); expect(r.wave.bossesAlive).toBe(0);
  });
  it('靈魂系武器延長倒數，且有上限', () => {
    const w = quiet(); expect(soulHold(w)).toBe(0); grantWeapon(w, 'soul_lantern'); const one = soulHold(w); expect(one).toBeGreaterThan(0);
    spawnTwins(w, 11, 300, 0, -300, 0); slay(w, 11); expect(w.twins[0].soul!.total).toBe(TWIN.window + one);
    for (const d of WEAPONS) if (!d.fusesInto) grantWeapon(w, d.id); for (let k = 0; k < 5; k++) grantPassive(w, 'soul_ember'); expect(soulHold(w)).toBeLessThanOrEqual(TWIN.holdMax); expect(soulHold(w)).toBeGreaterThan(one);
  });
  it('波次會讓雙生同場並一次推進兩個序號', () => {
    const w = quiet(); w.cheats.noSpawn = false; w.wave.bossOrder = 11; w.wave.nextBoss = 5; run(w, 6); expect(w.wave.bossOrder).toBe(13); expect(w.wave.bossesAlive).toBe(2); expect(w.stats.bossTimes.length).toBe(2);
  });
});
describe('出王前吸經驗與提燈', () => {
  it('首領登場前三秒吸取全場經驗', () => {
    const w = quiet(); w.cheats.noSpawn = false; w.wave.nextBoss = 10; for (let i = 0; i < 20; i++) dropGem(w, 900 + i * 60, 900, 5);
    const far = (): number => w.gems.live.filter((g) => g.alive && g.state === 0 && g.y > 850).length; run(w, 10 - WAVES.vacuum - 0.2); expect(far()).toBeGreaterThan(0); expect(w.wave.bossesAlive).toBe(0);
    run(w, 0.4); expect(far()).toBe(0); expect(w.wave.bossesAlive).toBe(0); run(w, 2.9); expect(w.wave.bossesAlive).toBe(1); expect(w.wave.vacT).toBe(0);
  });
  it('提燈隨首領數增加、離場後收回，對多首領傷害更高', () => {
    const w = quiet(); grantWeapon(w, 'soul_lantern'); const n = w.weapons[0].s.count; run(w, 0.1); expect(w.companions.length).toBe(n);
    spawnBoss(w, 0, 260, 0); spawnBoss(w, 1, -260, 0); run(w, 0.1); expect(w.companions.length).toBe(n + 2); expect(new Set(w.companions.map((c) => c.slot)).size).toBe(n + 2);
    run(w, 4); for (const e of w.enemies.live) expect(e.hp).toBeLessThan(e.maxHp);
    slay(w, 0); run(w, 0.1); expect(w.companions.length).toBe(n + 1);
    for (let k = 1; k < 5; k++) grantWeapon(w, 'soul_lantern'); grantPassive(w, 'soul_ember'); expect(evolve(w, findWeapon(w, 'soul_lantern')!)).toBe(true); run(w, 0.1); expect(w.companions.length).toBe(w.weapons[0].s.count + 2);
  });
});
describe('三色符文石', () => {
  const idx = (id: RuneKind): number => RUNE_KINDS.indexOf(id);
  it('碰到才觸發，武器打不破', () => {
    const w = quiet(); let s: Crate | undefined; for (let x = 1; !s; x++) for (let y = -3; y < 3 && !s; y++) s = w.map.chunk(x, y).crates.find((c) => c.kind === 'shrine');
    hitCrates(w, s.x, s.y, 80, 1e9); expect(s.broken).toBe(false); w.player.x = s.x - 45; w.player.y = s.y; run(w, 0.05); expect(s.broken).toBe(false); w.player.x = s.x - 30; w.player.y = s.y; run(w, 0.05); expect(s.broken).toBe(true);
  });
  it('同一個位置重生的顏色不與上一顆用掉的相同，且不受其他位置影響；三種都會出現', () => {
    const m = new WorldMap(3), stones = (): Crate[] => { const l: Crate[] = []; for (let x = -9; x < 9; x++) for (let y = -9; y < 9; y++) for (const c of m.chunk(x, y).crates) if (c.kind === 'shrine') l.push(c); return l; }, kinds = new Set<string>(), used = new Map<string, number>(); let same = 0;
    for (let n = 0; n < 40; n++) { m.refreshRunes(n); const l = stones(); for (const c of l) { expect(c.v).not.toBe(used.get(c.x + ',' + c.y)); kinds.add(runeKindOf(c.v!)); } const t = l[n % 5], key = (c: Crate): string => c.x + ',' + c.y + ',' + c.v, others = (a: Crate[]): string[] => a.filter((c) => c.x !== t.x || c.y !== t.y).map(key), before = others(l); m.useRune(t.x, t.y, t.v!); used.set(t.x + ',' + t.y, t.v!); expect(others(stones())).toEqual(before); if (l.some((c) => c !== t && used.has(c.x + ',' + c.y) === false && c.v === t.v)) same++; }
    expect(kinds.size).toBe(3); expect(same).toBeGreaterThan(0);
  });
  it('符文石不在封印地的連線上，仍維持足夠數量；小地圖用的清單與實際區塊一致', () => {
    for (let seed = 1; seed < 40; seed++) {
      const m = new WorldMap(seed); let n = 0; const l: string[] = [];
      for (let x = -9; x < 9; x++) for (let y = -9; y < 9; y++) for (const c of m.chunk(x, y).crates) if (c.kind === 'shrine') { n++; l.push(`${c.x},${c.y},${c.v}`); for (const k of m.links) expect(segHitsBox(k, { x: c.x, y: c.y, hw: 40, hh: 40 }, 0)).toBe(false); }
      expect(n).toBeGreaterThan(20); expect(m.runesIn(-9 * 512, -9 * 512, 9 * 512 - 1, 9 * 512 - 1).map((q) => `${q.x},${q.y},${q.v}`).sort()).toEqual(l.sort());
    }
  });
  it('黃：等級等於目前最高、30 秒後歸還；期間正式取得從 Lv.1 開始', () => {
    const w = quiet(); grantWeapon(w, 'knight_sword'); for (let k = 0; k < 11; k++) grantWeapon(w, 'knight_sword'); for (let k = 0; k < 8; k++) grantPassive(w, 'might_crest');
    crateBroken(w, stone(idx('loan'))); const i = w.weapons.find((x) => x.temp)!, p = w.passives.find((x) => x.temp)!; expect(i.level).toBe(12); expect(i.evolved).toBe(true); expect(p.level).toBe(8); expect(i.def.evo.passive).toBe(p.id);
    expect(candidates(w).some((c) => c.c.id === i.id && c.c.isNew)).toBe(true); expect(candidates(w, true).some((c) => c.c.id === i.id)).toBe(false);
    const r = loadWorld(saveWorld(w)); expect(r.weapons.filter((x) => x.temp).length).toBe(1);
    grantWeapon(w, i.id); expect(findWeapon(w, i.id)!.level).toBe(1); expect(w.weapons.filter((x) => x.id === i.id).length).toBe(1); grantPassive(w, p.id); expect(w.passives.filter((x) => x.id === p.id)).toEqual([{ id: p.id, level: 1 }]);
    run(r, 29); expect(r.weapons.length).toBe(2); run(r, 2); expect(r.weapons.length).toBe(1); expect(r.passives.length).toBe(1); expect(r.loan).toBeNull();
  });
  it('綠：範圍與其他加成相乘、到期恢復', () => {
    const w = quiet();
    grantWeapon(w, 'fire_pot'); for (let k = 0; k < 25; k++) grantPassive(w, 'scroll_area'); const a = w.player.stats.areaMult, r = w.weapons[0].s.radius, d = w.player.stats.dmgMult; crateBroken(w, stone(idx('range')));
    expect(w.player.stats.areaMult).toBeCloseTo(a * 1.5, 6); expect(w.weapons[0].s.radius).toBeCloseTo(r * 1.5, 4); expect(w.player.stats.dmgMult).toBeCloseTo(d, 6);
    run(w, 30.2); expect(w.player.stats.areaMult).toBeCloseTo(a, 6);
  });
  it('紫：只要擊敗首腦就掉寶箱與經驗，小怪不必清；單機首腦速度是玩家基礎的 1.1 倍', () => {
    const w = quiet(); crateBroken(w, stone(idx('bounty'))); const l = w.enemies.live.filter((e) => e.bounty), lead = l.find((e) => e.bounty === 2)!; expect(l.length).toBe(11); expect(lead.speed).toBeCloseTo(PLAYER.speed * 1.1, 5); const chest = (): number => w.pickups.live.filter((p) => p.kind === 'chest').length;
    for (const e of l.slice(0, 3)) hurtEnemy(w, e, 1e12, null, 0, 0, 0, 4); expect(chest()).toBe(0); hurtEnemy(w, lead, 1e12, null, 0, 0, 0, 4); expect(chest()).toBe(1); expect(w.gems.live.reduce((a, g) => a + g.value, 0)).toBeGreaterThan(w.xpNext * 0.8); for (const e of l) if (e.alive) hurtEnemy(w, e, 1e12, null, 0, 0, 0, 4); expect(chest()).toBe(1);
  });
  it('借來的武器與被動不進傷害帳本，歸還後也不留紀錄', () => {
    const w = quiet(); grantWeapon(w, 'knight_sword').dmgDone = 50; crateBroken(w, stone(idx('loan'))); const t = w.weapons.find((x) => x.temp)!; t.dmgDone = 9999; expect(damageRows(w).map((r) => r.id)).toEqual(['knight_sword']); run(w, 31); expect(w.weapons.length).toBe(1); expect(w.retired.length).toBe(0); expect(damageRows(w).reduce((a, r) => a + r.dmg, 0)).toBeLessThan(9999);
  });
  it('擊殺首領：補滿閃現並顯示 3 秒指引', () => { const w = quiet(); w.player.blinkN = 0; hurtEnemy(w, spawnBoss(w, 0, 200, 0)!, 1e12, null, 0, 0, 0, 4); expect(w.player.blinkN).toBe(BLINK.max); expect(w.field.guideT - w.time).toBeCloseTo(3, 5); });
  it('每兩分鐘全部刷新', () => {
    const w = quiet(); let S = w.map.chunk(1, 0); for (let x = 1; !S.crates.some((c) => c.kind === 'shrine'); x++) for (let y = -3; y < 3; y++) if (w.map.chunk(x, y).crates.some((c) => c.kind === 'shrine')) S = w.map.chunk(x, y);
    w.map.breakCrate(S, S.crates[0]); w.time = RUNE_EVERY - 1; run(w, 0.5); expect(S.crates[0].broken).toBe(true); run(w, 1); expect(S.crates[0].broken).toBe(false);
  });
});
describe('掉落與拾取', () => {
  it('Lv.50 起經驗直接進帳，不再掉寶石', () => {
    const go = (lv: number): World => { const w = quiet(); w.level = lv; w.xpNext = 1e9; hurtEnemy(w, spawnEnemy(w, 'serf', 200, 0)!, 1e12, null, 0, 0, 0, 4); return w; };
    const a = go(49), b = go(50); expect(a.gems.count).toBe(1); expect(a.xp).toBe(0); expect(b.gems.count).toBe(0); expect(b.xp).toBeGreaterThan(0);
  });
  it('Lv.100 起不掉炸彈、雞腿減少三成', () => {
    const roll = (lv: number): Record<string, number> => { const w = quiet(), n: Record<string, number> = {}; w.level = lv; w.wave.nextChest = 1e9; for (let i = 0; i < 6000; i++) { w.level = lv; w.xp = 0; crateBroken(w, { ...stone(0), kind: 'crate' }); for (const p of w.pickups.live) { n[p.kind] = (n[p.kind] ?? 0) + 1; p.alive = false; } w.pickups.sweep((p) => p.alive); } return n; };
    const a = roll(99), b = roll(100); expect(a.bomb).toBeGreaterThan(300); expect(b.bomb ?? 0).toBe(0); expect(b.meat / a.meat).toBeGreaterThan(0.7); expect(b.meat / a.meat).toBeLessThan(0.95);
  });
  it('寶石拾取半徑 220、寶箱吸取距離 231', () => {
    const w = quiet(); dropGem(w, 210, 0, 1); dropGem(w, 0, 235, 1); dropPickup(w, 'chest', 0, -225); dropPickup(w, 'meat', 0, 100); run(w, 0.1); expect(w.gems.live.map((g) => g.state > 0)).toEqual([true, false]); expect(w.pickups.live.find((p) => p.kind === 'chest')!.y).toBeGreaterThan(-225); expect(w.pickups.live.find((p) => p.kind === 'meat')!.y).toBe(100);
  });
});
