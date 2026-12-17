import { describe, expect, it } from 'vitest';
import { MAP, PLAYER } from '../src/config/balance';
import { createWorld, step } from '../src/sim/engine';
import { circleHitsBox, WorldMap } from '../src/sim/mapGen';
import { resolveMap, sep, separateCircleBox } from '../src/sim/movement';
import { SeededRng } from '../src/sim/rng';
import { pickSpawnPos, spawnPos } from '../src/sim/waveDirector';

describe('碰撞與地圖', () => {
  it('圓 vs AABB 分離後不再相交，法線為單位向量', () => {
    const rng = new SeededRng(1), b = { x: 10, y: -20, hw: 40, hh: 15 };
    for (let i = 0; i < 5000; i++) {
      const x = rng.range(-60, 80), y = rng.range(-70, 30), r = rng.range(5, 30);
      if (separateCircleBox(x, y, r, b)) { expect(circleHitsBox(sep.x, sep.y, r - 1e-6, b)).toBe(false); expect(Math.hypot(sep.nx, sep.ny)).toBeCloseTo(1); }
    }
  });
  it('沿牆滑動：切線分量保留且永不嵌入', () => {
    const w = createWorld(42); w.cheats.noSpawn = true;
    const rng = new SeededRng(5);
    for (let t = 0; t < 4000; t++) {
      const a = Math.floor(t / 90) * 2.4 + rng.range(-0.1, 0.1);
      const ox = w.player.x, oy = w.player.y;
      step(w, { mx: Math.cos(a), my: Math.sin(a), aim: false, ax: 1, ay: 0 });
      expect(w.map.hitsObstacle(w.player.x, w.player.y, PLAYER.radius - 1e-6)).toBeNull();
      expect(Math.hypot(w.player.x - ox, w.player.y - oy)).toBeLessThan(6);
    }
    expect(Math.hypot(w.player.x, w.player.y)).toBeGreaterThan(50);
  });
  it('斜向移動速度與直向相同', () => {
    const run = (mx: number, my: number): number => { const w = createWorld(1); w.cheats.noSpawn = true; for (let i = 0; i < 30; i++) step(w, { mx, my, aim: false, ax: 1, ay: 0 }); return Math.hypot(w.player.x, w.player.y); };
    expect(run(1, 1)).toBeCloseTo(run(1, 0), 6);
  });
  it('區塊確定性；障礙彼此間距足以通行；破壞狀態於淘汰後保留', () => {
    const a = new WorldMap(99), b = new WorldMap(99);
    for (let i = -6; i < 6; i++) for (let j = -6; j < 6; j++) expect(a.chunk(i, j).obstacles).toEqual(b.chunk(i, j).obstacles);
    const all = []; for (let i = -4; i < 4; i++) for (let j = -4; j < 4; j++) all.push(...a.chunk(i, j).obstacles);
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
      const p = all[i], q = all[j], gx = Math.abs(p.x - q.x) - p.hw - q.hw, gy = Math.abs(p.y - q.y) - p.hh - q.hh;
      expect(Math.max(gx, gy)).toBeGreaterThanOrEqual(MAP.slotMargin * 2 - 1e-6);
    }
    let c = null; for (let i = 0; i < 20 && !c; i++) { const ch = a.chunk(i, 0); if (ch.crates.length) c = ch; }
    a.breakCrate(c!, c!.crates[0]);
    for (let i = 0; i < 400; i++) a.chunk(100 + i, 50);
    expect(a.size).toBeLessThanOrEqual(MAP.cacheChunks + 1);
    expect(a.chunk(c!.cx, c!.cy).crates[0].broken).toBe(true);
  });
  it('產怪點絕不在牆內且位於視野外', () => {
    const w = createWorld(7), rng = new SeededRng(3);
    for (let i = 0; i < 5000; i++) {
      w.player.x = rng.range(-9000, 9000); w.player.y = rng.range(-9000, 9000);
      pickSpawnPos(w, 15);
      expect(spawnPos.ok).toBe(true); expect(w.map.hitsObstacle(spawnPos.x, spawnPos.y, 15)).toBeNull();
      expect(Math.abs(spawnPos.x - w.player.x) > w.view.hw || Math.abs(spawnPos.y - w.player.y) > w.view.hh).toBe(true);
    }
  });
  it('resolveMap 對嵌入點可收斂', () => {
    const m = new WorldMap(4), rng = new SeededRng(8);
    for (let i = 0; i < 5000; i++) { const x = rng.range(-3000, 3000), y = rng.range(-3000, 3000); if (resolveMap(m, x, y, 15)) expect(m.hitsObstacle(sep.x, sep.y, 14.999)).toBeNull(); }
  });
});
