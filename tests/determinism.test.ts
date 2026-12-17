import { describe, expect, it } from 'vitest';
import { Bot } from '../src/sim/bot';
import { createWorld, Engine, snapshot, step } from '../src/sim/engine';
import { grantWeapon } from '../src/sim/progression';
import { WEAPONS } from '../src/config/weapons';
import { jumpToMinute } from '../src/sim/waveDirector';

function run(seed: number, ticks: number, heavy = false): ReturnType<typeof snapshot> {
  const w = createWorld(seed), bot = new Bot();
  w.cheats.god = true;
  if (heavy) { for (const d of WEAPONS) grantWeapon(w, d.id); jumpToMinute(w, 12); }
  let n = 0;
  while (n < ticks) { if (w.phase !== 'playing') bot.resolve(w); step(w, bot.think(w)); n++; w.evN = 0; }
  return snapshot(w);
}
describe('確定性', () => {
  it('相同種子 600 ticks 完全一致', () => { expect(run(12345, 600)).toEqual(run(12345, 600)); });
  it('30 武器全開＋第 12 分鐘（含首領與舊王）仍一致', () => { const a = run(777, 1500, true); expect(a).toEqual(run(777, 1500, true)); expect(a.kills).toBeGreaterThan(50); });
  it('不同種子結果不同', () => { expect(run(1, 600).hash).not.toBe(run(2, 600).hash); });
  it('暫停／巨量 frameDt 不會累積：單幀最多推進 3 ticks', () => {
    const e = new Engine(createWorld(1));
    e.advance(5, { mx: 1, my: 0, aim: false, ax: 1, ay: 0 });
    expect(e.ticks).toBeLessThanOrEqual(3); expect(e.world.player.x).toBeLessThan(12);
  });
});
