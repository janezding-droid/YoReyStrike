import type { PlayerStats } from '../sim/contracts';

export type PassiveId =
  | 'might_crest' | 'eagle_eye' | 'iron_anvil' | 'steel_cuirass' | 'alchemist_oil' | 'swift_boots' | 'vital_chalice'
  | 'quiver_haste' | 'leech_fang' | 'scroll_area' | 'clover_relic' | 'scholar_tome' | 'herb_poultice' | 'lode_charm'
  | 'giant_slayer' | 'doom_brand' | 'thorn_mail' | 'berserk_heart' | 'phantom_cloak' | 'stoic_seal';

/** 每層加成以「可加總的原始累積值」描述，軟上限統一在 math.ts 換算。 */
export interface RawBonus {
  dmg: number; crit: number; projSpeed: number; amount: number; pierce: number; armor: number; dur: number;
  move: number; hp: number; haste: number; kb: number; leech: number; area: number; luck: number; xp: number;
  regen: number; regenPct: number; pickup: number;
  /** 對首領與菁英傷害、對低血量敵人傷害、反傷倍率、殘血增傷、閃避、不屈（抗控＋受傷後無敵延長） */
  bossDmg: number; exec: number; thorns: number; rage: number; dodge: number; tough: number;
}
export interface PassiveDef {
  id: PassiveId; name: string; color: string; desc: string;
  per: Partial<RawBonus>;
  /** 指定等級額外給予（不重複） */
  at?: Record<number, Partial<RawBonus>>;
  /** 超過 Lv.5 後每 N 級額外給予 */
  overEvery?: { n: number; give: Partial<RawBonus> };
  /** 封頂：超限達 PASSIVE_CAP 後顯示 MAX、不再升級，漸近屬性直接取極限值 */
  capped?: boolean;
}
export const PASSIVE_MAX = 5;
/** 封頂被動的超限上限 */
export const PASSIVE_CAP = 30;
/** 以「漸近上限」換算的屬性：封頂後取趨近無限的定值；其餘屬性凍結在超限 +30 的數值 */
export const ASYMPTOTIC: readonly (keyof RawBonus)[] = ['armor', 'move', 'leech', 'area', 'regen', 'regenPct', 'dodge', 'tough'];

export const PASSIVES: readonly PassiveDef[] = [
  { id: 'might_crest', name: '勇武印記', color: '#e2584a', desc: '全部傷害 +10%', per: { dmg: 0.1 } },
  { id: 'eagle_eye', name: '鷹眼護腕', color: '#f3c65b', desc: '暴擊率 +7%（溢滿轉暴傷）、投射物速度 +6%', per: { crit: 0.07, projSpeed: 0.06 } },
  { id: 'iron_anvil', name: '符文鐵砧', color: '#9aa4b5', desc: '每級傷害 +3%；Lv.1／3／5 數量 +1；Lv.5 後每 5 級穿透 +1', per: { dmg: 0.03 }, at: { 1: { amount: 1 }, 3: { amount: 1 }, 5: { amount: 1 } }, overEvery: { n: 5, give: { pierce: 1 } } },
  { id: 'steel_cuirass', name: '禦守胸甲', color: '#7f93b0', desc: '護甲 +10（雙曲減傷，效果有上限）', capped: true, per: { armor: 10 } },
  { id: 'alchemist_oil', name: '焦油配方', color: '#ff8a2c', desc: '武器與異常狀態持續時間 +12%、傷害 +2%', per: { dur: 0.12, dmg: 0.02 } },
  { id: 'swift_boots', name: '疾行皮靴', color: '#b98a5a', desc: '移動速度 +12%（漸近上限）', capped: true, per: { move: 0.12 } },
  { id: 'vital_chalice', name: '赤血聖杯', color: '#d8304a', desc: '最大生命 +14%，並按比例補血', per: { hp: 0.14 } },
  { id: 'quiver_haste', name: '疾風箭囊', color: '#8fd8ff', desc: '攻擊速度 +9%', capped: true, per: { haste: 0.09 } },
  { id: 'leech_fang', name: '渴血犬牙', color: '#b01e3a', desc: '擊退力 +10%、命中微量吸血（效果有上限）', capped: true, per: { kb: 0.1, leech: 0.2 } },
  { id: 'scroll_area', name: '領域卷軸', color: '#c9a2ff', desc: '攻擊範圍 +10%（漸近上限，溢出轉傷害）', capped: true, per: { area: 0.1 } },
  { id: 'clover_relic', name: '幸運四葉徽', color: '#5fce6a', desc: '幸運 +2（轉盤大獎、木箱稀有掉落）', per: { luck: 2 } },
  { id: 'scholar_tome', name: '戰爭典籍', color: '#6f8fe0', desc: '經驗獲取 +8%', per: { xp: 0.08 } },
  { id: 'herb_poultice', name: '戰地草藥', color: '#7bdc5a', desc: '每秒回復生命（效果有上限）', capped: true, per: { regen: 0.4, regenPct: 0.0012 } },
  { id: 'lode_charm', name: '尋蹤磁石', color: '#4fd8e0', desc: '拾取半徑 +20%', per: { pickup: 0.2 } },
  { id: 'giant_slayer', name: '弒王徽記', color: '#ffb03c', desc: '對首領與菁英的傷害 +9%', per: { bossDmg: 0.09 } },
  { id: 'doom_brand', name: '終焉刻印', color: '#9a5cff', desc: '對生命低於 35% 的敵人傷害 +10%', per: { exec: 0.1 } },
  { id: 'thorn_mail', name: '荊棘戰甲', color: '#6f9a5a', desc: '受傷時將 300% 傷害反彈給周圍敵人、護甲 +4', per: { thorns: 3, armor: 4 } },
  { id: 'berserk_heart', name: '狂戰之心', color: '#ff4b3c', desc: '生命越低傷害越高，瀕死時最多 +14%', per: { rage: 0.14 } },
  { id: 'phantom_cloak', name: '幻影斗篷', color: '#7a86c8', desc: '機率完全閃避攻擊（漸近上限）', capped: true, per: { dodge: 0.06 } },
  { id: 'stoic_seal', name: '不動心印', color: '#5cc8b0', desc: '縮短受到的暈眩與緩速，並延長受傷後的無敵時間（漸近上限）', capped: true, per: { tough: 0.15 } },
];
export const PASSIVE_MAP = Object.fromEntries(PASSIVES.map((p) => [p.id, p])) as Record<PassiveId, PassiveDef>;

/** 通用戰技祝福：滿欄後仍可無限疊層 */
export interface BlessingDef { id: string; name: string; desc: string; color: string; give: Partial<RawBonus> }
export const BLESSINGS: readonly BlessingDef[] = [
  { id: 'bless_war', name: '戰神祝福', desc: '全部傷害 +5%', color: '#e2584a', give: { dmg: 0.05 } },
  { id: 'bless_guard', name: '守護祝福', desc: '最大生命 +6%、護甲 +4', color: '#7f93b0', give: { hp: 0.06, armor: 4 } },
  { id: 'bless_wind', name: '疾風祝福', desc: '攻擊速度 +4%、移動速度 +3%', color: '#8fd8ff', give: { haste: 0.04, move: 0.04 } },
  { id: 'bless_fate', name: '命運祝福', desc: '暴擊率 +4%、幸運 +1', color: '#f3c65b', give: { crit: 0.04, luck: 1 } },
];
export const BLESSING_MAP = Object.fromEntries(BLESSINGS.map((b) => [b.id, b])) as Record<string, BlessingDef>;

/** 某被動能升到的最高等級（未封頂者為 Infinity） */
export const passiveCap = (id: PassiveId): number => (PASSIVE_MAP[id].capped ? PASSIVE_MAX + PASSIVE_CAP : Infinity);
export type { PlayerStats };
