import { describe, expect, it } from 'vitest';
import { BOSSES, GREY, TWIN, TWIN_PAIRS } from '../src/config/bosses';
import { LEGEND, LEGEND_FX, LEGENDS } from '../src/config/legends';
import { hurtEnemy, hurtPlayer } from '../src/sim/combat';
import type { Enemy } from '../src/sim/contracts';
import { createWorld, step } from '../src/sim/engine';
import { platePos, plate } from '../src/sim/legends';
import { WorldMap } from '../src/sim/mapGen';
import { grantWeapon, refreshStats } from '../src/sim/progression';
import { loadWorld, saveWorld } from '../src/sim/saveState';
import { candidates, grantPassive } from '../src/sim/progression';
import { bySchool, schoolOf } from '../src/config/schools';
import { WEAPONS } from '../src/config/weapons';
import { quickLines, ratio } from '../src/ui/schoolUi';
import { spawnBoss, spawnEnemy, spawnHazard, spawnShot, spawnLegend, spawnTelegraph } from '../src/sim/spawn';
import { spawnTwins } from '../src/sim/twins';
import { nearestEnemy } from '../src/sim/targeting';
import type { World } from '../src/sim/world';
import { expired, GRACE_MS, newest } from '../src/net/version';

const still = { mx: 0, my: 0, aim: false, ax: 1, ay: 0 }, walk = { ...still, mx: 1 };
const quiet = (): World => { const w = createWorld(7, 'knight_sword', 'normal'); w.cheats.noSpawn = true; w.cheats.god = true; w.weapons.length = 0; return w; };
const run = (w: World, s: number, inp = still, each?: () => void): void => { for (let i = 0; i < s * 60; i++) { w.evN = 0; step(w, inp); each?.(); w.phase = 'playing'; w.pendingLevels = 0; w.chestQueue = 0; } };
const wake = (id: string, w = quiet()): { w: World; e: Enemy } => { const i = LEGENDS.findIndex((x) => x.id === id), j = w.map.sites.findIndex((x) => x.state === 0), s = w.map.sites[j]; s.i = i; s.state = 1; w.player.x = w.player.px = s.x + 150; w.player.y = w.player.py = s.y; return { w, e: spawnLegend(w, i, j, s.x, s.y)! }; };

describe('封印與解封', () => {
  it('封印地數量約為符文石的八分之一、七種都會出現、場地淨空；地面刻線兩端都是封印地', () => {
    let site = 0, rune = 0; const kinds = new Set<number>();
    for (let seed = 1; seed < 9; seed++) { const m = new WorldMap(seed); for (let cy = -40; cy < 40; cy++) for (let cx = -40; cx < 40; cx++) { const c = m.chunk(cx, cy), q = m.sites.find((x) => x.cx === cx && x.cy === cy); if (q) { site++; kinds.add(q.i); expect(c.obstacles.length + c.crates.length).toBe(0); } else if (c.crates.some((k) => k.kind === 'shrine')) rune++; } }
    expect(rune / site).toBeGreaterThan(6.8); expect(rune / site).toBeLessThan(9.4); expect(kinds.size).toBe(7);
    const m = new WorldMap(5); expect(m.links.length).toBeGreaterThan(3); for (const l of m.links) for (const [x, y] of [[l.ax, l.ay], [l.bx, l.by]]) { m.chunk(Math.floor(x / 512), Math.floor(y / 512)); expect(m.sites.some((q) => q.x === x && q.y === y)).toBe(true); }
    // 同一座封印地的內容與走法無關
    const p = new WorldMap(5), q = new WorldMap(5); q.scan(9000, -4000); q.scan(0, 0); expect(q.links).toEqual(p.links); for (const x of p.sites) expect(q.sites.find((y) => y.cx === x.cx && y.cy === x.cy)).toEqual(x);
  }, 60000);
  it('踩滿八塊才解封，且不延後常規首領', () => {
    const w = quiet(), s = w.map.sites[0]; w.wave.nextBoss = 500;
    for (let k = 0; k < LEGEND.plates; k++) { expect(s.state).toBe(0); platePos(s, k); w.player.x = plate.x; w.player.y = plate.y; run(w, 0.05); }
    expect(s.state).toBe(3); run(w, LEGEND.wake + 0.1); expect(s.state).toBe(1); expect(w.wave.legendsAlive).toBe(1); expect(w.wave.bossesAlive).toBe(0); expect(w.wave.nextBoss).toBe(500);
  });
  it('生命為一般首領 2 倍、二階後 2.5 倍；擊敗給三個寶箱並化為符文石陣，可存讀', () => {
    const w = quiet(); w.wave.bossOrder = 1; const ref = spawnBoss(w, 0, 900, 0)!; let e = wake('doctor', w).e; expect(e.maxHp / (ref.maxHp / BOSSES[0].hpMul)).toBeCloseTo(2, 5);
    const r = loadWorld(saveWorld(w)); expect(r.enemies.live.find((x) => x.bossRt?.lg)!.bossRt!.def).toBe(LEGENDS[1]); run(r, 3);
    hurtEnemy(w, e, 1e12, null, 0, 0, 0, 4); expect(w.pickups.live.filter((p) => p.kind === 'chest').length).toBe(3); expect(w.wave.legendsAlive).toBe(0);
    const s = w.map.sites.find((x) => x.state === 2)!; expect(s.i).toBe(1); expect(w.map.chunk(s.cx, s.cy).crates.filter((c) => c.kind === 'shrine').length).toBe(LEGEND.runeStones);
    const q = quiet(); q.wave.bossOrder = BOSSES.length + 1; const b2 = spawnBoss(q, BOSSES.length, 900, 0)!; e = wake('editor', q).e; expect(e.maxHp / (b2.maxHp / BOSSES[0].hpMul)).toBeCloseTo(2.5, 5);
  });
});
describe('紅藍技能', () => {
  it('藍技能：站定不受傷、移動受到與紅技能相同的傷害', () => {
    const hit = (blue: boolean, inp: typeof still): number => { const w = quiet(); w.cheats.god = false; const hp = w.player.hp, t = spawnTelegraph(w, 'circle', 0, 0, 0, 400, 0, 0.2, 20, null)!; t.blue = blue; run(w, 0.4, inp); return hp - w.player.hp; };
    expect(hit(true, still)).toBe(0); expect(hit(true, walk)).toBeCloseTo(hit(false, walk), 1); expect(hit(true, walk)).toBeGreaterThan(5); expect(hit(false, still)).toBeGreaterThan(5);
    for (const inp of [still, walk]) { const w = quiet(); w.cheats.god = false; const h = spawnHazard(w, 'bar', -200, 0, 40, 3, 20, null)!; h.blue = true; h.arm = 0.2; h.ang = Math.PI / 2; h.len = 900; h.vx = 400; run(w, 2, inp); expect(w.player.hp < w.player.stats.maxHp).toBe(inp === walk); }
  });
  it('七位都會輪流施放紅、藍技能，且藍技能期間不出紅技能', () => {
    for (const D of LEGENDS) {
      const { w, e } = wake(D.id); let red = 0, blue = 0, was = false, bad = 0;
      run(w, 40, still, () => { e.hp = Math.max(e.hp, e.maxHp * 0.6); const rt = e.bossRt!, b = rt.lg!.blueT > 0; if (rt.skill) red++; if (b && !was) blue++; if (b && (rt.skill || w.shots.live.some((s) => s.alive && s.ownerUid === e.uid) || w.telegraphs.live.some((t) => t.alive && !t.blue && t.ownerUid === e.uid))) bad++; was = b; w.player.x = e.x + 180; w.player.y = e.y; });
      expect(red, D.name).toBeGreaterThan(100); expect(blue, D.name).toBeGreaterThan(1); expect(bad, D.name).toBe(0);
    }
  }, 60000);
});
describe('專屬機制', () => {
  it('枯藤老樹：不移動；離開兩個畫面脫戰且不回血，回來再戰', () => {
    const { w, e } = wake('tree'), x = e.x; e.hp *= 0.7; const hp = e.hp; run(w, 3); expect(Math.abs(e.x - x)).toBeLessThan(1); w.player.x = w.player.px = e.x + w.view.hw * 4 + 60; run(w, 1); expect(e.bossRt!.lg!.fight).toBe(false); expect(w.wave.legendsAlive).toBe(0); expect(e.hp).toBe(hp); expect(e.x).toBeCloseTo(x, 0);
    w.player.x = w.player.px = e.x + 300; run(w, 0.1); expect(e.bossRt!.lg!.fight).toBe(true); expect(w.wave.legendsAlive).toBe(1);
  });
  it('瘟疫：每秒 2%、不致死', () => { const w = quiet(); w.cheats.god = false; w.player.plagueT = 10; run(w, 5); expect(w.player.hp / w.player.stats.maxHp).toBeCloseTo(0.9, 1); w.player.hp = 1.5; run(w, 4); expect(w.player.hp).toBeGreaterThan(0.9); run(w, 2); expect(w.player.plagueT).toBe(0); });
  it('錯位棱鏡：半血分裂四個虛影，虛影不給獎勵', () => {
    const { w, e } = wake('prism'); e.hp = e.maxHp * 0.49; run(w, 12, still, () => { if (e.bossRt!.lg!.split > 0) return; }); const im = w.enemies.live.filter((x) => x.phantom); expect(im.length).toBe(LEGEND_FX.prism.images); expect(new Set(im.map((x) => Math.round(x.r))).size).toBe(1);
    const k = w.stats.bossKills; hurtEnemy(w, im[0], 1e12, null, 0, 0, 0, 4); expect(w.stats.bossKills).toBe(k); expect(w.gems.count).toBe(0); e.armor = 0; hurtEnemy(w, e, e.maxHp * 0.2, null, 0, 0, 0, 4); run(w, 0.1); expect(w.enemies.live.some((x) => x.phantom)).toBe(false);
  });
  it('逆編輯者：每 10 秒禁用傷害最高者，30 秒內不重複', () => {
    const { w, e } = wake('editor'); const a = grantWeapon(w, 'fire_pot'), b = grantWeapon(w, 'moon_glaive'), log: string[] = []; let on = new Set<unknown>();
    run(w, 52, still, () => { e.hp = e.maxHp; if (!((a.offUntil ?? 0) > w.time)) hurtEnemy(w, e, 5, a, 0, 0, 0, 4); hurtEnemy(w, e, 1, b, 0, 0, 0, 4); const now = new Set([a, b].filter((i) => (i.offUntil ?? 0) > w.time)); for (const i of now) if (!on.has(i)) log.push(i.id); on = now; });
    expect(log[0]).toBe('fire_pot'); expect(log[1]).toBe('moon_glaive'); expect(log.filter((x) => x === 'fire_pot').length).toBe(2); const hp = e.hp; a.offUntil = w.time + 5; expect(hurtEnemy(w, e, 50, a, 0, 0, 0, 4)).toBe(false); expect(e.hp).toBe(hp);
  });
  it('黑夜射手：黑暗中無法索敵，面積約畫面一成，會定時散開', () => { const { w, e } = wake('archer'); let dark = 0, lit = 0, n = 0; run(w, 26, still, () => { n++; const k = w.field.dark; if (k) { dark++; expect(nearestEnemy(w, e.x, e.y, 400)).toBeNull(); expect((Math.PI * k.r ** 2) / (4 * w.view.hw * w.view.hh)).toBeCloseTo(0.1, 3); } else if (nearestEnemy(w, e.x, e.y, 400) === e) lit++; }); expect(dark).toBeGreaterThan(n * 0.3); expect(lit).toBeGreaterThan(n * 0.2); });
  it('枯竭沙漏：每半秒（現實時間）換倍速；定期時停投擲武器，倒下後解除', () => {
    const { w, e } = wake('hourglass'), a = grantWeapon(w, 'throwing_dagger'), b = grantWeapon(w, 'fire_pot'); let real = 0, n = 0, last = 0, stop = 0, moved = 0;
    run(w, 30, still, () => { e.hp = e.maxHp; const f = w.field; real += 1 / 60 / (last || 1); if (f.speed !== last) { n++; last = f.speed; expect(LEGEND_FX.sand.speeds).toContain(f.speed); } if (f.stop > w.time + 0.02) { stop++; for (const p of w.projectiles.live) if (p.alive && p.src === a && (p.x !== p.px || p.y !== p.py)) moved++; } });
    expect(real / n).toBeGreaterThan(0.45); expect(real / n).toBeLessThan(0.6); expect(moved).toBe(0); expect(stop / 1800).toBeGreaterThan(0.25); expect(stop / 1800).toBeLessThan(0.6); expect(a.dmgDone + b.dmgDone).toBeGreaterThan(0);
    e.armor = 0; e.bossRt!.guardT = 0; hurtEnemy(w, e, 1e12, null, 0, 0, 0, 4); expect(w.field.speed).toBe(0); expect(w.field.stop).toBe(0);
  });
  it('黑潮燈塔：吞噬召喚武器、其他首領倒下化為不死的黑潮型態，燈塔倒下後全部解除', () => {
    const { w, e } = wake('lighthouse'); grantWeapon(w, 'frost_wolves'); grantWeapon(w, 'scout_falcon'); const k = grantWeapon(w, 'fire_pot'); w.cheats.god = true;
    run(w, 6, still, () => { e.hp = e.maxHp; }); expect(w.weapons.filter((i) => (i.offUntil ?? 0) > w.time).map((i) => i.id).sort()).toEqual(['frost_wolves', 'scout_falcon']); expect(k.offUntil ?? 0).toBe(0); expect(w.companions.length).toBe(0);
    const b = spawnBoss(w, 0, e.x + 200, e.y)!, bk = w.stats.bossKills; hurtEnemy(w, b, 1e12, null, 0, 0, 0, 4); expect(w.stats.bossKills).toBe(bk + 1); expect(w.wave.bossesAlive).toBe(0); const t = w.enemies.live.find((x) => x.alive && x.tide)!; expect(t.boss).toBe(0); expect(hurtEnemy(w, t, 1e12, null, 0, 0, 0, 4)).toBe(false); expect(t.hp).toBe(t.maxHp);
    const r = loadWorld(saveWorld(w)); expect(r.field.tide).toBe(true); expect(r.enemies.live.some((x) => x.tide)).toBe(true);
    hurtEnemy(w, e, 1e12, null, 0, 0, 0, 4); expect(w.enemies.live.some((x) => x.alive && x.tide)).toBe(false); expect(w.weapons.every((i) => !((i.offUntil ?? 0) > w.time))).toBe(true); expect(w.stats.bossKills).toBe(bk + 2);
  });
  it('黑潮與雙生：倒數照算，復活時收回黑潮型態；只有召喚武器時留一把', () => {
    const { w, e } = wake('lighthouse'); grantWeapon(w, 'frost_wolves'); grantWeapon(w, 'scout_falcon'); const i = BOSSES.findIndex((b) => b.id === TWIN_PAIRS[0][0]); spawnTwins(w, i, e.x + 200, e.y, e.x + 200, e.y + 150);
    run(w, 0.1); const a = w.enemies.live.find((x) => x.boss === i)!; a.bossRt!.grey = 0; hurtEnemy(w, a, 1e12, null, 0, 0, 0, 4); expect(w.twins[0].soul).not.toBeNull(); expect(w.enemies.live.some((x) => x.alive && x.tide && x.boss === i)).toBe(true);
    run(w, TWIN.window + 0.3, still, () => { e.hp = e.maxHp; }); const now = w.enemies.live.filter((x) => x.alive && x.boss === i); expect(now.length).toBe(1); expect(now[0].tide).toBe(false); expect(now[0].hp).toBeLessThan(now[0].maxHp); expect(w.weapons.filter((x) => (x.offUntil ?? 0) > w.time).length).toBe(1);
  });
});
describe('狂暴與灰血', () => {
  it('跌破半血時不打斷手上的招式與已亮出的預警', () => {
    const w = quiet(), b = spawnBoss(w, 1, 200, 0)!; run(w, 6, still, () => undefined); let k = 0; while (!(b.bossRt!.skill && w.telegraphs.live.some((t) => t.alive && t.ownerUid === b.uid && t.dmg > 0)) && k++ < 900) run(w, 1 / 60);
    const s = b.bossRt!.skill, t = w.telegraphs.live.find((x) => x.alive && x.dmg > 0)!; b.hp = b.maxHp * 0.4; run(w, 0.05); expect(b.bossRt!.phase).toBe(1); expect(b.bossRt!.skill).toBe(s); expect(t.alive).toBe(true); run(w, 8); expect(b.bossRt!.phase).toBe(2);
  });
  it('灰血：打完一管後削減上限，時間到回復至剩餘上限，再打完才算擊敗', () => {
    const w = quiet(), k = BOSSES.findIndex((b) => b.id === GREY.ids[0]), b = spawnBoss(w, k, 300, 0)!, M = b.maxHp; b.armor = 0; hurtEnemy(w, b, M * 9, null, 0, 0, 0, 4); expect(b.alive).toBe(true); expect(b.bossRt!.grey).toBe(GREY.time); expect(b.hp).toBe(M);
    hurtEnemy(w, b, M * 0.4, null, 0, 0, 0, 4); expect(b.hp).toBeCloseTo(M * (1 - 0.4 * GREY.mul), 1); run(w, GREY.time + 0.5); expect(b.maxHp).toBeCloseTo(M * 0.4, 1); expect(b.hp).toBeCloseTo(b.maxHp, 1); hurtEnemy(w, b, M, null, 0, 0, 0, 4); expect(b.alive).toBe(false);
  });
  it('雙生倒數 5 秒，靈魂系最多延長到 10 秒', () => { expect(TWIN.window).toBe(5); expect(TWIN.window + TWIN.holdMax).toBe(10); });
});
describe('障礙與擊殺者', () => {
  const wall = (w: World, x: number, y: number): void => { for (let cy = -2; cy < 3; cy++) for (let cx = -2; cx < 3; cx++) w.map.chunk(cx, cy).obstacles.length = 0; w.map.chunk(Math.floor(x / 512), Math.floor(y / 512)).obstacles.push({ x, y, hw: 18, hh: 18, kind: 'pillar', v: 0 }); };
  it('石頭與樹擋下首領的飛彈、直線與光束，繞開就照常命中', () => {
    for (const blocked of [true, false]) {
      const w = quiet(), b = spawnBoss(w, 0, 300, 100)!; b.speed = 0; b.bossRt!.gapT = 1e9; b.bossRt!.volT = 1e9; w.cheats.god = false; w.player.x = w.player.px = 100; w.player.y = w.player.py = 100; wall(w, 200, blocked ? 100 : 300);
      for (const vis of ['orb', 'fire', 'crow', 'stone', 'bolt'] as const) spawnShot(w, vis, 270, 100, Math.PI, 200, 1, b); run(w, 1.5); const hp = w.player.stats.maxHp; expect(w.player.hp < hp, `飛彈 ${blocked}`).toBe(!blocked);
      w.player.hp = hp; w.player.plagueT = w.player.iframe = 0; b.x = 300; b.y = 100; const t = spawnTelegraph(w, 'line', 300, 100, Math.PI, 500, 40, 0.2, 5, b)!; expect(t.r < 100).toBe(blocked); run(w, 0.3); expect(w.player.hp < hp, `直線 ${blocked}`).toBe(!blocked);
      w.player.hp = hp; w.player.iframe = 0; const h = spawnHazard(w, 'beam', 300, 100, 10, 0.5, 5, b)!; h.len = 500; h.ang = Math.PI; run(w, 0.3); expect(w.player.hp < hp, `光束 ${blocked}`).toBe(!blocked);
    }
  });
  it('記錄最後一擊：首領與傳奇用名字，精英與小怪統稱；發射者先死也記得', () => {
    const die = (f: (w: World) => void): string => { const w = quiet(); w.cheats.god = false; w.player.hp = 0.5; wall(w, 900, 900); f(w); run(w, 1); return w.stats.killer; };
    expect(die((w) => { const b = spawnBoss(w, 0, 200, 0)!; spawnShot(w, 'orb', 60, 0, Math.PI, 200, 9, b); b.alive = false; })).toBe(BOSSES[0].name);
    expect(die((w) => { spawnEnemy(w, 'serf', 10, 0); })).toBe('小怪'); expect(die((w) => { spawnEnemy(w, 'serf', 10, 0, 'elite'); })).toBe('精英');
    const l = wake('doctor'); l.w.cheats.god = false; l.w.player.hp = 0.5; spawnTelegraph(l.w, 'circle', l.w.player.x, l.w.player.y, 0, 200, 0, 0.05, 50, l.e); run(l.w, 0.2); expect(l.w.stats.killer).toBe('瘟疫醫生');
  });
  it('灰血名單以勁樺取代虹胤；搭檔灰血時雙生倒數暫停', () => {
    expect(GREY.ids).toContain('jinhua'); expect(GREY.ids).not.toContain('hongyin');
    const w = quiet(), i = BOSSES.findIndex((b) => b.id === 'junqin'); spawnTwins(w, i, 400, 0, 400, 200); const [a, b] = [i, i + 1].map((o) => w.enemies.live.find((x) => x.boss === o)!); for (const e of [a, b]) { e.armor = 0; e.speed = 0; }
    hurtEnemy(w, a, 1e12, null, 0, 0, 0, 4); hurtEnemy(w, b, b.maxHp * 9, null, 0, 0, 0, 4); expect(b.bossRt!.grey).toBeGreaterThan(0); const left = w.twins[0].soul!.left; run(w, 3); expect(w.twins[0].soul!.left).toBeCloseTo(left, 5);
  });
});
describe('介面資料', () => {
  it('變化比例以原值為 100%；清單依流派分組', () => {
    expect(ratio(20, 25)).toBe('+25%'); expect(ratio(2, 1.8)).toBe('−10%'); expect(ratio(0, 5)).toBeUndefined(); expect(ratio(5, 5)).toBeUndefined();
    const w = quiet(); grantWeapon(w, 'fire_pot'); const up = candidates(w).find((c) => c.c.id === 'fire_pot')!.c, q = quickLines(w, up); expect(q.rows.some((r) => /^[+−]\d/.test(r.pct ?? ''))).toBe(true);
    grantPassive(w, 'might_crest'); const pu = candidates(w).find((c) => c.c.id === 'might_crest')!.c, r = quickLines(w, pu).rows[0]; expect(r.pct).toMatch(/^\+\d(\.\d)?%$/);
    const l = bySchool(WEAPONS, (x) => x.id).map((x) => schoolOf(x.id)); expect(l.filter((x, k) => x !== l[k - 1]).length).toBe(new Set(l).size);
  });
});
describe('版本控管', () => {
  const L = [{ b: '261224-2000', t: 1000 }, { b: '261228-1000', t: 1000 + 9 * GRACE_MS }];
  it('被取代超過兩天才過期；沒有版本號視為最舊；更新前的舊紀錄保留', () => {
    expect(newest(L)).toBe('261228-1000'); expect(expired('261223-2353', 1000 + GRACE_MS - 1, L)).toBe(false); expect(expired('261223-2353', 1000 + GRACE_MS + 1, L)).toBe(true); expect(expired('', 500, L)).toBe(false); expect(expired('', 1000 + 2 * GRACE_MS, L)).toBe(true); expect(expired('261228-1000', 1e15, L)).toBe(false); expect(expired('261224-2000', L[1].t + 5, L)).toBe(false);
  });
  it('受傷仍正常', () => { const w = quiet(); w.cheats.god = false; expect(hurtPlayer(w, 10, 0, 0)).toBe(true); refreshStats(w); });
});
