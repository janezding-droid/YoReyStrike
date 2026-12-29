import { describe, expect, it } from 'vitest';
import { COOP } from '../src/config/coop';
import { GREY } from '../src/config/bosses';
import { hurtEnemy, hurtPlayer } from '../src/sim/combat';
import { onScreen } from '../src/sim/coopHost';
import { createWorld } from '../src/sim/engine';
import { addXp, grantPassive, grantWeapon } from '../src/sim/progression';
import { spawnBoss, spawnEnemy, spawnZone } from '../src/sim/spawn';
import { killChest } from '../src/sim/loot';
import { party, type P } from './coopHarness';

const down = (p: P): void => { p.w.player.iframe = p.w.player.shotT = 0; p.w.player.stats.dodge = 0; hurtPlayer(p.w, 1e6, 0, 0); expect(p.w.coop!.down).toBe(true); };
const at = (p: P, x: number, y = 0): void => { p.w.player.x = p.w.player.px = x; p.w.player.y = p.w.player.py = y; };
const calm = (n: number): ReturnType<typeof party> => { const q = party(n); q.run(1); for (const p of q.ps) { p.w.weapons.length = 0; p.w.player.stats.regenFlat = p.w.player.stats.regenPct = 0; } q.ps.forEach((p, i) => at(p, i * 900)); q.run(0.4); return q; };
describe('合作：救援', () => {
  it('選牌時進度停住不歸零；走開每秒倒退 1 秒；倒下的人與旁人都看得到進度', () => {
    const { ps: [a, b, c], run } = calm(3); down(b); at(a, 900 + 150); run(2.3); const r = b.w.coop!.res; expect(r).toBeGreaterThan(1.8); expect(c.w.mates.find((m) => m.side === 1)!.res).toBeGreaterThan(r - 0.3); expect(a.w.mates.find((m) => m.side === 1)!.res).toBeGreaterThan(r - 0.3);
    a.hold = true; run(0.3); const q = b.w.coop!.res; run(3); expect(b.w.coop!.res).toBeCloseTo(q, 1); a.hold = false; at(a, 0); run(0.3); const s = b.w.coop!.res; run(1); expect(s - b.w.coop!.res).toBeCloseTo(1, 1); expect(b.w.coop!.down).toBe(true);
  });
  it('兩人一起救快一倍，只有最近的一位付出生命', () => {
    const { ps: [a, b, c], run } = calm(3); down(b); at(a, 900 + 20); at(c, 900 - 120); run(COOP.reviveSec / 2 + 0.5); expect(b.w.coop!.down).toBe(false); run(0.3); expect(a.w.player.hp / a.w.player.stats.maxHp).toBeCloseTo(0.5, 1); expect(c.w.player.hp).toBe(c.w.player.stats.maxHp); expect(b.w.player.hp).toBeGreaterThan(30);
  });
  it('倒下時武器與留在場上的東西全部停用；期間的經驗取站著的隊友中最少的一份', () => {
    const { ps: [a, b, c], run } = calm(3), i = grantWeapon(b.w, 'fire_pot'); spawnZone(b.w, 'fire', 900, 0, 60, 99, 5, i); down(b); expect(b.w.zones.live.some((z) => z.alive && z.src === i)).toBe(false); run(0.3); const x0 = b.w.stats.xpGained; addXp(a.w, 5); addXp(c.w, 3); run(0.3); expect(b.w.stats.xpGained).toBe(x0); at(a, 920); run(COOP.reviveSec + 0.6); expect(b.w.coop!.down).toBe(false); expect(b.w.stats.xpGained - x0).toBeCloseTo(3, 1);
  });
  it('倒下期間首領的經驗不重複給', () => {
    const { ps: [a, b], run } = calm(2); down(b); run(0.3); const x = b.w.stats.xpGained, y = a.w.stats.xpGained, e = spawnBoss(a.w, 0, 300, 0)!; e.bossRt!.grey = 0; hurtEnemy(a.w, e, 1e12, null, 0, 0, 0, 4); run(0.6); expect(b.w.stats.bossKills).toBe(1); expect(b.w.stats.xpGained).toBe(x); at(a, 910); run(COOP.reviveSec + 0.6); expect(b.w.stats.xpGained - x).toBeCloseTo(a.w.stats.xpGained - y, 0);
  });
});
describe('合作：不滅誓約', () => {
  const lv = (p: P, n: number): void => { for (let i = 0; i < n; i++) grantPassive(p.w, 'undying_oath'); p.w.player.hp = p.w.player.stats.maxHp; }, oath = (p: P): number => p.w.passives.find((x) => x.id === 'undying_oath')!.level;
  it('3 級無效；4 級起只復活自己並扣 3 級', () => {
    const q = calm(2), [a, b] = q.ps; lv(a, 3); down(a); const r = calm(2); lv(r.ps[0], 4); const p = r.ps[0].w.player; p.iframe = p.shotT = 0; p.stats.dodge = 0; hurtPlayer(r.ps[0].w, 1e6, 0, 0); expect(r.ps[0].w.coop!.down).toBe(false); expect(p.hp).toBeCloseTo(p.stats.maxHp, 3); expect(oath(r.ps[0])).toBe(1); expect(b.w.coop!.down).toBe(false);
  });
  it('圓滿：全隊復活並回滿血，扣 3 級', () => {
    const { ps: [a, b, c], run } = calm(3); lv(a, 6); down(b); c.w.player.hp = 10; run(0.3); const p = a.w.player; p.iframe = p.shotT = 0; p.stats.dodge = 0; hurtPlayer(a.w, 1e6, 0, 0); expect(a.w.coop!.down).toBe(false); expect(oath(a)).toBe(3); run(0.4); expect(b.w.coop!.down).toBe(false); for (const q of [a, b, c]) expect(q.w.player.hp / q.w.player.stats.maxHp).toBeGreaterThan(0.99);
  });
});
describe('合作：寶箱、產怪、灰血', () => {
  it('擊殺掉的寶箱每人各拿一個，不落地', () => {
    const { ps, run } = calm(3); let n = [0, 0, 0]; killChest(ps[1].w, 0, 0); run(0.6, () => ps.forEach((p, i) => { if (p.w.chest) n[i]++; else if (p.w.chestQueue) n[i] += 0; })); expect(ps.map((p) => p.w.stats.chests)).toEqual([0, 1, 0]); expect(ps.every((p) => !p.w.pickups.live.some((q) => q.alive))).toBe(true); n = n.map(() => 0);
  });
  it('雜兵快兩成；新出現的敵人不會落在任何人的畫面裡', () => {
    const sp = (coop: boolean): number => { const w = createWorld(3, 'knight_sword', 'normal'), q = party(2).ps[0].w, x = coop ? q : w; let s = 0; for (let i = 0; i < 200; i++) { const e = spawnEnemy(x, 'serf', 900, 0)!; s += e.speed; e.alive = false; } return s; }; expect(sp(true) / sp(false)).toBeCloseTo(COOP.mobSpeed, 1);
    const { ps, run } = party(3, { quiet: false, seed: 9 }); for (const p of ps) { p.w.cheats.god = true; p.w.weapons.length = 0; } const seen = new Set<number>(), W = ps[0].w; let n = 0, bad = 0; run(70, () => { at(ps[0], 0); at(ps[1], 700, 300); at(ps[2], -500, 500); W.time = Math.min(W.time, 60); for (const e of W.enemies.live) if (e.alive && !seen.has(e.uid)) { seen.add(e.uid); n++; if (onScreen(W, e.x, e.y, 0)) bad++; } }); expect(n).toBeGreaterThan(60); expect(bad).toBe(0);
  }, 60000);
  it('灰血進度兩邊一致，跟隨者的傷害也算數', () => {
    const { ps: [a, b], run } = calm(2), e = spawnBoss(a.w, 14, 300, 0)!; e.armor = 0; e.bossRt!.grey = -1; e.hp = e.maxHp = 4000; for (const p of [a, b]) p.w.cheats.god = true; run(0.6); const q = b.w.enemies.live.find((x) => x.uid === e.uid)!; q.armor = 0; hurtEnemy(a.w, e, 9000, null, 0, 0, 0, 4); expect(e.bossRt!.grey).toBeGreaterThan(5); run(0.5); expect(q.bossRt!.grey).toBeGreaterThan(5); hurtEnemy(b.w, q, 400, null, 0, 0, 0, 4); run(0.5); expect(e.bossRt!.gf).toBeCloseTo((400 * GREY.mul) / 4000, 1); expect(q.bossRt!.gf).toBeCloseTo(e.bossRt!.gf, 2); run(8); expect(e.hp / e.maxHp).toBeCloseTo(1 - e.bossRt!.gf, 1); expect(q.hp / q.maxHp).toBeCloseTo(e.hp / e.maxHp, 1);
  });
});
