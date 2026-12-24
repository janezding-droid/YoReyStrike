/**
 * npm run sim                → 壓測 + 20 分鐘平衡模擬
 * npm run sim -- stress      → 只跑壓測
 * npm run sim -- balance 20 [seed]  → 指定分鐘數與種子
 * npm run sim -- survive 10 [normal|hell|ultra]  → bot 自然存活時間（上限 30 分鐘）
 */
import { performance } from 'node:perf_hooks';
import { CAPS, POOL } from '../src/config/balance';
import { DIFFICULTY_MAP, type DifficultyId } from '../src/config/difficulty';
import { WEAPONS } from '../src/config/weapons';
import { Motion } from '../src/sim/contracts';
import { Bot } from '../src/sim/bot';
import { createWorld, step } from '../src/sim/engine';
import { dropGem } from '../src/sim/loot';
import { damageRows, grantWeapon } from '../src/sim/progression';
import { spawnBoss, spawnEnemy, spawnProjectile } from '../src/sim/spawn';
import { jumpToMinute, pickSpawnPos, spawnPos } from '../src/sim/waveDirector';
import { minutes, type World } from '../src/sim/world';

const fails: string[] = [];
const check = (ok: boolean, msg: string): void => { console.log(`${ok ? '  [PASS]' : '  [FAIL]'} ${msg}`); if (!ok) fails.push(msg); };
const pct = (a: Float64Array, p: number): number => a[Math.min(a.length - 1, Math.floor(a.length * p))];

function assertFinite(w: World): void {
  const p = w.player;
  for (const v of [p.x, p.y, p.hp, w.xp, w.xpNext, w.level, w.wave.overflow, w.wave.budget]) if (!Number.isFinite(v)) throw new Error(`NaN@${w.tick}`);
  for (const e of w.enemies.live) if (!Number.isFinite(e.x + e.y + e.hp + e.vx + e.kbx)) throw new Error(`enemy NaN@${w.tick} ${e.def.id}`);
  for (const e of w.projectiles.live) if (!Number.isFinite(e.x + e.y + e.dmg)) throw new Error(`projectile NaN@${w.tick} ${e.vis}`);
}

function stress(): void {
  console.log('\n■ 壓測：500 敵＋300 投射物＋200 寶石 × 600 ticks');
  const w = createWorld(2024);
  w.cheats.god = true;
  for (const id of ['knight_sword', 'war_drum_aura', 'frost_rune', 'silver_chain', 'ricochet_chakram', 'plague_censer'] as const) grantWeapon(w, id);
  jumpToMinute(w, 8);
  const ids = ['serf', 'goblin', 'shield', 'cavalry', 'archer', 'heavy'] as const;
  const fill = (): void => {
    while (w.enemies.count < 500) { pickSpawnPos(w, 20); const k = w.rng.range(0.25, 1); const e = spawnEnemy(w, ids[w.rng.int(6)], w.player.x + (spawnPos.x - w.player.x) * k, w.player.y + (spawnPos.y - w.player.y) * k); if (!e) break; e.hp = e.maxHp = 1e9; }
    while (w.projectiles.count < 300) { const a = w.rng.angle(), p = spawnProjectile(w, 'stress', Motion.Homing, w.player.x, w.player.y, Math.cos(a) * 300, Math.sin(a) * 300, w.weapons[0]); if (!p) break; p.r = 8; p.life = 3; p.pierce = 99; p.a = 5; }
    while (w.gems.count < 200) { const n = w.gems.count; const a = w.rng.angle(), r = w.rng.range(150, 700); dropGem(w, w.player.x + Math.cos(a) * r, w.player.y + Math.sin(a) * r, 1); if (w.gems.count <= n) break; }
  };
  const bot = new Bot(), T = new Float64Array(600);
  for (let k = 0; k < 120; k++) { fill(); if (w.phase !== 'playing') bot.resolve(w); step(w, bot.think(w)); w.evN = 0; } // 暖機
  w.grid.queries = w.gemGrid.queries = w.shotGrid.queries = 0;
  let minE = 1e9, minP = 1e9;
  for (let k = 0; k < 600; k++) {
    fill(); while (w.phase !== 'playing') bot.resolve(w);
    minE = Math.min(minE, w.enemies.count); minP = Math.min(minP, w.projectiles.count);
    const inp = bot.think(w), t0 = performance.now(); step(w, inp); T[k] = performance.now() - t0; w.evN = 0;
  }
  assertFinite(w);
  const avg = T.reduce((a, b) => a + b, 0) / T.length; T.sort();
  console.log(`  平均 ${avg.toFixed(3)} ms｜P95 ${pct(T, 0.95).toFixed(3)} ms｜最大 ${T[599].toFixed(3)} ms｜實體下限 敵${minE}/彈${minP}`);
  console.log(`  網格查詢 ${((w.grid.queries + w.gemGrid.queries + w.shotGrid.queries) / 600).toFixed(0)} 次/tick｜池水位 敵 ${w.enemies.peak}/${POOL.enemies} 彈 ${w.projectiles.peak}/${POOL.projectiles} 區域 ${w.zones.peak}/${POOL.zones} 敵彈 ${w.shots.peak}/${POOL.shots} 寶石 ${w.gems.peak}/${POOL.gems}`);
  check(avg < 8, `平均單 tick < 8ms（${avg.toFixed(2)}）`);
  check(pct(T, 0.95) < 12, `P95 < 12ms（${pct(T, 0.95).toFixed(2)}）`);
}

function play(seed: number, mins: number, god: boolean, log: boolean, diff: DifficultyId = 'ultra'): World {
  const w = createWorld(seed, undefined, diff), bot = new Bot();
  let k0 = 0, d0 = 0, next = 60, deaths = 0, maxMs = 0, sum = 0, n = 0;
  const total = (): number => damageRows(w).reduce((a, r) => a + r.dmg, 0);
  if (log) console.log('  分 | 等級 | 擊殺/s |     DPS | 敵數 | 密度 | HP%  | 受創/min | 武器(超武) | 合併 | 王存活 | 王擊破 | 菁英/雜兵舊王');
  let hurt0 = 0;
  while (w.time < mins * 60 && w.phase !== 'gameover') {
    while (w.phase === 'levelup' || w.phase === 'chest') bot.resolve(w);
    const inp = bot.think(w), t0 = performance.now(); step(w, inp);
    const ms = performance.now() - t0; sum += ms; n++; if (ms > maxMs) maxMs = ms;
    w.evN = 0;
    if ((w.phase as string) === 'gameover' && god) { w.phase = 'playing'; w.player.hp = w.player.stats.maxHp; w.player.iframe = 2; deaths++; }
    if (w.tick % 60 === 0) assertFinite(w);
    if (w.time >= next) {
      const D = total();
      if (log) console.log(`  ${String(next / 60).padStart(2)} | ${String(w.level).padStart(4)} | ${((w.stats.kills - k0) / 60).toFixed(1).padStart(6)} | ${((D - d0) / 60).toFixed(0).padStart(7)} | ${String(w.enemies.count).padStart(4)} | ${w.wave.density.toFixed(2)} | ${((w.player.hp / w.player.stats.maxHp) * 100).toFixed(0).padStart(3)}% | ${(w.stats.damageTaken - hurt0).toFixed(0).padStart(6)} | ${w.weapons.length}(${w.weapons.filter((i) => i.evolved).length}) | ${w.stats.gemMerges} | ${w.wave.bossesAlive} | ${w.stats.bossKills} | ${w.stats.exEliteSpawned}/${w.stats.exGruntSpawned}`);
      k0 = w.stats.kills; d0 = D; hurt0 = w.stats.damageTaken; next += 60;
    }
  }
  if (log) {
    console.log(`  倒下 ${deaths} 次（模擬自動復活）｜平均 ${(sum / n).toFixed(3)} ms/tick、最大 ${maxMs.toFixed(1)} ms｜池峰值 敵${w.enemies.peak} 彈${w.projectiles.peak} 區${w.zones.peak} 敵彈${w.shots.peak} 寶石${w.gems.peak} 預警${w.telegraphs.peak}`);
    console.log('  傷害佔比：' + damageRows(w).slice(0, 8).map((r) => `${r.name}+${r.level} ${((r.dmg / Math.max(1, total())) * 100).toFixed(0)}%`).join('、'));
  }
  return w;
}
function balance(mins: number, seed: number): void {
  console.log(`\n■ 平衡模擬：${mins} 分鐘無盡對局（種子 ${seed}，倒下自動復活以取得完整曲線）`);
  const w = play(seed, mins, true, true), bt = [...new Set(w.stats.bossTimes)], gaps = bt.slice(1).map((t, i) => t - bt[i]);
  console.log(`  首領登場：${bt.map((t) => t.toFixed(0)).join(', ')} s`);
  check(bt[0] >= 60 && bt[0] <= 120, `首位首領於 1–2 分鐘登場（${bt[0]?.toFixed(0)}s）`);
  check(gaps.every((g) => g >= 59.9 && g <= 120.1), `首領間隔皆落在 60–120 秒（${Math.min(...gaps).toFixed(0)}–${Math.max(...gaps).toFixed(0)}）`);
  if (mins >= 12) check(w.stats.exEliteSpawned > 0 && w.stats.exGruntSpawned > 0, `舊王降格如期觸發（菁英 ${w.stats.exEliteSpawned}、常規兵 ${w.stats.exGruntSpawned}）`);
  check(w.enemies.peak <= CAPS.maxActiveEnemies + 40 && w.gems.peak <= POOL.gems, '實體數受軟上限約束');
  check(w.level > 20 && w.level < 400, `等級成長合理（Lv.${w.level}）`);
  check(Number.isFinite(minutes(w)), '全程無 NaN / Infinity');
}
/** 逐一武器單體對比：固定配置下 60 秒 DPS，找出離群武器 */
function weapons(): void {
  console.log('\n■ 武器橫向對比（第 5 分鐘敵潮，Lv.5 / 超武 Lv.5，60 秒 DPS）');
  const run = (id: (typeof WEAPONS)[number]['id'], evo: boolean): number => {
    let t = 0;
    for (const seed of [1, 2, 3]) {
      const w = createWorld(seed, id), bot = new Bot(); w.cheats.god = true;
      for (let k = 1; k < 5; k++) grantWeapon(w, id);
      const i = w.weapons[0];
      if (evo) { i.evolved = true; grantWeapon(w, id); i.level = 5; grantWeapon(w, id); }
      jumpToMinute(w, 5);
      for (let k = 0; k < 3600; k++) { if (w.phase !== 'playing') { w.phase = 'playing'; w.choices = []; w.chest = null; w.pendingLevels = 0; } step(w, bot.think(w)); w.evN = 0; }
      t += i.dmgDone / 60;
    }
    return t / 3;
  };
  /** 單體：只有一位打不死的首領，檢查武器會不會依賴小怪 */
  const solo = (id: (typeof WEAPONS)[number]['id'], evo: boolean): number => {
    let t = 0;
    for (const seed of [1, 2, 3]) {
      const w = createWorld(seed, id), bot = new Bot(); w.cheats.god = true; w.cheats.noSpawn = true;
      for (const e of w.enemies.live) e.alive = false;
      const i = w.weapons[0]; i.evolved = evo; i.level = 4; grantWeapon(w, id);
      const b = spawnBoss(w, seed, 260, 0)!; b.hp = b.maxHp = 1e12; b.armor = 0;
      for (let k = 0; k < 2400; k++) { if (w.phase !== 'playing') { w.phase = 'playing'; w.pendingLevels = 0; } step(w, bot.think(w)); w.evN = 0; }
      t += i.bossDmg / 40;
    }
    return t / 3;
  };
  for (const d of WEAPONS) console.log(`  ${d.name.padEnd(6, '　')} ${run(d.id, false).toFixed(0).padStart(6)} → ${d.fusesInto ? '  —' : run(d.id, true).toFixed(0).padStart(6)}｜單體 ${solo(d.id, false).toFixed(0).padStart(5)} → ${d.fusesInto ? '  —' : solo(d.id, true).toFixed(0).padStart(6)}`);
}
function survive(n: number, diffs: DifficultyId[]): void {
  for (const d of diffs) {
    const r = Array.from({ length: n }, (_, i) => play((i + 1) * 101, 30, false, false, d)), t = r.map((w) => w.time / 60).sort((a, b) => a - b), kb = [...r.reduce((m, w) => m.set(w.stats.killer || '存活', (m.get(w.stats.killer || '存活') ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1]), k = r.map((w) => w.wave.bossOrder).sort((a, b) => a - b);
    console.log(`  ${DIFFICULTY_MAP[d].name}：中位數 ${t[n >> 1].toFixed(1)} 分（${t[0].toFixed(1)}–${t[n - 1].toFixed(1)}）｜6 分內陣亡 ${t.filter((x) => x < 6).length}/${n}｜撐滿 30 分 ${t.filter((x) => x >= 30).length}/${n}｜見到首領中位數 ${k[n >> 1]} 位、最多 ${k[n - 1]} 位｜同場首領峰值中位數 ${r.map((w) => w.stats.peakBosses).sort((a, b) => a - b)[n >> 1]}｜首領平均擊殺耗時 ${(r.reduce((a, w) => a + w.stats.bossLifeSum, 0) / Math.max(1, r.reduce((a, w) => a + w.stats.bossKills, 0))).toFixed(0)} 秒｜每分鐘升級 ${(r.reduce((a, w) => a + w.level, 0) / t.reduce((a, b) => a + b, 0)).toFixed(1)}`);
    console.log(`    死於：${kb.map(([n, c]) => `${n} ${c}`).join('、')}`);
  }
}
const [mode = 'all', a1, a2] = process.argv.slice(2);
if (mode === 'all' || mode === 'stress') stress();
if (mode === 'all' || mode === 'balance') balance(Number(a1 ?? 20), Number(a2 ?? 31337));
if (mode === 'weapons') weapons();
if (mode === 'survive') survive(Number(a1 ?? 10), a2 ? [a2 as DifficultyId] : ['normal', 'hell', 'ultra']);
console.log(fails.length ? `\n✗ ${fails.length} 項未通過` : '\n✓ 全部通過');
process.exit(fails.length ? 1 : 0);
