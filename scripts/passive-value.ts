/** 被動邊際價值：在相同底子上多投 5／30 級，實測出傷變化（含所有武器與首領）。用法：npx tsx scripts/passive-value.ts */
import type { WeaponId } from '../src/config/weapons';
import type { PassiveId } from '../src/config/passives';
import { createWorld, step } from '../src/sim/engine';
import { grantPassive, grantWeapon, refreshStats } from '../src/sim/progression';
import { spawnEnemy } from '../src/sim/spawn';
const W: WeaponId[] = ['knight_sword', 'ballista_bolt', 'judgment_thunder', 'twin_scythes', 'fire_pot'], IDS: PassiveId[] = ['might_crest', 'quiver_haste', 'eagle_eye', 'giant_slayer', 'doom_brand', 'dawn_paint', 'titan_belt', 'scroll_area', 'royal_ledger', 'sunder_gauntlet', 'wind_feather', 'streak_ring'];
function run(id: PassiveId | null, lv: number): number {
  const w = createWorld(3, W[0], 'normal'); w.cheats.god = w.cheats.noSpawn = true; for (const x of W.slice(1)) grantWeapon(w, x); for (const i of w.weapons) i.level = 5;
  for (const b of ['might_crest', 'quiver_haste', 'eagle_eye', 'iron_anvil', 'giant_slayer', 'scroll_area'] as PassiveId[]) { grantPassive(w, b); w.passives[w.passives.length - 1].level = 5; }
  if (id) { if (!w.passives.some((p) => p.id === id)) grantPassive(w, id); w.passives.find((p) => p.id === id)!.level += lv; }
  refreshStats(w); w.stats.streak = 60;
  for (let k = 0; k < 60 * 60; k++) {
    // 固定 18 名打不死的敵人，血量分布在 90%／60%／30%
    if (w.enemies.count < 18) for (let q = w.enemies.count; q < 18; q++) { const e = spawnEnemy(w, q % 4 ? 'serf' : 'heavy', Math.cos(q * 2.4) * (70 + q * 22), Math.sin(q * 2.4) * (70 + q * 22), q % 4 ? 'normal' : 'elite'); if (e) { e.maxHp = 1e15; e.hp = [9e14, 6e14, 3e14][q % 3]; e.armor = 20; e.kbResist = 0.95; } }
    w.stats.streakT = 2; w.evN = 0; step(w, { mx: 0, my: 0, aim: false, ax: 1, ay: 0 }); w.phase = 'playing'; w.pendingLevels = 0;
  }
  return w.weapons.reduce((a, i) => a + i.dmgDone, 0);
}
const base = run(null, 0);
console.log('多投級數　　+5 級　　+30 級（總出傷變化）'); for (const id of IDS) console.log(id.padEnd(18), ...[5, 30].map((l) => `+${((run(id, l) / base - 1) * 100).toFixed(0)}%`.padStart(7)));
