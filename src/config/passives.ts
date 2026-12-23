import type { PlayerStats } from '../sim/contracts';

export type PassiveId =
  | 'might_crest' | 'eagle_eye' | 'iron_anvil' | 'steel_cuirass' | 'alchemist_oil' | 'swift_boots' | 'vital_chalice'
  | 'quiver_haste' | 'leech_fang' | 'scroll_area' | 'clover_relic' | 'scholar_tome' | 'herb_poultice' | 'lode_charm'
  | 'giant_slayer' | 'doom_brand' | 'thorn_mail' | 'berserk_heart' | 'phantom_cloak' | 'stoic_seal'
  | 'wind_feather' | 'spare_quiver' | 'streak_ring' | 'titan_belt' | 'sunder_gauntlet' | 'dawn_paint'
  | 'ward_totem' | 'mirror_plate' | 'undying_oath' | 'venom_vial' | 'ash_urn' | 'rot_mask'
  | 'astral_lens' | 'echo_stone' | 'royal_ledger' | 'command_horn' | 'beast_collar' | 'gear_core' | 'soul_ember' | 'pact_ring';

/** 第二批被動使用的屬性；換算後放在 PlayerStats.ex */
export const EX_KEYS = ['far', 'echo', 'combo', 'heft', 'pen', 'fresh', 'barrier', 'parry', 'undying', 'dot', 'blast', 'weaken', 'vulnAmp', 'setPower', 'collect', 'minion', 'minionHaste', 'minionCount', 'soul', 'share'] as const;
export type ExKey = (typeof EX_KEYS)[number];

/** 每層加成以「可加總的原始累積值」描述，軟上限統一在 math.ts 換算。 */
export interface RawBonus extends Record<ExKey, number> {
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
}
export const PASSIVE_MAX = 5;
export const PASSIVES: readonly PassiveDef[] = [
  { id: 'might_crest', name: '勇武印記', color: '#e2584a', desc: '全部傷害 +7%', per: { dmg: 0.07 } },
  { id: 'eagle_eye', name: '鷹眼護腕', color: '#f3c65b', desc: '暴擊率 +7%（溢滿轉暴傷）、投射物速度 +6%', per: { crit: 0.07, projSpeed: 0.06 } },
  { id: 'iron_anvil', name: '符文鐵砧', color: '#9aa4b5', desc: '每級傷害 +3%；Lv.1／3／5 數量 +1；Lv.5 後每 5 級穿透 +1', per: { dmg: 0.03 }, at: { 1: { amount: 1 }, 3: { amount: 1 }, 5: { amount: 1 } }, overEvery: { n: 5, give: { pierce: 1 } } },
  { id: 'steel_cuirass', name: '禦守胸甲', color: '#7f93b0', desc: '護甲 +10（雙曲減傷，效果有上限）', per: { armor: 10 } },
  { id: 'alchemist_oil', name: '焦油配方', color: '#ff8a2c', desc: '武器與異常狀態持續時間 +12%、傷害 +2%', per: { dur: 0.12, dmg: 0.02 } },
  { id: 'swift_boots', name: '疾行皮靴', color: '#b98a5a', desc: '移動速度 +12%（漸近上限）', per: { move: 0.12 } },
  { id: 'vital_chalice', name: '赤血聖杯', color: '#d8304a', desc: '最大生命 +14%，並按比例補血', per: { hp: 0.14 } },
  { id: 'quiver_haste', name: '疾風箭囊', color: '#8fd8ff', desc: '攻擊速度 +9%', per: { haste: 0.09 } },
  { id: 'leech_fang', name: '渴血犬牙', color: '#b01e3a', desc: '擊退力 +10%、命中微量吸血（效果有上限）', per: { kb: 0.1, leech: 0.2 } },
  { id: 'scroll_area', name: '領域卷軸', color: '#c9a2ff', desc: '攻擊範圍 +10%（漸近上限，溢出轉傷害）', per: { area: 0.1 } },
  { id: 'clover_relic', name: '幸運四葉徽', color: '#5fce6a', desc: '幸運 +2（轉盤大獎、木箱稀有掉落）', per: { luck: 2 } },
  { id: 'scholar_tome', name: '戰爭典籍', color: '#6f8fe0', desc: '經驗獲取 +8%', per: { xp: 0.08 } },
  { id: 'herb_poultice', name: '戰地草藥', color: '#7bdc5a', desc: '每秒回復生命（效果有上限）', per: { regen: 0.4, regenPct: 0.0012 } },
  { id: 'lode_charm', name: '尋蹤磁石', color: '#4fd8e0', desc: '拾取半徑 +20%', per: { pickup: 0.2 } },
  { id: 'giant_slayer', name: '弒王徽記', color: '#ffb03c', desc: '對首領與菁英的傷害 +9%', per: { bossDmg: 0.09 } },
  { id: 'doom_brand', name: '終焉刻印', color: '#9a5cff', desc: '對生命低於 35% 的敵人傷害 +10%', per: { exec: 0.1 } },
  { id: 'thorn_mail', name: '荊棘戰甲', color: '#6f9a5a', desc: '受傷時將 300% 傷害反彈給周圍敵人、護甲 +4', per: { thorns: 3, armor: 4 } },
  { id: 'berserk_heart', name: '狂戰之心', color: '#ff4b3c', desc: '生命越低傷害越高，瀕死時最多 +14%', per: { rage: 0.14 } },
  { id: 'phantom_cloak', name: '幻影斗篷', color: '#7a86c8', desc: '機率完全閃避攻擊（漸近上限）', per: { dodge: 0.06 } },
  { id: 'stoic_seal', name: '不動心印', color: '#5cc8b0', desc: '縮短受到的暈眩與緩速，並延長受傷後的無敵時間（漸近上限）', per: { tough: 0.15 } },
  // ── 第二批（20 種）
  { id: 'wind_feather', name: '順風羽飾', color: '#a8e8ff', desc: '目標離你越遠傷害越高，最多 +10%', per: { far: 0.1 } },
  { id: 'spare_quiver', name: '備用刀匣', color: '#c8b0e8', desc: '出手後有 5% 機率立刻再出手一次（漸近上限）', per: { echo: 0.05 } },
  { id: 'streak_ring', name: '連斬指環', color: '#ffb45a', desc: '連殺越多攻速越快，百殺時 +9%', per: { combo: 0.09 } },
  { id: 'titan_belt', name: '巨人腰帶', color: '#b8804a', desc: '冷卻越長的武器加成越多，最多傷害 +7%', per: { heft: 0.07 } },
  { id: 'sunder_gauntlet', name: '碎甲鐵拳', color: '#9ab0a0', desc: '無視敵人 12% 護甲（漸近上限）、傷害 +3%', per: { pen: 0.12, dmg: 0.03 } },
  { id: 'dawn_paint', name: '破曉戰紋', color: '#ffd86a', desc: '對生命高於 80% 的敵人傷害 +13%', per: { fresh: 0.13 } },
  { id: 'ward_totem', name: '庇護圖騰', color: '#9ad8c8', desc: '每 10 秒補滿一層護壁，吸收最大生命 3% 的傷害（漸近上限）', per: { barrier: 0.03 } },
  { id: 'mirror_plate', name: '鏡面臂甲', color: '#d0dcec', desc: '敵彈攔截額度 +20%（漸近上限）、護甲 +4', per: { parry: 0.2, armor: 4 } },
  { id: 'undying_oath', name: '不滅誓約', color: '#ffe8b0', desc: '倒下時以三成生命再起一次；等級越高重新準備越快。最大生命 +4%', per: { undying: 1, hp: 0.04 } },
  { id: 'venom_vial', name: '劇毒腺囊', color: '#7ae05a', desc: '燃燒、瘟疫、流血傷害 +13%', per: { dot: 0.13 } },
  { id: 'ash_urn', name: '餘燼骨灰罈', color: '#d8804a', desc: '擊殺時有 6% 機率引爆屍體，波及周圍（漸近上限）', per: { blast: 0.06 } },
  { id: 'rot_mask', name: '腐疫面具', color: '#8a9a5a', desc: '身上帶有燃燒、瘟疫或流血的敵人，撞擊你的傷害 −6%（漸近上限）；持續時間 +4%', per: { weaken: 0.06, dur: 0.04 } },
  { id: 'astral_lens', name: '星界稜鏡', color: '#b8c8ff', desc: '對易傷、標記、緩速或凍結的敵人傷害 +8%', per: { vulnAmp: 0.08 } },
  { id: 'echo_stone', name: '回音石', color: '#c0a0e0', desc: '全部流派湊件效果 +4%（漸近上限）', per: { setPower: 0.04 } },
  { id: 'royal_ledger', name: '軍需帳冊', color: '#e0c070', desc: '每持有一種武器或被動，全部傷害 +0.3%', per: { collect: 0.003 } },
  { id: 'command_horn', name: '號令骨笛', color: '#d8d0b0', desc: '召喚武器傷害 +13%', per: { minion: 0.13 } },
  { id: 'beast_collar', name: '獸魂項圈', color: '#a08060', desc: '召喚武器攻速 +11%', per: { minionHaste: 0.11 } },
  { id: 'gear_core', name: '機關核心', color: '#c8a060', desc: '召喚武器傷害 +5%；Lv.1／3／5 召喚數量 +1', per: { minion: 0.05 }, at: { 1: { minionCount: 1 }, 3: { minionCount: 1 }, 5: { minionCount: 1 } } },
  { id: 'soul_ember', name: '殘魂燈芯', color: '#7ac0ff', desc: '擊殺時有 6% 機率放出一道殘魂追擊敵人（漸近上限）', per: { soul: 0.06 } },
  { id: 'pact_ring', name: '血契指環', color: '#d05070', desc: '每持有一把召喚武器，承受傷害 −1%（漸近上限）；全部傷害 +2%', per: { share: 0.01, dmg: 0.02 } },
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

export type { PlayerStats };
