import { describe, expect, it } from 'vitest';
import { greySpan } from '../src/sim/grey';
import { BOSSES, GREY, ROSTER, TWIN, TWIN_PAIRS } from '../src/config/bosses';
import { LEGEND, LEGEND_FX, LEGENDS } from '../src/config/legends';
import { hurtEnemy, hurtPlayer } from '../src/sim/combat';
import type { Enemy } from '../src/sim/contracts';
import { createWorld, step } from '../src/sim/engine';
import { moveSpeed } from '../src/sim/movement';
import { chooseLegend, platePos, plate, rootR } from '../src/sim/legends';
import { legendNear, sealGear } from '../src/sim/legendAI';
import { WorldMap } from '../src/sim/mapGen';
import { grantWeapon, refreshStats } from '../src/sim/progression';
import { loadWorld, saveWorld } from '../src/sim/saveState';
import { candidates, grantPassive } from '../src/sim/progression';
import { bySchool, schoolOf } from '../src/config/schools';
import { WEAPONS } from '../src/config/weapons';
import { gainLines } from '../src/ui/gains';
import { quickLines, ratio } from '../src/ui/schoolUi';
import { spawnBoss, spawnEnemy, spawnHazard, spawnShot, spawnLegend, spawnTelegraph } from '../src/sim/spawn';
import { spawnTwins } from '../src/sim/twins';
import { nearestEnemy } from '../src/sim/targeting';
import { aimAngle, lineAim } from '../src/sim/weapons/types';
import type { World } from '../src/sim/world';
import { addKill, type KillTally } from '../src/net/board';
import { expired, GRACE_MS, newest } from '../src/net/version';

/** 跳過死前鎖血直接擊倒 */
const fell = (w: World, e: Enemy): boolean => { e.bossRt!.lg!.lockT = 0; return hurtEnemy(w, e, 1e12, null, 0, 0, 0, 4); };
const still = { mx: 0, my: 0, aim: false, ax: 1, ay: 0 }, walk = { ...still, mx: 1 };
const quiet = (): World => { const w = createWorld(7, 'knight_sword', 'normal'); w.cheats.noSpawn = true; w.cheats.god = true; w.weapons.length = 0; return w; };
const run = (w: World, s: number, inp = still, each?: () => void): void => { for (let i = 0; i < s * 60; i++) { w.evN = 0; step(w, inp); each?.(); w.phase = 'playing'; w.pendingLevels = 0; w.chestQueue = 0; } };
const wake = (id: string, w = quiet()): { w: World; e: Enemy } => { const i = LEGENDS.findIndex((x) => x.id === id), j = w.map.sites.findIndex((x) => x.state === 0), s = w.map.sites[j]; s.i = i; s.state = 1; w.player.x = w.player.px = s.x + 150; w.player.y = w.player.py = s.y; return { w, e: spawnLegend(w, i, j, s.x, s.y)! }; };

describe('封印與解封', () => {
  it('封印地約為符文石的八分之一；符文石與封印地彼此都不會太近；身分先不決定', () => {
    for (let seed = 1; seed < 7; seed++) {
      const m = new WorldMap(seed), site: number[][] = [], rune: number[][] = [];
      for (let cy = -45; cy < 45; cy++) for (let cx = -45; cx < 45; cx++) { const c = m.chunk(cx, cy), q = m.sites.find((x) => x.cx === cx && x.cy === cy); if (q) { site.push([cx, cy]); expect(q.i).toBe(-1); expect(c.obstacles.length + c.crates.length).toBe(0); } else if (c.crates.some((k) => k.kind === 'shrine')) rune.push([cx, cy]); }
      expect(rune.length / site.length).toBeGreaterThan(7.2); expect(rune.length / site.length).toBeLessThan(8.9);
      const near = (l: number[][], k: number[][]): number => { let m = 1e9; for (const p of l) for (const q of k) if (p[0] !== q[0] || p[1] !== q[1]) m = Math.min(m, Math.hypot(p[0] - q[0], p[1] - q[1])); return m; }; expect(near(site, site)).toBeGreaterThanOrEqual(3); expect(near([...site, ...rune], [...site, ...rune])).toBeGreaterThanOrEqual(2);
    }
    const p = new WorldMap(5), q = new WorldMap(5); expect(p.links.length).toBeGreaterThan(3); q.scan(9000, -4000); q.scan(0, 0); expect(q.links).toEqual(p.links);
  }, 60000);
  it('靠近時才決定身分，優先這份存檔內出現最少的；同一位只介紹一次', () => {
    const w = quiet(), s = w.map.sites[0]; w.born = [2, 1, 1, 0, 3, 1, 1, 1, 1]; w.player.x = s.x - w.view.hw - LEGEND.reveal - 50; w.player.y = s.y; run(w, 0.05); expect(s.i).toBe(-1); w.player.x += 80; run(w, 0.05); expect(s.i).toBe(3);
    const seen = new Set<number>(); for (let k = 1; k < 200; k++) { const v = quiet(); v.born = [1, 0, 0, 5, 0, 1, 1, 2, 3]; seen.add(chooseLegend(v, { ...s, cx: k })); } expect([...seen].sort()).toEqual([1, 2, 4]);
    const intro: number[] = []; for (const k of [0, 1]) { const q = w.map.sites[k]; q.i = 3; q.state = 3; q.t = 0.01; run(w, 0.05, still, () => { for (let n = 0; n < w.evN; n++) if (w.events[n].type === 'bossSpawn') intro.push(w.events[n].c); }); for (const e of w.enemies.live) if (e.alive) fell(w, e); } expect(intro).toEqual([1, 0]); expect(w.born[3]).toBe(1);
  });
  it('踩滿六塊才解封，且不延後常規首領', () => {
    const w = quiet(), s = w.map.sites[0]; w.wave.nextBoss = 500;
    for (let k = 0; k < LEGEND.plates; k++) { expect(s.state).toBe(0); platePos(s, k); w.player.x = plate.x; w.player.y = plate.y; run(w, 0.05); }
    expect(s.state).toBe(3); run(w, LEGEND.wake + 0.1); expect(s.state).toBe(1); expect(w.wave.legendsAlive).toBe(1); expect(w.wave.bossesAlive).toBe(0); expect(w.wave.nextBoss).toBe(500);
  });
  it('生命為一般首領 3.6 倍（一階首領另有 1.2 倍）、傷害相同；擊敗給三個寶箱並在原地化為符文石陣，可存讀', () => {
    const w = quiet(); w.wave.bossOrder = 1; const ref = spawnBoss(w, 0, 900, 0)!; let e = wake('doctor', w).e; expect(e.maxHp / (ref.maxHp / BOSSES[0].hpMul)).toBeCloseTo(3, 5); expect(e.dmg / (ref.dmg / BOSSES[0].dmg)).toBeCloseTo(1, 5);
    const r = loadWorld(saveWorld(w)); expect(r.enemies.live.find((x) => x.bossRt?.lg)!.bossRt!.def).toBe(LEGENDS[1]); run(r, 3);
    fell(w, e); expect(w.pickups.live.filter((p) => p.kind === 'chest').length).toBe(3); expect(w.wave.legendsAlive).toBe(0);
    const s = w.map.sites.find((x) => x.state === 2)!; expect(s.i).toBe(1); expect(w.map.chunk(s.cx, s.cy).crates.filter((c) => c.kind === 'shrine').map((c) => [c.x, c.y])).toEqual([[s.x, s.y]]); expect(w.map.chunk(s.cx, s.cy).obstacles.length).toBeGreaterThan(5);
    const q = quiet(); q.wave.bossOrder = ROSTER + 1; const b2 = spawnBoss(q, ROSTER, 900, 0)!; e = wake('editor', q).e; expect(e.maxHp / (b2.maxHp / BOSSES[0].hpMul)).toBeCloseTo(3.6, 5);
  });
});
describe('紅藍技能', () => {
  it('藍技能：站定不受傷、移動受到與紅技能相同的傷害', () => {
    const hit = (blue: boolean, inp: typeof still): number => { const w = quiet(); w.cheats.god = false; const hp = w.player.hp, t = spawnTelegraph(w, 'circle', 0, 0, 0, 400, 0, 0.2, 20, null)!; t.blue = blue; run(w, 0.4, inp); return hp - w.player.hp; };
    expect(hit(true, still)).toBe(0); expect(hit(true, walk)).toBeCloseTo(hit(false, walk), 1); expect(hit(true, walk)).toBeGreaterThan(5); expect(hit(false, still)).toBeGreaterThan(5);
    for (const inp of [still, walk]) { const w = quiet(); w.cheats.god = false; const h = spawnHazard(w, 'bar', -200, 0, 40, 3, 20, null)!; h.blue = true; h.arm = 0.2; h.ang = Math.PI / 2; h.len = 900; h.vx = 400; run(w, 2, inp); expect(w.player.hp < w.player.stats.maxHp).toBe(inp === walk); }
  });
  it('七位都會輪流施放紅、藍技能，且藍技能期間不出新的紅技能、已放出的紅色飛彈照常飛', () => {
    { const { w, e } = wake('doctor'); let had = 0, kept = 0, n = 0; run(w, 40, still, () => { e.hp = e.maxHp; const mine = w.shots.live.filter((s) => s.alive && s.ownerUid === e.uid).length, b = e.bossRt!.lg!.blueT > 0; if (b && had < 0) { /* 已在藍技能中 */ } else if (b) { n += had; kept += mine; had = -1; } else had = mine; if (!b) had = mine; w.player.x = e.x + 180; w.player.y = e.y; }); expect(n).toBeGreaterThan(0); expect(kept).toBeGreaterThan(n * 0.6); }
    for (const D of LEGENDS.slice(0, 7)) {
      const { w, e } = wake(D.id); let red = 0, blue = 0, was = false, bad = 0;
      run(w, 40, still, () => { e.hp = Math.max(e.hp, e.maxHp * 0.6); const rt = e.bossRt!, b = rt.lg!.blueT > 0; if (rt.skill) red++; if (b && !was) blue++; if (b && (rt.skill || w.telegraphs.live.some((t) => t.alive && !t.blue && t.ownerUid === e.uid))) bad++; was = b; w.player.x = e.x + 180; w.player.y = e.y; });
      expect(red, D.name).toBeGreaterThan(100); expect(blue, D.name).toBeGreaterThan(1); expect(bad, D.name).toBe(0);
    }
  }, 60000);
});
describe('專屬機制', () => {
  it('枯藤老樹：不移動；離再遠也不會重新封印，只是停手；領域每秒擴大一成、最多兩倍', () => {
    const { w, e } = wake('tree'), x = e.x, R = LEGEND_FX.root.r; e.hp *= 0.7; const hp = e.hp; expect(rootR(w, e)).toBeCloseTo(R, 0); run(w, 5); expect(Math.abs(e.x - x)).toBeLessThan(1); expect(rootR(w, e) / R).toBeCloseTo(1.5, 1);
    w.player.x = w.player.px = e.x + w.view.hw * 4 + 900; run(w, 0.1); const n = e.bossRt!.lg!.seq; run(w, 6); expect(e.bossRt!.lg!.seq).toBe(n); run(w, 14); expect([e.alive, e.hp, w.wave.legendsAlive, w.map.sites.find((q) => q.i === 0)!.state]).toEqual([true, hp, 1, 1]); expect(rootR(w, e) / R).toBe(2);
    w.cheats.god = false; w.player.hp = w.player.stats.maxHp; w.player.x = w.player.px = e.x + R * 1.8; w.player.y = w.player.py = e.y; const v = moveSpeed(w); for (const t of w.telegraphs.live) t.alive = false; e.bossRt!.gapT = 1e9; run(w, 0.5); expect(w.player.hp / w.player.stats.maxHp).toBeCloseTo(0.95, 2); expect(moveSpeed(w) / v).toBeCloseTo(0.7);
  });
  it('瘟疫：每秒 2%、不致死', () => { const w = quiet(); w.cheats.god = false; w.player.plagueT = 10; run(w, 5); expect(w.player.hp / w.player.stats.maxHp).toBeCloseTo(0.9, 1); w.player.hp = 1.5; run(w, 4); expect(w.player.hp).toBeGreaterThan(0.9); run(w, 2); expect(w.player.plagueT).toBe(0); });
  it('錯位棱鏡：半血分裂三個虛影，會被索敵但打不死', () => {
    const { w, e } = wake('prism'); e.hp = e.maxHp * 0.49; run(w, 12, still, () => { if (e.bossRt!.lg!.split > 0) return; }); const im = w.enemies.live.filter((x) => x.phantom); expect(im.length).toBe(LEGEND_FX.prism.images); expect(new Set(im.map((x) => Math.round(x.r))).size).toBe(1);
    const k = w.stats.bossKills; hurtEnemy(w, im[0], 1e12, null, 0, 0, 0, 4); expect(im[0].alive).toBe(true); expect(im[0].hp).toBe(im[0].maxHp); expect(w.stats.bossKills).toBe(k); expect(w.gems.count).toBe(0); im.forEach((x) => expect(nearestEnemy(w, x.x, x.y, 60)).toBe(x)); e.armor = 0; hurtEnemy(w, e, e.maxHp * 0.2, null, 0, 0, 0, 4); run(w, 0.1); expect(w.enemies.live.some((x) => x.phantom)).toBe(false);
  });
  it('逆編輯者：必封對王輸出最高的一把，另外各封五分之一的武器與被動', () => {
    const { w, e } = wake('editor'); const ids = ['fire_pot', 'moon_glaive', 'knight_sword', 'needle_fan', 'war_axe', 'war_harp'] as const, ws = ids.map((x) => grantWeapon(w, x)), n = w.weapons.length; w.lastTop = 'moon_glaive'; for (const p of ['might_crest', 'eagle_eye', 'swift_boots', 'steel_cuirass', 'vital_chalice', 'undying_oath'] as const) grantPassive(w, p);
    const off = (i: { offUntil?: number }): boolean => (i.offUntil ?? 0) > w.time, base = w.player.stats.maxHp; const hits: { w: string[]; p: string[]; aim: string }[] = []; let was = 0, sum = new Map<string, number>();
    run(w, 41, still, () => { e.hp = e.maxHp; const k = Math.max(...w.weapons.map((i) => i.offUntil ?? 0)); if (k !== was) { const aim = was ? [...sum].sort((x, y) => y[1] - x[1])[0]?.[0] ?? '' : 'moon_glaive'; sum = new Map(); was = k; hits.push({ w: w.weapons.filter(off).map((i) => i.id), p: w.passives.filter(off).map((i) => i.id), aim }); } ws.forEach((i, j) => { if (!off(i)) { hurtEnemy(w, e, 50 - j * 5, i, 0, 0, 0, 4); sum.set(i.id, (sum.get(i.id) ?? 0) + 50 - j * 5); } }); });
    expect(hits.length).toBe(5); for (const h of hits) { expect(h.w.length).toBe(1 + Math.ceil(n / 5)); expect(h.w).toContain(h.aim); expect(h.p.length).toBe(2); expect(h.p).not.toContain('vital_chalice'); expect(h.p).not.toContain('undying_oath'); } expect(w.player.stats.maxHp).toBe(base);
    e.armor = 0; fell(w, e); expect([...w.weapons, ...w.passives].some(off)).toBe(false);
  });
  it('逆編輯者：只有一把就封那一把，兩把就都封，沒有輸出也照算；被動不足仍向上取整', () => {
    const w = quiet(), a = grantWeapon(w, 'fire_pot'); grantPassive(w, 'might_crest'); sealGear(w, null); expect(a.offUntil ?? 0).toBeGreaterThan(w.time); expect(w.passives[0].offUntil ?? 0).toBeGreaterThan(w.time);
    const q = quiet(), l = (['fire_pot', 'moon_glaive'] as const).map((x) => grantWeapon(q, x)); sealGear(q, null); expect(l.every((i) => (i.offUntil ?? 0) > q.time)).toBe(true);
  });
  it('靠近傳奇會失血、離開就停；空間行者沒有', () => {
    const lose = (id: 'editor' | 'walker', d: number): number => { const { w, e } = wake(id); w.cheats.god = false; run(w, 0.05); const p = w.player; p.x = e.x + d; p.y = e.y; p.hp = p.stats.maxHp; legendNear(w, w, e, 1); return 1 - p.hp / p.stats.maxHp; };
    expect(lose('editor', 60)).toBeCloseTo(LEGEND.near.pct, 3); expect(lose('editor', LEGEND.near.r + 5)).toBe(0); expect(lose('walker', 60)).toBe(0);
  });
  it('黑夜射手：開戰到倒下都在黑暗裡，貼身也無法索敵；沒有瞄準的攻擊仍打得到', () => {
    const { w, e } = wake('archer'); run(w, 26, still, () => { const k = w.field.dark!; expect(k).not.toBeNull(); expect(nearestEnemy(w, e.x, e.y, 400)).toBeNull(); expect((Math.PI * k.r ** 2) / (4 * w.view.hw * w.view.hh)).toBeCloseTo(0.1, 3); });
    // 面向錐形與貫穿型瞄準也不能偷看：玩家背對牠時，方向一律是面向
    w.player.x = w.player.px = e.x - 60; w.player.y = w.player.py = e.y; w.field.dark = { x: e.x, y: e.y, r: 200 }; w.player.fx = 0; w.player.fy = 1; expect(aimAngle(w, false)).toBeCloseTo(Math.PI / 2); expect(aimAngle(w, true)).toBeCloseTo(Math.PI / 2); expect(lineAim(w, 700, 30)).toBeCloseTo(Math.PI / 2);
    const hp = e.hp; grantWeapon(w, 'executioner_axe'); run(w, 4, still, () => { w.player.x = w.player.px = e.x - 60; w.player.y = w.player.py = e.y; }); expect(e.hp).toBeLessThan(hp);
  });
  it('枯竭沙漏：倍速以現實 2 秒為週期照正弦在 0.5～3 之間平滑變化；離手的投擲物釘在原地，10 秒後或倒下時消失', () => {
    const { w, e } = wake('hourglass'), a = grantWeapon(w, 'throwing_dagger'), b = grantWeapon(w, 'dawn_beam'), g = grantWeapon(w, 'moon_glaive'); let real = 0, n = 0, last = 0; const seen = new Set<number>();
    run(w, 40, still, () => { e.hp = e.maxHp; const f = w.field; real += 1 / 60 / (last || 1); if (last) expect(Math.abs(f.speed - last)).toBeLessThan(0.15); if (last && last < 1.75 && f.speed >= 1.75) n++; last = f.speed; seen.add(Math.round(last * 10)); expect(last).toBeGreaterThanOrEqual(0.5); expect(last).toBeLessThanOrEqual(3); for (const p of w.projectiles.live) if (p.alive && p.src === a && p.age > LEGEND_FX.sand.flight + 0.05) { expect(p.x).toBe(p.px); expect(p.y).toBe(p.py); } });
    expect(seen.size).toBe(26); expect(real / n).toBeGreaterThan(1.8); expect(real / n).toBeLessThan(2.3); expect(a.dmgDone).toBe(0); expect(g.dmgDone).toBeGreaterThan(0); void b;
    const pins = w.projectiles.live.filter((p) => p.alive && p.src === a).length; expect(pins).toBeGreaterThan(5); expect(Math.max(...w.projectiles.live.filter((p) => p.alive && p.src === a).map((p) => p.pin))).toBeLessThanOrEqual(LEGEND_FX.sand.hold + 0.02); expect(pins).toBeLessThanOrEqual(LEGEND_FX.sand.maxPins + 10);
    e.armor = 0; e.bossRt!.guardT = 0; fell(w, e); expect(w.field.speed).toBe(0); expect(w.field.stop).toBe(0); w.weapons.length = 0; run(w, 2.5); expect(w.projectiles.live.filter((p) => p.alive && p.src === a).length).toBe(0);
  });
  it('黑潮燈塔：吞噬召喚武器、其他首領倒下化為不死的黑潮型態，燈塔倒下後全部解除', () => {
    const { w, e } = wake('lighthouse'); grantWeapon(w, 'frost_wolves'); grantWeapon(w, 'scout_falcon'); const k = grantWeapon(w, 'fire_pot'); w.cheats.god = true;
    run(w, 6, still, () => { e.hp = e.maxHp; }); expect(w.weapons.filter((i) => (i.offUntil ?? 0) > w.time).map((i) => i.id).sort()).toEqual(['frost_wolves', 'scout_falcon']); expect(k.offUntil ?? 0).toBe(0); expect(w.companions.length).toBe(0);
    const b = spawnBoss(w, 0, e.x + 200, e.y)!, bk = w.stats.bossKills; hurtEnemy(w, b, 1e12, null, 0, 0, 0, 4); expect(w.stats.bossKills).toBe(bk + 1); expect(w.wave.bossesAlive).toBe(0); const t = w.enemies.live.find((x) => x.alive && x.tide)!; expect(t.boss).toBe(0); expect(hurtEnemy(w, t, 1e12, null, 0, 0, 0, 4)).toBe(false); expect(t.hp).toBe(t.maxHp);
    const r = loadWorld(saveWorld(w)); expect(r.field.tide).toBe(true); expect(r.enemies.live.some((x) => x.tide)).toBe(true);
    fell(w, e); expect(w.enemies.live.some((x) => x.alive && x.tide)).toBe(true); run(w, 10.3); expect(w.enemies.live.some((x) => x.alive && x.tide)).toBe(false); expect(w.weapons.every((i) => !((i.offUntil ?? 0) > w.time))).toBe(true); expect(w.stats.bossKills).toBe(bk + 2);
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
  it('灰血：打空紅血後灰血從右側長，時間到以左紅右灰再起，灰血佔滿整條才算擊敗', () => {
    const w = quiet(), k = BOSSES.findIndex((b) => b.id === GREY.ids[1]), b = spawnBoss(w, k, 300, 0)!, M = b.maxHp; b.armor = 0; hurtEnemy(w, b, M * 9, null, 0, 0, 0, 4); expect(b.alive).toBe(true); expect(b.bossRt!.grey).toBe(GREY.time); expect(b.hp).toBe(1); expect(b.bossRt!.gf).toBe(0);
    hurtEnemy(w, b, (M * 0.3) / GREY.mul, null, 0, 0, 0, 4); expect(b.bossRt!.gf).toBeCloseTo(0.3, 5); run(w, GREY.time + 0.5); expect(b.maxHp).toBe(M); expect(b.hp).toBeCloseTo(M * 0.7, 1); expect(b.bossRt!.grey).toBe(-1);
    hurtEnemy(w, b, M, null, 0, 0, 0, 4); expect(b.alive).toBe(true); hurtEnemy(w, b, (M * 0.5) / GREY.mul, null, 0, 0, 0, 4); run(w, GREY.time + 0.5); expect(b.hp).toBeCloseTo(M * 0.2, 1); hurtEnemy(w, b, M, null, 0, 0, 0, 4); hurtEnemy(w, b, M, null, 0, 0, 0, 4); expect(b.alive).toBe(false);
  });
  it('災厄裝備延長灰血：武器每件 1 秒、被動每件 0.5 秒', () => { const w = quiet(); expect(greySpan(w)).toBe(7); grantWeapon(w, 'fire_pot'); grantWeapon(w, 'locust_jar'); grantPassive(w, 'venom_vial'); expect(greySpan(w)).toBe(9.5); });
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
  it('記錄最後一擊：首領與傳奇用名字，精英與雜兵統稱；發射者先死也記得', () => {
    const die = (f: (w: World) => void): string => { const w = quiet(); w.cheats.god = false; w.player.hp = 0.5; wall(w, 900, 900); f(w); run(w, 1); return w.stats.killer; };
    expect(die((w) => { const b = spawnBoss(w, 0, 200, 0)!; spawnShot(w, 'orb', 60, 0, Math.PI, 200, 9, b); b.alive = false; })).toBe(BOSSES[0].name);
    expect(die((w) => { spawnEnemy(w, 'serf', 10, 0); })).toBe('雜兵'); expect(die((w) => { spawnEnemy(w, 'serf', 10, 0, 'elite'); })).toBe('精英');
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
    grantPassive(w, 'might_crest'); const pu = candidates(w).find((c) => c.c.id === 'might_crest')!.c, r = gainLines(w, pu)[0]; expect(r.up).toMatch(/^\+\d(\.\d)?%$/); expect(Number(r.next.slice(0, -1)) / Number(r.now.slice(0, -1))).toBeCloseTo(1 + parseFloat(r.up) / 100, 2);
    const l = bySchool(WEAPONS, (x) => x.id).map((x) => schoolOf(x.id)); expect(l.filter((x, k) => x !== l[k - 1]).length).toBe(new Set(l).size);
  });
});
describe('擊殺總榜', () => {
  it('名稱統一、提早結算不計', () => { let t: KillTally | null = null; for (const k of ['紹騎', '紹騎・貳階', '小怪', '雜兵', '提早結算', '', undefined, '枯藤老樹']) t = addKill(t, k); expect(t).toEqual({ 紹騎: 2, 雜兵: 2, 枯藤老樹: 1 }); });
});
describe('版本控管', () => {
  const L = [{ b: '261224-2000', t: 1000 }, { b: '261228-1000', t: 1000 + 9 * GRACE_MS }];
  it('被取代超過兩天才過期；沒有版本號視為最舊；更新前的舊紀錄保留', () => {
    expect(newest(L)).toBe('261228-1000'); expect(expired('261223-2353', 1000 + GRACE_MS - 1, L)).toBe(false); expect(expired('261223-2353', 1000 + GRACE_MS + 1, L)).toBe(true); expect(expired('', 500, L)).toBe(false); expect(expired('', 1000 + 2 * GRACE_MS, L)).toBe(true); expect(expired('261228-1000', 1e15, L)).toBe(false); expect(expired('261224-2000', L[1].t + 5, L)).toBe(false);
  });
  it('受傷仍正常', () => { const w = quiet(); w.cheats.god = false; expect(hurtPlayer(w, 10, 0, 0)).toBe(true); refreshStats(w); });
});
