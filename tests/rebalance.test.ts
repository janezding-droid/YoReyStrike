import { describe, expect, it } from 'vitest';
import { AREA, BOSS_SHOT, MOVE, PARRY, PLAYER, SUSTAIN, TRAITS } from '../src/config/balance';
import { CAP_LEVEL, type PassiveId } from '../src/config/passives';
import { WEAPONS } from '../src/config/weapons';
import { clearShots, hurtEnemy, hurtPlayer, stun } from '../src/sim/combat';
import { createWorld, step } from '../src/sim/engine';
import { updateShots } from '../src/sim/enemyAttacks';
import { addXp, applyChoice, autoActive, candidates, damageRows, evolve, findPassive, findWeapon, grantPassive, grantWeapon, passiveChoice, refreshStats, settlePhase } from '../src/sim/progression';
import { loadWorld, saveWorld } from '../src/sim/saveState';
import { spawnBoss, spawnEnemy, spawnShot } from '../src/sim/spawn';
import type { World } from '../src/sim/world';
import { AutoSpeed } from '../src/ui/autoSpeed';
import { runUpload } from '../src/net/board';

const still = { mx: 0, my: 0, aim: false, ax: 1, ay: 0 };
const quiet = (): World => { const w = createWorld(7, 'knight_sword', 'normal'); w.cheats.noSpawn = true; return w; };
const CAPPED: PassiveId[] = ['swift_boots', 'quiver_haste', 'leech_fang', 'scroll_area', 'herb_poultice', 'phantom_cloak', 'stoic_seal', 'steel_cuirass'];
const plan = (list: string[], o = {}): NonNullable<World['auto']> => ({ on: true, list, healAt: 0.5, takeNew: true, others: true, reroll: true, banish: false, ...o });

describe('有上限的被動超限 +20 到頂', () => {
  it('到頂後離開升級池並顯示 MAX；屬性不超過極限，不會免傷或負冷卻', () => {
    const w = quiet(); for (const id of CAPPED) grantPassive(w, id);
    expect(passiveChoice(w, 'swift_boots').tag).toBe('Lv.2'); for (const p of w.passives) p.level = 24; expect(passiveChoice(w, 'swift_boots').tag).toBe('超限 +20（MAX）'); for (const p of w.passives) p.level = 400; refreshStats(w); for (const p of w.passives) expect(p.level).toBe(CAP_LEVEL); grantPassive(w, 'swift_boots'); expect(findPassive(w, 'swift_boots')!.level).toBe(CAP_LEVEL); for (const x of WEAPONS) if (!x.fusesInto) grantWeapon(w, x.id);
    expect(candidates(w, true).filter((c) => CAPPED.includes(c.c.id as PassiveId)).length).toBe(0);
    const s = w.player.stats;
    expect(s.moveSpeed).toBeLessThanOrEqual(PLAYER.speed * (1 + MOVE.cap[0]) + 1e-6); expect(s.areaMult).toBeLessThanOrEqual(1 + AREA.cap[0] + 1e-9);
    expect(s.dodge).toBeLessThanOrEqual(TRAITS.dodge[0]); expect(s.ccRes).toBeLessThanOrEqual(TRAITS.tough[0]); expect(s.armor).toBeLessThanOrEqual(SUSTAIN.armor[0]);
    expect(s.iframe).toBeLessThan(0.9);
    for (const i of w.weapons) { expect(i.s.cd, i.id).toBeGreaterThanOrEqual(0.08); expect(i.s.tick).toBeGreaterThan(0); expect(Number.isFinite(i.s.dmg)).toBe(true); }
    w.ward = 0; w.wardAt = 1e9; w.rng.next(); let hurt = 0; for (let k = 0; k < 200; k++) { w.player.hp = 100; w.player.iframe = 0; if (hurtPlayer(w, 20, 0, 0)) { hurt++; expect(w.player.hp).toBeLessThan(94); } } expect(hurt).toBeGreaterThan(120);
  });
  it('押注單一被動不划算：同樣 240 級，分散給六件的火力高於全押一件；聖杯堆不出五千血', () => {
    const dps = (ids: PassiveId[]): number => { const w = quiet(); for (const id of ids) grantPassive(w, id); for (const p of w.passives) p.level = 240 / ids.length; grantWeapon(w, 'knight_sword'); const s = w.player.stats, i = w.weapons[0]; return ((i.s.dmg * i.s.count) / i.s.cd) * (1 + Math.min(1, s.critRate) * (s.critMult - 1) + Math.max(0, s.critRate - 1)) * (1 + s.bossDmg) * (1 + s.ex.fresh); };
    const spread = dps(['might_crest', 'quiver_haste', 'eagle_eye', 'giant_slayer', 'dawn_paint', 'scroll_area']); for (const id of ['might_crest', 'quiver_haste', 'eagle_eye'] as const) expect(spread, id).toBeGreaterThan(dps([id]) * 1.5);
    const c = quiet(); grantPassive(c, 'vital_chalice'); c.passives[0].level = 1500; grantPassive(c, 'might_crest'); expect(c.player.stats.maxHp).toBeLessThan(1200);
  });
  it('舊存檔的新欄位會補齊', () => {
    const w = quiet(); grantPassive(w, 'swift_boots'); spawnBoss(w, 0, 300, 0); w.passives[0].level = 130;
    const r = loadWorld(saveWorld(w).replace(/"(stunCd|kbFat|volT|shotT|parry|kbScale|shotHits|parried|volley)":[^,}]+,?/g, '').replace(/"heavy":(true|false),?/g, '').replace(/,}/g, '}'));
    grantPassive(r, 'swift_boots'); expect(r.passives[0].level).toBe(CAP_LEVEL);
    for (let k = 0; k < 600; k++) { r.evN = 0; r.player.hp = 1e6; step(r, still); r.pendingLevels = 0; }
    expect(Number.isFinite(r.player.x + r.player.hp + r.weapons.reduce((a, i) => a + (i.parry ?? 0), 0))).toBe(true);
    for (const e of r.enemies.live) expect(Number.isFinite(e.x + e.hp + e.kbx + e.stunCd)).toBe(true);
  });
});
describe('首領飛行物與擋彈', () => {
  const ring = (w: World, n: number, boss: boolean): void => { const o = boss ? spawnBoss(w, 0, 900, 0)! : spawnEnemy(w, 'archer', 900, 0)!; for (let k = 0; k < n; k++) spawnShot(w, 'orb', w.player.x + 60, w.player.y, 0, 0, 10, o); };
  it('每把擋彈武器各有額度，單獨一把擋不完一整波；擋首領都耗兩倍；石柱光壁的額度是兩倍', () => {
    const w = quiet(); const a0 = grantWeapon(w, 'holy_shield'), b0 = grantWeapon(w, 'bastion_wave'), c0 = grantWeapon(w, 'sanctum_pillar'); ring(w, 40, true); const n = Math.floor(PARRY.cap / PARRY.boss);
    expect(clearShots(w, a0, 0, 0, 400) + clearShots(w, a0, 0, 0, 400)).toBe(n); expect(clearShots(w, b0, 0, 0, 400)).toBe(n); expect(clearShots(w, c0, 0, 0, 400)).toBe(n * PARRY.wall);
    const a = quiet(), i = grantWeapon(a, 'holy_shield'); ring(a, 20, false); expect(clearShots(a, i, 0, 0, 400)).toBe(PARRY.cap);
  });
  it('接觸無敵不會吃掉首領飛行物，但連續命中有間隔', () => {
    const w = quiet(), b = spawnBoss(w, 0, 900, 0)!; w.player.iframe = 5; const h = w.player.hp;
    spawnShot(w, 'orb', 0, 0, 0, 0, 5, b); spawnShot(w, 'orb', 0, 0, 0, 0, 5, b); updateShots(w, 1 / 60);
    expect(w.player.hp).toBeLessThan(h); expect(w.stats.shotHits).toBe(1); expect(w.player.shotT).toBe(BOSS_SHOT.icd);
  });
  it('站著不動會被首領飛行物打中', () => {
    const w = quiet(); w.weapons.length = 0; spawnBoss(w, 8, 420, 0);
    for (let k = 0; k < 60 * 25; k++) { w.evN = 0; w.player.hp = 100; step(w, still); w.phase = 'playing'; }
    expect(w.stats.shotHits).toBeGreaterThan(5);
  });
});
describe('控場與膨脹控管', () => {
  it('暈眩後有免疫期、連續擊退會疲勞、擊退設定生效', () => {
    const w = quiet(), e = spawnEnemy(w, 'heavy', 200, 0)!; stun(e, 0.5); expect(e.stunT).toBeGreaterThan(0); e.stunT = 0; stun(e, 2); expect(e.stunT).toBe(0);
    const push = (s: number): number => { const v = quiet(); v.kbScale = s; const f = spawnEnemy(v, 'serf', 200, 0)!; f.hp = f.maxHp = 1e9; hurtEnemy(v, f, 1, null, 200, 1, 0, 4); return f.kbx; };
    expect(push(0)).toBe(0); expect(push(0.5) / push(1)).toBeCloseTo(0.5, 5);
    const f = spawnEnemy(w, 'serf', 200, 0)!; f.hp = f.maxHp = 1e9; const a: number[] = []; for (let k = 0; k < 4; k++) { f.kbx = 0; hurtEnemy(w, f, 1, null, 300, 1, 0, 4); a.push(f.kbx); } expect(a[3]).toBeLessThan(a[0] * 0.5);
  });
  it('沙鐘同時只有一組且有空窗；弩塔與飛鐮不無限重疊', () => {
    const w = quiet(); for (let k = 0; k < 35; k++) { grantPassive(w, 'quiver_haste'); grantPassive(w, 'alchemist_oil'); }
    for (const id of ['chrono_hourglass', 'siege_turret', 'twin_scythes'] as const) { const i = grantWeapon(w, id); i.level = 5; const p = i.def.evo.passive!; if (!findPassive(w, p)) grantPassive(w, p); evolve(w, i); i.level = 80; }
    grantPassive(w, 'alchemist_oil'); const c = findWeapon(w, 'chrono_hourglass')!, s = findWeapon(w, 'twin_scythes')!;
    const e = spawnEnemy(w, 'heavy', 120, 0)!; e.hp = e.maxHp = 1e15; let on = 0, n = 0;
    for (let k = 0; k < 60 * 40; k++) {
      w.evN = 0; w.player.hp = 1e6; step(w, still); w.phase = 'playing';
      const z = w.zones.live.filter((q) => q.kind === 'chrono' && q.alive).length; if (z) on++; n++; expect(z).toBeLessThanOrEqual(c.s.count);
      expect(w.zones.live.filter((q) => q.kind === 'turret' && q.alive).length).toBeLessThanOrEqual(15);
      expect(w.projectiles.live.filter((q) => q.src === s && q.alive).length).toBeLessThanOrEqual(s.s.count * 4);
    }
    expect(on / n).toBeLessThan(0.7); expect(on).toBeGreaterThan(0);
  });
});
describe('DPS 統計', () => {
  it('各武器 DPS 相加等於總 DPS（含較晚取得與已合體的武器）', () => {
    const w = quiet(); w.time = 600; w.stats.bossTime = 200; w.weapons[0].dmgDone = 6000; w.weapons[0].bossDmg = 1000;
    const a = grantWeapon(w, 'scout_falcon'), b = grantWeapon(w, 'phantom_knight'); a.level = b.level = 5; a.dmgDone = 9000; a.bossDmg = 500; b.dmgDone = 3000; b.bossDmg = 700; b.gotAt = 590; evolve(w, a); w.time = 1200;
    const u = runUpload(w)!; expect(u.ld!.length).toBe(3);
    expect(u.ld!.reduce((s, x) => s + x.dps, 0)).toBeCloseTo(u.dps!, 0); expect(u.ld!.reduce((s, x) => s + x.bdps, 0)).toBeCloseTo(u.bdps!, 0);
    expect(damageRows(w).find((r) => r.id === 'phantom_knight')!.dps).toBeCloseTo(3000 / 1200, 5);
  });
});
describe('依志願自動升級', () => {
  const at50 = (a: World['auto'], n = 1): World => { const w = quiet(); w.level = 50; w.auto = a; w.pendingLevels = n; return w; };
  it('未滿 50 級或關閉時維持手動；滿 50 級不彈窗並提示', () => {
    const lo = at50(plan(['knight_sword'])); lo.level = 49; settlePhase(lo); expect(lo.phase).toBe('levelup');
    const off = at50(plan([], { on: false })); expect(autoActive(off)).toBe(false); settlePhase(off); expect(off.phase).toBe('levelup');
    const w = at50(plan(['knight_sword', 'might_crest']), 5); w.evN = 0; settlePhase(w);
    expect(w.phase).toBe('playing'); expect(w.pendingLevels).toBe(0); expect(w.events.slice(0, w.evN).filter((e) => e.type === 'autoUp').length).toBe(5);
  });
  it('只拿志願內的新裝備；志願沒出現時改投其他，不浪費升級', () => {
    const w = at50(plan(['knight_sword', 'might_crest']), 80); settlePhase(w);
    expect(w.weapons.map((i) => i.id)).toEqual(['knight_sword']); expect(w.passives.every((p) => p.id === 'might_crest')).toBe(true);
    const gained = findWeapon(w, 'knight_sword')!.level - 1 + (findPassive(w, 'might_crest')?.level ?? 0); expect(gained + [...w.blessings.values()].reduce((a, b) => a + b, 0)).toBe(80);
  });
  it('低血量優先回血 50%；一律不拿新裝備時欄位不增加', () => {
    const w = at50(plan(['might_crest'])); w.player.hp = 40; settlePhase(w); expect(w.player.hp).toBe(90); expect(w.passives.length).toBe(0);
    const n = at50(plan(['might_crest'], { takeNew: false }), 30); settlePhase(n); expect(n.passives.length).toBe(0); expect(n.weapons.length).toBe(1);
  });
  it('自動排除會用掉排除次數，且只排除志願外的新裝備', () => {
    const w = at50(plan(['knight_sword'], { banish: true }), 10); settlePhase(w); expect(w.banishes).toBe(0); expect(w.banished.has('knight_sword')).toBe(false); expect(w.banished.size).toBe(3);
  });
  it('一般遊玩流程升過 50 級不會卡住', () => {
    const w = quiet(); w.auto = plan(['knight_sword']); w.level = 48; addXp(w, 1e6); let g = 0;
    while (w.phase === 'playing' && w.pendingLevels > 0 && g++ < 5) step(w, still);
    if (w.phase === 'levelup') { applyChoice(w, w.choices[0]); w.phase = 'playing'; } settlePhase(w); expect(w.pendingLevels).toBe(0); expect(w.phase).toBe('playing');
  });
});
describe('自動回到 1 倍速', () => {
  it('首領在場降速，清空後恢復', () => { const s = new AutoSpeed(); s.set(3); s.update(0.1, 1, 1); expect(s.speed).toBe(1); s.update(0.1, 0, 1); expect(s.speed).toBe(3); });
  it('低血量降速，回到 70% 以上超過 5 秒才恢復', () => {
    const s = new AutoSpeed(); s.set(2); s.update(1, 0, 0.5); expect(s.speed).toBe(1); s.update(4, 0, 0.8); expect(s.speed).toBe(1); s.update(1, 0, 0.6); s.update(4, 0, 0.8); expect(s.speed).toBe(1); s.update(1.5, 0, 0.8); expect(s.speed).toBe(2);
  });
  it('期間手動改過就尊重最新設定，下次事件才再介入；可關閉', () => {
    const s = new AutoSpeed(); s.set(3); s.update(0.1, 1, 1); s.set(2); s.update(0.1, 1, 0.4); expect(s.speed).toBe(2); s.update(0.1, 0, 0.4); expect(s.speed).toBe(2); s.update(0.1, 0, 1); s.update(6, 0, 1); expect(s.speed).toBe(2); s.update(0.1, 1, 1); expect(s.speed).toBe(1);
    const t = new AutoSpeed(false); t.set(3); t.update(0.1, 2, 0.1); expect(t.speed).toBe(3);
  });
});
