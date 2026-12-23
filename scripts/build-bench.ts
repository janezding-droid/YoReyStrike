/**
 * 配裝耐打測試：把指定配裝放進後期局面，由 bot 走位，量測存活時間、每分鐘承傷與首領飛行物命中數。
 * 用法：npx tsx scripts/build-bench.ts [normal|hell|ultra] [起始分鐘] [局數] [配裝名…]
 */
import { DIFFICULTY_MAP, type DifficultyId } from '../src/config/difficulty';
import { WEAPON_MAP, type WeaponId } from '../src/config/weapons';
import { passiveCap, type PassiveId } from '../src/config/passives';
import { SCHOOLS } from '../src/config/schools';
import { Bot } from '../src/sim/bot';
import { createWorld, step } from '../src/sim/engine';
import { evolve, findWeapon, grantPassive, grantWeapon, refreshStats } from '../src/sim/progression';
import { jumpToMinute } from '../src/sim/waveDirector';

const core: PassiveId[] = ['might_crest', 'iron_anvil', 'steel_cuirass', 'quiver_haste', 'clover_relic', 'vital_chalice', 'eagle_eye', 'scroll_area', 'leech_fang', 'soul_ember'];
const DEF: PassiveId[] = ['phantom_cloak', 'stoic_seal', 'herb_poultice', 'swift_boots'];
export const BUILDS: Record<string, { w: WeaponId[]; p: PassiveId[] }> = {
  ...Object.fromEntries(SCHOOLS.map((s) => [s.id, { w: [...s.weapons], p: [...new Set([...s.passives, ...core])].slice(0, 14) }])),
  ampLantern: { w: ['cursed_banner', 'chrono_hourglass', 'resonance_bell', 'frost_rune', 'silver_chain', 'soul_lantern'], p: ['quiver_haste', 'scroll_area', 'scholar_tome', 'soul_ember', 'might_crest', 'iron_anvil', 'steel_cuirass', 'clover_relic', 'vital_chalice', 'eagle_eye', 'leech_fang', 'giant_slayer'] },
  throwAmp: { w: ['throwing_dagger', 'war_axe', 'ricochet_chakram', 'twin_scythes', 'cursed_banner', 'frost_rune'], p: ['eagle_eye', 'iron_anvil', 'swift_boots', 'phantom_cloak', 'might_crest', 'steel_cuirass', 'quiver_haste', 'vital_chalice', 'leech_fang', 'scroll_area', 'clover_relic', 'giant_slayer'] },
  heavyAmp: { w: ['knight_sword', 'cavalry_lance', 'ballista_bolt', 'executioner_axe', 'frost_rune', 'cursed_banner'], p: ['might_crest', 'giant_slayer', 'doom_brand', 'berserk_heart', 'iron_anvil', 'steel_cuirass', 'quiver_haste', 'vital_chalice', 'leech_fang', 'scroll_area', 'eagle_eye', 'clover_relic'] },
  guardAmp: { w: ['holy_shield', 'war_drum_aura', 'bastion_wave', 'martyr_sigil', 'resonance_bell', 'cursed_banner'], p: ['steel_cuirass', 'vital_chalice', 'leech_fang', 'mirror_plate', 'might_crest', 'iron_anvil', 'quiver_haste', 'eagle_eye', 'scroll_area', 'herb_poultice', 'berserk_heart', 'giant_slayer'] },
  trio: { w: ['chrono_hourglass', 'resonance_bell', 'holy_shield'], p: [...core, ...DEF] },
  trioBanner: { w: ['chrono_hourglass', 'resonance_bell', 'holy_shield', 'cursed_banner', 'twin_scythes'], p: [...core, ...DEF] },
  ultra1: { w: ['siege_turret', 'resonance_bell', 'cursed_banner'], p: ['soul_ember', 'mirror_plate', 'clover_relic', 'iron_anvil', 'vital_chalice', 'steel_cuirass', 'eagle_eye', 'phantom_cloak', 'swift_boots', 'might_crest', 'giant_slayer', 'quiver_haste'] },
  hell1: { w: ['twin_scythes', 'judgment_thunder', 'shadow_fang', 'cursed_banner', 'holy_shield'], p: ['might_crest', 'iron_anvil', 'giant_slayer', 'steel_cuirass', 'quiver_haste', 'leech_fang', 'clover_relic', 'scholar_tome', 'scroll_area', 'vital_chalice', 'doom_brand', 'eagle_eye', 'berserk_heart'] },
  normal1: { w: ['twin_scythes', 'resonance_bell', 'judgment_thunder', 'cursed_banner', 'chrono_hourglass', 'soul_lantern'], p: ['iron_anvil', 'clover_relic', 'eagle_eye', 'vital_chalice', 'soul_ember', 'might_crest', 'scroll_area', 'leech_fang', 'quiver_haste', 'steel_cuirass', 'scholar_tome', 'swift_boots'] },
  chalice4: { w: ['twin_scythes', 'judgment_thunder', 'abyss_vortex', 'cursed_banner'], p: ['vital_chalice', 'iron_anvil', 'quiver_haste', 'stoic_seal', 'might_crest', 'leech_fang', 'steel_cuirass'] },
  chaliceGuard: { w: ['holy_shield', 'war_drum_aura', 'martyr_sigil', 'oath_hammer', 'resonance_bell'], p: ['vital_chalice', 'steel_cuirass', 'leech_fang', 'herb_poultice', 'ward_totem', 'undying_oath'] },
  might4: { w: ['twin_scythes', 'judgment_thunder', 'soul_lantern', 'cursed_banner'], p: ['might_crest', 'iron_anvil', 'soul_ember', 'vital_chalice', 'steel_cuirass'] },
  haste4: { w: ['twin_scythes', 'judgment_thunder', 'soul_lantern', 'cursed_banner'], p: ['quiver_haste', 'iron_anvil', 'soul_ember', 'vital_chalice', 'steel_cuirass'] },
  summonAmp: { w: ['scout_falcon', 'soul_lantern', 'siege_turret', 'raven_swarm', 'frost_wolves', 'bone_legion', 'clock_spider', 'prism_totem', 'war_harp', 'cursed_banner'], p: ['command_horn', 'beast_collar', 'gear_core', 'soul_ember', 'pact_ring', 'might_crest', 'quiver_haste', 'vital_chalice', 'steel_cuirass', 'astral_lens', 'royal_ledger', 'eagle_eye'] },
  wide: { w: ['throwing_dagger', 'war_axe', 'ricochet_chakram', 'twin_scythes', 'holy_nails', 'moon_glaive', 'needle_fan', 'cursed_banner', 'chrono_hourglass', 'frost_rune', 'resonance_bell', 'silver_chain', 'soul_lantern', 'judgment_thunder', 'dawn_beam'], p: [...core, ...DEF, 'wind_feather', 'streak_ring', 'royal_ledger', 'echo_stone', 'undying_oath', 'ward_totem'] },
  mixed: { w: ['knight_sword', 'ballista_bolt', 'fire_pot', 'raven_swarm', 'soul_lantern', 'frost_rune'], p: [...core, 'alchemist_oil', 'swift_boots'] },
};
// 單件剔除：-武器名 會把 mixed 去掉該件；+武器名 則是只有該件的單武器配裝
const extra = (n: string): { w: WeaponId[]; p: PassiveId[] } => (n[0] === '-' ? { ...BUILDS.mixed, w: BUILDS.mixed.w.filter((x) => x !== n.slice(1)) } : { ...BUILDS.mixed, w: [n.slice(1) as WeaponId] });
const [diff = 'normal', min = '30', runs = '4', ...names] = process.argv.slice(2);
const M = Number(min), D = diff as DifficultyId;
/** 依榜單第一名推估每分鐘總升級量（含寶箱）；四成投武器、六成投被動，封頂被動多出來的轉投其他 */
const budget = M * (D === 'ultra' ? 9 : D === 'hell' ? 15 : 14);
/** 聖杯配裝：必要被動只到 Lv.5，其餘全部押注赤血聖杯 */
const ALLIN: Record<string, PassiveId> = { chalice4: 'vital_chalice', chaliceGuard: 'vital_chalice', might4: 'might_crest', haste4: 'quiver_haste' };
function levels(n: string, b: { w: WeaponId[]; p: PassiveId[] }): { wl: number; pl: (id: string) => number } {
  const focus = ALLIN[n], pp = (budget * 0.6) / b.p.length;
  // 到 MAX 的被動多出來的級數平均轉投沒有上限的被動
  const free = b.p.filter((id) => passiveCap(id) === Infinity), spill = b.p.reduce((t, id) => t + Math.max(0, pp - passiveCap(id)), 0) / Math.max(1, free.length);
  return { wl: Math.round(5 + (budget * (focus ? 0.25 : 0.4)) / b.w.length), pl: (id) => Math.min(passiveCap(id as PassiveId), Math.round(focus ? (id === focus ? budget * 0.75 : 5) : pp + spill)) };
}
for (const n of names.length ? names : Object.keys(BUILDS)) {
  const b = BUILDS[n] ?? extra(n), { wl, pl } = levels(n, b); let surv = 0, dmg = 0, kills = 0, full = 0, minHp = 0, bk = 0, dps = 0, shots = 0;
  for (let r = 0; r < Number(runs); r++) {
    const w = createWorld(100 + r * 77, b.w[0], D), bot = new Bot();
    for (const p of b.p) { grantPassive(w, p); w.passives[w.passives.length - 1].level = Math.max(1, pl(p)); }
    for (const id of b.w) { let i = findWeapon(w, id) ?? grantWeapon(w, id); i.level = 5; const e = WEAPON_MAP[id].evo.passive; if (e && !w.passives.some((p) => p.id === e)) { grantPassive(w, e); evolve(w, i); w.passives.pop(); } else evolve(w, i); i.level = wl; }
    refreshStats(w); w.player.hp = w.player.stats.maxHp; jumpToMinute(w, M); w.level = Math.round(M * 6); w.xpNext = 1e15;
    const t0 = w.time, k0 = w.stats.kills; let lo = 1;
    while (w.time - t0 < 300 && w.phase !== 'gameover') {
      if (w.phase !== 'playing') { w.phase = 'playing'; w.choices = []; w.chest = null; w.pendingLevels = 0; w.chestQueue = 0; }
      w.evN = 0; step(w, bot.think(w)); lo = Math.min(lo, w.player.hp / w.player.stats.maxHp);
    }
    const t = w.time - t0; surv += t; if (w.phase !== 'gameover') full++; dmg += w.stats.damageTaken / w.player.stats.maxHp / (t / 60); kills += (w.stats.kills - k0) / (t / 60); minHp += lo; bk += w.stats.bossKills;
    dps += w.weapons.reduce((a, i) => a + i.dmgDone, 0) / t; shots += (w.stats as unknown as { shotHits?: number }).shotHits ?? 0;
  }
  const N = Number(runs);
  console.log(`${DIFFICULTY_MAP[D].name} ${M}分 ${n.padEnd(11)} 武+${wl - 5} 存活 ${(surv / N).toFixed(0).padStart(3)}/300s 全程 ${full}/${N}｜每分承傷 ${(dmg / N * 100).toFixed(0)}% 血量｜最低血 ${(minHp / N * 100).toFixed(0)}%｜殺/分 ${(kills / N).toFixed(0)}｜首領 ${(bk / N).toFixed(1)}｜DPS ${(dps / N).toExponential(1)}｜彈中 ${(shots / N).toFixed(1)}`);
}
