import { describe, expect, it } from 'vitest';
import { SeededRng } from '../src/sim/rng';
import { SpatialGrid } from '../src/sim/spatialGrid';

interface E { x: number; y: number; r: number; on: boolean }
function brute(es: E[], x: number, y: number, r: number): number[] {
  return es.map((e, i) => (e.on && (e.x - x) ** 2 + (e.y - y) ** 2 <= (r + e.r) ** 2 ? i : -1)).filter((i) => i >= 0);
}
const run = (g: SpatialGrid, x: number, y: number, r: number): number[] => { const o = new Int32Array(2000); return [...o.slice(0, g.query(x, y, r, o))].sort((a, b) => a - b); };

describe('SpatialGrid', () => {
  it('新增／更新／移除後，隨機查詢與暴力法一致（含負座標、跨格、雜湊碰撞）', () => {
    const rng = new SeededRng(7), g = new SpatialGrid(64, 600, 64); // 刻意用極少桶數製造碰撞
    const es: E[] = Array.from({ length: 600 }, () => ({ x: rng.range(-2000, 2000), y: rng.range(-2000, 2000), r: rng.range(5, 50), on: true }));
    es.forEach((e, i) => g.insert(i, e.x, e.y, e.r));
    for (let round = 0; round < 30; round++) {
      for (let k = 0; k < 80; k++) {
        const i = rng.int(600), e = es[i];
        if (rng.chance(0.3)) { e.on = false; g.remove(i); }
        else { e.x += rng.range(-200, 200); e.y += rng.range(-200, 200); e.on = true; g.update(i, e.x, e.y, e.r); }
      }
      for (let q = 0; q < 20; q++) { const x = rng.range(-2200, 2200), y = rng.range(-2200, 2200), r = rng.range(0, 400); expect(run(g, x, y, r)).toEqual(brute(es, x, y, r)); }
    }
  });
  it('剛好落在格線與邊界上', () => {
    const g = new SpatialGrid(64, 8);
    g.insert(0, 64, 64, 10); g.insert(1, -64, 0, 10); g.insert(2, 0, 0, 10);
    expect(run(g, 84, 64, 10)).toEqual([0]);
    expect(run(g, 84.001, 64, 10)).toEqual([]);
    expect(run(g, -32, 0, 22)).toEqual([1, 2]);
  });
  it('重複移除安全，clear 後為空', () => {
    const g = new SpatialGrid(64, 4);
    g.insert(0, 1, 1, 5); g.remove(0); g.remove(0);
    expect(run(g, 0, 0, 500)).toEqual([]);
    g.insert(1, 1, 1, 5); g.clear();
    expect(run(g, 0, 0, 500)).toEqual([]);
  });
});
