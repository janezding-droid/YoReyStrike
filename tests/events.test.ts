import { describe, expect, it } from 'vitest';
import { CIRCLE, RUNE_EVERY, RUNE_FNS, runeKindOf } from '../src/config/biomes';
import { BOSSES, TWIN, TWIN_PAIRS } from '../src/config/bosses';
import { WAVES } from '../src/config/waves';
import { WEAPONS } from '../src/config/weapons';
import { hitCrates, hurtEnemy } from '../src/sim/combat';
import { createWorld, step } from '../src/sim/engine';
import { crateBroken, dropGem } from '../src/sim/loot';
import { WorldMap } from '../src/sim/mapGen';
import { candidates, evolve, grantPassive, grantWeapon, findWeapon, refreshStats } from '../src/sim/progression';
import { loadWorld, saveWorld } from '../src/sim/saveState';
import { spawnBoss } from '../src/sim/spawn';
import { soulHold, spawnTwins, twinPartner } from '../src/sim/twins';
import type { World } from '../src/sim/world';

const still = { mx: 0, my: 0, aim: false, ax: 1, ay: 0 };
const quiet = (): World => { const w = createWorld(7, 'knight_sword', 'normal'); w.cheats.noSpawn = true; w.cheats.god = true; w.weapons.length = 0; return w; };
const run = (w: World, s: number): void => { for (let i = 0; i < s * 60; i++) { w.evN = 0; step(w, still); w.phase = 'playing'; w.pendingLevels = 0; w.chestQueue = 0; } };
const slay = (w: World, order: number): void => { const e = w.enemies.live.find((x) => x.alive && x.role === 'boss' && x.boss === order)!; e.bossRt!.grey = 0; hurtEnemy(w, e, 1e12, null, 0, 0, 0, 4); };
const alive = (w: World, order: number) => w.enemies.live.find((x) => x.alive && x.role === 'boss' && x.boss === order);
const stone = (v: number) => ({ x: 0, y: 0, r: 20, hp: 0, broken: true, kind: 'shrine' as const, bit: 0, flash: 0, v });

describe('雙生首領', () => {
  it('四組相鄰、名字正確、陰嚎＋鷹橡壓軸', () => {
    const nm = TWIN_PAIRS.map(([a, b]) => { const i = BOSSES.findIndex((x) => x.id === a); expect(BOSSES[i + 1].id).toBe(b); expect(twinPartner(i)).toBe(i + 1); expect(twinPartner(i + 1)).toBe(-1); return BOSSES[i].name + BOSSES[i + 1].name; });
    expect(nm).toEqual(['峻欽勁樺', '哨虞哨騎', '郡埕辛符', '陰嚎鷹橡']); expect(BOSSES[BOSSES.length - 1].id).toBe('yingxiang'); expect(BOSSES.length).toBe(30);
  });
  it('逾時依序以 50%、25% 復活，兩次後不再復活；獎勵只在真正擊敗時給', () => {
    const w = quiet(), a = 9; spawnTwins(w, a, 300, 0, -300, 0); expect(w.wave.bossesAlive).toBe(2); const hp = alive(w, a)!.maxHp;
    slay(w, a); expect(w.stats.bossKills).toBe(0); expect(w.twins[0].soul!.total).toBe(TWIN.window); run(w, TWIN.window - 0.5); expect(alive(w, a)).toBeUndefined(); run(w, 1);
    expect(alive(w, a)!.hp).toBeCloseTo(hp * 0.5, 3); expect(alive(w, a)!.maxHp).toBeCloseTo(hp, 3);
    slay(w, a + 1); run(w, TWIN.window + 0.5); expect(alive(w, a + 1)!.hp).toBeCloseTo(hp * 0.25 * (alive(w, a + 1)!.maxHp / hp), 3); expect(w.stats.bossKills).toBe(0);
    slay(w, a); expect(w.stats.bossKills).toBe(1); run(w, 30); expect(alive(w, a)).toBeUndefined(); slay(w, a + 1); expect(w.stats.bossKills).toBe(2); expect(w.twins.length).toBe(0); expect(w.wave.bossesAlive).toBe(0);
  });
  it('限時內擊殺另一位：兩位一起結算；殘魂狀態可存讀', () => {
    const w = quiet(); spawnTwins(w, 9, 300, 0, -300, 0); slay(w, 9); run(w, 5);
    const r = loadWorld(saveWorld(w)); expect(r.twins[0].soul!.left).toBeCloseTo(w.twins[0].soul!.left, 6);
    slay(r, 10); expect(r.stats.bossKills).toBe(2); expect(r.wave.defeated).toEqual([10, 9]); run(r, 30); expect(r.wave.bossesAlive).toBe(0);
  });
  it('靈魂系武器延長倒數，且有上限', () => {
    const w = quiet(); expect(soulHold(w)).toBe(0); grantWeapon(w, 'soul_lantern'); const one = soulHold(w); expect(one).toBeGreaterThan(0);
    spawnTwins(w, 9, 300, 0, -300, 0); slay(w, 9); expect(w.twins[0].soul!.total).toBe(TWIN.window + one);
    for (const d of WEAPONS) if (!d.fusesInto) grantWeapon(w, d.id); for (let k = 0; k < 5; k++) grantPassive(w, 'soul_ember'); expect(soulHold(w)).toBeLessThanOrEqual(TWIN.holdMax); expect(soulHold(w)).toBeGreaterThan(one);
  });
  it('波次會讓雙生同場並一次推進兩個序號', () => {
    const w = quiet(); w.cheats.noSpawn = false; w.wave.bossOrder = 9; w.wave.nextBoss = 5; run(w, 6); expect(w.wave.bossOrder).toBe(11); expect(w.wave.bossesAlive).toBe(2); expect(w.stats.bossTimes.length).toBe(2);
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
describe('符文石', () => {
  const idx = (id: string): number => RUNE_FNS.findIndex((f) => f.id === id);
  it('碰到才觸發，武器打不破；每種增益都有效', () => {
    const w = quiet(); let s = w.map.chunk(1, 0).crates.find((c) => c.kind === 'shrine'); for (let x = 2; !s; x++) s = w.map.chunk(x, 0).crates.find((c) => c.kind === 'shrine');
    hitCrates(w, s.x, s.y, 80, 1e9); expect(s.broken).toBe(false); w.player.x = s.x - 45; w.player.y = s.y; run(w, 0.05); expect(s.broken).toBe(false); w.player.x = s.x - 30; w.player.y = s.y; run(w, 0.05); expect(s.broken).toBe(true);
    const got = (id: string): World => { const q = quiet(); crateBroken(q, stone(idx(id))); return q; };
    for (const k of ['fury', 'gale', 'thorn']) expect(got(k).shrine).toBe(k); expect(got('aegis').ward).toBeGreaterThan(0); expect(got('loan').loan).not.toBeNull(); expect(got('school').resonance).not.toBeNull();
  });
  it('新出現的功能不與前兩個重複', () => {
    const m = new WorldMap(3); let prev: number[] = [];
    for (let n = 0; n < 60; n++) {
      m.refreshRunes(n); const seen: number[] = []; for (let x = -6; x < 6; x++) for (const c of m.chunk(x, 2).crates) if (c.kind === 'shrine') seen.push(c.v!);
      for (const v of seen) expect(prev).not.toContain(v); if (seen.length) { m.useRune(seen[0]); prev = m.runeHist.slice(); for (let x = -6; x < 6; x++) for (const c of m.chunk(x, 2).crates) if (c.kind === 'shrine') expect(prev).not.toContain(c.v); }
    }
  });
  it('借武：等級等於目前最高、25 秒後歸還；期間正式取得從 Lv.1 開始', () => {
    const w = quiet(); grantWeapon(w, 'knight_sword'); for (let k = 0; k < 11; k++) grantWeapon(w, 'knight_sword'); for (let k = 0; k < 8; k++) grantPassive(w, 'might_crest');
    crateBroken(w, stone(idx('loan'))); const i = w.weapons.find((x) => x.temp)!, p = w.passives.find((x) => x.temp)!; expect(i.level).toBe(12); expect(i.evolved).toBe(true); expect(p.level).toBe(8); expect(i.def.evo.passive).toBe(p.id);
    expect(candidates(w).some((c) => c.c.id === i.id && c.c.isNew)).toBe(true); expect(candidates(w, true).some((c) => c.c.id === i.id)).toBe(false);
    const r = loadWorld(saveWorld(w)); expect(r.weapons.filter((x) => x.temp).length).toBe(1);
    grantWeapon(w, i.id); expect(findWeapon(w, i.id)!.level).toBe(1); expect(w.weapons.filter((x) => x.id === i.id).length).toBe(1); grantPassive(w, p.id); expect(w.passives.filter((x) => x.id === p.id)).toEqual([{ id: p.id, level: 1 }]);
    run(w, 26); expect(findWeapon(w, i.id)!.level).toBe(1); run(r, 26); expect(r.weapons.length).toBe(1); expect(r.passives.length).toBe(1); expect(r.loan).toBeNull();
  });
  it('共鳴：三件與五件增益對任何武器生效，到期恢復', () => {
    const w = quiet(); grantWeapon(w, 'knight_sword'); grantWeapon(w, 'fire_pot'); const a = w.weapons.map((i) => i.s.dmg); w.resonance = { id: 'throw', lv: 5, until: w.time + 25 }; refreshStats(w);
    w.weapons.forEach((i, k) => expect(i.s.dmg).toBeGreaterThan(a[k] * 1.1)); expect(w.sets.throw.tier).toBe(2); run(w, 26); w.weapons.forEach((i, k) => expect(i.s.dmg).toBeCloseTo(a[k], 6));
  });
  it('審判法陣持續傷害範圍內敵人後消失', () => {
    const w = quiet(); w.player.x = 2000; crateBroken(w, stone(idx('circle'))); const b = spawnBoss(w, 0, 0, 0)!; b.speed = 0; run(w, 1); expect(b.hp).toBeLessThan(b.maxHp); run(w, CIRCLE.dur); expect(w.circles.length).toBe(0);
  });
  it('召戰首腦倒下必得寶箱或大量經驗', () => {
    let chest = 0, xp = 0; for (let s = 0; s < 24; s++) { const w = quiet(); for (let k = 0; k < s; k++) w.rng.next(); crateBroken(w, stone(idx('bounty'))); expect(w.enemies.count).toBe(11); const e = w.enemies.live.find((x) => x.bounty === 2)!; hurtEnemy(w, e, 1e12, null, 0, 0, 0, 4); if (w.pickups.live.some((p) => p.kind === 'chest')) chest++; else if (w.gems.live.reduce((a, g) => a + g.value, 0) > w.xpNext * 0.8) xp++; }
    expect(chest).toBeGreaterThan(4); expect(xp).toBeGreaterThan(4); expect(chest + xp).toBe(24);
  });
  it('每兩分鐘全部刷新；三種外觀都會出現', () => {
    const w = quiet(); let cx = 1; while (!w.map.chunk(cx, 0).crates.some((c) => c.kind === 'shrine')) cx++;
    const S = w.map.chunk(cx, 0); w.map.breakCrate(S, S.crates[0]); w.time = RUNE_EVERY - 1; run(w, 0.5); expect(w.map.chunk(cx, 0).crates[0].broken).toBe(true); run(w, 1); expect(w.map.chunk(cx, 0).crates[0].broken).toBe(false);
    const kinds = new Set<string>(), m = new WorldMap(3); for (let e = 0; e < 40; e++) { m.refreshRunes(e); for (let x = -9; x < 9; x++) for (const c of m.chunk(x, 2).crates) if (c.kind === 'shrine') kinds.add(runeKindOf(c.v!)); } expect(kinds.size).toBe(3);
  });
});
