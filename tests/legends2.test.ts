import { describe, expect, it } from 'vitest';
import { BLINK } from '../src/config/balance';
import { BOSSES } from '../src/config/bosses';
import { LEGEND, LEGEND_FX, LEGENDS } from '../src/config/legends';
import { hurtEnemy, hurtPlayer } from '../src/sim/combat';
import { EState, type Enemy } from '../src/sim/contracts';
import { createWorld, step } from '../src/sim/engine';
import { foeMul } from '../src/sim/enemyAttacks';
import { addLegends, legendCount } from '../src/net/board';
import { dying } from '../src/sim/legendAI2';
import { platePos, plate } from '../src/sim/legends';
import { dropGem, dropPickup } from '../src/sim/loot';
import { blink, moveSpeed } from '../src/sim/movement';
import { grantWeapon } from '../src/sim/progression';
import { loadWorld, saveWorld } from '../src/sim/saveState';
import { spawnBoss, spawnEnemy, spawnHazard, spawnLegend, spawnShot, spawnTelegraph } from '../src/sim/spawn';
import type { World } from '../src/sim/world';

/** 跳過死前鎖血直接擊倒 */
const fell = (w: World, e: Enemy): boolean => { e.bossRt!.lg!.lockT = 0; return hurtEnemy(w, e, 1e12, null, 0, 0, 0, 4); };
const still = { mx: 0, my: 0, aim: false, ax: 1, ay: 0 };
const quiet = (): World => { const w = createWorld(7, 'knight_sword', 'normal'); w.cheats.noSpawn = true; w.cheats.god = true; w.weapons.length = 0; return w; };
const run = (w: World, s: number, inp = still, each?: () => void): void => { for (let i = 0; i < s * 60; i++) { w.evN = 0; step(w, inp); each?.(); w.phase = 'playing'; w.pendingLevels = 0; w.chestQueue = 0; } };
const wake = (id: string): { w: World; e: Enemy } => { const w = quiet(), i = LEGENDS.findIndex((x) => x.id === id), j = w.map.sites.findIndex((x) => x.state === 0), s = w.map.sites[j]; s.i = i; s.state = 1; w.player.x = w.player.px = s.x + 150; w.player.y = w.player.py = s.y; return { w, e: spawnLegend(w, i, j, s.x, s.y)! }; };
const mine = (w: World): World => { w.cheats.god = false; w.player.iframe = w.player.blueT = w.player.shotT = 0; return w; };

describe('廚餘飛鳥', () => {
  const bombs = (w: World): number => w.shots.live.filter((s) => s.alive && s.fuse).length;
  it('未狂暴：丟三顆毒彈後接三次衝刺，每次衝刺再丟三顆；爆炸與飛行路徑都有毒霧', () => {
    const { w, e } = wake('bird'); let shots = 0, dash = 0, was = 0, lane = 0, cloud = 0, bar = 0; const seen = new Set<unknown>();
    run(w, 14, still, () => { for (const s of w.shots.live) { const k = s.vx * 1e3 + s.vy; if (s.fuse && !seen.has(k)) { seen.add(k); shots++; } } if (e.state === EState.Dash && was !== EState.Dash) dash++; was = e.state; for (const h of w.hazards.live) if (h.alive && h.kind === 'gas') { lane = Math.max(lane, h.len); if (h.r === LEGEND_FX.bird.cloudR) cloud++; } bar += w.hazards.live.filter((h) => h.alive && h.kind === 'bar').length; });
    expect(e.bossRt!.phase).toBe(1); expect(dash).toBeGreaterThanOrEqual(6); expect(shots).toBeGreaterThanOrEqual(dash * 3); expect(lane).toBeGreaterThan(80); expect(cloud).toBeGreaterThan(0); expect(bar).toBe(0);
  });
  it('狂暴：衝刺帶著垂直的藍色長條，另有一圈十顆飛到衝刺距離兩倍才爆', () => {
    const { w, e } = wake('bird'); e.hp = e.maxHp * 0.4; let ring = 0, far = 0; const F = LEGEND_FX.bird; const from = new Map<unknown, [number, number]>();
    run(w, 9, still, () => { e.hp = Math.max(e.hp, e.maxHp * 0.4); ring = Math.max(ring, w.shots.live.filter((s) => s.alive && s.timed).length); for (const s of w.shots.live) if (s.timed && s.alive) { const k = s.vx * 1e3 + s.vy, o = from.get(k) ?? [s.x, s.y]; from.set(k, o as [number, number]); far = Math.max(far, Math.hypot(s.x - o[0], s.y - o[1])); }
      const h = w.hazards.live.find((q) => q.alive && q.kind === 'bar'); if (h && e.state === EState.Dash) { expect(Math.hypot(h.x - e.x, h.y - e.y)).toBeLessThan(20); expect(Math.abs(Math.cos(h.ang) * e.dashX + Math.sin(h.ang) * e.dashY)).toBeLessThan(0.01); expect(h.blue).toBe(true); far = Math.max(far, 1); } });
    expect(ring).toBeGreaterThanOrEqual(F.ring - 2); expect(far).toBeGreaterThan(900); expect(far).toBeLessThanOrEqual(640 * F.reach + 10);
  });
  it('毒霧：每秒 15%、速度 -30%、長帶也算；毒彈掠過最近點引爆', () => {
    const q = quiet(), b = spawnEnemy(q, 'serf', 900, 0)!; b.speed = 0; const s = spawnShot(q, 'bomb', -200, 80, 0, 330, 5, b)!; s.fuse = true; run(q, 1.2); const g = q.hazards.live.find((h) => h.kind === 'gas' && h.r === LEGEND_FX.bird.cloudR)!, l = q.hazards.live.find((h) => h.kind === 'gas' && h.len > 0)!; expect(Math.abs(g.x)).toBeLessThan(12); expect(l.len).toBeGreaterThan(190); expect(bombs(q)).toBe(0);
    q.player.x = q.player.px = -100; q.player.y = q.player.py = 80; mine(q); g.alive = false; q.player.mireT = 0; const hp = q.player.hp, v = moveSpeed(q); run(q, 1); expect((hp - q.player.hp) / q.player.stats.maxHp).toBeCloseTo(0.15, 2); expect(moveSpeed(q) / v).toBeCloseTo(0.7); q.player.x = 600; run(q, 21); expect(q.hazards.live.some((h) => h.alive && h.kind === 'gas')).toBe(false); expect(moveSpeed(q)).toBeCloseTo(v);
  });
  it('倒下後撲到頭上、2 秒自爆固定 1 滴；期間打不到；留下三個寶箱且毒霧散去', () => {
    const { w, e } = wake('bird'); run(w, 6); e.x = w.player.x + 500; fell(w, e); expect(e.alive).toBe(true); expect(dying(e)).toBe(true); expect(fell(w, e)).toBe(false);
    mine(w); const hp = w.stats.damageTaken; for (const h of w.hazards.live) h.alive = false; let t = 0; run(w, 4, { ...still, mx: 1 }, () => { if (e.alive) t++; for (const h of w.hazards.live) h.alive = false; });
    expect(e.alive).toBe(false); expect(t / 60).toBeGreaterThan(2); expect(t / 60).toBeLessThan(2.9); expect(w.stats.damageTaken - hp).toBeCloseTo(1, 5); expect(w.field.splats.length).toBe(1); expect(w.pickups.live.filter((p) => p.kind === 'chest').length + w.stats.chests).toBeGreaterThanOrEqual(3);
  });
});
describe('空間行者', () => {
  it('鎖住畫面、清空障礙、外圍時停不產怪、反吸取、禁用閃現；倒下後全部解除', () => {
    const { w, e } = wake('walker'); const far = spawnEnemy(w, 'serf', w.player.x + w.view.hw + 300, w.player.y)!; w.player.blinkN = 3; run(w, 0.1); const L = w.field.lock!; expect(L).not.toBeNull();
    const fx = far.x; dropGem(w, w.player.x + 40, w.player.y, 5); dropPickup(w, 'chest', w.player.x - 40, w.player.y); w.cheats.noSpawn = false; const n = w.enemies.count;
    run(w, 6, { ...still, mx: 1 }); expect(w.player.x).toBeLessThanOrEqual(L.x + L.hw); expect(far.x).toBe(fx); expect(w.enemies.count).toBeLessThanOrEqual(n); expect(blink(w, 1, 0)).toBe(false);
    expect(w.gems.live.length).toBe(1); expect(w.pickups.live.some((p) => p.alive && p.kind === 'chest')).toBe(true);
    for (let x = L.x - L.hw + 20; x < L.x + L.hw; x += 30) for (let y = L.y - L.hh + 20; y < L.y + L.hh; y += 30) expect(w.map.hitsObstacle(x, y, 4)?.kind ?? 'seal').toBe('seal');
    w.wave.nextBoss = w.time + 0.1; run(w, 8); const b = w.enemies.live.find((x) => x.role === 'boss' && !x.bossRt!.lg)!; expect(Math.abs(b.x - L.x)).toBeLessThan(L.hw); expect(Math.abs(b.y - L.y)).toBeLessThan(L.hh);
    const r = loadWorld(saveWorld(w)); expect(r.field.lock).toEqual(w.field.lock); run(r, 2);
    fell(w, e); expect(w.field.lock).toBeNull(); expect(w.field.portals.length).toBe(0); expect(blink(w, 1, 0)).toBe(true);
  });
  it('藍斬 0.5 秒、紅斬 1 秒並內外互換；先站定再離開可以全躲；兩招交替、約 10 秒一次', () => {
    const { w } = wake('walker'); const at: number[] = []; let n = 0, prev = 0; run(w, 34, still, () => { const c = w.telegraphs.live.filter((t) => t.alive && t.shape === 'sector').length; if (c && !prev && w.time - (at[at.length - 1] ?? -9) > 2) { at.push(w.time); n++; expect(w.telegraphs.live.filter((t) => t.blue).length).toBe(1); expect(w.telegraphs.live.filter((t) => t.inv).length).toBe(1); } prev = c; }); expect(n).toBeGreaterThanOrEqual(3); expect(at[1] - at[0]).toBeCloseTo(10, 0);
    const play = (smart: boolean): number => { const { w: q, e: qe } = wake('walker'); mine(q); step(q, still); q.map.seals = []; qe.bossRt!.lg!.cd = 1e9; q.telegraphs.live.forEach((t) => (t.alive = false)); const hp = q.player.hp; let red = false; for (let i = 0; i < 60 * 6; i++) { const t = q.telegraphs.live.find((x) => x.alive && x.shape === 'sector' && !x.inv && !x.blue), e = q.enemies.live.find((x) => x.bossRt?.lg)!; red = !!t; const away = smart && red && Math.hypot(q.player.x - e.x, q.player.y - e.y) < LEGEND_FX.walker.r + 30, d = Math.hypot(q.player.x - e.x, q.player.y - e.y) || 1; q.evN = 0; q.map.seals = []; step(q, away ? { ...still, mx: (q.player.x - e.x) / d, my: (q.player.y - e.y) / d } : still); } return hp - q.player.hp; };
    expect(play(true)).toBe(0); expect(play(false)).toBeGreaterThan(5);
  });
  it('傳送門：玩家與敵彈會穿過，我方飛行物不會', () => {
    const { w, e } = wake('walker'); e.bossRt!.lg!.cd = e.bossRt!.lg!.a = 1e9; run(w, 0.1); const f = w.field, g0 = f.portals.slice(), a = g0[0], n0 = w.map.seals.length; expect(g0.length).toBe(3); w.map.seals = []; const s = spawnShot(w, 'orb', a.x - 60, a.y, 0, 300, 1, null)!; let hop = false; run(w, 0.5, still, () => { if (g0.slice(1).some((b) => Math.hypot(s.x - b.x, s.y - b.y) < 60)) hop = true; }); expect(hop).toBe(true); expect(n0).toBeGreaterThanOrEqual(12);
    w.player.x = w.player.px = a.x; w.player.y = w.player.py = a.y; run(w, 0.05); const to = g0.slice(1).find((b) => Math.hypot(w.player.x - b.x, w.player.y - b.y) < 5)!; expect(to).toBeTruthy(); const stay = g0.find((q) => q !== a && q !== to)!;
    expect(f.portals.length).toBe(3); expect(f.portals.includes(stay)).toBe(true); expect(f.portals.includes(a) || f.portals.includes(to)).toBe(false); expect(w.map.seals.length).toBe(1); expect(f.spent).toEqual([{ x: to.x, y: to.y }]);
    w.player.x = w.player.px = to.x + 90; run(w, 0.1); expect(f.spent.length).toBe(0); expect(w.map.seals.length).toBe(2); expect(w.map.hitsObstacle(w.player.x, w.player.y, 14)).toBeNull();
  });
  it('傳送的原處留下禁制、至多 30 塊；正前方被擋時偏轉最小角度，不會把人傳進禁制；倒下後全部消失', () => {
    const { w, e } = wake('walker'); run(w, 0.1); const L = e.bossRt!.lg!, p = w.player; w.cheats.god = true; let top = 0, stuck = 0, tp = 0;
    for (let k = 0; k < 14; k++) { L.gate = 4; L.a = 0.01; const x = p.x, y = p.y, n = w.map.seals.length, me = L.seq % 2 === 1; run(w, 0.05); L.gate = 1; L.a = 1e9; L.cd = 1e9; if (me && Math.hypot(p.x - x, p.y - y) > 20) { tp++; expect(w.map.seals.some((o) => Math.hypot(o.x - x, o.y - y) < 90)).toBe(true); expect(Math.min(30, n + 1)).toBeLessThanOrEqual(w.map.seals.length + 1); } top = Math.max(top, w.map.seals.length); if (w.map.hitsObstacle(p.x, p.y, 12)) stuck++; run(w, 0.4, { ...still, mx: k % 2 ? 1 : -1, my: 0.4 }); }
    expect(tp).toBeGreaterThan(3); expect(stuck).toBe(0); expect(top).toBeLessThanOrEqual(30); expect(top).toBeGreaterThan(14);
    w.map.seals = []; w.field.spent = []; w.field.portals = []; w.field.portT = 1e9; const K = w.field.lock!; e.x = e.px = K.x; e.y = e.py = K.y; p.x = p.px = K.x + 200; p.y = p.py = K.y; L.seq = 1; w.map.seals = [{ x: K.x + LEGEND_FX.walker.front, y: K.y, hw: 18, hh: 18, kind: 'seal', v: 0 }]; L.gate = 4; L.a = 0.01; run(w, 0.05);
    const a = Math.abs(Math.atan2(p.y - e.y, p.x - e.x)); expect(a).toBeGreaterThan(0.2); expect(a).toBeLessThan(0.7); fell(w, e); expect([w.map.seals.length, w.field.portals.length, w.field.spent.length]).toEqual([0, 0, 0]);
  });
  it('瘟疫醫生倒下後，身上的瘟疫照樣跑完剩餘時間', () => {
    const { w, e } = wake('doctor'); w.player.plagueT = 8; run(w, 0.1); fell(w, e); const t = w.player.plagueT; expect(t).toBeGreaterThan(7); w.cheats.god = false; w.player.hp = w.player.stats.maxHp; const dmg = w.stats.damageTaken; run(w, 3); expect(w.player.plagueT).toBeCloseTo(t - 3, 0); expect(w.stats.damageTaken).toBeGreaterThan(dmg + 3);
  });
});
describe('空間禁制', () => {
  it('結界張開：場內小怪精英消失且不給經驗，場外停下；原有石頭變成禁制並補到十二塊以上，不封路', () => {
    for (const id of [0, 1, 2]) {
      const { w } = wake('walker'); w.view.hw = id === 2 ? 330 : 640; w.view.hh = id === 2 ? 640 : 360; w.player.x += id * 700; w.player.px = w.player.x; const p = w.player, L0 = { x: p.x, y: p.y, hw: w.view.hw, hh: w.view.hh }, base = w.map.within(L0).length; const a = spawnEnemy(w, 'serf', p.x + 200, p.y)!, b = spawnEnemy(w, 'archer', p.x + w.view.hw + 200, p.y)!, xp = w.stats.xpGained, k = w.stats.kills; run(w, 0.1);
      expect(a.alive).toBe(false); expect(b.alive).toBe(true); expect([w.stats.xpGained, w.stats.kills]).toEqual([xp, k]); const l = w.map.seals; expect(l.length).toBeGreaterThanOrEqual(11); expect(l.length).toBeLessThanOrEqual(30); void base; expect(l.every((o) => o.kind === 'seal')).toBe(true);
      for (const [i, o] of l.entries()) for (const q of l.slice(i + 1)) expect(Math.abs(o.x - q.x) < o.hw + q.hw - 1 && Math.abs(o.y - q.y) < o.hh + q.hh - 1).toBe(false);
      for (const g of w.field.portals) expect(w.map.hitsObstacle(g.x, g.y, 30)).toBeNull(); expect(loadWorld(saveWorld(w)).map.seals.length).toBe(l.length);
    }
  });
  it('擋住玩家；首領飛彈撞上會朝玩家彈射，角度不對就消失；首領不受阻擋；倒下後禁制全部消失', () => {
    const { w, e } = wake('walker'); step(w, still); e.bossRt!.lg!.cd = e.bossRt!.lg!.a = 1e9; const p = w.player, x = p.x, y = p.y, S = { hw: 20, hh: 20, kind: 'seal' as const, v: 0 }; w.map.seals = [{ x: x + 150, y, ...S }]; w.telegraphs.live.forEach((t) => (t.alive = false));
    const s = spawnShot(w, 'orb', x + 60, y - 100, Math.atan2(100, 70), 200, 1, e)!; let back = false; run(w, 2, still, () => { if (s.alive && s.hop === 1 && s.vx < 0) back = true; }); expect(back).toBe(true);
    const q = spawnShot(w, 'orb', x + 300, y, Math.PI, 200, 1, e)!; run(w, 1); expect(q.alive && q.hop === 0 && q.x < x + 170).toBe(false); expect(q.hop).toBe(0);
    p.x = p.px = x + 100; run(w, 0.5, { ...still, mx: 1 }); expect(p.x).toBeLessThan(x + 120); w.map.seals = [{ x: e.x, y: e.y, ...S }]; const ex = e.x; p.x = p.px = x - 200; run(w, 0.5); expect(e.x).not.toBe(ex); fell(w, e); expect(w.map.seals.length).toBe(0);
  });
  it('斬擊前舉刀 0.5 秒', () => { const { w, e } = wake('walker'); let t = 0; run(w, 5, still, () => { if (e.bossRt!.lg!.gate === 4) t++; }); expect(t / 60).toBeCloseTo(LEGEND_FX.walker.raise, 1); expect(LEGEND_FX.walker.r).toBeCloseTo(215 * 0.9 * 0.8); });
  it('管理員停止隨時間出王：倒數暫停，恢復後接著算', () => { const w = quiet(); w.cheats.noSpawn = false; w.cheats.noBoss = true; const left = w.wave.nextBoss - w.time; run(w, 100); expect(w.wave.bossOrder).toBe(0); expect(w.wave.nextBoss - w.time).toBeCloseTo(left, 0); w.cheats.noBoss = false; run(w, left + 4); expect(w.wave.bossOrder).toBeGreaterThan(0); });
  it('傳奇統計：生成與挑戰次數可累加', () => { const w = quiet(), s = w.map.sites[0]; s.i = 2; w.born[2] = 3; s.state = 2; const c = legendCount(w); expect(c[LEGENDS[2].id]).toEqual([3, 1]); expect(addLegends({ [LEGENDS[2].id]: { b: 1, o: 1 } }, c)[LEGENDS[2].id]).toEqual({ b: 4, o: 2 }); });
});
describe('空間行者的一般招式與死前鎖血', () => {
  it('兩次斬擊之間會放三種一般招式，斬擊時不重疊', () => {
    const { w, e } = wake('walker'); w.cheats.god = true; const kinds = new Set<string>(); let clash = 0;
    run(w, 24, still, () => { const l = w.telegraphs.live.filter((t) => t.alive), sl = l.some((t) => t.shape === 'sector'); for (const t of l) kinds.add(t.shape); if (w.shots.live.some((s) => s.alive && s.ownerUid === e.uid)) { kinds.add('shot'); if (sl) clash++; } if (sl && l.some((t) => t.shape !== 'sector' && !t.blue)) clash++; });
    expect([...kinds].sort()).toEqual(['circle', 'line', 'sector', 'shot']); expect(clash).toBe(0);
  });
  it('生命歸零後鎖血 10 秒，期間打不動，之後才倒下', () => {
    const { w, e } = wake('archer'); w.cheats.god = true; e.bossRt!.grey = 0; hurtEnemy(w, e, 1e12, null, 0, 0, 0, 4); expect(e.alive).toBe(true); expect(e.bossRt!.lg!.lockT).toBe(LEGEND.deathLock);
    run(w, 5); hurtEnemy(w, e, 1e12, null, 0, 0, 0, 4); expect(e.alive).toBe(true); run(w, 5.2); hurtEnemy(w, e, 1e12, null, 0, 0, 0, 4); expect(e.alive).toBe(false);
  });
});
describe('調整', () => {
  it('射手的黑暗讓攻擊變慢 40%；壓力板為底邊水平的正六邊形', () => {
    const fires = (dark: boolean): number => { const w = quiet(); const g = grantWeapon(w, 'throwing_dagger'); if (dark) w.field.dark = { x: 0, y: 0, r: 500, uid: 0 } as never; const e = spawnEnemy(w, 'serf', 120, 0)!; e.speed = 0; e.hp = e.maxHp = 1e9; g.cdT = 100; run(w, 1); return 100 - g.cdT; };
    expect(fires(true) / fires(false)).toBeCloseTo(LEGEND_FX.night.haste, 1);
    const s = { x: 0, y: 0 } as never, ys: number[] = []; for (let k = 0; k < LEGEND.plates; k++) { platePos(s, k); ys.push(Math.round(plate.y)); } const low = Math.max(...ys); expect(ys.filter((y) => y === low).length).toBe(2);
  });
  it('一階首領傷害 -15%（炳漢再 -10%）、二階不變；傳奇藍技能 +50%', () => {
    const w = quiet(), of = (k: number): number => foeMul(spawnBoss(w, k, 900, 0)!); const b = BOSSES.findIndex((x) => x.id === 'binghan'); expect(of(b === 0 ? 1 : 0)).toBeCloseTo(0.85); expect(of(b)).toBeCloseTo(0.765); expect(of(BOSSES.length + 1)).toBe(1);
    const e = wake('doctor').e; expect(foeMul(e, true)).toBe(1.5); expect(foeMul(e, false)).toBe(1);
  });
  it('閃現穿過藍色攻擊：每道都吃滿且次數歸零；紅色照常無敵；移速越快閃越遠', () => {
    const go = (n: number, blue: boolean): { lost: number; left: number } => { const w = mine(quiet()); w.map.clearBox({ x: 0, y: 0, hw: 900, hh: 900 }); w.player.blinkN = 3; for (let i = 0; i < n; i++) { const h = spawnHazard(w, 'bar', 80 + i * 50, 0, 10, 9, 8, null)!; h.ang = Math.PI / 2; h.len = 400; h.blue = blue; h.arm = 0; } const hp = w.player.hp; blink(w, 1, 0); return { lost: hp - w.player.hp, left: w.player.blinkN }; };
    const one = go(1, true), three = go(3, true); expect(one.lost).toBeGreaterThan(0); expect(three.lost / one.lost).toBeCloseTo(3, 3); expect(three.left).toBe(0); expect(go(3, false)).toEqual({ lost: 0, left: 2 });
    const w = mine(quiet()); w.player.blinkN = 3; w.map.clearBox({ x: 0, y: 0, hw: 900, hh: 900 }); const x0 = w.player.x; blink(w, 1, 0); const d = w.player.x - x0; expect(d).toBeCloseTo(BLINK.dist, -1); const t = spawnTelegraph(w, 'circle', w.player.x, 0, 0, 300, 0, 0.1, 8, null)!; t.blue = true; expect(hurtPlayer(w, 5, 0, 0)).toBe(false); run(w, 0.2); expect(w.player.blinkN).toBe(0);
    w.player.blinkN = 3; w.player.stats.moveSpeed *= 1.5; w.player.fastT = 0; w.player.x = 0; blink(w, 1, 0); expect(w.player.x / d).toBeCloseTo(1.5, 1);
  });
});
