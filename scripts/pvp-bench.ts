/** 對戰模式觀察：npx tsx scripts/pvp-bench.ts [人數] [場數] [duel|team|ffa] [人機數] */
import type { WeaponId } from '../src/config/weapons';
import type { PvpMode } from '../src/config/pvp';
import { match, practice } from '../tests/pvpHarness';
(globalThis as unknown as Record<string, unknown>).__BUILD__ = 'bench';
const n = Number(process.argv[2] ?? 2), runs = Number(process.argv[3] ?? 4), mode = (process.argv[4] ?? (n === 2 ? 'duel' : 'ffa')) as PvpMode, S: WeaponId[] = ['knight_sword', 'fire_pot', 'frost_wolves', 'ballista_bolt', 'moon_glaive', 'plague_censer', 'holy_shield', 'judgment_thunder'];
for (let i = 0; i < runs; i++) {
  const st = Array.from({ length: n }, (_, k) => S[(i * 3 + k * 5) % S.length]), r = match(st, 100 + i, undefined, 700, mode, Number(process.argv[5] ?? 0));
  console.log(`#${i} ${r.secs.toFixed(0)}s 名次 ${r.seats[0].order} 各端一致 ${new Set(r.seats.map((s) => String(s.order))).size === 1} 分 ${r.seats[0].st?.pts}`);
  r.seats.forEach((s, k) => console.log(`   ${st[k]} Lv${s.w.level} 獵${s.w.pvp!.hunt.toFixed(0)}×${s.w.pvp!.ratio.toFixed(1)} 死${s.w.pvp!.deaths} 決鬥秒 ${s.clashSec.map((x) => x.toFixed(0))} 剩 ${s.hpLog.map((x) => x.toFixed(0))} 擊殺${s.w.stats.kills}`));
}
const p = practice(n, 'throwing_dagger', 5, mode); console.log('練習', p.secs.toFixed(0), p.s.order, p.s.st?.pts, 'Lv', p.s.w.level, p.s.hpLog.map((x) => x.toFixed(0)), p.s.clashSec.map((x) => x.toFixed(0)));
