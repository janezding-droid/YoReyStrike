import type { PassiveId } from './passives';
import type { WStat } from '../sim/contracts';
import { B, WEAPONS2 } from './weapons2';

export type WeaponId =
  | 'knight_sword' | 'throwing_dagger' | 'war_axe' | 'holy_shield' | 'fire_pot' | 'cavalry_lance' | 'war_drum_aura'
  | 'judgment_thunder' | 'scout_falcon' | 'phantom_knight' | 'flail_chain' | 'ballista_bolt' | 'frost_rune'
  | 'blood_whip' | 'powder_mine' | 'ricochet_chakram' | 'raven_swarm' | 'silver_chain' | 'trebuchet_rock'
  | 'plague_censer' | 'executioner_axe' | 'bone_spikes' | 'cursed_banner' | 'resonance_bell' | 'twin_scythes'
  | 'acid_mortar' | 'soul_lantern' | 'bastion_wave' | 'holy_nails' | 'chrono_hourglass'
  | 'shadow_fang' | 'splinter_star' | 'siege_turret' | 'martyr_sigil' | 'dawn_beam' | 'abyss_vortex'
  | 'moon_glaive' | 'needle_fan' | 'spiral_kunai' | 'meteor_fist' | 'dragon_halberd' | 'heaven_blade'
  | 'oath_hammer' | 'mirror_aegis' | 'sanctum_pillar' | 'venom_serpent' | 'locust_jar' | 'curse_doll'
  | 'prism_totem' | 'war_harp' | 'star_orb' | 'frost_wolves' | 'bone_legion' | 'clock_spider' | 'comet_staff' | 'blood_codex';

/** dmg/cd/radius/range/dur/speed/kb/tick 為乘數；count/pierce 為加數 */
export type StatDelta = Partial<WStat>;
export interface EvoDef {
  name: string; desc: string;
  /** 配對被動；雙武器合體則改用 partner */
  passive?: PassiveId; partner?: WeaponId;
  mul: StatDelta;
  p?: Record<string, number>;
}
export interface WeaponDef {
  id: WeaponId; name: string; color: string; evoColor: string; desc: string;
  base: WStat;
  /** Lv.2～Lv.5 的增量 */
  levels: readonly StatDelta[];
  /** 武器專屬參數 */
  p: Record<string, number>;
  /** 同時數量上限；超出的數量折算為傷害，避免視覺與效能爆炸 */
  maxCount: number;
  evo: EvoDef;
  /** 合體素材本身沒有獨立進化時指向主體 */
  fusesInto?: WeaponId;
}
export const WEAPON_MAX = 5;
/** 超限每 +1 的額外成長（傷害走 OVERLEVEL.dmgPer） */
export const OVER_CD_MUL = 0.99;
export const OVER_CD_STEPS = 30;

export const WEAPONS: readonly WeaponDef[] = [
  { id: 'knight_sword', name: '騎士長劍', color: '#dfe6f0', evoColor: '#ff3b52', desc: '前方寬弧橫掃並甩出一道短程劍風，近戰清場、後期也碰得到人。',
    base: B(20, 0.95, 1, 0, 0, 134, 0, 0, 130), levels: [{ dmg: 1.25 }, { radius: 1.15, dmg: 1.1 }, { dmg: 1.25, cd: 0.9 }, { dmg: 1.25, count: 1 }],
    p: { arc: 2.5, swingGap: 0.14, waveSpeed: 430, waveR: 24, waveLife: 0.55, waveDmg: 0.5 }, maxCount: 5,
    evo: { name: '血色連斬劍氣', desc: '雙向連斬並射出貫穿的血色月牙劍波，命中微量吸血。', passive: 'might_crest', mul: { dmg: 1.95, radius: 1.2, cd: 0.64 }, p: { waveSpeed: 480, waveR: 34, waveLife: 1, waveDmg: 0.65, leech: 0.25 } } },
  { id: 'throwing_dagger', name: '連發飛刀', color: '#c9d6e6', evoColor: '#8dffb0', desc: '自動鎖定最近敵人高速擲出飛刀。',
    base: B(19, 0.68, 1, 0, 700, 8, 600, 1.2, 40), levels: [{ count: 1 }, { dmg: 1.3 }, { count: 1 }, { dmg: 1.3, pierce: 1 }],
    p: { burstGap: 0.06 }, maxCount: 9,
    evo: { name: '獵手穿心連弩', desc: '零停頓追蹤弩矢，穿透後彈向下一個目標。', passive: 'eagle_eye', mul: { dmg: 1.6, cd: 0.5, pierce: 4 }, p: { turn: 9 } } },
  { id: 'war_axe', name: '迴旋戰斧', color: '#b8bcc6', evoColor: '#ffb347', desc: '朝最近敵人拋擲重斧，高傷、穿透、強擊退。',
    base: B(30, 1.35, 1, 8, 520, 27.6, 0, 1.5, 200), levels: [{ dmg: 1.3 }, { count: 1 }, { dmg: 1.3, radius: 1.15 }, { count: 1, cd: 0.88 }],
    p: { gravity: 900 }, maxCount: 8,
    evo: { name: '碎骨迴旋巨錘', desc: '去程與回程雙重判定，沿擴張外軌輾壓並碎甲。', passive: 'iron_anvil', mul: { dmg: 1.65, radius: 1.4, pierce: 80 }, p: { outR: 288, shred: 20 } } },
  { id: 'holy_shield', name: '環繞聖盾', color: '#ffe9a8', evoColor: '#fff3c4', desc: '貼身旋轉聖盾，撞擊擊退並攔截敵彈（每把武器各有攔截額度，首領與對手的攻擊耗兩倍）。',
    base: B(13, 6.0, 2, 0, 3.1, 17, 82, 3.2, 130, 0.45), levels: [{ dmg: 1.25, count: 1 }, { dur: 1.25, range: 1.1 }, { dmg: 1.3, count: 1 }, { cd: 0.85, speed: 1.15 }],
    p: {}, maxCount: 10,
    evo: { name: '永恆護衛劍陣', desc: '常駐浮游聖劍環，把攔下的敵彈反彈為我方飛劍（受攔截額度限制）。', passive: 'mirror_plate', mul: { dmg: 1.4, count: 1, range: 1.15 }, p: { permanent: 1, reflect: 2 } } },
  { id: 'fire_pot', name: '烈焰油罐', color: '#ff8a2c', evoColor: '#ff5a1c', desc: '拋出火油瓶，留下持續燃燒的火海。',
    base: B(10.8, 2.5, 1, 0, 620, 66, 420, 3.0, 0, 0.28), levels: [{ dmg: 1.25 }, { count: 1 }, { dmg: 1.25, radius: 1.15 }, { count: 1, dur: 1.2 }],
    p: { burn: 0.5, burnDur: 2 }, maxCount: 7,
    evo: { name: '煉獄焦油裂谷', desc: '火域隨時間擴張融合，燃燒敵人額外易傷。', passive: 'alchemist_oil', mul: { dmg: 1.25, radius: 1.1, cd: 0.88, dur: 1.2 }, p: { grow: 1.4, vuln: 0.08 } } },
  { id: 'cavalry_lance', name: '貫甲騎槍', color: '#d7c9a6', evoColor: '#ffe27a', desc: '高速貫穿突刺，無視部分盾防；移動中依移速增傷。',
    base: B(30, 1.25, 1, 12, 900, 19, 0, 0.75, 140), levels: [{ dmg: 1.3 }, { pierce: 4, radius: 1.15 }, { dmg: 1.25, count: 1 }, { cd: 0.85, dmg: 1.15 }],
    p: { gap: 30, rush: 0.25 }, maxCount: 7,
    evo: { name: '貫天破陣聖槍', desc: '多排雙向幻影騎槍貫穿全視界，完全無視盾牌。', passive: 'swift_boots', mul: { dmg: 1.35, count: 1, pierce: 90, dur: 1.4, radius: 1.2 }, p: { both: 1, rush: 0.28 } } },
  { id: 'war_drum_aura', name: '戰鼓陣波', color: '#ffd98a', evoColor: '#fff0b8', desc: '周身光環持續傷害並減速敵人，定時擂出震波，並小幅提高自身攻速（與戰旗取較高者）。',
    base: B(11, 1, 1, 0, 0, 122, 0, 0, 15, 0.45), levels: [{ dmg: 1.3 }, { radius: 1.15 }, { dmg: 1.3 }, { radius: 1.15, tick: 0.85 }],
    p: { slow: 0.8, auraHaste: 0.05, pulseCd: 3, pulseDmg: 2.5, pulseR: 1.8, pulseKb: 120 }, maxCount: 1,
    evo: { name: '裁決聖域', desc: '超大減速力場，拖慢敵彈，並週期擴散震退脈衝。', passive: 'vital_chalice', mul: { dmg: 1.55, radius: 1.35 }, p: { slow: 0.65, auraHaste: 0.08, shotSlow: 0.8, pulseCd: 2.2, pulseDmg: 5, pulseR: 1.9, pulseKb: 180 } } },
  { id: 'judgment_thunder', name: '審判雷霆', color: '#9fd2ff', evoColor: '#ffe88a', desc: '鎖定高血量目標降下雷霆，同一輪的後續落雷逐發增強。',
    base: B(27.2, 2.4, 1, 0, 0, 74.4, 520, 0, 70), levels: [{ dmg: 1.25 }, { count: 1 }, { dmg: 1.25, radius: 1.15 }, { count: 1, cd: 0.88 }],
    p: { delay: 0.42, focus: 0.08 }, maxCount: 9,
    evo: { name: '天罰聖箭雨', desc: '鎖定首領與菁英連環落雷，落點殘留感電增傷區。', passive: 'quiver_haste', mul: { dmg: 1.2, count: 2, cd: 0.8 }, p: { shockDur: 2, shockVuln: 0.1, shockDmg: 0.08 } } },
  { id: 'scout_falcon', name: '斥候戰鷹', color: '#c79a5e', evoColor: '#ffe27a', desc: '盤旋外圍、週期俯衝撕裂敵群並標記脆弱。',
    base: B(36, 1.05, 1, 0, 820, 44, 520, 3, 40), levels: [{ dmg: 1.3 }, { count: 1 }, { dmg: 1.25, cd: 0.88 }, { count: 1 }],
    p: { mark: 0.15 }, maxCount: 6,
    evo: { name: '蒼穹英靈軍團', desc: '金翼戰鷹與重甲英靈編隊齊射穿透劍氣；合體後在召喚流派中仍算兩件。', partner: 'phantom_knight', mul: { dmg: 1.8, count: 1, cd: 0.8 }, p: { legion: 3, soulHold: 5, mark: 0.18, waveSpeed: 430, waveR: 24, waveLife: 0.9 } } },
  { id: 'phantom_knight', name: '召喚英靈', color: '#8fb8ff', evoColor: '#ffe27a', desc: '幽魂騎士環繞巡邏，揮出扇形劍風攔截敵人。', fusesInto: 'scout_falcon',
    base: B(34, 1.05, 1, 0, 360, 98, 360, 0, 90), levels: [{ dmg: 1.3 }, { radius: 1.15 }, { dmg: 1.25, cd: 0.88 }, { count: 1 }],
    p: { arc: 2.3, soulHold: 3 }, maxCount: 5,
    evo: { name: '蒼穹英靈軍團', desc: '與斥候戰鷹合體：編隊同步俯衝與齊射。', partner: 'scout_falcon', mul: {} } },
  { id: 'flail_chain', name: '流星巨錘', color: '#8d929c', evoColor: '#ff9d5c', desc: '具慣性擺盪的重鐵球，自動朝最近敵人外甩，會把精英順著甩動的方向打飛。',
    base: B(44.2, 1, 1, 0, 3.6, 28, 142, 0, 540, 0.36), levels: [{ dmg: 1.3 }, { range: 1.12, radius: 1.12 }, { dmg: 1.3 }, { speed: 1.2, dmg: 1.15 }],
    p: { swing: 0.85, bossKb: 0.2 }, maxCount: 4,
    evo: { name: '破城星墜', desc: '反向雙星錘，命中炸出碎石衝擊波。', passive: 'leech_fang', mul: { dmg: 1.45, count: 1, radius: 1.2 }, p: { counter: 1, blast: 0.5, blastR: 58, blastCd: 0.16 } } },
  { id: 'ballista_bolt', name: '十字重弩', color: '#a98a5c', evoColor: '#ff7a5c', desc: '巨型貫穿箭，自動瞄準首領或能貫穿最多敵人的方向；每貫穿一名敵人就更痛。',
    base: B(79.2, 2.1, 1, 99, 1000, 28.6, 748, 0.99, 220), levels: [{ dmg: 1.3 }, { cd: 0.87 }, { dmg: 1.3, radius: 1.15 }, { count: 1 }],
    p: { fanGap: 0.208, fanMax: 0.936, skewer: 0.06, skewerMax: 0.6 }, maxCount: 15,
    evo: { name: '屠龍攻城巨弩', desc: '巨型三連貫穿弩箭，尾段二次爆裂。', passive: 'eagle_eye', mul: { dmg: 1.15, count: 2, radius: 1.2 }, p: { blast: 0.6, blastR: 104.5 } } },
  { id: 'frost_rune', name: '冰霜符文', color: '#8fd8ff', evoColor: '#c8f0ff', desc: '在敵群腳下刻繪冰陣，引爆後冰凍定身；被冰凍者受到所有武器更高傷害。輸出低、專職控場。',
    base: B(20, 2.9, 1, 0, 0, 80, 430, 1.3, 0), levels: [{ dmg: 1.25 }, { count: 1 }, { radius: 1.18 }, { dmg: 1.3, count: 1 }],
    p: { delay: 0.65, slow: 0.5, brittle: 0.18 }, maxCount: 7,
    evo: { name: '永冬封魂印', desc: '冰陣連鎖蔓延；凍結中死亡的敵人碎裂射出冰錐。', passive: 'scroll_area', mul: { dmg: 1.35, radius: 1.15 }, p: { chain: 2, shards: 4, shardDmg: 0.45, brittle: 0.28 } } },
  { id: 'blood_whip', name: '血祭鞭刃', color: '#c22a44', evoColor: '#ff3b6a', desc: '左右長鞭橫掃，附帶流血與微弱吸血。',
    base: B(24, 1.05, 1, 0, 0, 34, 250, 3, 80), levels: [{ dmg: 1.25 }, { range: 1.15 }, { dmg: 1.25, cd: 0.9 }, { dmg: 1.2, radius: 1.2 }],
    p: { bleed: 0.2, leech: 0.15, gap: 0.12 }, maxCount: 4,
    evo: { name: '深紅噬魂長鞭', desc: '十字四向長鞭，引爆流血層數並回復生命。', passive: 'leech_fang', mul: { dmg: 1.45, range: 1.2 }, p: { four: 1, detonate: 1, leech: 0.3 } } },
  { id: 'powder_mine', name: '烈性地雷', color: '#6b6258', evoColor: '#ff7a2c', desc: '把地雷拋埋到敵群前進路線上，觸發後大範圍爆轟；不必繞圈誘敵。',
    base: B(50, 1.4, 1, 0, 0, 108, 300, 7, 200), levels: [{ dmg: 1.25 }, { cd: 0.85 }, { dmg: 1.25, radius: 1.15 }, { count: 1 }],
    p: { fuse: 0.2, trigger: 58 }, maxCount: 4,
    evo: { name: '連環攻城炸藥桶', desc: '爆炸連鎖引爆鄰近雷，並留下高傷焦土。', passive: 'clover_relic', mul: { dmg: 1.4, radius: 1.2, cd: 0.8 }, p: { chain: 1, scorch: 0.14, scorchDur: 2 } } },
  { id: 'ricochet_chakram', name: '彈射飛輪', color: '#b9c4cf', evoColor: '#ff4b5c', desc: '命中後直接彈向下一個敵人的鋸齒鐵環，每彈一次就更痛。',
    base: B(21, 2.9, 1, 0, 500, 14, 0, 3.4, 40, 0.3), levels: [{ dmg: 1.25 }, { count: 1 }, { dur: 1.2, dmg: 1.15 }, { count: 1, dmg: 1.15 }],
    p: { ramp: 0.05, rampMax: 0.5 }, maxCount: 7,
    evo: { name: '血齒旋風環', desc: '彈得更久、遞增更快，每彈 5 次炸出一圈血齒。', passive: 'swift_boots', mul: { dmg: 1.45, radius: 1.2, dur: 1.4, speed: 1.2 }, p: { ramp: 0.1, rampMax: 1.5, every: 5, blast: 1, blastR: 76 } } },
  { id: 'raven_swarm', name: '烏鴉群襲', color: '#5b5470', evoColor: '#a98bff', desc: '渡鴉群沿正弦曲線掠過螢幕，穿透騷擾。',
    base: B(27, 2.7, 3, 99, 500, 20, 0, 3.6, 15), levels: [{ dmg: 1.25 }, { count: 2 }, { dmg: 1.3 }, { count: 2 }],
    p: { amp: 46, freq: 4.2 }, maxCount: 16,
    evo: { name: '夜幕鴉災', desc: '黑潮往返席捲全視界，降速並擾亂弓弩手。', passive: 'clover_relic', mul: { dmg: 1.15, count: 3, cd: 0.88 }, p: { back: 1, slow: 0.7, silence: 1.6 } } },
  { id: 'silver_chain', name: '聖銀鎖鏈', color: '#e8eef8', evoColor: '#fff0b8', desc: '優先鎖定首領與菁英，再於敵人間跳躍；周圍沒有其他敵人時會回跳同一目標。',
    base: B(40, 1.6, 4, 0, 0, 230, 520, 0.2, 0), levels: [{ dmg: 1.25 }, { count: 2 }, { dmg: 1.25, cd: 0.9 }, { count: 2 }],
    p: {}, maxCount: 14,
    evo: { name: '審判天鎖', desc: '鎖鏈網維持 1.5 秒並向中心微扯聚怪。', passive: 'scholar_tome', mul: { dmg: 1.4, count: 2 }, p: { netDur: 1.5, netTick: 0.3, netDmg: 0.45, pull: 70 } } },
  { id: 'trebuchet_rock', name: '霹靂戰車', color: '#8b8378', evoColor: '#ff7a2c', desc: '拋射巨岩砸出衝擊波，再滾動碾壓一段距離。',
    base: B(58, 2.9, 3, 99, 280, 28, 380, 1.0, 260), levels: [{ dmg: 1.3 }, { radius: 1.15, dur: 1.2 }, { dmg: 1.3 }, { count: 1 }],
    p: { impact: 3.1, flight: 0.75, rollDmg: 0.55 }, maxCount: 6,
    evo: { name: '熔岩隕石砲', desc: '滾石沿途留下火痕，耗盡後分裂成 3 塊火石。', passive: 'scroll_area', mul: { dmg: 1.6, dur: 1.2, cd: 0.88 }, p: { trail: 0.16, split: 3, trailDur: 1.6 } } },
  { id: 'plague_censer', name: '毒疫香爐', color: '#7bdc5a', evoColor: '#a6ff5a', desc: '釋放緩慢擴散的瘴氣，疊加瘟疫。',
    base: B(6, 3.4, 1, 0, 0, 62, 200, 4.6, 0, 0.5), levels: [{ dmg: 1.3 }, { radius: 1.15, dur: 1.15 }, { dmg: 1.3 }, { count: 1 }],
    p: { grow: 1.75, stack: 0.45, stackMax: 8, stackDur: 4 }, maxCount: 4,
    evo: { name: '黑死瘴域', desc: '帶疫死亡的敵人爆出毒霧，形成傳染連鎖。', passive: 'alchemist_oil', mul: { dmg: 1.5, radius: 1.2, cd: 0.85 }, p: { contagion: 1, stackMax: 14 } } },
  { id: 'executioner_axe', name: '處刑巨斧', color: '#a7aebb', evoColor: '#ff2e4a', desc: '蓄力 360° 重斬並帶出外圈斬波，對低血量目標大幅增傷。',
    base: B(48, 2.2, 1, 0, 0, 168, 0, 0, 150), levels: [{ dmg: 1.25 }, { radius: 1.12 }, { dmg: 1.3 }, { cd: 0.85, dmg: 1.1 }],
    p: { windup: 0.32, gate: 0.3, exec: 2.4, outer: 0.35, outerR: 1.6 }, maxCount: 3,
    evo: { name: '斷頭台終幕', desc: '處決門檻提高至 40%，每次處決縮短冷卻。', passive: 'might_crest', mul: { dmg: 1.45, radius: 1.2 }, p: { gate: 0.4, exec: 3, refund: 0.07, refundMax: 0.6 } } },
  { id: 'bone_spikes', name: '骸骨尖刺', color: '#e6dcc4', evoColor: '#d8ffb0', desc: '朝敵群連續破土竄出的尖刺浪潮。',
    base: B(38, 1.7, 1, 0, 0, 36, 0, 0, 60), levels: [{ dmg: 1.25 }, { count: 1 }, { dmg: 1.25, radius: 1.12 }, { count: 1 }],
    p: { steps: 10, stepGap: 0.035, stepDist: 42, interrupt: 1.5 }, maxCount: 7,
    evo: { name: '亡者地窟刺陣', desc: '八向刺浪，截停衝鋒中的敵人並重創。', passive: 'herb_poultice', mul: { dmg: 1.2, radius: 1.12 }, p: { eight: 1, interrupt: 3, stop: 1 } } },
  { id: 'cursed_banner', name: '破陣戰旗', color: '#a03a5a', evoColor: '#ffcf5a', desc: '插下戰旗：旗內攻速暴擊小幅提升，敵人易傷。',
    base: B(10, 7.5, 1, 0, 0, 132, 0, 5, 0, 0.5), levels: [{ dmg: 1.3 }, { radius: 1.15 }, { dur: 1.25 }, { dmg: 1.3, cd: 0.85 }],
    p: { haste: 0.12, crit: 0.06, vuln: 0.08 }, maxCount: 3,
    evo: { name: '不屈王旗', desc: '王旗化為永久跟隨自身的領域。之後每次升級都擴大範圍，並提高攻速、暴擊與敵人易傷。', passive: 'astral_lens', mul: { dmg: 1.45, radius: 1.2 }, p: { follow: 1, haste: 0.12, crit: 0.06, vuln: 0.08, growR: 0.02, growRMax: 0.4, growBuff: 0.02, growBuffMax: 0.5 } } },
  { id: 'resonance_bell', name: '回聲鐘槌', color: '#c99a4a', evoColor: '#8dffe0', desc: '多層同心聲波，震退敵人；波前可抹除敵彈（受攔截額度限制，首領與對手的攻擊耗兩倍）。',
    base: B(20, 3.0, 1, 0, 420, 168, 0, 0, 200), levels: [{ dmg: 1.25 }, { radius: 1.15 }, { dmg: 1.3 }, { cd: 0.85 }],
    p: { gap: 0.22 }, maxCount: 5,
    evo: { name: '鎮魂喪鐘', desc: '三連遞增聲波，暈眩並附加共振易傷。', passive: 'echo_stone', mul: { dmg: 1.3, count: 2 }, p: { stun: 0.3, vuln: 0.12, ramp: 0.25 } } },
  { id: 'twin_scythes', name: '雙刃飛鐮', color: '#b7c0d4', evoColor: '#b06bff', desc: '沿螺旋向外擴散旋轉，再收回的鐮刃。',
    base: B(22.1, 2.4, 2, 0, 4.9, 25, 280, 2.4, 45, 0.34), levels: [{ dmg: 1.28 }, { range: 1.14, radius: 1.1 }, { dmg: 1.28 }, { count: 1, cd: 0.88 }],
    p: {}, maxCount: 10,
    evo: { name: '死神絞肉盤', desc: '雙重逆向螺旋鐮網持續絞碎敵海。', passive: 'iron_anvil', mul: { dmg: 1.3, count: 1, radius: 1.2, cd: 0.88 }, p: { counter: 1 } } },
  { id: 'acid_mortar', name: '煉金酸液', color: '#c6e03c', evoColor: '#e6ff5a', desc: '噴射扇形酸液，大幅削弱重甲與盾兵護甲。',
    base: B(8.4, 2.7, 3, 0, 460, 46, 210, 2.8, 0, 0.4), levels: [{ dmg: 1.3 }, { count: 1 }, { dmg: 1.3, radius: 1.12 }, { count: 1, dur: 1.2 }],
    p: { fan: 0.95, shred: 22, shredDur: 4, shredMax: 22 }, maxCount: 10,
    evo: { name: '蝕骨王水噴泉', desc: '四向輪替噴射，破甲可疊加使重裝脆化。', passive: 'herb_poultice', mul: { dmg: 1.4, cd: 0.8 }, p: { four: 1, shredMax: 60 } } },
  { id: 'soul_lantern', name: '引路提燈', color: '#6fb7ff', evoColor: '#7affff', desc: '自主巡航的幽火提燈，追蹤高價值目標。場上每有一位首領就多分出一盞專門糾纏牠，幽火打中首領會裂開。',
    base: B(40, 0.8, 1, 0, 520, 11, 560, 2, 15, 0.35), levels: [{ dmg: 1.3 }, { cd: 0.88 }, { count: 1 }, { dmg: 1.3 }],
    p: { turn: 10, cruise: 300, perBoss: 1, bossSplit: 2, bossSplitDmg: 0.35, soulHold: 3 }, maxCount: 5,
    evo: { name: '幽冥燈河', desc: '提燈軌跡留下藍火；每位首領分出兩盞提燈，幽火裂得更多，囚魂更久。', passive: 'soul_ember', mul: { dmg: 1.1, count: 1, cd: 0.85 }, p: { trail: 0.3, trailR: 44, trailDur: 1.8, perBoss: 2, bossSplit: 3, bossSplitDmg: 0.45, soulHold: 5 } } },
  { id: 'bastion_wave', name: '護盾衝擊', color: '#9ec3ff', evoColor: '#ffd98a', desc: '推出能量盾牆，沿途攔截敵彈（受攔截額度限制，首領與對手的攻擊耗兩倍），將敵群推撞石柱造成壓傷。',
    base: B(62, 1.9, 1, 999, 440, 84, 0, 0.95, 240), levels: [{ dmg: 1.25 }, { radius: 1.18 }, { dmg: 1.3 }, { cd: 0.85, dur: 1.15 }],
    p: { wall: 2 }, maxCount: 3,
    evo: { name: '鐵壁山崩', desc: '巨幅衝擊牆輾平路線，連帶粉碎沿途木箱。', passive: 'steel_cuirass', mul: { dmg: 1.55, radius: 1.5, dur: 1.3 }, p: { wall: 3.5 } } },
  { id: 'holy_nails', name: '聖釘雨林', color: '#f0e2b0', evoColor: '#ffef9a', desc: '聖釘由外圈朝玩家反向聚攏，收網絞殺。',
    base: B(20, 2.1, 8, 4, 520, 11, 330, 0.9, 20), levels: [{ dmg: 1.25 }, { count: 3 }, { dmg: 1.25, pierce: 1 }, { count: 4 }],
    p: {}, maxCount: 30,
    evo: { name: '鐵處女萬釘陣', desc: '外圈收縮與內圈爆射交替，形成絞殺網。', passive: 'scholar_tome', mul: { dmg: 1.3, count: 5, cd: 0.6, pierce: 2 }, p: { alternate: 1 } } },
  { id: 'chrono_hourglass', name: '時裂沙鐘', color: '#e0c48a', evoColor: '#b8a0ff', desc: '製造緩速時空泡，減緩敵人與敵彈，結束時爆出少量記錄傷害。同時只能存在一組，結束後需重新充能。',
    base: B(7, 5.4, 1, 0, 0, 112, 180, 3, 0, 0.4), levels: [{ dmg: 1.3 }, { radius: 1.15 }, { dur: 1.2 }, { dmg: 1.3, cd: 0.88 }],
    p: { slow: 0.6, record: 0.05, recordCap: 14, rest: 3.2, durMax: 4.5 }, maxCount: 3,
    evo: { name: '永劫靜滯儀', desc: '結界更大更慢，結束時將記錄傷害均分給範圍內敵人一次爆出。', passive: 'quiver_haste', mul: { dmg: 1.45, radius: 1.2, cd: 0.85 }, p: { slow: 0.45, record: 0.08, recordCap: 24, rest: 2.8, durMax: 5 } } },
  { id: 'shadow_fang', name: '影牙突襲', color: '#8a7ac8', evoColor: '#ff5ac8', desc: '影刃自高價值目標背後逐一刺殺，無視盾牌，對首領與菁英增傷。',
    base: B(20, 1.9, 2, 0, 0, 40.8, 460, 0, 40), levels: [{ dmg: 1.3 }, { count: 1 }, { dmg: 1.25, cd: 0.9 }, { count: 1, dmg: 1.15 }],
    p: { gap: 0.08, big: 1.5, splash: 0.4 }, maxCount: 9,
    evo: { name: '弒王影舞', desc: '每次刺殺追加十字斬，並使目標短暫易傷。', passive: 'giant_slayer', mul: { dmg: 1.4, count: 1, cd: 0.85 }, p: { big: 1.6, cross: 0.45, crossLen: 144, vuln: 0.08 } } },
  { id: 'splinter_star', name: '裂星魔彈', color: '#b48cff', evoColor: '#ff9aff', desc: '追蹤魔彈命中後裂成三枚碎星追擊敵人；沒有其他目標時會回擊原目標。',
    base: B(28, 1.25, 1, 0, 500, 12, 600, 1.7, 30), levels: [{ dmg: 1.3 }, { cd: 0.87 }, { count: 1 }, { dmg: 1.25, count: 1 }],
    p: { turn: 6, split: 3, bitDmg: 0.45, bitLife: 1, gen: 1 }, maxCount: 6,
    evo: { name: '群星裂滅', desc: '碎星再次分裂，形成連鎖星爆。', passive: 'doom_brand', mul: { dmg: 1.35, count: 1 }, p: { split: 4, bitDmg: 0.5, gen: 2 } } },
  { id: 'siege_turret', name: '機關弩塔', color: '#c08a4a', evoColor: '#ffb04a', desc: '在身旁架設弩塔，自動射擊範圍內最近的敵人。場上最多 15 座，超過時取代最舊的。',
    base: B(14, 5.5, 1, 1, 640, 8, 430, 8, 40, 0.55), levels: [{ dmg: 1.3 }, { tick: 0.85 }, { count: 1 }, { dmg: 1.3, dur: 1.15 }],
    p: { offset: 70, shots: 1, fan: 0.2, cap: 15 }, maxCount: 15,
    evo: { name: '鋼鐵弩砲陣', desc: '弩塔改為三連射，箭矢命中時爆裂。', passive: 'gear_core', mul: { dmg: 1.15, tick: 0.85, pierce: 1 }, p: { shots: 3, blast: 0.4, blastR: 54 } } },
  { id: 'martyr_sigil', name: '殉道血印', color: '#d84a5a', evoColor: '#ff2e4a', desc: '以自身為中心爆發血環，生命越低越強；受傷時立刻免費反擊一次。',
    base: B(42, 2.0, 1, 0, 0, 150, 0, 0, 110), levels: [{ dmg: 1.3 }, { radius: 1.15 }, { dmg: 1.25, cd: 0.88 }, { count: 1 }],
    p: { low: 0.6, gap: 0.18, step: 0.16, vengeCd: 2.5 }, maxCount: 4,
    evo: { name: '殉道者血月', desc: '受傷反擊時血環與八道血月刃一起爆發，反擊間隔更短。', passive: 'berserk_heart', mul: { dmg: 1.55, radius: 1.2 }, p: { low: 0.9, vengeCd: 1.4, waves: 8, waveDmg: 0.55, waveSpeed: 420, waveR: 22, waveLife: 0.8 } } },
  { id: 'dawn_beam', name: '曦光聖輪', color: '#ffe48a', evoColor: '#fff6c8', desc: '光束繞身持續旋轉掃射，並小幅提高自身暴擊率（與戰旗取較高者）。',
    base: B(17, 1, 1, 0, 1.7, 9, 210, 0, 20, 0.12), levels: [{ dmg: 1.3 }, { range: 1.12 }, { count: 1 }, { dmg: 1.3, speed: 1.12 }],
    p: { auraCrit: 0.03 }, maxCount: 6,
    evo: { name: '晨曦審判輪', desc: '光束更長更密，被掃中的敵人持續灼燒。', passive: 'phantom_cloak', mul: { dmg: 1.35, count: 2, range: 1.3 }, p: { burn: 0.35, burnDur: 2.5, auraCrit: 0.05 } } },
  { id: 'abyss_vortex', name: '深淵漩渦', color: '#5a6ad8', evoColor: '#9a4aff', desc: '在敵群中央開啟漩渦，把敵人拖向中心後內爆。',
    base: B(9, 4.8, 1, 0, 0, 112, 380, 2.4, 0, 0.35), levels: [{ dmg: 1.3 }, { radius: 1.15 }, { dmg: 1.3, dur: 1.1 }, { count: 1 }],
    p: { pull: 150, implode: 4.5 }, maxCount: 4,
    evo: { name: '虛空黑洞', desc: '持續擴張並吞噬範圍內的敵彈（受攔截額度限制），內爆威力倍增。', passive: 'stoic_seal', mul: { dmg: 1.45, radius: 1.15, cd: 0.88 }, p: { pull: 210, implode: 8, grow: 1.35, eat: 1 } } },
  ...WEAPONS2,
];
export const WEAPON_MAP = Object.fromEntries(WEAPONS.map((w) => [w.id, w])) as Record<WeaponId, WeaponDef>;
/** 人機可用的起始武器：與玩家一樣全部可選 */
export const ALL_STARTS: readonly WeaponId[] = WEAPONS.map((w) => w.id);
export const STARTERS: readonly WeaponId[] = ['knight_sword', 'throwing_dagger', 'cavalry_lance'];
