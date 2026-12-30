import { describe, expect, it } from 'vitest';
import { PVP } from '../src/config/pvp';
import { botUser, notReady, seal } from '../src/net/pvp';
import { botSides } from '../src/sim/bots';
import { hurtPlayer } from '../src/sim/combat';
import { createWorld, step } from '../src/sim/engine';
import { candidates, findWeapon, grantWeapon } from '../src/sim/progression';
import { arenaAt, clearArena, enterClash, leaveClash, newPvp } from '../src/sim/pvp';
import { clashPoints, eloDeltas, finalOrder, pvpState, stakesOf, teamOf, type PvpRoom, type PvpUser } from '../src/sim/pvpRules';
import { SeededRng } from '../src/sim/rng';
import { spawnBoss, spawnEnemy } from '../src/sim/spawn';
import { match, practice } from './pvpHarness';

const still = { mx: 0, my: 0, aim: false, ax: 1, ay: 0 };
const man = (i: number, t?: number): PvpUser => ({ pid: 'p' + i, name: '玩家' + i, elo: 1000, g: 20, starter: 'knight_sword', ...(t === undefined ? {} : { t }) });
const room = (mode: PvpRoom['mode'], u: PvpUser[]): PvpRoom => ({ kind: 'pvp', state: 'pvpwait', mode, n: u.length, created: 0, readyAt: 0, seed: 5, build: '', u: Object.fromEntries(u.map((x, i) => [i, x])) });
const quiet = (mode: 'duel' | 'team' | 'ffa' = 'duel'): ReturnType<typeof createWorld> => { const w = createWorld(31, 'knight_sword', PVP.diff); w.pvp = newPvp(0, mode === 'team' ? 4 : 2, mode); if (mode === 'team') w.pvp.teams = [0, 1, 0, 1]; w.cheats.noSpawn = true; return w; };
describe('對戰通用規則', () => {
  it('首領生命 150%、NvN 依隊伍人數每人 +50%；雜兵與精英 120% 移速；不滅誓約不進選項', () => {
    const base = createWorld(31, 'knight_sword', PVP.diff); const hp = spawnBoss(base, 0, 300, 0)!.maxHp; for (const [m, k] of [['duel', 1.5], ['team', 1.5]] as const) expect(spawnBoss(quiet(m), 0, 300, 0)!.maxHp / hp).toBeCloseTo(k, 5);
    const a = createWorld(9, 'knight_sword', PVP.diff), b = quiet(); const x = spawnEnemy(a, 'serf', 200, 0)!.speed; b.rng = new SeededRng(1); a.rng = new SeededRng(1); expect(spawnEnemy(b, 'serf', 200, 0)!.speed / spawnEnemy(a, 'serf', 200, 0)!.speed).toBeCloseTo(1.2, 5); expect(x).toBeGreaterThan(0);
    b.level = 60; expect(candidates(b).some((c) => c.c.id === 'undying_oath')).toBe(false); expect(candidates(a).some((c) => c.c.id === 'undying_oath')).toBe(true);
  });
  it('決鬥場內沒有木箱與符文石', () => { for (let seed = 1; seed < 12; seed++) { const w = createWorld(seed, 'knight_sword', PVP.diff), m = w.map; for (let k = 0; k < 3; k++) { clearArena(m, k); const c = arenaAt(m, k); let n = 0; for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) for (const q of m.chunk(Math.floor(c.x / 512) + x, Math.floor(c.y / 512) + y).crates) if (Math.hypot(q.x - c.x, q.y - c.y) < PVP.arenaR) n++; expect(n).toBe(0); expect(m.runesIn(c.x - 1290, c.y - 1290, c.x + 1290, c.y + 1290).filter((q) => Math.hypot(q.x - c.x, q.y - c.y) < PVP.arenaR).length).toBe(0); } } });
  it('決鬥前每倒下一次扣一分，會影響勝負；NvN 扣自己的分，勝負看整隊總分', () => {
    const d = room('duel', [man(0), man(1)]); d.r = { 0: { 0: 1001, 1: 3 }, 1: { 0: 1001, 1: 3 }, 2: { 0: 1001, 1: 3 } }; expect(pvpState(d, 0, 1e7).pts[0]).toBe(3); d.dd = { 0: 2 }; const s = pvpState(d, 0, 0); expect(s.pts).toEqual([-2, 0]); expect(pvpState(d, 0, 1e7).pts[0]).toBe(1);
    const t = room('team', [man(0, 0), man(1, 1)]); t.dd = { 0: 2 }; expect(pvpState(t, 0, 0).pts).toEqual([-2, 0]); expect(finalOrder(t, [2, 0])[0]).toBe(0);
    const q = room('team', [man(0, 0), man(1, 0), man(2, 1), man(3, 1)]); expect(teamOf(q, finalOrder(q, [-3, 1, 0, 0])[0])).toBe(1);
  });
});
describe('人機與計分', () => {
  it('大亂鬥：只有真人計分與下注，依真人名次分配', () => {
    const d = room('ffa', [man(0), man(1), man(2), botUser(3, [], 'war_axe'), botUser(4, [], 'war_axe')]); d.r = { 0: { 0: 5, 1: 1010, 2: 9, 3: 1090, 4: 1080 } }; expect(clashPoints(d, 0)).toEqual([0, 2, 1, 0, 0]); expect(stakesOf(d).slice(3)).toEqual([0, 0]);
    const o = finalOrder(d, [0, 2, 1, 0, 0]); expect(o.slice(0, 3)).toEqual([1, 2, 0]); const e = eloDeltas(d, o); expect(e.reduce((a, b) => a + b, 0)).toBe(0); expect(e[1]).toBeGreaterThan(0); expect(e[0]).toBeLessThan(0); expect(e.slice(3)).toEqual([0, 0]);
  });
  it('開打條件與座位排緊', () => {
    const d = room('team', [man(0, 0), man(1, 0), botUser(2, [], 'war_axe', 1)]); expect(notReady(d)).toContain('真人'); d.u[1].t = 1; expect(notReady(d)).toContain('相同'); d.u[3] = botUser(3, [], 'war_axe', 0); expect(notReady(d)).toBe('');
    const f = room('ffa', [man(0), botUser(1, [], 'war_axe'), man(2)]); delete f.u[1]; f.u[7] = botUser(7, [], 'war_axe'); f.n = 10; const s = seal(f); expect(s.n).toBe(3); expect([s.u[0].pid, s.u[1].pid, s.u[2].bot]).toEqual(['p0', 'p2', 1]);
  });
  it('十人大亂鬥（兩位真人、八位人機）打得完且各端名次一致', () => { const m = match(['knight_sword', 'moon_glaive'], 61, undefined, 700, 'ffa', 8); expect(m.seats[0].order!.slice(0, 2).sort()).toEqual([0, 1]); expect(m.seats[1].order).toEqual(m.seats[0].order); expect(m.seats[0].st!.pts.slice(2).every((p) => p === 0)).toBe(true); }, 110000);
});
describe('NvN', () => {
  it('同隊共用獵場與守護裝備；決鬥整隊同一點進場；沒救起來就半血；倒下的人等這一輪結束', () => {
    let shared = false, together = Infinity, apart = 0, half = 0, waited = 0, sameFoes = 0; let armed = false;
    const m = match(['knight_sword', 'fire_pot', 'moon_glaive', 'ballista_bolt'], 88, (s, h) => {
      const [a, b, c] = s, t = (h.t - 1e6) / 1000; if (t > 20 && !armed) { armed = true; for (let k = 0; k < 4; k++) grantWeapon(a.w, 'silver_chain'); } if (t > 24 && t < 40) { shared ||= !!findWeapon(c.w, 'silver_chain'); expect(findWeapon(b.w, 'silver_chain') && !findWeapon(a.w, 'silver_chain')).toBeFalsy(); const ids = new Set(a.w.enemies.live.map((e) => e.uid)); sameFoes = Math.max(sameFoes, c.w.enemies.live.filter((e) => ids.has(e.uid)).length); }
      if (t > 82 && t < 83 && !c.w.coop?.down && c.w.coop) { c.w.player.iframe = 0; a.w.player.x = c.w.player.x + 900; hurtPlayer(c.w, 1e6, 0, 0); }
      if (a.w.pvp!.on && c.w.pvp!.on && a.w.pvp!.t < 0.1) { together = Math.min(together, Math.hypot(a.w.player.x - c.w.player.x, a.w.player.y - c.w.player.y)); if (b.w.pvp!.on) apart = Math.hypot(a.w.player.x - b.w.player.x, a.w.player.y - b.w.player.y); if (!half) half = c.w.pvp!.hp; }
      for (const q of s) if (q.w.pvp!.on && q.w.pvp!.hp <= 0) waited++;
    }, 700, 'team');
    expect(shared).toBe(true); expect(sameFoes).toBeGreaterThan(5); expect(together).toBeLessThan(150); expect(apart).toBeGreaterThan(900); expect(half).toBeLessThan(60); expect(waited).toBeGreaterThan(30); const o = m.seats[0].order!; for (const s of m.seats) expect(s.order).toEqual(o); expect(teamOf(m.hub.room, o[0])).toBe(teamOf(m.hub.room, o[1])); expect(m.seats[0].st!.pts[0]).toBeGreaterThan(m.seats[0].st!.pts[2]);
  }, 110000);
  it('含人機的 3v3：人機在獵場真的打怪，決鬥也參戰', () => { let k = 0; const m = match(['knight_sword', 'moon_glaive'], 91, (s) => { k = Math.max(k, ...s.map((x) => botSides(x.w).length)); }, 700, 'team', 4); expect(k).toBe(2); expect(m.seats[0].order!.length).toBe(6); expect(m.seats[1].order).toEqual(m.seats[0].order); }, 110000);
  it('練習場可以打完', () => { const p = practice(6, 'throwing_dagger', 9, 'team'); expect(p.s.order!.length).toBe(6); }, 60000);
  it('倒下的人離場後滿血，合作狀態接回來', () => { const w = quiet('team'); w.pvp!.coop = null; enterClash(w, 0, 40, [{ side: 1, name: 'a', pw: 40, sc: 'free', bl: 0 }], [{ side: 2, name: 'b' }]); w.pvp!.hp = 0; const x = w.player.x; step(w, { ...still, mx: 1 }); expect(w.player.x).toBe(x); leaveClash(w); expect(w.player.hp).toBe(w.player.stats.maxHp); });
});
