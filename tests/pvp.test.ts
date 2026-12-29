import { PARRY } from '../src/config/balance';
import { clearShots } from '../src/sim/combat';
import { describe, expect, it } from 'vitest';
import { DOC_SIDE, PVP, type PvpMode } from '../src/config/pvp';
import { applyDelta } from '../src/net/pvp';
import { hurtPlayer } from '../src/sim/combat';
import { createWorld, step } from '../src/sim/engine';
import { crateBroken } from '../src/sim/loot';
import { collect } from '../src/sim/pickupsSystem';
import { chooseLevelUp, closeChest, newWeapon, rollChestTier, settlePhase } from '../src/sim/progression';
import { arenaAt, clearArena, enterClash, leaveClash, newPvp, standAt } from '../src/sim/pvp';
import { clashPoints, clashTimes, eloDeltas, finalOrder, loadCode, loadParse, mpRate, pvpState, stakesOf, tierText, type PvpRoom } from '../src/sim/pvpRules';
import { bossList } from '../src/ui/debugPanel';
import { match, practice } from './pvpHarness';

const room = (n: number, mode: PvpMode = n === 2 ? 'duel' : 'ffa', elo: number[] = []): PvpRoom => ({ kind: 'pvp', state: 'ready', mode, n, created: 0, readyAt: 0, seed: 5, build: '', u: Object.fromEntries(Array.from({ length: n }, (_, i) => [i, { pid: 'p' + i, name: 'n' + i, elo: elo[i] ?? 1000, g: 0, starter: '' }])), s: {}, r: {} });
const still = { mx: 0, my: 0, aim: false, ax: 1, ay: 0 };
describe('金幣', () => {
  it('只有對戰會掉、換成戰意；單機與合作的木箱不再掉金幣', () => {
    const w = createWorld(3, 'knight_sword', 'normal'), v = w.player.stats.moveSpeed; for (let k = 0; k < 400; k++) crateBroken(w, { x: 900, y: 0, r: 20, hp: 1, broken: false, kind: 'crate', bit: 0, flash: 0 } as never); expect(w.pickups.live.some((p) => p.kind === 'coin')).toBe(false); expect(w.player.stats.moveSpeed).toBe(v);
    w.pvp = newPvp(0, 2); collect(w, 'coin', 0); expect(w.pvp.will).toBe(PVP.will.start + PVP.will.coin);
  });
});
describe('對戰規則', () => {
  it('時程：約戰只能提前，且保留最短獵場時間', () => {
    const d = room(2), a = clashTimes(d, 0); expect(a[0]).toBe(PVP.firstHunt); expect(a[1] - a[0]).toBe(PVP.clash + PVP.hunt);
    d.ch = { 1: a[1] - 20_000 }; expect(clashTimes(d, 0)[1]).toBe(a[1] - 20_000); d.ch = { 1: a[0] }; expect(clashTimes(d, 0)[1]).toBe(a[0] + PVP.clash + PVP.minHunt); d.ch = { 1: a[1] + 9e5 }; expect(clashTimes(d, 0)[1]).toBe(a[1]);
  });
  it('計分：贏過一人一分、同分不算；達標提前結束；離線墊底', () => {
    const d = room(3); d.r = { 0: { 0: 1050, 1: 12, 2: 1050 } }; expect(clashPoints(d, 0)).toEqual([1, 0, 1]);
    // RTDB 會把連號鍵存成陣列，缺項為 null
    d.r = [[1080, 5, null]] as unknown as PvpRoom['r']; const t = clashTimes(d, 0)[0]; expect(pvpState(d, 0, t + 1000).phase).toBe('clash'); expect(pvpState(d, 0, t + 1000).resolved).toBe(0); expect(pvpState(d, 0, t + PVP.clash + PVP.settle + 1).pts).toEqual([2, 1, 0]);
    const e = room(2); e.r = { 0: { 0: 1001, 1: 3 }, 1: { 0: 1001, 1: 3 }, 2: { 0: 1001, 1: 3 } }; const s = pvpState(e, 0, 9e8); expect(s.phase).toBe('over'); expect(s.pts[0]).toBe(3); expect(finalOrder(e, s.pts)).toEqual([0, 1]);
    e.q = { 0: true }; expect(finalOrder(e, s.pts)).toEqual([1, 0]); const f = room(4); f.q = { 1: true, 2: true, 3: true }; expect(pvpState(f, 0, 1).phase).toBe('over');
  });
  it('獎池：預期勝率高的下注多；勝方全拿；大亂鬥依名次分；總和為零', () => {
    const e = room(2, 'duel', [1000, 1000]); expect(stakesOf(e)).toEqual([24, 24]); expect(eloDeltas(e, [1, 0])).toEqual([-24, 24]);
    for (const i of [0, 1]) e.u[i].g = 40; expect(stakesOf(e)).toEqual([16, 16]); for (const i of [0, 1]) e.u[i].elo = 1600; expect(stakesOf(e)).toEqual([12, 12]);
    const d = room(2, 'duel', [1016, 984]), [hi, lo] = stakesOf(d); expect(hi).toBeGreaterThan(lo); expect(eloDeltas(d, [0, 1])).toEqual([lo, -lo]); expect(eloDeltas(d, [1, 0])).toEqual([-hi, hi]);
    const t = room(4, 'team', [1000, 1100, 1200, 900]), dt = eloDeltas(t, [1, 3, 0, 2]); expect(dt[1]).toBe(dt[3]); expect(dt[0]).toBeLessThan(0); expect(Math.abs(dt.reduce((x, y) => x + y, 0))).toBe(0);
    for (const n of [3, 4, 5, 6]) { const q = eloDeltas(room(n), Array.from({ length: n }, (_, i) => i)); expect(q.reduce((x, y) => x + y, 0)).toBe(0); for (let i = 1; i < n; i++) expect(q[i]).toBeLessThan(q[i - 1]); expect(q[n - 1]).toBe(-24); }
    expect(eloDeltas(room(2, 'duel', [110, 110]), [0, 1])[1]).toBe(-10); expect(tierText(1000)).toBe('侍從'); expect(tierText(2000)).toBe('王者');
  });
  it('賽點 2：2：主動方加注 100%，跟注方只加 50%；倍速各端相同、每秒跳動且不超出範圍', () => {
    const d = room(2, 'duel', [1016, 984]); d.r = { 0: { 0: 1001, 1: 3 }, 1: { 0: 2, 1: 1003 }, 2: { 0: 1001, 1: 3 }, 3: { 0: 2, 1: 1003 } }; const T = clashTimes(d, 0), s = pvpState(d, 0, T[3] + PVP.clash); expect(s.pts).toEqual([2, 2]); expect(s.mp).toBe(true); expect(s.phase).toBe('hunt');
    d.rb = { side: 1, pct: 100 }; { const r = d.rb; d.rb = undefined; const [a, b] = stakesOf(d); d.rb = r; expect(stakesOf(d)).toEqual([a + Math.round(a / 2), b * 2]); expect(eloDeltas(d, [0, 1])).toEqual([b * 2, -b * 2]); d.rb = { side: 0, pct: 50 }; expect(stakesOf(d)).toEqual([a + Math.round(a / 2), b + Math.round(b / 4)]); }
    const v = new Set<number>(); for (let i = 0; i < 300; i++) { const r = mpRate(5, i * 1000 + 10); expect(mpRate(5, i * 1000 + 990)).toBe(r); expect(r).toBeGreaterThanOrEqual(0.75); expect(r).toBeLessThanOrEqual(1.5); v.add(r); } expect(v.size).toBeGreaterThan(40);
    d.r![4] = { 0: 1001, 1: 3 }; expect(pvpState(d, 0, T[4] + 1e6).phase).toBe('over'); const f = room(3); f.r = d.r; expect(pvpState(f, 0, T[4] + 1e6).mp).toBe(false);
  });
  it('2v2：看全隊；裝備摘要可還原', () => {
    const d = room(4, 'team'); d.r = { 0: { 0: 5, 1: 1050, 2: 1080, 3: 9 } }; expect(clashPoints(d, 0)).toEqual([1, 0, 1, 0]); d.r = { 0: { 0: 5, 1: 1050, 2: 8, 3: 9 } }; expect(clashPoints(d, 0)).toEqual([0, 1, 0, 1]); d.r = { 0: { 0: 5, 1: 7, 2: 8, 3: 6 } }; expect(clashPoints(d, 0)).toEqual([1, 0, 1, 0]);
    d.q = { 0: true, 2: true }; expect(pvpState(d, 0, 1).phase).toBe('over'); expect(finalOrder(d, [3, 0, 3, 0]).slice(0, 2)).toEqual([1, 3]);
    expect(loadParse(loadCode([{ id: 'war_axe', level: 12, evolved: true }], [{ id: 'x', level: 3 }]))).toMatchObject({ w: [{ id: 'war_axe', lv: 12, evo: true }], p: [{ id: 'x', lv: 3, evo: false }] });
  });
  it('決鬥場只看種子：各端相同、站位不卡牆、彼此有距離', () => {
    for (let seed = 1; seed < 12; seed++) { const a = createWorld(seed), b = createWorld(seed); b.map.scan(9000, 9000); for (const k of [0, 4]) { clearArena(a.map, k); clearArena(b.map, k); expect(arenaAt(a.map, k)).toEqual(arenaAt(b.map, k)); const p = [0, 1, 2, 3].map((i) => standAt(a.map, k, i, 4)); for (const q of p) expect(a.map.hitsObstacle(q.x, q.y, 12)).toBeNull(); expect(Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y)).toBeGreaterThan(200); } }
  });
  it('串流局部更新', () => { let d: Record<string, unknown> = {}; d = applyDelta(d, '/', { a: 1, s: [{ x: 1 }, { x: 2 }] }, false); d = applyDelta(d, '/s/1', { x: 9 }, false); d = applyDelta(d, '/r/0/1', 5, false); d = applyDelta(d, '/', { b: 2 }, true); d = applyDelta(d, '/a', null, false); expect(d).toEqual({ b: 2, s: [{ x: 1 }, { x: 9 }], r: { 0: { 1: 5 } } }); });
});
describe('整場對戰', () => {
  it('兩人：進出決鬥場、獵場凍結、各端結果一致', () => {
    let far = 0, frozen = true, keep: { x: number; y: number }[] | null = null;
    const m = match(['knight_sword', 'ballista_bolt'], 101, ([s]) => { const w = s.w, P = w.pvp!; if (P.on) { far = Math.max(far, Math.hypot(w.player.x - P.cx, w.player.y - P.cy)); const e = w.enemies.live.filter((x) => x.alive && x.rival < 0).slice(0, 20).map((x) => ({ x: x.x, y: x.y })); if (!keep) keep = e; else if (JSON.stringify(e) !== JSON.stringify(keep)) frozen = false; } else keep = null; });
    expect(m.seats[0].order).not.toBeNull(); expect(m.seats[1].order).toEqual(m.seats[0].order); expect(m.seats[1].st!.pts).toEqual(m.seats[0].st!.pts); expect(far).toBeLessThanOrEqual(PVP.arenaR + 20); expect(frozen).toBe(true); expect(m.seats[0].clashSec.length).toBeGreaterThanOrEqual(3); expect(m.seats.every((s) => s.w.pvp!.on === false && !s.w.enemies.live.some((e) => e.alive && e.rival >= 0))).toBe(true);
  }, 60000);
  it('四人：名次一致；有人中途消失會判離線並墊底', () => {
    const m = match(['knight_sword', 'fire_pot', 'moon_glaive', 'frost_wolves'], 207, (s, h) => { if (h.t > 1_000_000 + 120_000) s[2].dead = true; }), o = m.seats[0].order!; expect(o.length).toBe(4); expect(o[3]).toBe(2); for (const i of [1, 3]) expect(m.seats[i].order).toEqual(o);
  }, 90000);
  it('2v2 練習場：隊友是分身而不是目標；決鬥場清空、醫生施法、符文效果停用；寶箱獎數相同', () => {
    let mates = 0, foes = 0; const p = practice(4, 'throwing_dagger', 9, 'team'); expect(new Set(p.s.order!.slice(0, 2).map((i) => i % 2)).size).toBe(1); void mates; void foes;
    const w = createWorld(31, 'knight_sword', PVP.diff); w.pvp = newPvp(0, 4, 'team'); w.pvp.teams = [0, 1, 0, 1]; w.wideT = w.time + 20; enterClash(w, 0, 40, [{ side: 1, name: 'a', pw: 40, sc: 'free', bl: 0, load: 'ballista_bolt:8:0,moon_glaive:8:0||' }, { side: 3, name: 'b', pw: 40, sc: 'free', bl: 0 }], [{ side: 2, name: 'c' }]);
    for (const r of w.pvp.rivals) r.vw = r.vh = 3000; mates = w.mates.length; foes = w.enemies.live.filter((e) => e.rival >= 0).length; expect([mates, foes]).toEqual([1, 2]); expect(w.wideT).toBe(0); let doc = 0, red = 0; const side = new Set<string>();
    for (let i = 0; i < 60 * 20; i++) { w.pvp.left = 40 - i / 60; w.pvp.hp = 100; w.evN = 0; w.pvp.rivals[0].tx = w.player.x + 200; w.pvp.rivals[0].ty = w.player.y; step(w, still); for (const t of w.telegraphs.live) { red++; expect(t.side).toBe(DOC_SIDE); } for (const G of w.ghosts) for (const q of G.w.projectiles.live) side.add(q.src.id); doc = w.pvp.doc; }
    expect(doc).toBeGreaterThanOrEqual(5); expect(red).toBeGreaterThan(0); expect(side.has('ballista_bolt')).toBe(true); expect(side.has('moon_glaive')).toBe(true); leaveClash(w); expect(w.wideT).toBeGreaterThan(w.time); expect(w.mates.length).toBe(0);
    const roll = (luck: number): number[] => { const q = createWorld(77, 'knight_sword', PVP.diff); q.pvp = newPvp(0, 2); q.player.stats.luck = luck; q.rng.next(); return Array.from({ length: 30 }, () => rollChestTier(q)); }; expect(roll(0)).toEqual(roll(80)); expect(new Set(roll(0)).size).toBeGreaterThan(1);
  }, 60000);
  it('練習場可以打完一場', () => { const p = practice(3, 'throwing_dagger', 9); expect(p.s.order!.length).toBe(3); expect(p.secs).toBeGreaterThan(200); expect(p.secs).toBeLessThan(620); }, 60000);
  it('決鬥前倒下不會結束遊戲：戰意不變、滿血再起', () => { const w = createWorld(4, 'knight_sword', 'normal'); w.pvp = newPvp(0, 2); w.player.hp = 1; w.cheats.noSpawn = true; hurtPlayer(w, 999, 0, 0); expect(w.phase).toBe('playing'); expect(w.pvp.deaths).toBe(1); expect(w.pvp.will).toBe(PVP.will.start); expect(w.player.hp).toBe(w.player.stats.maxHp); expect(hurtPlayer(w, 999, 0, 0)).toBe(false); });
});
describe('真實武器互打', () => {
  const duel = (load: string, d: number, hw = 640): { w: ReturnType<typeof createWorld>; go: (s: number, move?: (i: number) => void) => number } => {
    const w = createWorld(31, 'knight_sword', PVP.diff); w.pvp = newPvp(0, 2); w.player.stats.dodge = 0; enterClash(w, 0, 40, [{ side: 1, name: 'a', pw: 40, sc: 'free', bl: 0, load }]); const P = w.pvp, r = P.rivals[0]; w.weapons.length = 0; r.vw = hw;
    return { w, go: (s, move) => { const h = P.hp; for (let i = 0; i < s * 60; i++) { P.left = 30; P.doc = 99; r.tx = P.cx + 300; r.ty = P.cy; r.f = Math.PI; w.player.x = w.player.px = P.cx + 300 - d; w.player.y = w.player.py = P.cy; move?.(i); w.evN = 0; step(w, still); } return h - P.hp; } };
  };
  it('近身武器只有走到面前才會中；場上不再有模擬的紅圈與彈幕', () => {
    const near = duel('knight_sword:8:0||', 70), far = duel('knight_sword:8:0||', 420); expect(near.go(4)).toBeGreaterThan(3); expect(far.go(4)).toBe(0); expect(near.w.telegraphs.count + near.w.shots.count + far.w.telegraphs.count + far.w.shots.count).toBe(0);
  });
  it('遠程武器會真的飛過來；在對方螢幕外不會被鎖定；閃現期間不受傷', () => {
    const a = duel('ballista_bolt:8:0||', 300); expect(a.go(6)).toBeGreaterThan(3); expect(duel('ballista_bolt:8:0||', 300, 200).go(6)).toBe(0); const c = duel('ballista_bolt:8:0||', 300); expect(c.go(6, () => (c.w.player.blinkT = 1))).toBe(0);
  });
  it('攔截也擋得下對手的飛行物，每發消耗 2；額度不足就擋不住', () => {
    const a = duel('throwing_dagger:8:0||', 220), w = a.w; const src = newWeapon(w, 'holy_shield'); let n = 0, used = 0; a.go(4, () => { const p0 = (src.parry = 10); const c = clearShots(w, src, w.player.x, w.player.y, 160); n += c; used += p0 - src.parry!; }); expect(n).toBeGreaterThan(3); expect(used).toBeCloseTo(n * PARRY.boss, 5); expect(PARRY.boss).toBe(2);
    let m = 0; const b = duel('throwing_dagger:8:0||', 220); const q = newWeapon(b.w, 'holy_shield'); b.go(4, () => { q.parry = 1; m += clearShots(b.w, q, b.w.player.x, b.w.player.y, 160); }); expect(m).toBe(0);
  });
  it('自己解封的傳奇不影響決鬥場，離場後接續', () => {
    const w = createWorld(31, 'knight_sword', PVP.diff); w.pvp = newPvp(0, 2); w.cheats.noSpawn = true; w.field.speed = 2; w.field.stop = 1e9; w.field.tide = true; w.field.lock = { x: 0, y: 0, hw: 300, hh: 200 };
    enterClash(w, 0, 40, [{ side: 1, name: 'a', pw: 40, sc: 'free', bl: 0 }]); const y = w.player.y; for (let i = 0; i < 60; i++) step(w, still); expect([w.field.speed, w.field.stop, w.field.tide, w.field.lock]).toEqual([0, 0, false, null]); expect(Math.abs(w.player.y - y)).toBeLessThan(400); leaveClash(w); expect([w.field.speed, w.field.tide, w.field.lock?.hw]).toEqual([2, true, 300]);
  });
});
describe('傳送時還有升級沒選', () => {
  it('同一組牌留到離場再選，決鬥中不跳升級與寶箱', () => {
    const w = createWorld(31, 'knight_sword', PVP.diff); w.pvp = newPvp(0, 2); w.cheats.noSpawn = true; w.pendingLevels = 3; settlePhase(w); expect(w.phase).toBe('levelup');
    const c = w.choices.map((x) => x.id), n = w.pendingLevels, own = w.weapons.length + w.passives.length; enterClash(w, 0, 40, [{ side: 1, name: 'a', pw: 40, sc: 'free', bl: 0 }]); expect(w.phase).toBe('playing'); w.chestQueue = 1;
    for (let i = 0; i < 120; i++) { step(w, still); expect(w.phase).toBe('playing'); } expect(w.weapons.length + w.passives.length).toBe(own);
    leaveClash(w); expect(w.phase).toBe('levelup'); expect(w.choices.map((x) => x.id)).toEqual(c); expect(w.pendingLevels).toBe(n); expect(chooseLevelUp(w, 0)).toBe(true); expect(w.phase).toBe('chest'); closeChest(w); expect(w.phase).toBe('levelup');
  });
});
describe('除錯面板', () => { it('首領清單：傳奇 → 特殊 → 一般', () => { const k = bossList().map((x) => x.kind); expect(k.length).toBe(39); expect(k.slice(0, 7).every((x) => x === 'legend')).toBe(true); expect(k.lastIndexOf('special')).toBeLessThan(k.indexOf('normal')); expect(k.filter((x) => x === 'special').length).toBe(10); }); });
