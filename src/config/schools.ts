/** 五大流派：核心武器、對應被動、湊件效果。通用武器不計件，但會分享目前最強流派的部分增益。 */
import type { PassiveId } from './passives';
import type { WeaponId } from './weapons';

export type SchoolId = 'throw' | 'heavy' | 'guard' | 'blight' | 'amp';
/** 個別武器可獲得的加成；dmg/area/haste/dur/crit/boss 皆為加算比例，count/pierce 為件數 */
export type ModKey = 'dmg' | 'crit' | 'boss' | 'haste' | 'area' | 'dur' | 'speed' | 'pierce' | 'count';
export type Mods = Record<ModKey, number>;
export const MOD_LABEL: Record<ModKey, string> = { dmg: '傷害', crit: '暴擊率', boss: '對首領與菁英傷害', haste: '攻速', area: '範圍', dur: '持續', speed: '彈速', pierce: '穿透', count: '數量' };

export interface SchoolDef {
  id: SchoolId; name: string; color: string; style: string;
  weapons: readonly WeaponId[]; passives: readonly PassiveId[];
  /** 三件、五件的武器增益（乘上等級係數；pierce/count 不受係數影響），五件另含三件 */
  t3: Partial<Mods>; t5: Partial<Mods>;
  /** 額外增幅：湊齊五件後對「全部武器」生效，不同流派可疊加 */
  aura: Partial<Mods>;
  /** 流派獨有數值（乘上等級係數） */
  p: Record<string, number>;
  fxName: string;
}
export const SCHOOLS: readonly SchoolDef[] = [
  { id: 'throw', name: '投擲', color: '#8fd8ff', style: '大量飛刃，靠命中次數取勝',
    weapons: ['throwing_dagger', 'war_axe', 'ricochet_chakram', 'twin_scythes', 'holy_nails'], passives: ['eagle_eye', 'iron_anvil', 'swift_boots', 'phantom_cloak'],
    t3: { dmg: 0.1, speed: 0.1 }, t5: { dmg: 0.08, pierce: 1 }, aura: { haste: 0.05 }, p: { chance: 0.18, dmg: 0.7 }, fxName: '迴刃' },
  { id: 'heavy', name: '重擊', color: '#ff8a5c', style: '單發高傷，專打首領與菁英',
    weapons: ['knight_sword', 'cavalry_lance', 'ballista_bolt', 'executioner_axe', 'shadow_fang'], passives: ['might_crest', 'giant_slayer', 'doom_brand', 'berserk_heart'],
    t3: { dmg: 0.08, crit: 0.04 }, t5: { dmg: 0.05, boss: 0.1 }, aura: { boss: 0.08 }, p: { splash: 0.2, r: 80 }, fxName: '震裂' },
  { id: 'guard', name: '守護', color: '#ffe08a', style: '近身承壓，把防禦轉成輸出',
    weapons: ['holy_shield', 'war_drum_aura', 'bastion_wave', 'martyr_sigil', 'flail_chain'], passives: ['steel_cuirass', 'vital_chalice', 'leech_fang', 'thorn_mail'],
    t3: { dmg: 0.16, area: 0.06 }, t5: { dmg: 0.3, haste: 0.1 }, aura: {}, p: { cut: 0.07, perArmor: 0.004, auraCut: 0.11, auraHp: 0.25, shock: 18, r: 210, ward: 0.2 }, fxName: '聖壁' },
  { id: 'blight', name: '災厄', color: '#9bdc5a', style: '鋪設持續傷害，讓敵群自己倒下',
    weapons: ['fire_pot', 'plague_censer', 'acid_mortar', 'powder_mine', 'abyss_vortex'], passives: ['alchemist_oil', 'clover_relic', 'herb_poultice', 'stoic_seal'],
    t3: { dmg: 0.1, dur: 0.08 }, t5: { dmg: 0.12, area: 0.08 }, aura: { area: 0.04, dur: 0.06 }, p: { chance: 0.4, dmg: 0.6, r: 58, dur: 1.8 }, fxName: '蔓延' },
  { id: 'amp', name: '增幅', color: '#c9a2ff', style: '可替任何流派補位，也能自成一家',
    weapons: ['cursed_banner', 'chrono_hourglass', 'resonance_bell', 'frost_rune', 'silver_chain'], passives: ['quiver_haste', 'scroll_area', 'scholar_tome', 'lode_charm'],
    t3: { dmg: 0.15, haste: 0.06 }, t5: { dmg: 0.4, area: 0.08 }, aura: { dmg: 0.2, crit: 0.06, haste: 0.06 }, p: { boost: 0.25, burst: 60 }, fxName: '共鳴' },
];
export const SCHOOL_MAP = Object.fromEntries(SCHOOLS.map((s) => [s.id, s])) as Record<SchoolId, SchoolDef>;
const byItem = new Map<string, SchoolId>();
for (const s of SCHOOLS) for (const id of [...s.weapons, ...s.passives]) byItem.set(id, s.id);
/** 物品所屬流派；通用武器回傳 null */
export const schoolOf = (id: string): SchoolId | null => byItem.get(id) ?? null;

export const SET = {
  tiers: [3, 5] as const,
  /** 等級係數：Lv.1 為 base＋per，Lv.5 為 1，超限後漸近 1＋overMax */
  base: 0.4, per: 0.12, overMax: 1, overTau: 25,
  /** 通用武器分享目前最強流派增益的比例 */
  freeShare: 0.6,
  /** 增幅流派為主時，通用武器分享的比例更高：增幅派需要一把主砲 */
  freeShareAmp: 1.2,
  /** 湊到 2 件以上時，同流派新武器／被動的出現權重倍率 */
  weight: 1.7,
  /** 增幅武器最多替每個流派補上幾件 */
  ampFill: 1,
  /** 切換額外效果後的準備秒數 */
  switchCd: 3,
  /** 承受傷害降低的總上限 */
  cutMax: 0.36,
  /** 特效觸發的最短間隔（秒）；guard 另有護壁補滿間隔 wardCd */
  wardCd: 10,
  icd: { throw: 0.12, heavy: 0.15, guard: 1.2, blight: 0.2, amp: 3 } as Record<SchoolId, number>,
};
/** 被動的專屬加成：pair 給對應（進化配方）武器，ally 給同流派其他武器；數值為 Lv.5 時 */
export interface Affinity { stat: ModKey; pair: number; ally: number }
const A = (stat: ModKey, pair: number, ally: number): Affinity => ({ stat, pair, ally });
export const PASSIVE_AFFINITY: Record<PassiveId, Affinity> = {
  eagle_eye: A('crit', 0.12, 0.04), iron_anvil: A('dmg', 0.14, 0.05), swift_boots: A('haste', 0.1, 0.03), phantom_cloak: A('haste', 0.1, 0.03),
  might_crest: A('dmg', 0.14, 0.05), giant_slayer: A('boss', 0.2, 0.08), doom_brand: A('crit', 0.12, 0.04), berserk_heart: A('dmg', 0.14, 0.05),
  steel_cuirass: A('dmg', 0.14, 0.05), vital_chalice: A('area', 0.1, 0.03), leech_fang: A('area', 0.1, 0.03), thorn_mail: A('dmg', 0.14, 0.05),
  alchemist_oil: A('dmg', 0.14, 0.05), clover_relic: A('crit', 0.12, 0.04), herb_poultice: A('dmg', 0.14, 0.05), stoic_seal: A('area', 0.1, 0.03),
  quiver_haste: A('haste', 0.1, 0.03), scroll_area: A('area', 0.1, 0.03), scholar_tome: A('dmg', 0.14, 0.05), lode_charm: A('dmg', 0.14, 0.05),
};
/** 增幅武器對全部武器的支援：最適合的流派（free＝通用武器）拿全額，其餘拿 AMP_OTHER 比例；v 為 Lv.5 時 */
export const AMP_OTHER = 0.5;
export const AMP_FIT: Partial<Record<WeaponId, { to: SchoolId | 'free'; stat: ModKey; v: number }>> = {
  cursed_banner: { to: 'throw', stat: 'haste', v: 0.11 }, frost_rune: { to: 'heavy', stat: 'crit', v: 0.15 }, resonance_bell: { to: 'guard', stat: 'dmg', v: 0.17 },
  chrono_hourglass: { to: 'blight', stat: 'dmg', v: 0.17 }, silver_chain: { to: 'free', stat: 'dmg', v: 0.17 },
};
