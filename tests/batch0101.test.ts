import { describe, expect, it } from 'vitest';
import { ENEMY, PLAYER } from '../src/config/balance';
import { ENEMIES } from '../src/config/enemies';
import { LEGEND, LEGEND_FX, LEGENDS } from '../src/config/legends';
import { LodManager } from '../src/render/lodManager';
import { hurtEnemy } from '../src/sim/combat';
import { EState, type Enemy } from '../src/sim/contracts';
import { createWorld, step } from '../src/sim/engine';
import { aloft } from '../src/sim/legendAI2';
import { dropGem } from '../src/sim/loot';
import { attractAll } from '../src/sim/pickupsSystem';
import { eloDeltas, type PvpRoom } from '../src/sim/pvpRules';
import { loadWorld, saveWorld } from '../src/sim/saveState';
import { spawnEnemy, spawnLegend, spawnShot } from '../src/sim/spawn';
import type { World } from '../src/sim/world';
import { withNames } from '../src/net/names';

const still = { mx: 0, my: 0, aim: false, ax: 1, ay: 0 };
const quiet = (): World => { const w = createWorld(7, 'knight_sword', 'normal'); w.cheats.noSpawn = true; w.cheats.god = true; w.weapons.length = 0; return w; };
const run = (w: World, s: number, each?: () => void): void => { for (let i = 0; i < s * 60; i++) { w.evN = 0; step(w, still); each?.(); if (w.phase === 'levelup' || w.phase === 'chest') w.phase = 'playing'; w.pendingLevels = 0; w.chestQueue = 0; } };
const thor = (dx: number): { w: World; e: Enemy } => { const w = quiet(), i = LEGENDS.findIndex((x) => x.id === 'thor'), s = w.map.sites.find((x) => x.state === 0)!; s.i = i; s.state = 1; w.map.clearBox({ x: s.x, y: s.y, hw: 900, hh: 900 }); w.player.x = w.player.px = s.x + dx; w.player.y = w.player.py = s.y; return { w, e: spawnLegend(w, i, w.map.sites.indexOf(s), s.x, s.y)! }; };

describe('愛上雷神', () => {
  it('介紹、配色、範圍是一般傳奇領域的兩倍', () => { const D = LEGENDS.find((l) => l.id === 'thor')!; expect([D.name, D.hint]).toEqual(['愛上雷神', '卑鄙我去吧']); expect(D.alt).toBeTruthy(); expect(LEGEND_FX.thor.r).toBe(LEGEND.near.r * 2); });
  it('起跳三秒後落地 → 衝刺兩次 → 再起跳；落點是起跳當下的位置', () => {
    const { w, e } = thor(300); let leap = 0, dash = 0, up = false, was = 0, air = 0; const log: string[] = [];
    run(w, 14, () => { const a = aloft(e); if (a && !up) { leap++; log.push('j'); const t = w.telegraphs.live.find((q) => q.alive && q.blast > 0)!; expect([t.r, t.dur]).toEqual([LEGEND_FX.thor.r, 3]); expect(Math.hypot(t.x - w.player.x, t.y - w.player.y)).toBeLessThan(5); } if (a && leap === 1) air++; up = a; if (e.state === EState.Dash && was !== EState.Dash) { dash++; log.push('d'); } was = e.state; });
    expect(air / 60).toBeCloseTo(3, 1); expect(leap).toBeGreaterThanOrEqual(2); expect(log.join('').startsWith('jddj')).toBe(true); expect(dash).toBeGreaterThanOrEqual(2);
  });
  it('站在範圍內直接倒下，閃避被動也沒用；在外面的人被大力震開', () => {
    const a = thor(200); a.w.cheats.god = false; a.w.player.stats.dodge = 0.95; for (let i = 0; i < 60 * 8 && a.w.phase === 'playing'; i++) step(a.w, still); expect(a.w.phase).toBe('gameover'); expect(a.w.stats.killer).toBe('愛上雷神'); expect(a.w.stats.damageTaken).toBeLessThan(1000);
    const { w } = thor(300); w.player.stats.dodge = 0; let x = 0, hit = false; run(w, 6, () => { const t = w.telegraphs.live.find((q) => q.alive && q.blast > 0); if (t && t.t < 0.05) { w.player.x = w.player.px = t.x + 500; w.player.y = w.player.py = t.y; x = t.x; w.cheats.god = false; } if (!hit && w.player.pushX > 500) { hit = true; w.cheats.god = true; } }); expect(hit).toBe(true); expect(w.phase).toBe('playing'); expect(w.player.x - x).toBeGreaterThan(600);
  });
  it('空中存檔讀檔不壞', () => { const { w, e } = thor(300); run(w, 2.5, () => undefined); const r = loadWorld(saveWorld(w)); expect(r.enemies.live.find((q) => q.alive && q.role === 'boss')!.bossRt!.def.id).toBe('thor'); expect(e.alive).toBe(true); run(r, 4); });
});
describe('單機與敵人調整', () => {
  it('第一個精英必掉寶箱，雜兵 +20%、射手冷卻 -30%', () => {
    for (let k = 0; k < 6; k++) { const w = createWorld(100 + k, 'knight_sword', 'normal'); w.cheats.noSpawn = true; const e = spawnEnemy(w, 'serf', 300, 0, 'elite')!; hurtEnemy(w, e, 1e12, null, 0, 0, 0, 4); expect(w.pickups.live.filter((p) => p.kind === 'chest').length).toBe(1); }
    const w = quiet(); let s = 0; for (let i = 0; i < 200; i++) { const e = spawnEnemy(w, 'serf', 300, 0)!; s += e.speed; e.alive = false; } expect(s / 200 / (ENEMIES.serf.speed * w.diff.speed)).toBeGreaterThan(ENEMY.mobSpeed * 0.97); expect(ENEMIES.archer.p.cd).toBeCloseTo(3.4 * 0.7); expect(PLAYER.speed).toBeGreaterThan(0);
  });
  it('首領登場前：單機的經驗是飛過來，不是直接入帳', () => { const w = quiet(), v = w.stats.xpGained; dropGem(w, 900, 0, 5); attractAll(w); const g = w.gems.live.find((q) => q.alive)!; expect(g.state).toBe(1); expect(w.stats.xpGained).toBe(v); run(w, 3); expect(w.gems.live.some((q) => q.alive)).toBe(false); expect(w.stats.xpGained).toBeGreaterThan(v); });
  it('黑夜射手在場：敵方飛行物快 25%', () => { const w = quiet(), sp = (): number => { const s = spawnShot(w, 'orb', 0, 300, 0, 200, 1, null)!; return Math.hypot(s.vx, s.vy); }, a = sp(); w.field.dark = { x: 0, y: 0, r: 100 } as never; expect(sp() / a).toBeCloseTo(1.25); });
});
describe('介面規則', () => {
  it('降階不會來回抖動：升回後馬上又慢，等待加倍', () => { const l = new LodManager(), feed = (ms: number, n: number): void => { for (let i = 0; i < n; i++) l.push(ms); }; let ups = 0, was = 0; for (let k = 0; k < 8000; k++) { l.push(l.level ? 16 : 24); if (l.level < was) ups++; was = l.level; } expect(ups).toBeLessThan(9); feed(16, 6000); expect(l.level).toBe(0); feed(21, 120); expect(l.level).toBeGreaterThan(0); });
  it('當天五場用完的人杯數不變，對手照算', () => { const u = (pid: string, cap?: 1): object => ({ pid, name: pid, elo: 1000, g: 20, starter: 'knight_sword', ...(cap ? { cap } : {}) }), d = { mode: 'duel', n: 2, u: { 0: u('a', 1), 1: u('b') } } as unknown as PvpRoom; const r = eloDeltas(d, [0, 1]); expect(r[0]).toBe(0); expect(r[1]).toBeLessThan(0); });
  it('排行榜用目前的暱稱', () => { expect(withNames([{ pid: 'a', name: '舊' }, { pid: 'b', name: '乙' }], { a: '新' }).map((x) => x.name)).toEqual(['新', '乙']); });
});
