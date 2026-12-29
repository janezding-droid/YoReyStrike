import type { PlayerStats } from '../sim/contracts';

export type PassiveId =
  | 'might_crest' | 'eagle_eye' | 'iron_anvil' | 'steel_cuirass' | 'alchemist_oil' | 'swift_boots' | 'vital_chalice'
  | 'quiver_haste' | 'leech_fang' | 'scroll_area' | 'clover_relic' | 'scholar_tome' | 'herb_poultice'
  | 'giant_slayer' | 'doom_brand' | 'berserk_heart' | 'phantom_cloak' | 'stoic_seal'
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
  regen: number; regenPct: number;
  /** 對首領與菁英傷害、對低血量敵人傷害、殘血增傷、閃避、不屈（抗控＋受傷後無敵延長） */
  bossDmg: number; exec: number; rage: number; dodge: number; tough: number;
}
export interface PassiveDef {
  id: PassiveId; name: string; color: string; /** 只講用途，不寫數字：每級實際增幅由 ui/gains.ts 依公式算出 */ desc: string;
  per: Partial<RawBonus>;
  /** 指定等級額外給予（不重複） */
  at?: Record<number, Partial<RawBonus>>;
  /** 超過 Lv.5 後每 N 級額外給予 */
  overEvery?: { n: number; give: Partial<RawBonus> };
  /** 等級上限；到頂顯示 MAX 並離開升級池。未填＝無上限 */
  max?: number;
}
export const PASSIVE_MAX = 5;
/** 漸近上限類被動：超限 +15 即 MAX，效果曲線也剛好在此到頂 */
export const CAP_LEVEL = PASSIVE_MAX + 15;
/** 不滅誓約：5 級＋1 級圓滿，圓滿才能復活；復活後扣 5 級 */
export const OATH_FULL = PASSIVE_MAX + 1, OATH_COST = 5;
export const PASSIVES: readonly PassiveDef[] = [
  { id: 'might_crest', name: '勇武印記', color: '#e2584a', desc: '提高全部傷害', per: { dmg: 0.07 } },
  { id: 'eagle_eye', name: '鷹眼護腕', color: '#f3c65b', desc: '提高暴擊率（超過 100% 轉成暴擊傷害）與投射物速度', per: { crit: 0.07, projSpeed: 0.06 } },
  { id: 'iron_anvil', name: '符文鐵砧', color: '#9aa4b5', desc: '提高全部傷害；Lv.1／3／5 與超限每 5 級，武器數量各 +1', per: { dmg: 0.03 }, at: { 1: { amount: 1 }, 3: { amount: 1 }, 5: { amount: 1 } }, overEvery: { n: 5, give: { amount: 1 } }, max: CAP_LEVEL },
  { id: 'steel_cuirass', name: '禦守胸甲', color: '#7f93b0', desc: '提高護甲，減少受到的傷害', per: { armor: 10 }, max: CAP_LEVEL },
  { id: 'alchemist_oil', name: '焦油配方', color: '#ff8a2c', desc: '延長武器與異常狀態的持續時間，並小幅提高傷害', per: { dur: 0.12, dmg: 0.02 } },
  { id: 'swift_boots', name: '疾行皮靴', color: '#b98a5a', desc: '提高移動速度，並增加閃現可累積的次數', per: { move: 0.12 }, max: CAP_LEVEL },
  { id: 'vital_chalice', name: '赤血聖杯', color: '#d8304a', desc: '提高最大生命，並按比例補血', per: { hp: 0.14 } },
  { id: 'quiver_haste', name: '疾風箭囊', color: '#8fd8ff', desc: '提高攻擊速度', per: { haste: 0.09 }, max: CAP_LEVEL },
  { id: 'leech_fang', name: '渴血犬牙', color: '#b01e3a', desc: '提高擊退力，命中時微量吸血', per: { kb: 0.1, leech: 0.2 }, max: CAP_LEVEL },
  { id: 'scroll_area', name: '領域卷軸', color: '#c9a2ff', desc: '提高攻擊範圍', per: { area: 0.1 }, max: CAP_LEVEL },
  { id: 'clover_relic', name: '幸運四葉徽', color: '#5fce6a', desc: '提高幸運：寶箱更容易開出 3 獎與 5 獎，木箱更容易掉出寶箱', per: { luck: 2 } },
  { id: 'scholar_tome', name: '戰爭典籍', color: '#6f8fe0', desc: '提高經驗獲取', per: { xp: 0.08 } },
  { id: 'herb_poultice', name: '戰地草藥', color: '#7bdc5a', desc: '每秒回復生命', per: { regen: 0.4, regenPct: 0.0012 }, max: CAP_LEVEL },
  { id: 'giant_slayer', name: '弒王徽記', color: '#ffb03c', desc: '提高對首領與菁英的傷害', per: { bossDmg: 0.09 } },
  { id: 'doom_brand', name: '終焉刻印', color: '#9a5cff', desc: '提高對生命低於 35% 敵人的傷害', per: { exec: 0.1 } },
  { id: 'berserk_heart', name: '狂戰之心', color: '#ff4b3c', desc: '生命越低傷害越高，瀕死時達到最高', per: { rage: 0.14 } },
  { id: 'phantom_cloak', name: '幻影斗篷', color: '#7a86c8', desc: '有機率完全閃避攻擊', per: { dodge: 0.06 }, max: CAP_LEVEL },
  { id: 'stoic_seal', name: '不動心印', color: '#5cc8b0', desc: '縮短受到的暈眩與緩速，並延長受傷後的無敵時間', per: { tough: 0.15 }, max: CAP_LEVEL },
  // ── 第二批（20 種）
  { id: 'wind_feather', name: '順風羽飾', color: '#a8e8ff', desc: '目標離你越遠傷害越高', per: { far: 0.1 } },
  { id: 'spare_quiver', name: '備用刀匣', color: '#c8b0e8', desc: '出手後有機率立刻再出手一次', per: { echo: 0.05 }, max: CAP_LEVEL },
  { id: 'streak_ring', name: '連斬指環', color: '#ffb45a', desc: '本局擊殺越多攻速越快，擊殺 1500 名時達到全額', per: { combo: 0.09 } },
  { id: 'titan_belt', name: '巨人腰帶', color: '#b8804a', desc: '冷卻越長的武器傷害加成越多', per: { heft: 0.07 } },
  { id: 'sunder_gauntlet', name: '碎甲鐵拳', color: '#9ab0a0', desc: '無視敵人部分護甲，並提高傷害', per: { pen: 0.12, dmg: 0.03 }, max: CAP_LEVEL },
  { id: 'dawn_paint', name: '破曉戰紋', color: '#ffd86a', desc: '提高對生命高於 80% 敵人的傷害', per: { fresh: 0.13 } },
  { id: 'ward_totem', name: '庇護圖騰', color: '#9ad8c8', desc: '每 10 秒補滿一層護壁，吸收相當於部分最大生命的傷害', per: { barrier: 0.03 }, max: CAP_LEVEL },
  { id: 'mirror_plate', name: '鏡面臂甲', color: '#d0dcec', desc: '提高敵彈攔截額度與護甲', per: { parry: 0.2, armor: 4 }, max: CAP_LEVEL },
  { id: 'undying_oath', name: '不滅誓約', color: '#ffe8b0', desc: '提高最大生命。升到 5+1 級（圓滿）才具備復活：倒下時滿血再起，隨後扣 5 級退回 Lv.1，需重新升滿。合作時 4 級起就能復活自己，圓滿則全隊一起復活並回滿血，每次扣 3 級', per: { undying: 1, hp: 0.05 }, max: OATH_FULL },
  { id: 'venom_vial', name: '劇毒腺囊', color: '#7ae05a', desc: '提高燃燒、瘟疫、流血的傷害', per: { dot: 0.13 } },
  { id: 'ash_urn', name: '餘燼骨灰罈', color: '#d8804a', desc: '擊殺時有機率引爆屍體，波及周圍', per: { blast: 0.06 }, max: CAP_LEVEL },
  { id: 'rot_mask', name: '腐疫面具', color: '#8a9a5a', desc: '身上帶有燃燒、瘟疫或流血的敵人，撞擊你的傷害降低；並延長持續時間', per: { weaken: 0.06, dur: 0.04 }, max: CAP_LEVEL },
  { id: 'astral_lens', name: '星界稜鏡', color: '#b8c8ff', desc: '提高對易傷、標記、緩速或凍結敵人的傷害', per: { vulnAmp: 0.08 } },
  { id: 'echo_stone', name: '回音石', color: '#c0a0e0', desc: '放大全部流派的湊件效果', per: { setPower: 0.04 }, max: CAP_LEVEL },
  { id: 'royal_ledger', name: '軍需帳冊', color: '#e0c070', desc: '每持有一種武器或被動，全部傷害都提高', per: { collect: 0.003 } },
  { id: 'command_horn', name: '號令骨笛', color: '#d8d0b0', desc: '提高召喚武器傷害', per: { minion: 0.13 } },
  { id: 'beast_collar', name: '獸魂項圈', color: '#a08060', desc: '提高召喚武器攻速', per: { minionHaste: 0.11 } },
  { id: 'gear_core', name: '機關核心', color: '#c8a060', desc: '提高召喚武器傷害；Lv.1／3／5 召喚數量各 +1', per: { minion: 0.05 }, at: { 1: { minionCount: 1 }, 3: { minionCount: 1 }, 5: { minionCount: 1 } } },
  { id: 'soul_ember', name: '殘魂燈芯', color: '#7ac0ff', desc: '擊殺時有機率放出一道殘魂追擊敵人', per: { soul: 0.06 }, max: CAP_LEVEL },
  { id: 'pact_ring', name: '血契指環', color: '#d05070', desc: '每持有一把召喚武器就減少承受的傷害，並小幅提高全部傷害', per: { share: 0.01, dmg: 0.02 }, max: CAP_LEVEL },
];
export const PASSIVE_MAP = Object.fromEntries(PASSIVES.map((p) => [p.id, p])) as Record<PassiveId, PassiveDef>;

/** 生存與回復類屬性：含有其中任一項的被動不會被逆編輯者封印 */
const SURVIVE: readonly (keyof RawBonus)[] = ['armor', 'hp', 'regen', 'regenPct', 'leech', 'dodge', 'tough', 'barrier', 'parry', 'undying', 'weaken', 'share'];
export const isSurvival = (id: PassiveId): boolean => { const p = PASSIVE_MAP[id]; return [p.per, ...Object.values(p.at ?? {}), p.overEvery?.give ?? {}].some((g) => SURVIVE.some((k) => g[k])); };
/** 等級上限；無上限回傳 Infinity */
export const passiveCap = (id: PassiveId): number => PASSIVE_MAP[id]?.max ?? Infinity;
/** 已移除的被動：只供舊封神榜與舊統計顯示名稱 */
export const LEGACY_PASSIVES: Record<string, { name: string; color: string }> = { lode_charm: { name: '尋蹤磁石', color: '#4fd8e0' }, thorn_mail: { name: '荊棘戰甲', color: '#6f9a5a' } };

/** 通用戰技祝福：滿欄後仍可無限疊層 */
export interface BlessingDef { id: string; name: string; desc: string; color: string; give: Partial<RawBonus> }
export const BLESSINGS: readonly BlessingDef[] = [
  { id: 'bless_war', name: '戰神祝福', desc: '提高全部傷害', color: '#e2584a', give: { dmg: 0.05 } },
  { id: 'bless_guard', name: '守護祝福', desc: '提高最大生命與護甲', color: '#7f93b0', give: { hp: 0.06, armor: 4 } },
  { id: 'bless_wind', name: '疾風祝福', desc: '提高攻擊速度與移動速度', color: '#8fd8ff', give: { haste: 0.04, move: 0.04 } },
  { id: 'bless_fate', name: '命運祝福', desc: '提高暴擊率與幸運', color: '#f3c65b', give: { crit: 0.04, luck: 1 } },
];
export const BLESSING_MAP = Object.fromEntries(BLESSINGS.map((b) => [b.id, b])) as Record<string, BlessingDef>;

export type { PlayerStats };
