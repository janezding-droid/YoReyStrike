import { describe, expect, it } from 'vitest';
import { COOP } from '../src/config/coop';
import type { CoopNet, CoopRoom, CoopSnap } from '../src/net/coop';
import { Bot } from '../src/sim/bot';
import { hurtEnemy, hurtPlayer } from '../src/sim/combat';
import { bossScale, coopWarp, newCoop } from '../src/sim/coop';
import type { Enemy } from '../src/sim/contracts';
import { createWorld, step } from '../src/sim/engine';
import { dropGem } from '../src/sim/loot';
import { addXp, grantWeapon } from '../src/sim/progression';
import { loadWorld, saveWorld } from '../src/sim/saveState';
import { spawnBoss } from '../src/sim/spawn';
import type { World } from '../src/sim/world';
import { CoopGame } from '../src/ui/coopGame';
import { applyGm } from '../src/ui/gm';
import { newSlot } from '../src/ui/runSave';
import { moveSpeed } from '../src/sim/movement';

const still = { mx: 0, my: 0, aim: false, ax: 1, ay: 0 };
interface P { w: World; g: CoopGame; say: string[]; hold: boolean; net: { byeCalled: boolean } }
/** 以共享的房間資料模擬多台裝置 */
function party(n: number, quiet = true): { ps: P[]; d: CoopRoom; run(s: number, each?: () => void, bot?: Bot): void } {
  let t = 1e6; const d: CoopRoom = { kind: 'coop', state: 'coop', cid: 'x', code: '123', seed: 5, diff: 'normal', build: '', created: 0, n, u: {}, s: {}, q: {} };
  const ps = Array.from({ length: n }, (_, i): P => {
    d.u[i] = { pid: 'p' + i, name: '玩家' + i, starter: 'knight_sword' }; const w = createWorld(5, 'knight_sword', 'normal'); w.coop = newCoop(i); w.stats.tainted = true; if (quiet) w.cheats.noSpawn = true; const say: string[] = [], net = { byeCalled: false };
    const link = { cid: 'x', side: i, data: d, now: () => t, send: (s: Omit<CoopSnap, 'at'>) => { d.s![i] = { ...(JSON.parse(JSON.stringify(s)) as CoopSnap), at: t }; }, over: async () => { d.state = 'over'; }, bye: (b: object) => { d.q![i] = { ...b, at: t } as never; net.byeCalled = true; }, close: () => undefined } as unknown as CoopNet;
    return { w, g: new CoopGame(link, { say: (x) => say.push(x), over: () => undefined }), say, hold: false, net };
  });
  return { ps, d, run(s, each, bot) { for (let k = 0; k < s * 60; k++) { t += 1000 / 60; for (const p of ps) { p.w.evN = 0; p.g.update(p.w, 1 / 60, p.hold); if (p.w.phase !== 'playing' && p.w.phase !== 'gameover') { if (bot) bot.resolve(p.w); else { p.w.phase = 'playing'; p.w.pendingLevels = 0; } } if (!p.hold) step(p.w, bot ? bot.think(p.w) : still); } each?.(); } } };
}
describe('合作模式', () => {
  it('隊友可見、位置同步；倒下不結束、不掉裝備，靠近 5 秒救起後雙方 30%', () => {
    const { ps: [a, b], run } = party(2); a.w.player.x = 300; run(2); expect(b.w.mates.length).toBe(1); expect(b.w.mates[0].x).toBeCloseTo(300, 0); grantWeapon(b.w, 'war_axe'); const n = b.w.weapons.length;
    hurtPlayer(b.w, 1e6, 0, 0); expect(b.w.coop!.down).toBe(true); expect(b.w.phase).toBe('playing'); run(3); expect(a.w.mates[0].down).toBe(true); expect(b.w.coop!.down).toBe(true); expect(b.w.weapons.length).toBe(n);
    a.w.player.x = b.w.player.x + 20; a.w.player.y = b.w.player.y; run(COOP.reviveSec - 0.5); expect(b.w.coop!.down).toBe(true); run(1.5); expect(b.w.coop!.down).toBe(false); expect(b.w.player.hp / b.w.player.stats.maxHp).toBeCloseTo(0.3, 1); expect(a.w.player.hp / a.w.player.stats.maxHp).toBeCloseTo(0.3, 1);
    b.w.player.iframe = 0; hurtPlayer(b.w, 1e6, 0, 0); run(8); expect(b.w.coop!.down).toBe(false); // 第二次倒下也能救
  });
  it('首領血量合計；一人擊倒則全隊倒下並各自拿到獎勵；人數越多首領越硬', () => {
    const { ps: [a, b, c], run } = party(3); run(1); expect(bossScale(a.w)).toBeCloseTo(1 + 2 * COOP.bossHp); const es = [a, b, c].map((p) => { const e = spawnBoss(p.w, 0, p.w.player.x + 700, 0)!; e.speed = 0; e.armor = 0; p.w.wave.bossOrder = 1; return e; }), hit = (p: P, e: Enemy, k: number): void => { hurtEnemy(p.w, e, e.maxHp * k, p.w.weapons[0], 0, 0, 0, 4); };
    hit(a, es[0], 0.3); hit(b, es[1], 0.3); run(1.5); for (const e of es) expect(e.hp / e.maxHp).toBeLessThan(0.45); hit(c, es[2], 50); run(1.5); expect([a, b, c].map((p) => p.w.stats.bossKills)).toEqual([1, 1, 1]); expect(a.w.gems.live.length + a.w.stats.xpGained).toBeGreaterThan(0);
  });
  it('暫停的人不受傷且時間會跟上；點名字傳送；退出送戰報；全倒才結束', () => {
    const { ps: [a, b], run, d } = party(2); run(1); b.hold = true; run(20); expect(b.w.time).toBeLessThan(3); expect(a.w.mates[0].hold).toBe(true); b.hold = false; run(1); expect(Math.abs(a.w.time - b.w.time)).toBeLessThan(COOP.lag + 0.1);
    a.w.player.x = 2000; run(1.5); expect(coopWarp(b.w, 0)).toBe(''); expect(Math.hypot(b.w.player.x - 2000, b.w.player.y - a.w.player.y)).toBeLessThan(90); expect(coopWarp(b.w, 0)).not.toBe('');
    const r = loadWorld(saveWorld(b.w)); expect(r.coop!.side).toBe(1); for (const p of [a, b]) { p.w.player.iframe = p.w.player.shotT = 0; hurtPlayer(p.w, 1e6, 0, 0); } run(2); expect(a.w.phase).toBe('gameover'); expect(b.w.phase).toBe('gameover'); expect(d.state).toBe('over');
    const q = party(2); q.run(1); q.ps[1].g.quit(q.ps[1].w); q.run(0.5); expect(q.ps[0].say.some((x) => x.includes('退出了遊戲'))).toBe(true); expect(q.ps[0].w.mates.length).toBe(0); expect(bossScale(q.ps[0].w)).toBe(1);
  });
  it('兩個機器人同玩 4 分鐘：首領同時登場且同步倒下', () => {
    const { ps: [a, b], run } = party(2, false); for (const p of [a, b]) p.w.cheats.god = true; run(240, undefined, new Bot(4)); expect(a.w.wave.bossOrder).toBe(b.w.wave.bossOrder); expect(a.w.wave.bossOrder).toBeGreaterThan(1); expect(Math.abs(a.w.stats.bossKills - b.w.stats.bossKills)).toBeLessThanOrEqual(1);
  }, 90000);
});
describe('存檔格與管理員', () => {
  const m = (slot: 'a' | 'b', time: number): { slot: 'a' | 'b'; m: { time: number } } => ({ slot, m: { time } });
  it('玩滿一小時的存檔保留，新局用另一格', () => { expect(newSlot([])).toEqual({ slot: 'a', over: false }); expect(newSlot([m('a', 900)])).toEqual({ slot: 'a', over: true }); expect(newSlot([m('a', 3700)])).toEqual({ slot: 'b', over: false }); expect(newSlot([m('a', 3700), m('b', 60)])).toEqual({ slot: 'b', over: true }); expect(newSlot([m('b', 60)])).toEqual({ slot: 'b', over: true }); expect(newSlot([m('a', 9000), m('b', 4000)])).toEqual({ slot: 'b', over: true }); });
  it('管理員不掉經驗但可手動升級；互動指令生效且不發戰報、不上榜，對戰與合作不受影響', () => {
    const w = createWorld(3); w.cheats.noXp = true; dropGem(w, 10, 0, 50); expect(w.gems.live.length).toBe(0); addXp(w, w.xpNext); expect(w.level).toBe(2); w.phase = 'playing'; let sp = 0; const go = (a: string, v: number | string): void => { w.evN = 0; applyGm(w, { a: a as never, v, at: 1 }, (x) => { sp = x; }); };
    go('mob', 100); expect(w.enemies.count).toBeGreaterThan(60); go('boss', 'binghan'); go('legend', 'bird'); for (let i = 0; i < w.evN; i++) expect(w.events[i].type).not.toBe('bossSpawn'); expect(w.enemies.live.filter((e) => e.role === 'boss').length).toBe(2); go('speed', 1.3); expect(sp).toBe(1.25);
    go('seal', 'knight_sword'); expect(w.weapons[0].offUntil).toBeGreaterThan(1e8); go('seal', 'knight_sword'); expect(w.weapons[0].offUntil).toBe(0); go('last', 1); w.player.iframe = 0; hurtPlayer(w, 1e6, 0, 0); expect(w.player.hp).toBe(1); expect(w.phase).toBe('playing'); go('heal', 1); expect(w.player.hp).toBeGreaterThan(5); go('plague', 1); expect(w.player.plagueT).toBe(10); const x = w.player.x, y = w.player.y; go('blink', 1); expect(Math.hypot(w.player.x - x, w.player.y - y)).toBeGreaterThan(50); expect(w.stats.tainted).toBe(true); expect(moveSpeed(w)).toBeGreaterThan(0);
    const c = createWorld(3); c.coop = newCoop(0); applyGm(c, { a: 'mob', v: 100, at: 1 }, () => undefined); expect(c.enemies.count).toBe(0);
  });
});
