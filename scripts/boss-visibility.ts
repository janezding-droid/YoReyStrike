/** 診斷：玩家持續逃跑時，各首領在畫面內的時間比例。npx tsx scripts/boss-visibility.ts [分鐘] */
import { bossName } from '../src/config/bosses';
import { Bot } from '../src/sim/bot';
import { createWorld, step } from '../src/sim/engine';

const mins = Number(process.argv[2] ?? 14);
const w = createWorld(77), bot = new Bot();
const seen = new Map<number, { t: number; alive: number; first: number; born: number }>();
let peak = 0;
w.cheats.god = true;
while (w.time < mins * 60) {
  while (w.phase === 'levelup' || w.phase === 'chest') bot.resolve(w);
  // 每 9 秒換方向的逃跑路線：模擬後期「一直被追」的玩家
  const a = Math.floor(w.time / 9) * 0.9;
  step(w, { mx: Math.cos(a), my: Math.sin(a), aim: false, ax: 1, ay: 0 }); w.evN = 0;
  peak = Math.max(peak, w.wave.bossesAlive);
  for (const e of w.enemies.live) {
    if (e.role !== 'boss') continue;
    let s = seen.get(e.boss); if (!s) seen.set(e.boss, (s = { t: 0, alive: 0, first: -1, born: w.time }));
    s.alive++;
    if (Math.abs(e.x - w.player.x) < w.view.hw && Math.abs(e.y - w.player.y) < w.view.hh) { s.t++; if (s.first < 0) s.first = w.time; }
  }
}
for (const [k, s] of seen) console.log(`${bossName(k)}　登場 ${s.born.toFixed(0)}s　首次入鏡 ${s.first < 0 ? '從未' : `+${(s.first - s.born).toFixed(1)}s`}　在畫面內 ${((s.t / s.alive) * 100).toFixed(0)}%（存活 ${(s.alive / 60).toFixed(0)}s）`);
console.log(`同時存活首領峰值 ${peak}，擊破 ${w.stats.bossKills}`);
