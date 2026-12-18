/** 重現：前 8 分鐘無敵走位練功、之後原地不動＋聖盾、戰旗、吸血能否無限存活。npx tsx scripts/idle-test.ts [難度] [分鐘] [move：全程走位不開無敵] [種子] */
import { Bot } from '../src/sim/bot';
import type { DifficultyId } from '../src/config/difficulty';
import { createWorld, step } from '../src/sim/engine';
import { chooseLevelUp, closeChest, findWeapon, grantWeapon } from '../src/sim/progression';

const diff = (process.argv[2] ?? 'normal') as DifficultyId, mins = Number(process.argv[3] ?? 30);
const WANT = ['holy_shield', 'cursed_banner', 'leech_fang', 'steel_cuirass', 'vital_chalice', 'herb_poultice', 'knight_sword', 'war_drum_aura'];
let minHp = 1, healed = 0;
const w = createWorld(Number(process.argv[5] ?? 9), 'holy_shield', diff);
grantWeapon(w, 'cursed_banner'); grantWeapon(w, 'knight_sword');
const still = { mx: 0, my: 0, aim: false, ax: 1, ay: 0 }, bot = new Bot();
const IDLE_FROM = process.argv[4] === 'move' ? 1e9 : 8 * 60, MOVE = process.argv[4] === 'move';
while (w.time < mins * 60 && w.phase !== 'gameover') {
  while (w.phase === 'levelup' || w.phase === 'chest') {
    if (w.phase === 'chest') closeChest(w);
    else { const r = (id: string): number => { const k = WANT.indexOf(id); return k < 0 ? 99 : k; }; let b = 0; w.choices.forEach((c, i) => { if (r(c.id) < r(w.choices[b].id)) b = i; }); chooseLevelUp(w, b); }
  }
  w.cheats.god = !MOVE && w.time < IDLE_FROM;
  step(w, w.time < IDLE_FROM ? bot.think(w) : still); w.evN = 0;
  if (w.time > (MOVE ? 60 : IDLE_FROM)) minHp = Math.min(minHp, w.player.hp / w.player.stats.maxHp);
  if (w.tick % 3600 === 0) console.log(`${(w.time / 60).toFixed(0)}分 Lv.${w.level} HP ${((w.player.hp / w.player.stats.maxHp) * 100).toFixed(0)}% 吸血 ${w.player.stats.leech.toFixed(1)} 回復 ${(w.player.stats.regenFlat + w.player.stats.regenPct * w.player.stats.maxHp).toFixed(1)}/s 治療累計 ${(w.stats.healed - healed).toFixed(0)} 受傷 ${w.stats.damageTaken.toFixed(0)} 敵 ${w.enemies.count} ${w.weapons.map((i) => i.def.name + (i.evolved ? '★' : '') + i.level).join(' ')}`);
}
console.log(`${diff}：${w.phase === 'gameover' ? `陣亡於 ${(w.time / 60).toFixed(1)} 分` : `撐滿 ${mins} 分`}，最低血量 ${(minHp * 100).toFixed(0)}%，盾=${findWeapon(w, 'holy_shield')?.level ?? 0} 旗=${findWeapon(w, 'cursed_banner')?.level ?? 0}`);
