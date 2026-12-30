import { describe, expect, it } from 'vitest';
import { BOSSES, GREY, bossName, ROSTER, TAIL_HP, tailOf, TIER1, TWIN } from '../src/config/bosses';
import { LEGEND, LEGEND_BASE, LEGEND_FX, LEGENDS } from '../src/config/legends';
import { hurtEnemy, hurtPlayer } from '../src/sim/combat';
import type { Enemy } from '../src/sim/contracts';
import { createWorld, step } from '../src/sim/engine';
import { plate, platePos, platesDone } from '../src/sim/legends';
import { oldIndex, oldOrder } from '../src/sim/migrate';
import { loadWorld, saveWorld } from '../src/sim/saveState';
import { tailHp, spawnBoss, spawnEnemy, spawnLegend } from '../src/sim/spawn';
import { foeBossHp } from '../src/sim/threat';
import { spawnTwins } from '../src/sim/twins';
import type { World } from '../src/sim/world';

const still = { mx: 0, my: 0, aim: false, ax: 1, ay: 0 };
const quiet = (): World => { const w = createWorld(7, 'knight_sword', 'normal'); w.cheats.noSpawn = true; w.cheats.god = true; w.weapons.length = 0; return w; };
const run = (w: World, s: number, inp = still, each?: () => void): void => { for (let i = 0; i < s * 60; i++) { w.evN = 0; step(w, inp); each?.(); w.phase = 'playing'; w.pendingLevels = 0; w.chestQueue = 0; } };
const wake = (id: string, w = quiet()): { w: World; e: Enemy } => { const i = LEGENDS.findIndex((x) => x.id === id), j = w.map.sites.findIndex((x) => x.state === 0), s = w.map.sites[j]; s.i = i; s.state = 1; w.player.x = w.player.px = s.x + 150; w.player.y = w.player.py = s.y; return { w, e: spawnLegend(w, i, j, s.x, s.y)! }; };
const kill = (w: World, e: Enemy): boolean => { e.armor = 0; e.bossRt!.guardT = 0; return hurtEnemy(w, e, 1e12, null, 0, 0, 0, 4); };
const order = (id: string): number => { let k = 0; while (tailOf(k) < 0 || LEGENDS[tailOf(k)].id !== id) k++; return k; };

describe('死前鎖血', () => {
  it('10 秒結束後一定倒下：不必再補一刀，暈眩、分裂、躲在黑暗裡都一樣', () => {
    for (const D of LEGENDS) {
      const { w, e } = wake(D.id); run(w, 0.5); kill(w, e); expect(e.bossRt!.lg!.lockT, D.name).toBe(LEGEND.deathLock); expect(kill(w, e)).toBe(false);
      run(w, LEGEND.deathLock - 0.3, still, () => { e.stunT = 1; w.player.x = e.x + 150; w.player.y = e.y; }); expect(e.alive, D.name).toBe(true); run(w, D.id === 'bird' ? 4.5 : 0.6); expect(e.alive, D.name).toBe(false); expect(w.stats.bossKills, D.name).toBe(1);
    }
  });
});
describe('各傳奇的新機制', () => {
  it('枯藤老樹：樹根範圍內每秒失血 10%、移動慢 25%；範圍外不受影響', () => {
    const go = (d: number): [number, number] => { const { w, e } = wake('tree'); e.bossRt!.gapT = 1e9; w.cheats.god = false; w.player.y = w.player.py = e.y; w.player.x = w.player.px = e.x + d; const x = w.player.x, hp = w.player.hp; run(w, 0.5, { ...still, mx: 1 }); return [(hp - w.player.hp) / w.player.stats.maxHp, w.player.x - x]; };
    const [a, m] = go(80), [b, n] = go(400); expect(a).toBeCloseTo(0.05, 2); expect(b).toBe(0); expect(m / n).toBeLessThan(0.8); expect(m / n).toBeGreaterThan(0.7);
  });
  it('黑夜射手：黑暗裡每秒失血 15% 但不致死；會靠到不衝刺的首領旁邊', () => {
    const { w, e } = wake('archer'); e.bossRt!.gapT = 1e9; w.cheats.god = false; run(w, 1, still, () => { e.x = w.player.x + 40; e.y = w.player.y; }); expect(1 - w.player.hp / w.player.stats.maxHp).toBeGreaterThan(0.12); run(w, 9, still, () => { w.player.iframe = 1; e.x = w.player.x + 40; e.y = w.player.y; }); expect(w.player.hp).toBeGreaterThan(0.9);
    const v = wake('archer'), k = BOSSES.findIndex((b) => !b.p1.some((s) => s.type === 'charge') && !b.p2.some((s) => s.type === 'charge')), b = spawnBoss(v.w, k, v.e.x + 260, v.e.y + 200)!; run(v.w, 6, still, () => { v.e.bossRt!.gapT = 1; b.bossRt!.gapT = 1; }); expect(Math.hypot(b.x - v.e.x, b.y - v.e.y)).toBeLessThan(v.w.field.dark!.r);
  });
  it('錯位棱鏡：半血分裂出三個虛影；藍光本體四道、虛影各兩道；只介紹一次', () => {
    const { w, e } = wake('prism'); let told = 0, body = 0, img = 0; e.hp = e.maxHp * 0.45;
    run(w, 14, still, () => { e.hp = Math.max(e.hp, e.maxHp * 0.44); for (let i = 0; i < w.evN; i++) if (w.events[i].type === 'prismSplit') told += w.events[i].a; const l = w.hazards.live.filter((h) => h.alive && h.kind === 'beam' && h.blue), n = l.filter((h) => h.ownerUid === e.uid).length; if (n) { body = Math.max(body, n); img = Math.max(img, l.length - n); } });
    expect([told, body, img]).toEqual([1, 4, 6]); expect(w.enemies.live.filter((q) => q.alive && q.phantom).length).toBe(LEGEND_FX.prism.images);
  });
  it('廚餘飛鳥：第三次衝刺偏向另一側，玩家留在三角形內', () => {
    const { w, e } = wake('bird'); e.hp = e.maxHp * 0.4; const at: number[][] = []; let was = 0, inTri = 0, sets = 0;
    run(w, 40, still, () => { e.hp = Math.max(e.hp, e.maxHp * 0.4); if (e.state === 3 && was !== 3) at.push([e.x, e.y, e.dashX, e.dashY]); was = e.state; });
    void at; const cr = (o: number[], x: number, y: number): number => o[2] * (y - o[1]) - o[3] * (x - o[0]);
    for (let i = 0; i + 2 < at.length; i += 3) { sets++; const [, b, c] = [at[i], at[i + 1], at[i + 2]], p = w.player; if (cr(c, p.x, p.y) * cr(c, b[0], b[1]) > 0) inTri++; }
    expect(sets).toBeGreaterThan(3); expect(inTri / sets).toBeGreaterThan(0.7);
  });
  it('空間行者：藍色攻擊只手下留情一次，生命 10 以下與紅色照樣致死', () => {
    const { w, e } = wake('walker'); const p = w.player; w.cheats.god = false; const hit = (blue: boolean, hp: number): number => { p.hp = hp; p.iframe = p.blueT = p.shotT = p.blinkT = 0; w.phase = 'playing'; hurtPlayer(w, 1e6, 0, 0, false, 'x', blue, e); return Math.max(0, p.hp); };
    expect(hit(true, 9)).toBe(0); expect(hit(true, 60)).toBe(1); expect(hit(true, 60)).toBe(0); w.field.mercy = 0; expect(hit(false, 60)).toBe(0);
  });
  it('黑潮燈塔：菁英必定、雜兵約 15% 化為黑潮，有數量上限，燈塔倒下 10 秒後一起消失', () => {
    const { w, e } = wake('lighthouse'); run(w, 0.2); const s = spawnEnemy(w, 'serf', 400, 0, 'elite')!; kill2(w, s); const tide = (): number => w.enemies.live.filter((q) => q.alive && q.tide).length; expect(tide()).toBe(1);
    for (let i = 0; i < 200; i++) kill2(w, spawnEnemy(w, 'serf', 400, 0)!); expect(tide()).toBeGreaterThan(15); expect(tide()).toBeLessThan(50); for (let i = 0; i < 80; i++) kill2(w, spawnEnemy(w, 'serf', 400, 0, 'elite')!); expect(tide()).toBe(LEGEND_FX.tide.mobs);
    e.bossRt!.lg!.lockT = 0; kill(w, e); expect(tide()).toBeGreaterThan(0); w.cheats.god = true; run(w, 10.3); expect(tide()).toBe(0);
  });
});
const kill2 = (w: World, e: Enemy): void => { e.armor = 0; hurtEnemy(w, e, 1e12, null, 0, 0, 0, 4); };
describe('雙色壓力板與一擊必殺', () => {
  it('只踩滿一種顏色：半血登場、只掉一個寶箱、封印陣消失；混踩要六塊、滿血三個寶箱', () => {
    for (const [order, half] of [[[0, 2, 4], true], [[5, 1, 3], true], [[0, 1, 2, 4, 3, 5], false]] as [number[], boolean][]) {
      const w = quiet(), s = w.map.sites[0]; s.i = 1; let woke = -1; for (const [n, k] of order.entries()) { expect(s.state).toBe(0); platePos(s, k); w.player.x = plate.x; w.player.y = plate.y; run(w, 0.05, still, () => { for (let i = 0; i < w.evN; i++) if (w.events[i].type === 'legendWake') woke = w.events[i].b; }); expect(platesDone(s)).toBe(n + 1); }
      expect([s.state, woke]).toEqual([3, half ? 1 : 0]); const v = loadWorld(saveWorld(w)); expect(!!v.map.sites[0].half).toBe(half); run(w, LEGEND.wake + 0.05); const e = w.enemies.live.find((q) => q.bossRt?.lg)!; expect(e.hp / e.maxHp).toBeCloseTo(half ? 0.5 : 1, 2);
      e.bossRt!.lg!.lockT = 0; kill(w, e); expect(w.pickups.live.filter((p) => p.kind === 'chest').length).toBe(half ? 1 : 3); expect(w.gems.live.length).toBeGreaterThan(0); expect(s.state).toBe(2); expect(w.map.chunk(s.cx, s.cy).crates.some((c) => c.kind === 'shrine')).toBe(!half); expect(w.map.chunk(s.cx, s.cy).obstacles.length > 0).toBe(!half);
    }
  });
  it('一擊必殺：略過灰血與鎖血、沒有傷害數字', () => {
    const w = quiet(); w.cheats.oneHit = true; const l = [spawnEnemy(w, 'heavy', 90, 0)!, spawnBoss(w, 30, 300, 0)!, wake('doctor', w).e]; w.evN = 0; for (const e of l) { expect(hurtEnemy(w, e, 0.01, null, 0, 0, 0, 0)).toBe(true); expect(e.alive).toBe(false); } for (let i = 0; i < w.evN; i++) expect(w.events[i].type).not.toBe('dmg'); expect(w.stats.bossKills).toBe(2);
  });
});
describe('鷹橡之後的傳奇輪替', () => {
  it('普通首領身分：5 倍生命、灰血四位、沒有封印地，倒下照一般首領結算', () => {
    const grey: string[] = [];
    for (let k = BOSSES.length; k < ROSTER; k++) {
      const w = quiet(), e = spawnBoss(w, k, 300, 0)!, D = LEGENDS[tailOf(k)]; expect(e.boss).toBe(LEGEND_BASE + tailOf(k)); expect(e.bossRt!.lg!.site).toBe(-1); expect(e.maxHp).toBeCloseTo(foeBossHp(w, k) * TAIL_HP.base * TIER1.hp * (e.bossRt!.grey ? GREY.hp : 1), 3); if (e.bossRt!.grey) grey.push(D.id);
      expect([w.wave.bossesAlive, w.wave.legendsAlive]).toEqual([1, 0]); e.bossRt!.grey = 0; kill(w, e); expect(e.bossRt!.lg!.lockT).toBe(LEGEND.deathLock); const r = loadWorld(saveWorld(w)); expect(r.enemies.live.find((q) => q.alive && q.role === 'boss')!.bossRt!.def).toBe(D);
      run(w, LEGEND.deathLock + 3); expect(e.alive, D.name).toBe(false); expect([w.wave.bossesAlive, w.wave.legendsAlive, w.stats.bossKills]).toEqual([0, 0, 1]); expect(w.wave.defeated).toEqual([k]); expect(w.field.lock).toBeNull(); expect(w.field.speed).toBe(0);
    }
    expect(grey).toEqual(['hourglass', 'archer', 'lighthouse', 'prism']);
  }, 60000);
  it('每擊敗封印傳奇就變弱：完整 -0.2、提前 -0.1，同一位最多兩次且先算完整的', () => {
    const m = (f: Record<number, [number, number]>): number => { const w = quiet(); w.stats.felled = f; return tailHp(w); };
    expect(m({})).toBe(5); expect(m({ 0: [2, 1] })).toBeCloseTo(4.6, 6); expect(m({ 0: [1, 5] })).toBeCloseTo(4.7, 6); expect(m({ 0: [0, 10] })).toBeCloseTo(4.8, 6); expect(m(Object.fromEntries(LEGENDS.map((_, i) => [i, [3, 3]])))).toBeCloseTo(1.4, 6);
    const { w, e } = wake('doctor'); kill(w, e); run(w, LEGEND.deathLock + 1); expect(w.stats.felled).toEqual({ [LEGENDS.findIndex((l) => l.id === 'doctor')]: [1, 0] }); expect(loadWorld(saveWorld(w))!.stats.felled).toEqual(w.stats.felled);
  });
  it('雙生：對方死前鎖血期間倒數暫停，兩位都倒下才結算', () => {
    for (const id of ['tree', 'editor']) {
      const w = quiet(), a = order(id); spawnTwins(w, a, 200, 0, -200, 0); const of = (k: number): Enemy | undefined => w.enemies.live.find((q) => q.alive && !q.phantom && q.bossRt?.order === k);
      kill(w, of(a)!); run(w, LEGEND.deathLock + 0.2); expect(w.twins[0].soul!.order).toBe(a); kill(w, of(a + 1)!); run(w, LEGEND.deathLock + 3); expect(w.twins.length).toBe(0); expect(w.stats.bossKills).toBe(2); expect(of(a)).toBeUndefined(); expect(TWIN.window).toBe(5);
    }
  });
  it('不會移動的輪替首領：玩家走遠就跟到附近，血量不變', () => {
    const w = quiet(), e = spawnBoss(w, order('hourglass'), 200, 0)!; e.hp *= 0.6; const hp = e.hp; w.player.x = w.player.px = 9000; run(w, 0.2); expect(e.alive).toBe(true); expect(e.hp).toBe(hp); expect(Math.hypot(e.x - w.player.x, e.y - w.player.y)).toBeLessThan(900);
  });
  it('舊存檔的首領序號會換成新名單', () => {
    expect(BOSSES[oldIndex(17)].id).toBe('shaoyu'); expect(BOSSES[oldIndex(3)].name).toBe('城礫'); expect(bossName(oldOrder(33))).toBe('城礫・貳階'); expect(oldOrder(LEGEND_BASE + 2)).toBe(LEGEND_BASE + 2);
  });
});
