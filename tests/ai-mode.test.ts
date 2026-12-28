import { describe, expect, it } from 'vitest';
import { BLINK, HONOR } from '../src/config/balance';
import { bossName, ROSTER } from '../src/config/bosses';
import { runUpload } from '../src/net/board';
import { createWorld } from '../src/sim/engine';
import { blink } from '../src/sim/movement';
import { grantPassive } from '../src/sim/progression';
import { loadWorld, saveWorld } from '../src/sim/saveState';
import { blinkMax } from '../src/sim/world';
import { step } from '../src/sim/engine';
const still = { mx: 0, my: 0, aim: false, ax: 1, ay: 0, blink: false };
describe('AI 模式的紀錄', () => {
  const run = (sec: number, ai: boolean, down: number[] = []) => { const w = createWorld(5, 'knight_sword', 'ultra'); if (ai) w.stats.ai = true; w.time = sec; w.wave.defeated.push(...down); return runUpload(w); };
  it('沒擊敗二階右鋭就不產生任何上傳；擊敗才上傳並標記', () => { expect(bossName(ROSTER)).toBe(HONOR.need); expect(run(9000, true, [0, 1, ROSTER - 1, ROSTER + 1])).toBeNull(); expect(run(600, true, [0, ROSTER])?.ai).toBe(true); expect(run(120, false)).not.toBeNull(); expect(run(120, false)?.ai).toBeUndefined(); });
  it('讀檔後仍是 AI 局', () => { const w = createWorld(5, 'knight_sword', 'ultra'); w.stats.ai = true; expect(loadWorld(saveWorld(w))!.stats.ai).toBe(true); });
});
describe('疾行皮靴與閃現存量', () => {
  it('獲得時 3→4、五級時 4→5，之後不再增加；上限會真的充得滿', () => {
    const w = createWorld(5, 'knight_sword', 'normal'); w.cheats.noSpawn = true; w.cheats.god = true; const m = [blinkMax(w)]; for (let i = 0; i < 9; i++) { grantPassive(w, 'swift_boots'); m.push(blinkMax(w)); }
    expect(m).toEqual([3, 4, 4, 4, 4, 5, 5, 5, 5, 5]); for (let i = 0; i < 60 * (BLINK.cd * 2 + 1); i++) { w.xpNext = 1e9; step(w, still); } expect(w.player.blinkN).toBe(5); expect(blink(w, 1, 0)).toBe(true); expect(w.player.blinkN).toBe(4);
    w.passives.length = 0; step(w, still); expect(w.player.blinkN).toBe(3);
  });
});
