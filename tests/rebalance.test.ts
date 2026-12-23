import { describe, expect, it } from 'vitest';
import { AREA, BOSS_SHOT, MOVE, PARRY, PLAYER, SUSTAIN, TRAITS } from '../src/config/balance';
import { PASSIVES, PASSIVE_CAP, PASSIVE_MAX, passiveCap, type PassiveId } from '../src/config/passives';
import { WEAPONS } from '../src/config/weapons';
import { clearShots, hurtEnemy, hurtPlayer, stun } from '../src/sim/combat';
import { createWorld, step } from '../src/sim/engine';
import { updateShots } from '../src/sim/enemyAttacks';
import { addXp, applyChoice, autoActive, candidates, damageRows, evolve, findPassive, findWeapon, grantPassive, grantWeapon, openChest, passiveChoice, settlePhase } from '../src/sim/progression';
import { loadWorld, saveWorld } from '../src/sim/saveState';
import { spawnBoss, spawnEnemy, spawnShot } from '../src/sim/spawn';
import type { World } from '../src/sim/world';
import { AutoSpeed } from '../src/ui/autoSpeed';
import { runUpload } from '../src/net/board';

const still = { mx: 0, my: 0, aim: false, ax: 1, ay: 0 };
const quiet = (): World => { const w = createWorld(7, 'knight_sword', 'normal'); w.cheats.noSpawn = true; return w; };
const CAPPED: PassiveId[] = ['swift_boots', 'quiver_haste', 'leech_fang', 'scroll_area', 'herb_poultice', 'phantom_cloak', 'stoic_seal', 'steel_cuirass'];
const plan = (list: string[], o = {}): NonNullable<World['auto']> => ({ on: true, list, healAt: 0.5, takeNew: true, others: true, reroll: true, banish: false, ...o });

describe('八件被動於超限 +30 封頂', () => {
  it('名單正確、升不過上限、顯示 MAX、不再進升級池與寶箱', () => {
    expect(PASSIVES.filter((p) => p.capped).map((p) => p.id).sort()).toEqual([...CAPPED].sort());
    const w = quiet();
    for (const id of CAPPED) for (let k = 0; k < 60; k++) grantPassive(w, id);
    for (const id of CAPPED) expect(findPassive(w, id)!.level).toBe(PASSIVE_MAX + PASSIVE_CAP);
    for (const own of [false, true]) expect(candidates(w, own).some((c) => CAPPED.includes(c.c.id as PassiveId))).toBe(false);
    for (let k = 0; k < 60; k++) { openChest(w, 5); for (const p of w.chest!.prizes) expect(CAPPED).not.toContain(p.choice.id); w.phase = 'playing'; }
    const q = quiet(); grantPassive(q, 'swift_boots'); q.passives[0].level = PASSIVE_MAX + PASSIVE_CAP - 1; expect(passiveChoice(q, 'swift_boots').tag).toContain('MAX');
  });
  it('漸近屬性取極限值、線性屬性凍結、不會免傷或負冷卻', () => {
    const w = quiet(); for (const id of CAPPED) for (let k = 0; k < 35; k++) grantPassive(w, id);
    for (const x of WEAPONS) if (!x.fusesInto) grantWeapon(w, x.id);
    const s = w.player.stats;
    expect(s.moveSpeed).toBeCloseTo(PLAYER.speed * (1 + MOVE.gain), 3); expect(s.areaMult).toBeCloseTo(1 + AREA.softMax, 3);
    expect(s.dodge).toBeCloseTo(TRAITS.dodgeMax, 5); expect(s.ccRes).toBeCloseTo(TRAITS.toughMax, 5); expect(s.armor).toBeCloseTo(SUSTAIN.armorMax, 5);
    expect(w.raw.haste).toBeCloseTo(0.09 * 35, 5); expect(s.haste).toBeLessThan(w.raw.haste);
    expect(s.iframe).toBeLessThan(0.9); expect(s.dodge).toBeLessThan(0.5);
    for (const i of w.weapons) { expect(i.s.cd, i.id).toBeGreaterThanOrEqual(0.08); expect(i.s.tick).toBeGreaterThan(0); expect(Number.isFinite(i.s.dmg)).toBe(true); }
    w.rng.next(); let hurt = 0; for (let k = 0; k < 200; k++) { w.player.hp = 100; w.player.iframe = 0; if (hurtPlayer(w, 20, 0, 0)) { hurt++; expect(w.player.hp).toBeLessThan(90); } } expect(hurt).toBeGreaterThan(120);
  });
  it('舊存檔超過上限的等級會自動收回，且新欄位補齊', () => {
    const w = quiet(); grantPassive(w, 'swift_boots'); spawnBoss(w, 0, 300, 0); w.passives[0].level = 130;
    const r = loadWorld(saveWorld(w).replace(/"(stunCd|kbFat|volT|shotT|parry|kbScale|shotHits|parried|volley)":[^,}]+,?/g, '').replace(/"heavy":(true|false),?/g, '').replace(/,}/g, '}'));
    grantPassive(r, 'swift_boots'); expect(r.passives[0].level).toBe(passiveCap('swift_boots'));
    for (let k = 0; k < 600; k++) { r.evN = 0; r.player.hp = 1e6; step(r, still); r.pendingLevels = 0; }
    expect(Number.isFinite(r.player.x + r.player.hp + r.parry)).toBe(true);
    for (const e of r.enemies.live) expect(Number.isFinite(e.x + e.hp + e.kbx + e.stunCd)).toBe(true);
  });
});
describe('首領飛行物與擋彈', () => {
  const ring = (w: World, n: number, boss: boolean): void => { const o = boss ? spawnBoss(w, 0, 900, 0)! : spawnEnemy(w, 'archer', 900, 0)!; for (let k = 0; k < n; k++) spawnShot(w, 'orb', w.player.x + 60, w.player.y, 0, 0, 10, o); };
  it('擋彈武器共用額度，擋不完一整波；鐘槌與黑洞擋不下首領重彈', () => {
    const w = quiet(); ring(w, 20, true);
    expect(clearShots(w, 0, 0, 400, false)).toBe(0);
    expect(clearShots(w, 0, 0, 400, true) + clearShots(w, 0, 0, 400, true)).toBe(Math.floor(PARRY.cap / PARRY.boss));
    const a = quiet(); ring(a, 20, false); expect(clearShots(a, 0, 0, 400, false)).toBe(PARRY.cap);
  });
  it('接觸無敵不會吃掉首領飛行物，但連續命中有間隔', () => {
    const w = quiet(), b = spawnBoss(w, 0, 900, 0)!; w.player.iframe = 5; const h = w.player.hp;
    spawnShot(w, 'orb', 0, 0, 0, 0, 5, b); spawnShot(w, 'orb', 0, 0, 0, 0, 5, b); updateShots(w, 1 / 60);
    expect(w.player.hp).toBeLessThan(h); expect(w.stats.shotHits).toBe(1); expect(w.player.shotT).toBe(BOSS_SHOT.icd);
  });
  it('站著不動會被首領飛行物打中', () => {
    const w = quiet(); w.weapons.length = 0; spawnBoss(w, 6, 420, 0);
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
    grantPassive(w, 'alchemist_oil'); const c = findWeapon(w, 'chrono_hourglass')!, t = findWeapon(w, 'siege_turret')!, s = findWeapon(w, 'twin_scythes')!;
    const e = spawnEnemy(w, 'heavy', 120, 0)!; e.hp = e.maxHp = 1e15; let on = 0, n = 0;
    for (let k = 0; k < 60 * 40; k++) {
      w.evN = 0; w.player.hp = 1e6; step(w, still); w.phase = 'playing';
      const z = w.zones.live.filter((q) => q.kind === 'chrono' && q.alive).length; if (z) on++; n++; expect(z).toBeLessThanOrEqual(c.s.count);
      expect(w.zones.live.filter((q) => q.kind === 'turret' && q.alive).length).toBeLessThanOrEqual(t.s.count + 1);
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
  it('只拿志願內的新裝備；志願全滿時不浪費升級', () => {
    const w = at50(plan(['knight_sword', 'might_crest']), 80); settlePhase(w);
    expect(w.weapons.map((i) => i.id)).toEqual(['knight_sword']); expect(w.passives.every((p) => p.id === 'might_crest')).toBe(true);
    const gained = findWeapon(w, 'knight_sword')!.level - 1 + (findPassive(w, 'might_crest')?.level ?? 0); expect(gained).toBe(80);
    const m = quiet(); m.weapons.length = 0; for (let k = 0; k < 35; k++) grantPassive(m, 'swift_boots'); m.level = 60; m.auto = plan(['swift_boots'], { reroll: false }); m.pendingLevels = 5; settlePhase(m);
    expect(findPassive(m, 'swift_boots')!.level).toBe(35); expect([...m.blessings.values()].reduce((a, b) => a + b, 0)).toBe(5);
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
