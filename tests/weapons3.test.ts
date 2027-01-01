import { describe, expect, it } from 'vitest';
import { PARRY } from '../src/config/balance';
import { gearPinned, PINNED } from '../src/config/legends';
import { schoolOf } from '../src/config/schools';
import { EState } from '../src/sim/contracts';
import { createWorld, step } from '../src/sim/engine';
import { grantWeapon, refreshStats } from '../src/sim/progression';
import { spawnBoss, spawnEnemy, spawnLegend, spawnShot, spawnZone } from '../src/sim/spawn';
import type { World } from '../src/sim/world';

const still = { mx: 0, my: 0, aim: false, ax: 1, ay: 0 };
const quiet = (): World => { const w = createWorld(21, 'knight_sword', 'normal'); w.cheats.noSpawn = w.cheats.god = true; w.weapons.length = 0; w.map.clearBox({ x: 0, y: 0, hw: 2000, hh: 2000 }); return w; };
const run = (w: World, s: number, f?: () => void): void => { for (let i = 0; i < s * 60; i++) { w.evN = 0; step(w, still); w.phase = 'playing'; w.pendingLevels = 0; f?.(); } };
describe('庇護石柱的光壁', () => {
  const wall = (pts: [number, number][]): { w: World; i: ReturnType<typeof grantWeapon> } => { const w = quiet(), i = grantWeapon(w, 'sanctum_pillar'); i.cdT = 1e9; for (const [x, y] of pts) spawnZone(w, 'pillar', x, y, 1, 1e9, 0, i); return { w, i }; };
  it('未進化也有光壁：雜兵過不去、精英減速一半、首領不受阻', () => {
    const { w } = wall([[120, -300], [120, 300]]), g = spawnEnemy(w, 'serf', 260, 0)!, e = spawnEnemy(w, 'serf', 260, 80, 'elite')!, b = spawnBoss(w, 0, 260, -120)!; g.hp = g.maxHp = e.hp = e.maxHp = b.hp = b.maxHp = 1e9; b.bossRt!.gapT = 99;
    let slow = 1; run(w, 8, () => { expect(g.x).toBeGreaterThan(120); if (e.slowT > 0) slow = Math.min(slow, e.slowMul); }); expect(slow).toBeCloseTo(0.5, 5); expect(e.x).toBeLessThan(120); expect(b.x).toBeLessThan(120);
  });
  it('擋得下敵彈，額度是一般的兩倍', () => {
    const { w } = wall([[120, -300], [120, 300]]), a = spawnEnemy(w, 'archer', 900, 900)!; for (let k = 0; k < 40; k++) spawnShot(w, 'orb', 170, -200 + k * 10, Math.PI, 200, 1, a);
    run(w, 0.35); expect(w.stats.parried).toBeGreaterThanOrEqual(PARRY.cap * PARRY.wall); expect(w.stats.parried).toBeLessThan(PARRY.cap * PARRY.wall + 4);
  });
  it('五根以上取外圈連成凸多邊形，內側的柱子不連線', () => {
    const { w } = wall([[0, -200], [190, -62], [10, 10], [118, 162], [-118, 162], [-190, -62]]); let n = 0; w.evN = 0; step(w, still); for (let k = 0; k < w.evN; k++) if (w.events[k].type === 'line') { n++; expect(Math.hypot(w.events[k].x - 10, w.events[k].y - 10)).toBeGreaterThan(50); } expect(n).toBe(5);
  });
});
describe('其他武器調整', () => {
  it('誓約戰錘：雜兵與精英定身 0.5 秒，首領只變慢、不打斷', () => {
    const w = quiet(), i = grantWeapon(w, 'oath_hammer'); i.level = 1; refreshStats(w); const e = spawnEnemy(w, 'serf', 90, 0, 'elite')!, b = spawnBoss(w, 0, -120, 0)!; for (const q of [e, b]) { q.hp = q.maxHp = 1e9; q.mass = 1e6; q.kbResist = 1; }
    let top = 0, slow = 1, stun = 0; run(w, 5, () => { e.x = 90; e.y = 0; b.x = -120; b.y = 0; w.grid.update(e.idx, 90, 0, e.r); w.grid.update(b.idx, -120, 0, b.r); top = Math.max(top, e.stunT); if (b.slowT > 0) slow = Math.min(slow, b.slowMul); stun = Math.max(stun, b.stunT); });
    expect(top).toBeCloseTo(0.5, 1); expect(slow).toBeCloseTo(0.7, 5); expect(stun).toBe(0); expect(b.state === EState.Chase || b.state === EState.Cast || b.state === EState.Dash).toBe(true);
  });
  it('流派交換；蛛雷與飛鐮會被枯竭沙漏釘住', () => {
    expect(schoolOf('silver_chain')).toBe('guard'); expect(schoolOf('flail_chain')).toBe('amp');
    for (const id of ['clock_spider', 'twin_scythes']) { expect(PINNED.has(id)).toBe(true); expect(gearPinned(id, true)).toBe(true); }
  });
  it('廚餘飛鳥的毒彈攔得下來並就地爆開，只耗一次首領飛行物的額度', () => {
    const w = quiet(), e = spawnLegend(w, 7, -1, 500, 0)!, i = grantWeapon(w, 'sanctum_pillar'); i.cdT = 1e9; spawnZone(w, 'pillar', 120, -300, 1, 1e9, 0, i); spawnZone(w, 'pillar', 120, 300, 1, 1e9, 0, i); const s = spawnShot(w, 'bomb', 200, 0, Math.PI, 200, 1, e, 11, 4)!; s.fuse = true; e.stunT = 99;
    const uid = s.idx; run(w, 0.5); expect(w.shots.items[uid].alive).toBe(false); expect(w.stats.parried).toBe(1); expect(w.hazards.live.some((h) => h.alive && h.kind === 'gas' && h.len <= 0 && Math.hypot(h.x - 120, h.y) < 110)).toBe(true); // 被攔下就在原地爆開
  });
  it('AI 模式的敵方飛行物快 25%', () => {
    const sp = (ai: boolean): number => { const w = quiet(); w.stats.ai = ai; const s = spawnShot(w, 'orb', 0, 0, 0, 200, 1, spawnEnemy(w, 'archer', 9, 9))!; return Math.hypot(s.vx, s.vy); }; expect(sp(true) / sp(false)).toBeCloseTo(1.25, 5);
  });
});
