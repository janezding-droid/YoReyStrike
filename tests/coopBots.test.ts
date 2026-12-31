import { describe, expect, it } from 'vitest';
import { ROSTER } from '../src/config/bosses';
import { COOP } from '../src/config/coop';
import { schoolOf } from '../src/config/schools';
import { botSides, botWorld } from '../src/sim/bots';
import { hurtEnemy, hurtPlayer } from '../src/sim/combat';
import { collect } from '../src/sim/pickupsSystem';
import { candidates, findPassive, findWeapon, grantPassive, grantWeapon, evolve, skipLevelUp } from '../src/sim/progression';
import { readSum, sumOf } from '../src/sim/runLog';
import { loadWorld, saveWorld } from '../src/sim/saveState';
import { spawnBoss, spawnEnemy } from '../src/sim/spawn';
import { resultRows, topOf } from '../src/ui/coopResult';
import { openRoom, type CoopRoom } from '../src/net/coop';
import { party } from './coopHarness';

const up = (f: () => void, n: number): void => { for (let i = 0; i < n; i++) f(); };
describe('合作：全隊共用', () => {
  it('守護類武器每升 4 級分給隊友 1 級（向上取整）、進化各自來；守護被動與指定被動完全共用；其他不共用', () => {
    const { ps: [a, b], run } = party(2); run(1); const lv = (p: typeof a): number => findWeapon(p.w, 'holy_shield')?.level ?? 0; up(() => grantWeapon(a.w, 'holy_shield'), 3); grantPassive(a.w, 'vital_chalice'); grantPassive(a.w, 'undying_oath'); grantPassive(a.w, 'might_crest'); grantWeapon(a.w, 'war_axe'); run(1.5);
    expect([a, b].map(lv)).toEqual([3, 1]); expect(findPassive(b.w, 'vital_chalice')!.level).toBe(1); for (const id of ['undying_oath', 'might_crest']) expect(findPassive(b.w, id)).toBeUndefined(); expect(findWeapon(b.w, 'war_axe')).toBeUndefined();
    grantWeapon(a.w, 'holy_shield'); run(1.5); expect([a, b].map(lv)).toEqual([4, 1]); up(() => grantWeapon(b.w, 'holy_shield'), 4); run(1.5); expect([a, b].map(lv)).toEqual([5, 5]); grantWeapon(b.w, 'holy_shield'); run(1.5); expect([a, b].map(lv)).toEqual([6, 6]);
    const i = findWeapon(a.w, 'holy_shield')!; grantPassive(a.w, i.def.evo.passive!); expect(evolve(a.w, i)).toBe(true); run(1.5); expect(findWeapon(a.w, 'holy_shield')!.evolved).toBe(true); expect(findWeapon(b.w, 'holy_shield')!.evolved).toBe(false);
    const r = loadWorld(saveWorld(b.w)); expect(findWeapon(r, 'holy_shield')!.level).toBe(6); expect(r.team!.by[0].holy_shield).toBe(4);
  });
  it('流派件數合併計算；新武器不出現隊友已有的，共用裝備與被動不限', () => {
    const { ps: [a, b], run } = party(2); run(1); grantWeapon(a.w, 'war_axe'); grantWeapon(b.w, 'throwing_dagger'); grantWeapon(b.w, 'moon_glaive'); grantPassive(b.w, 'might_crest'); run(1.5);
    expect(schoolOf('war_axe')).toBe('throw'); expect(a.w.sets.throw.n).toBe(3); expect(b.w.sets.throw.n).toBe(3); expect(a.w.sets.throw.tier).toBe(1);
    const l = candidates(a.w).map((c) => c.c.id); expect(l).not.toContain('moon_glaive'); expect(l).not.toContain('throwing_dagger'); expect(l).toContain('might_crest'); expect(l).toContain('war_axe'); expect(candidates(b.w).map((c) => c.c.id)).not.toContain('war_axe');
  });
  it('選回血時全隊各回一半；炸彈在每個人的位置引爆；每秒回 1 滴', () => {
    const { ps: [a, b], run } = party(2); run(1); for (const p of [a, b]) { p.w.weapons.length = 0; p.w.player.hp = 20; } b.w.player.x = 5000; run(0.3); const h0 = b.w.player.hp; run(1); expect(b.w.player.hp - h0).toBeCloseTo(1, 1);
    a.hold = true; a.w.phase = 'levelup'; expect(skipLevelUp(a.w)).toBe(true); a.hold = false; const at = b.w.player.hp; run(0.4); expect(b.w.player.hp - at).toBeGreaterThan(15);
    const e = spawnEnemy(a.w, 'serf', 5100, 0)!, f = spawnEnemy(a.w, 'serf', 100, 0)!; for (const q of [e, f]) { q.speed = 0; q.hp = q.maxHp = 5; } run(0.5); collect(a.w, 'bomb', 0); run(0.6); expect(e.alive).toBe(false); expect(f.alive).toBe(false);
  });
});
describe('合作：人機', () => {
  it('會跟著真人、打怪升級；擊殺與經驗算牠自己的；其他人看得到牠的裝備', () => {
    const { ps: [a, b], run } = party(2, { bots: 3, quiet: false, diff: 'normal' }); for (const p of [a, b]) p.w.cheats.god = true; run(60); expect(botSides(a.w)).toEqual([2, 3, 4]); expect(botSides(b.w)).toEqual([]);
    const gs = botSides(a.w).map((s) => botWorld(a.w, s)!); expect(gs.reduce((n, g) => n + g.stats.kills, 0)).toBeGreaterThan(20); expect(Math.max(...gs.map((g) => g.level))).toBeGreaterThan(2);
    for (const m of b.w.mates.filter((q) => q.bot)) { expect(m.load.length).toBeGreaterThan(5); const g = botWorld(a.w, m.side)!; expect(Math.hypot(m.x - g.player.x, m.y - g.player.y)).toBeLessThan(160); }
    // 人機彼此、與真人都不拿同一把（共用的除外）
    const ids = [a.w, b.w, ...gs].flatMap((g) => g.weapons.filter((i) => !i.temp && schoolOf(i.id) !== 'guard').map((i) => i.id)); expect(new Set(ids).size).toBeGreaterThanOrEqual(ids.length - 1);
  });
  it('真人選走同一把時人機交出武器並拿回等級', () => {
    const { ps: [a], run } = party(1, { bots: 1 }); run(1); const g = botWorld(a.w, 1)!; for (const i of [...g.weapons]) if (schoolOf(i.id) !== 'guard') g.weapons.splice(g.weapons.indexOf(i), 1); up(() => grantWeapon(g, 'moon_glaive'), 4); up(() => grantWeapon(g, 'fire_pot'), 2); run(1.5);
    expect(candidates(a.w).map((c) => c.c.id)).toContain('moon_glaive'); expect(candidates(g).map((c) => c.c.id)).not.toContain('knight_sword'); const sum = (): number => g.weapons.reduce((s, i) => s + i.level, 0) + g.passives.reduce((s, p) => s + p.level, 0) + [...g.blessings.values()].reduce((s, v) => s + v, 0), was = sum();
    grantWeapon(a.w, 'moon_glaive'); run(1.5); expect(findWeapon(g, 'moon_glaive')).toBeUndefined(); expect(sum()).toBe(was);
  });
  it('人機會救人，也會被救；真人全倒但人機還站著就不算輸；全倒才結束', () => {
    const { ps: [a], run } = party(1, { bots: 2 }); run(1); const w = a.w; w.player.iframe = 0; hurtPlayer(w, 1e6, 0, 0); expect(w.coop!.down).toBe(true); run(12); expect(w.coop!.down).toBe(false); expect(botSides(w).reduce((n, s) => n + botWorld(w, s)!.log.saves, 0)).toBe(1);
    const g = botWorld(w, 1)!; g.player.iframe = g.player.shotT = 0; hurtPlayer(g, 1e6, 0, 0); run(0.1); expect(w.mates.find((m) => m.side === 1)!.down).toBe(true); w.player.x = g.player.x; w.player.y = g.player.y; run(COOP.reviveSec + 1); expect(w.mates.find((m) => m.side === 1)!.down).toBe(false);
    run(4); for (const s of botSides(w)) { const q = botWorld(w, s)!; q.player.iframe = q.player.shotT = 0; hurtPlayer(q, 1e6, 0, 0); } w.player.iframe = 0; hurtPlayer(w, 1e6, 0, 0); run(1); expect(w.phase).toBe('gameover'); expect(w.coop!.won).toBe(false);
  });
  it('換人帶隊後人機接續原本的裝備', () => {
    const { ps: [a, b], run } = party(2, { bots: 1 }); run(1); const g = botWorld(a.w, 2)!; up(() => grantWeapon(g, 'fire_pot'), 3); run(3); a.g.quit(a.w); a.off = true; run(5); expect(b.w.coop!.lead).toBe(true); const h = botWorld(b.w, 2)!; expect(findWeapon(h, 'fire_pot')!.level).toBe(3);
  });
  it('真人頂替人機：接手等級與裝備；未滿時以最低等級加入並補領寶箱', () => {
    const P = party(2, { bots: 1 }), { ps: [a, b], run } = P; run(1); for (const p of [a, b]) { p.w.cheats.god = true; p.w.level = 9; } const g = botWorld(a.w, 2)!; g.level = 14; up(() => grantWeapon(g, 'fire_pot'), 3); run(2.5);
    const e = spawnBoss(a.w, 0, 300, 0)!; e.bossRt!.grey = 0; a.w.wave.bossOrder = 1; run(0.5); hurtEnemy(a.w, e, e.maxHp * 9, null, 0, 0, 0, 4); run(1); expect(a.w.log.all).toBeGreaterThan(0); const lv = botWorld(a.w, 2)!.level;
    const c = P.join(2); c.w.cheats.god = true; run(4); expect(botSides(a.w)).toEqual([]); expect(c.w.coop!.fresh).toBe(false); expect(c.w.level).toBeGreaterThanOrEqual(lv); expect(findWeapon(c.w, 'fire_pot')!.level).toBeGreaterThanOrEqual(3); expect(findWeapon(c.w, 'war_axe')).toBeUndefined();
    const lo = Math.min(...[a, b, c].map((p) => p.w.level)), q = P.join(3); q.w.cheats.god = true; q.hold = true; run(4); expect(q.w.level).toBe(lo); expect(q.w.chestQueue).toBe(a.w.log.all); expect(Math.hypot(q.w.player.x - a.w.player.x, q.w.player.y - a.w.player.y)).toBeLessThan(400);
  });
});
it('開打時人機的起始武器與任何人相同就更換', () => { const u = (starter: string, bot = false): CoopRoom['u'][string] => ({ pid: starter, name: starter, starter, ...(bot ? { bot: 1 as const } : {}) }), d = openRoom({ kind: 'coop', state: 'coopwait', cid: '', code: '', seed: 1, diff: 'ultra', build: '', created: 0, u: { 0: u('war_axe'), 1: u('war_axe', true), 2: u('fire_pot'), 4: u('fire_pot', true) } }); expect(d.state).toBe('coop'); expect(d.n).toBe(4); expect(d.u[0].starter).toBe('war_axe'); expect(new Set(Object.values(d.u).map((x) => x.starter)).size).toBe(4); });
describe('合作：結算', () => {
  it('擊敗全部一階首領：先報喜 3 秒，再以通關結束；統計與榜單正確', () => {
    const { ps: [a, b], run } = party(2, { bots: 1 }); run(1); for (const p of [a, b]) p.w.cheats.god = true; const e = spawnBoss(a.w, 0, 300, 0)!; e.bossRt!.grey = 0; run(0.5); const q = b.w.enemies.live.find((x) => x.uid === e.uid)!; hurtEnemy(b.w, q, e.maxHp * 9, null, 0, 0, 0, 4); run(1); expect([a, b].map((p) => p.w.log.boss)).toEqual([0, 1]);
    a.w.cheats.noBoss = true; a.w.wave.defeated = Array.from({ length: ROSTER }, (_, k) => k); a.w.wave.bossOrder = ROSTER; run(1); expect([a, b].map((p) => p.w.coop!.won)).toEqual([true, true]); expect(a.w.phase).not.toBe('gameover'); b.w.player.iframe = 0; b.w.cheats.god = false; expect(hurtPlayer(b.w, 1e6, 0, 0)).toBe(false);
    run(3); expect([a, b].map((p) => p.w.phase)).toEqual(['gameover', 'gameover']); expect(b.w.coop!.won).toBe(true); const l = resultRows(b.g, b.w); expect(l.length).toBe(3); expect(topOf(l, (s) => s.bosses)!.names).toBe('玩家1'); expect(readSum(sumOf(b.w)).deaths).toBe(0);
  });
});
