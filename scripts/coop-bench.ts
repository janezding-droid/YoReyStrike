/** 合作模式觀察：npx tsx scripts/coop-bench.ts [人數] [分鐘] [難度] [p2p|cloud] */
import type { DifficultyId } from '../src/config/difficulty';
import { Bot } from '../src/sim/bot';
import { party } from '../tests/coopHarness';
(globalThis as unknown as Record<string, unknown>).__BUILD__ = 'bench';
const n = Number(process.argv[2] ?? 2), min = Number(process.argv[3] ?? 10), diff = (process.argv[4] ?? 'normal') as DifficultyId, P = party(n, { quiet: false, diff, p2p: process.argv[5] !== 'cloud' }), bot = new Bot(4), t0 = Date.now(); let nn = 0, sum = 0, peak = 0;
for (let m = 0; m < min && P.ps.some((p) => p.w.phase !== 'gameover'); m++) {
  P.run(60, () => { nn++; const c = P.ps[0].w.enemies.count; sum += c; peak = Math.max(peak, c); }, bot);
  console.log(`${m + 1} 分｜${P.ps.map((p) => `Lv${p.w.level} 殺${p.w.stats.kills} 王${p.w.stats.bossKills} 倒${p.w.coop!.downs}${p.w.coop!.down ? '*' : ''} 敵${p.w.enemies.count} t${p.w.time.toFixed(0)}`).join('  ')}`);
}
console.log('平均敵數', (sum / nn).toFixed(0), '最多', peak, '每人每秒位元組', P.ps.map((p) => Math.round(p.bytes / Math.max(1, P.ps[0].w.time))), '耗時', ((Date.now() - t0) / 1000).toFixed(0));
