import { describe, expect, it } from 'vitest';
import { LEGEND, LEGENDS } from '../src/config/legends';
import { PVP } from '../src/config/pvp';
import { hurtEnemy, hurtPlayer } from '../src/sim/combat';
import type { Enemy } from '../src/sim/contracts';
import { createWorld, step } from '../src/sim/engine';
import { plate, platePos } from '../src/sim/legends';
import { spawnEnemy } from '../src/sim/spawn';
import { enterClash, leaveClash, newPvp } from '../src/sim/pvp';
import { inArena, legendHear, legendReport } from '../src/sim/pvpLegends';
import { loadWorld, saveWorld } from '../src/sim/saveState';
import type { World } from '../src/sim/world';

const still = { mx: 0, my: 0, aim: false, ax: 1, ay: 0 }, LAST = PVP.rounds - 1;
interface Duo { w: World[]; tick(n: number, f?: (k: number) => void): void; toast: string[][] }
function duo(seed: number, k = LAST, n = 2): Duo {
  const w = Array.from({ length: n }, (_, s) => { const q = createWorld(seed, 'knight_sword', PVP.diff); q.pvp = newPvp(s, n); q.pvp.pw = 40; q.cheats.noSpawn = true; q.weapons.length = 0; q.time = 240 + s * 0.4; enterClash(q, k, 40, Array.from({ length: n }, (_, i) => i).filter((i) => i !== s).map((i) => ({ side: i, name: `P${i}`, pw: 40, sc: 'free', bl: 0, load: '' }))); return q; }), toast = w.map(() => [] as string[]);
  return { w, toast, tick: (m, f) => { for (let i = 0; i < m; i++) { f?.(i); w.forEach((q, s) => { q.pvp!.left = 30; q.pvp!.doc = 99; q.evN = 0; step(q, still); for (let e = 0; e < q.evN; e++) if (q.events[e].type === 'toast') toast[s].push(q.events[e].s); }); if (i % 3 === 0) w.forEach((q, s) => w.forEach((o, t) => { if (s === t) return; const r = o.pvp!.rivals.find((x) => x.side === s)!; r.tx = q.player.x; r.ty = q.player.y; r.hp = q.pvp!.hp; legendHear(o, s, legendReport(q)); })); } } };
}
const stepOn = (w: World, j: number): void => { platePos(w.map.sites[w.pvp!.leg[j].site], 2); w.player.x = w.player.px = plate.x; w.player.y = w.player.py = plate.y; };
const boss = (w: World, j: number): Enemy | undefined => w.enemies.live.find((e) => e.alive && e.uid === w.pvp!.leg[j].uid);
/** 找一個種子，讓指定的傳奇被抽到 */
const seedOf = (id: string): [number, number] => { for (let s = 1; s < 400; s++) { const d = createWorld(s, 'knight_sword', PVP.diff); d.pvp = newPvp(0, 2); enterClash(d, LAST, 40, [{ side: 1, name: 'x', pw: 40, sc: 'free', bl: 0 }]); const j = d.pvp.leg.findIndex((L) => LEGENDS[L.i].id === id); if (j >= 0) return [s, j]; } throw new Error(id); };
describe('最後一局的地方傳奇', () => {
  it('只有最後一局才有兩座封印陣，各端相同，不含空間行者與瘟疫醫生；離場後全部收掉', () => {
    const ids = new Set<string>();
    for (let s = 1; s < 25; s++) { const { w } = duo(s); expect(w[0].pvp!.leg.length).toBe(2); expect(w[0].pvp!.leg.map((L) => L.i)).toEqual(w[1].pvp!.leg.map((L) => L.i)); expect(new Set(w[0].pvp!.leg.map((L) => L.i)).size).toBe(2); for (const L of w[0].pvp!.leg) ids.add(LEGENDS[L.i].id); const a = w[0].map.sites.slice(-2), b = w[1].map.sites.slice(-2); expect(a.map((q) => [q.x, q.y])).toEqual(b.map((q) => [q.x, q.y])); for (const q of a) expect(Math.hypot(q.x - w[0].player.x, q.y - w[0].player.y)).toBeGreaterThan(LEGEND.plateR + LEGEND.plateHit); }
    expect(ids.has('walker')).toBe(false); expect(ids.has('doctor')).toBe(false); expect(ids.size).toBeGreaterThan(5); expect(duo(3, LAST - 1).w[0].pvp!.leg.length).toBe(0);
    const { w: [w] } = duo(5), n = w.map.sites.length; leaveClash(w); expect(w.map.sites.length).toBe(n - 2);
  });
  it('進場回滿血；踩一塊板子就解封，其他人看到「跟你爆了」', () => {
    const D = duo(4), [a, b] = D.w; expect(a.pvp!.hp).toBe(100); D.tick(5); stepOn(a, 0); D.tick(10); expect(a.map.sites[a.pvp!.leg[0].site].state).toBe(3); expect(D.toast[1]).toEqual(['P0跟你爆了']); expect(D.toast[0].some((t) => t.includes('爆'))).toBe(false); D.tick(150); expect(boss(a, 0)).toBeTruthy(); expect(boss(b, 0)).toBeTruthy(); expect(boss(b, 1)).toBeFalsy();
  });
  for (const id of ['tree', 'prism', 'editor', 'archer', 'hourglass', 'lighthouse', 'bird']) it(`${id}：各端進度一致、打得倒、離場不留影響`, () => {
    const [s, j] = seedOf(id), D = duo(s), [a, b] = D.w; const mob = spawnEnemy(a, 'serf', 0, 0)!; D.tick(3); stepOn(a, j); D.tick(130); const A = boss(a, j)!, B = boss(b, j)!; expect(A).toBeTruthy(); expect(B).toBeTruthy(); const pos = [mob.x, mob.y];
    let gap = 0; D.tick(600, () => { a.pvp!.hp = b.pvp!.hp = 100; const x = boss(a, j), y = boss(b, j); if (x && y && !x.bossRt!.lg!.split && !y.bossRt!.lg!.split) gap = Math.max(gap, Math.hypot(x.x - y.x, x.y - y.y)); }); expect(gap).toBeLessThan(420); expect([mob.x, mob.y]).toEqual(pos); // 獵場的敵人維持凍結
    if (id === 'hourglass') expect(a.field.speed > 0 && b.field.speed > 0).toBe(true); if (id === 'lighthouse') expect(a.field.tide && b.field.tide).toBe(true); if (id === 'archer') expect(a.field.dark && b.field.dark).toBeTruthy();
    const r = loadWorld(saveWorld(a)); expect(r.pvp!.leg[j].uid).toBe(a.pvp!.leg[j].uid); r.evN = 0; step(r, still);
    const h0 = boss(b, j)!.hp / boss(b, j)!.maxHp; A.armor = 0; hurtEnemy(a, A, A.maxHp * 0.2, null, 0, 0, 0, 4); D.tick(12); if (!A.bossRt!.lg!.split) expect(h0 - boss(b, j)!.hp / boss(b, j)!.maxHp).toBeGreaterThan(0.12);
    A.bossRt!.lg!.split = 0; for (let k = 0; k < 4 && A.alive; k++) { hurtEnemy(a, A, A.maxHp * 2, null, 0, 0, 0, 4); D.tick(200, () => { a.pvp!.hp = b.pvp!.hp = 100; }); } expect(A.alive).toBe(false); expect(boss(b, j)).toBeFalsy(); expect(a.field.speed + a.field.stop).toBe(0); expect(a.field.dark).toBeNull(); expect(a.pickups.count).toBe(0);
    for (const q of D.w) { leaveClash(q); expect(q.enemies.live.some((e) => e.alive && e.bossRt)).toBe(false); expect(q.wave.legendsAlive).toBe(0); expect(q.weapons.every((i) => !(i.offUntil ?? 0) || i.offUntil! < 1e8)).toBe(true); }
  }, 60000);
  it('傳奇的攻擊扣決鬥生命，幅度合理；站在別人身邊時不會算到我頭上', () => {
    const [s, j] = seedOf('tree'), D = duo(s), [a, b] = D.w; stepOn(a, j); D.tick(130); let lo = 100, lob = 100; const S = a.map.sites[a.pvp!.leg[j].site]; D.tick(900, () => { a.player.x = a.player.px = S.x + 330; a.player.y = a.player.py = S.y; b.player.x = b.player.px = a.pvp!.cx - (S.x - a.pvp!.cx); lo = Math.min(lo, a.pvp!.hp); lob = Math.min(lob, b.pvp!.hp); });
    expect(lo).toBeLessThan(85); expect(lo).toBeGreaterThan(0); expect(lob).toBeGreaterThan(lo); expect(a.player.stats.maxHp).toBeGreaterThan(0); expect(inArena(a, boss(a, j)!)).toBe(true); expect(hurtPlayer(a, 5, 0, 0)).toBeDefined();
  }, 30000);
});
