/** 30 位具名首領。注意：前 9 位名單字形由需求方指定，「右鋭」之「鋭」不可替換。 */
import { isLegend, LEGENDS, LEGEND_BASE, type LegendId } from './legends';
export type SkillType =
  | 'charge' | 'slam' | 'cross' | 'fan' | 'ring' | 'spiral' | 'sweep' | 'snipe' | 'quake' | 'summon'
  | 'mortar' | 'pull' | 'array' | 'beam' | 'gapwall' | 'guard' | 'blades' | 'push' | 'orbit' | 'pools'
  /** cage：圍住玩家的一圈紅圈＋中央重擊，只留缺口；lead：依玩家移動方向預判落點；frost：大範圍緩速區後接連擊；chain：沿玩家軌跡連續追擊 */
  | 'cage' | 'lead' | 'frost' | 'chain'
  /** 專屬絕技，內容見 bossSigs.ts */
  | 'sig';
export interface SkillSpec {
  type: SkillType;
  /** 次數／數量 */ n?: number;
  /** 預警秒數 */ tele?: number;
  /** 半徑／長度 */ r?: number; len?: number; w?: number;
  arc?: number; speed?: number; waves?: number; gap?: number; spread?: number;
  /** 砸地附帶環形彈 */ burst?: number;
  /** 殘留危險區秒數 */ hazard?: number;
  dur?: number; spin?: number; at?: 'self' | 'player' | 'random';
  who?: 'shield' | 'cavalry' | 'archer' | 'heavy' | 'exBoss';
  vis?: 'bolt' | 'orb' | 'fire' | 'stone' | 'crow'; homing?: number; dmg?: number; zig?: number;
  /** 命中附帶：暈眩秒數；緩速倍率（如 0.6＝速度剩 60%） */
  stun?: number; slow?: number;
}
export type WeaponLook = 'greatsword' | 'hammer' | 'tower' | 'rock' | 'staff' | 'lance' | 'crossbow' | 'halberd' | 'ram' | 'axe' | 'bird' | 'horn' | 'talisman' | 'spear' | 'tome' | 'scepter' | 'saber' | 'sun' | 'bell' | 'bow' | 'chain' | 'torch';
export type HelmLook = 'horned' | 'great' | 'hood' | 'plume' | 'hat' | 'bald' | 'crown' | 'beast' | 'skull' | 'topknot';
export interface BossLook { body: string; trim: string; cape: string; weapon: WeaponLook; helm: HelmLook; bulk: number; mount?: boolean }
export interface BossDef {
  id: string; name: string; title: string; look: BossLook;
  hpMul: number; speed: number; r: number; dmg: number;
  p1: SkillSpec[]; p2: SkillSpec[];
  /** 降格後保留的代表性小招 */
  mini: 'charge' | 'slam' | 'shot';
}
const L = (body: string, trim: string, cape: string, weapon: WeaponLook, helm: HelmLook, bulk = 1, mount = false): BossLook => ({ body, trim, cape, weapon, helm, bulk, mount });
/** 個別首領的傷害微調（乘在共用傷害上）：勁樺比調整前低 10%，其他首領因共用傷害提高而多 10% */
const TUNE: Record<string, number> = { jinhua: 0.9 / 1.1 };
export const bossTune = (id: string | undefined): number => (id ? TUNE[id] ?? 1 : 1);
/** 一階（第一輪）普通首領：生命與紅技能傷害倍率；extra＝個別再乘的傷害倍率 */
export const TIER1: { hp: number; dmg: number; extra: Record<string, number> } = { hp: 1.2, dmg: 0.85, extra: { binghan: 0.9 } };
const D = (id: string, name: string, title: string, look: BossLook, hpMul: number, speed: number, dmg: number, mini: BossDef['mini'], p1: SkillSpec[], p2: SkillSpec[]): BossDef =>
  ({ id, name, title, look, hpMul, speed, dmg: dmg * bossTune(id), r: Math.round(38 * look.bulk), mini, p1, p2 });

/** 首領通用節奏 */
export const BOSS = {
  gapP1: 1.35, gapP2: 0.75, enrageTime: 1.2, enrageAt: 0.5, kbResist: 0.9, armor: 20, mass: 12,
  touchDmg: 15.4, shotDmg: 12.1, slamDmg: 27.5, chargeDmg: 29.7, hazardDmg: 12.1, minTele: 0.4, slowT: 1.6,
  rageSpeed: 1.18, guardReduce: 0.7, cyclePower: 0.25, retreatDist: 1500,
  /** 畫面外追獵：速度為玩家移速的倍數；超過秒數仍追不上則自玩家前進方向重新殺入 */
  huntSpeed: 1.3, huntMax: 3.5, huntMargin: 20, entryGap: 0.9,
};

/** 雙生首領：每組在 BOSSES 內必須相鄰，第一位輪到時兩位同場登場；最後一組為整輪壓軸 */
export const TWIN_PAIRS: readonly (readonly [string, string])[] = [['junqin', 'jinhua'], ['shaoyu', 'shaoqi'], ['juncheng', 'xinfu'], ['yinhao', 'yingxiang'], ['tree', 'bird'], ['editor', 'walker']];
/** window：限時擊殺秒數；revive：第一、二次復活的生命比例（次數由兩位共用）；hold：靈魂系裝備延長秒數 */
export const TWIN = { window: 5, revive: [0.5, 0.25], hpMul: 0.65, holdMax: 5, emberHold: 3, gapMul: 1.35 };

/**
 * 灰血首領：紅血打空後進入灰血階段（血條全空），期間的傷害讓灰血從血條最右側往左長；時間到就以「左紅右灰」的血條再起，
 * 再打空紅血就再進一次灰血繼續往上疊，直到灰血佔滿整條才真正倒下。要增減首領改 ids 即可。
 * time：基本秒數；perWeapon／perPassive：每件災厄武器／被動延長的秒數；mul：灰血階段的傷害倍率；hp：總量較長，生命上限先打折
 */
export const GREY = { ids: ['yuhuai', 'huiling', 'jinhua', 'yinhao', 'yingxiang'] as readonly string[], time: 7, perWeapon: 1, perPassive: 0.5, mul: 3, hp: 0.7 };

export const BOSSES: readonly BossDef[] = [
  D('yourui', '右鋭', '裂甲先鋒', L('#7a2f33', '#d8b26a', '#4a1418', 'greatsword', 'horned'), 1, 92, 1, 'charge',
    [{ type: 'charge', n: 1, tele: 1.0, speed: 620, len: 520 }, { type: 'fan', n: 5, arc: 1.0, speed: 210, waves: 1, tele: 0.6 }],
    [{ type: 'charge', n: 2, tele: 0.75, speed: 700, len: 520 }, { type: 'slam', n: 3, at: 'self', tele: 0.9, r: 120, gap: 0.45, spread: 70 }, { type: 'fan', n: 7, arc: 1.3, speed: 230, waves: 2, tele: 0.6 }]),
  D('binghan', '炳漢', '熾燼巨漢', L('#8a3f1e', '#ff9a3c', '#3a1a10', 'hammer', 'bald', 1.2), 1.15, 66, 1.1, 'slam',
    [{ type: 'slam', n: 3, at: 'player', tele: 1.0, r: 95, gap: 0.5 }, { type: 'cross', n: 4, len: 420, w: 54, tele: 1.0 }],
    [{ type: 'slam', n: 3, at: 'player', tele: 0.8, r: 115, gap: 0.35, burst: 10 }, { type: 'ring', n: 18, speed: 190, waves: 2, vis: 'fire', tele: 0.6 }]),
  D('xinkai', '鑫鎧', '鐵壁督軍', L('#4a5668', '#c8ccd6', '#23303f', 'tower', 'great', 1.15), 1.35, 58, 1, 'slam',
    [{ type: 'quake', n: 2, w: 90, tele: 1.1 }, { type: 'push', tele: 0.8, r: 220, stun: 0.4 }],
    [{ type: 'summon', who: 'shield', n: 6 }, { type: 'gapwall', n: 18, gap: 3, speed: 190, waves: 2, tele: 0.8 }, { type: 'quake', n: 3, w: 85, tele: 0.95 }]),
  D('shaoyu', '哨虞', '邊塞獵哨', L('#4a3a24', '#e0c890', '#261c10', 'bow', 'plume', 1.05, true), 0.85, 100, 0.9, 'shot',
    [{ type: 'lead', n: 3, r: 66, tele: 0.95, gap: 0.35 }, { type: 'summon', who: 'archer', n: 4 }, { type: 'snipe', n: 2, tele: 0.85, w: 26, len: 900, gap: 0.35, slow: 0.6 }],
    [{ type: 'frost', n: 4, r: 250, tele: 0.9, slow: 0.6, gap: 0.5 }, { type: 'array', n: 5, gap: 96, len: 900, w: 34, tele: 0.95, zig: 1 }, { type: 'snipe', n: 4, tele: 0.75, w: 26, len: 900, gap: 0.28, stun: 0.4 }]),
  D('shaoqi', '哨騎', '戍堡長官', L('#4a4430', '#c8b878', '#28241a', 'horn', 'plume', 1.05, true), 0.85, 88, 0.9, 'shot',
    [{ type: 'summon', who: 'archer', n: 4 }, { type: 'summon', who: 'shield', n: 5 }, { type: 'fan', n: 5, arc: 0.8, speed: 230, waves: 1, vis: 'bolt', tele: 0.6 }],
    [{ type: 'array', n: 6, gap: 82, len: 900, w: 34, tele: 1.1 }, { type: 'charge', n: 1, tele: 0.85, speed: 720, len: 560 }, { type: 'summon', who: 'heavy', n: 1 }]),
  D('chengli', '城礫', '碎城投石者', L('#6a6256', '#b8a888', '#3a342c', 'rock', 'beast', 1.2), 1.15, 62, 1.1, 'slam',
    [{ type: 'mortar', n: 7, r: 62, tele: 1.15, spread: 260 }, { type: 'fan', n: 3, arc: 0.6, speed: 230, waves: 1, vis: 'stone', tele: 0.6 }],
    [{ type: 'mortar', n: 12, r: 64, tele: 1.0, spread: 320 }, { type: 'ring', n: 20, speed: 180, waves: 3, vis: 'stone', tele: 0.6 }]),
  D('shihong', '釋弘', '荒寺破戒僧', L('#8a6a2c', '#e2b84a', '#5a3a1a', 'staff', 'bald', 1.05), 1.1, 80, 1, 'slam',
    [{ type: 'quake', n: 3, w: 80, tele: 1.0 }, { type: 'push', tele: 0.7, r: 240 }],
    [{ type: 'spiral', n: 4, dur: 2.6, speed: 180, spin: 1.9, tele: 0.6 }, { type: 'slam', n: 5, at: 'player', tele: 0.75, r: 78, gap: 0.22 }]),
  D('yongzhi', '勇志', '孤狼騎將', L('#3f4a5c', '#9fb4d8', '#1e2836', 'lance', 'beast', 1.1, true), 1.05, 110, 1.1, 'charge',
    [{ type: 'charge', n: 1, tele: 0.85, speed: 760, len: 620 }, { type: 'summon', who: 'cavalry', n: 3 }],
    [{ type: 'charge', n: 3, tele: 0.65, speed: 820, len: 480, zig: 0.6 }, { type: 'mortar', n: 8, r: 46, tele: 0.9, spread: 240 }]),
  D('yuhuai', '雨槐', '陰林遊俠', L('#2f4a38', '#8ab87a', '#1a2c20', 'crossbow', 'hood', 0.95), 0.81, 96, 1, 'shot',
    [{ type: 'fan', n: 3, arc: 0.5, speed: 260, waves: 3, vis: 'bolt', tele: 0.55 }, { type: 'snipe', n: 1, tele: 1.0, w: 26, len: 900 }],
    [{ type: 'ring', n: 24, speed: 210, waves: 2, vis: 'bolt', tele: 0.6 }, { type: 'mortar', n: 9, r: 50, tele: 0.95, spread: 200 }, { type: 'snipe', n: 3, tele: 0.8, w: 26, len: 900, gap: 0.3 }]),
  D('yanbo', '硯帛', '澤國戟衛', L('#2c4a5a', '#7ac0c8', '#162a36', 'halberd', 'plume'), 1.1, 88, 1.05, 'charge',
    [{ type: 'sweep', n: 1, arc: 2.6, r: 210, tele: 0.95 }, { type: 'cross', n: 1, len: 620, w: 60, tele: 0.9 }],
    [{ type: 'sweep', n: 2, arc: 3.1, r: 240, tele: 0.8, gap: 0.6, slow: 0.6 }, { type: 'blades', n: 8, r: 130, dur: 4, spin: 1.7, tele: 0.6 }]),
  D('guancheng', '貫成', '破陣重騎', L('#5a4a3a', '#d0a060', '#2c2018', 'ram', 'great', 1.2, true), 1.25, 84, 1.2, 'charge',
    [{ type: 'charge', n: 1, tele: 1.25, speed: 900, len: 900, w: 80 }, { type: 'fan', n: 5, arc: 0.9, speed: 220, waves: 1, tele: 0.6 }],
    [{ type: 'charge', n: 2, tele: 0.9, speed: 920, len: 760, w: 80 }, { type: 'ring', n: 22, speed: 220, waves: 2, vis: 'bolt', tele: 0.6 }]),
  D('junqin', '峻欽', '斷崖守將', L('#565a52', '#a8b090', '#2a2e28', 'tower', 'great', 1.15), 1.25, 62, 1.1, 'slam',
    [{ type: 'mortar', n: 8, r: 58, tele: 1.1, spread: 230, hazard: 2.2 }, { type: 'cross', n: 3, len: 460, w: 56, tele: 1.0 }],
    [{ type: 'quake', n: 4, w: 75, tele: 0.85 }, { type: 'guard', dur: 3, n: 8, speed: 200 }]),
  D('jinhua', '勁樺', '負山巨斧', L('#5a3a24', '#c8965a', '#2e1a10', 'axe', 'beast', 1.3), 1.35, 60, 1.25, 'slam',
    [{ type: 'slam', n: 1, at: 'player', tele: 1.4, r: 190 }, { type: 'slam', n: 2, at: 'player', tele: 1.1, r: 120, gap: 0.6 }],
    [{ type: 'orbit', dur: 3.2, r: 110, speed: 190, n: 10, tele: 0.8 }, { type: 'slam', n: 2, at: 'player', tele: 1.1, r: 180, gap: 0.7, burst: 14 }]),
  D('yanxu', '雁序', '操鳥奇人', L('#3a3a5a', '#b0a8d8', '#1e1e36', 'bird', 'hat', 0.95), 1, 94, 1, 'shot',
    [{ type: 'blades', n: 10, r: 150, dur: 3.5, spin: 1.5, tele: 0.6 }, { type: 'fan', n: 5, arc: 1.2, speed: 220, waves: 2, tele: 0.6 }],
    [{ type: 'cross', n: 4, len: 560, w: 60, tele: 0.9 }, { type: 'slam', n: 5, at: 'player', tele: 0.85, r: 74, gap: 0.25 }, { type: 'blades', n: 14, r: 170, dur: 4, spin: -1.7, tele: 0.6 }]),
  D('weiting', '衛亭', '霜城戍衛', L('#3a5068', '#cfe6ff', '#1a2838', 'halberd', 'great', 1.15), 1.25, 70, 1.1, 'slam',
    [{ type: 'frost', n: 3, r: 230, tele: 1.0, slow: 0.6, dur: 3.5 }, { type: 'gapwall', n: 18, gap: 3, speed: 180, waves: 2, tele: 0.8, slow: 0.65 }],
    [{ type: 'cage', n: 10, r: 150, tele: 1.0, stun: 0.6 }, { type: 'frost', n: 5, r: 260, tele: 0.9, slow: 0.55, stun: 0.4, gap: 0.45 }, { type: 'sweep', n: 2, arc: 2.8, r: 230, tele: 0.8, gap: 0.55, slow: 0.6 }]),
  D('cisong', '茈菘', '紫藤咒醫', L('#4a2c5a', '#d8a8f0', '#24142e', 'staff', 'hood', 0.95), 1.05, 84, 1.05, 'shot',
    [{ type: 'pools', n: 4, r: 70, dur: 4, tele: 1.0, spread: 200, slow: 0.65 }, { type: 'lead', n: 3, r: 70, tele: 1.0, gap: 0.45 }],
    [{ type: 'spiral', n: 3, dur: 2.6, speed: 170, spin: 2.1, tele: 0.6, slow: 0.7 }, { type: 'chain', n: 6, r: 58, gap: 0.22, tele: 0.85, stun: 0.6, slow: 0.7 }, { type: 'ring', n: 10, speed: 150, waves: 2, vis: 'orb', homing: 0.8, tele: 0.65, slow: 0.7 }]),
  D('honggang', '鴻罡', '天罡拳宗', L('#7a4a1e', '#ffcf7a', '#3a200c', 'staff', 'bald', 1.1), 1.15, 104, 1.15, 'charge',
    [{ type: 'chain', n: 4, r: 64, gap: 0.3, tele: 0.95, stun: 0.5 }, { type: 'charge', n: 2, tele: 0.7, speed: 840, len: 380, zig: 0.5 }],
    [{ type: 'cage', n: 8, r: 140, tele: 0.9, stun: 0.7 }, { type: 'charge', n: 3, tele: 0.6, speed: 900, len: 360, zig: 0.6 }, { type: 'quake', n: 3, w: 80, tele: 0.85, stun: 0.5 }]),
  D('zhipu', '緻璞', '玉璞匠師', L('#3a5a4a', '#b8f0d0', '#1a2e24', 'rock', 'hat', 1.15), 1.25, 66, 1.15, 'slam',
    [{ type: 'lead', n: 4, r: 80, tele: 1.05, gap: 0.4, spread: 1 }, { type: 'array', n: 4, gap: 100, len: 760, w: 36, tele: 1.0 }],
    [{ type: 'cage', n: 12, r: 170, tele: 1.0, stun: 0.6 }, { type: 'blades', n: 10, r: 150, dur: 4, spin: 1.6, tele: 0.6, slow: 0.6 }, { type: 'mortar', n: 12, r: 56, tele: 0.95, spread: 280, hazard: 2, slow: 0.65 }]),
  D('shangting', '裳婷', '綾羅刺客', L('#5a1e3a', '#ffa8c8', '#2e0e1e', 'saber', 'hood', 0.9), 0.95, 124, 1.15, 'charge',
    [{ type: 'charge', n: 3, tele: 0.6, speed: 1000, len: 340, zig: 0.7 }, { type: 'lead', n: 2, r: 64, tele: 0.85, gap: 0.3, spread: 1.1 }],
    [{ type: 'chain', n: 7, r: 52, gap: 0.18, tele: 0.75, stun: 0.5 }, { type: 'fan', n: 4, arc: 0.7, speed: 240, waves: 3, vis: 'bolt', homing: 1.2, tele: 0.55, slow: 0.65 }, { type: 'charge', n: 4, tele: 0.5, speed: 1050, len: 320, zig: 0.8 }]),
  D('guanyi', '官儀', '八卦道士', L('#5a5a2c', '#e0d068', '#2e2e16', 'talisman', 'topknot'), 1.1, 82, 1.1, 'slam',
    [{ type: 'pools', n: 5, r: 66, dur: 4.5, tele: 1.0, spread: 220, slow: 0.6 }, { type: 'cross', n: 4, len: 420, w: 50, tele: 1.0 }],
    [{ type: 'cage', n: 8, r: 150, tele: 0.95, stun: 0.6 }, { type: 'mortar', n: 16, r: 56, tele: 1.0, spread: 340, gap: 0.08 }, { type: 'ring', n: 8, speed: 150, waves: 2, vis: 'fire', homing: 0.9, tele: 0.7 }]),
  D('juncheng', '郡埕', '銳矛校尉', L('#5a2c44', '#d88ab0', '#2e1622', 'spear', 'plume'), 1.05, 108, 1.1, 'charge',
    [{ type: 'charge', n: 2, tele: 0.65, speed: 760, len: 320 }, { type: 'fan', n: 3, arc: 0.4, speed: 260, waves: 2, vis: 'bolt', tele: 0.55 }],
    [{ type: 'charge', n: 4, tele: 0.55, speed: 820, len: 340 }, { type: 'fan', n: 9, arc: 1.6, speed: 240, waves: 3, vis: 'bolt', tele: 0.6 }]),
  D('xinfu', '辛符', '墨符祭司', L('#2c2c38', '#8a8ad0', '#14141e', 'tome', 'hood', 0.95), 1.05, 78, 1.1, 'shot',
    [{ type: 'ring', n: 20, speed: 170, waves: 3, tele: 0.6, spin: 0.16, slow: 0.75 }, { type: 'pools', n: 3, r: 60, dur: 3.5, tele: 1.0, spread: 160, slow: 0.6 }],
    [{ type: 'spiral', n: 2, dur: 2.8, speed: 190, spin: 2.4, tele: 0.6 }, { type: 'spiral', n: 2, dur: 2.8, speed: 190, spin: -2.4, tele: 0.5 }, { type: 'mortar', n: 9, r: 56, tele: 0.95, spread: 260 }]),
  D('chongyi', '崇役', '霸陣統帥', L('#6a1e2a', '#ffd06a', '#36101a', 'scepter', 'crown', 1.2), 1.3, 84, 1.2, 'charge',
    [{ type: 'sweep', n: 1, arc: 2.4, r: 230, tele: 0.95 }, { type: 'charge', n: 1, tele: 0.9, speed: 720, len: 560 }, { type: 'slam', n: 2, at: 'player', tele: 0.95, r: 110, gap: 0.4 }],
    [{ type: 'summon', who: 'exBoss', n: 2 }, { type: 'ring', n: 26, speed: 200, waves: 3, tele: 0.65, spin: 0.12 }, { type: 'charge', n: 2, tele: 0.75, speed: 780, len: 560 }]),
  D('dingyu', '鼎渝', '急流劍豪', L('#1e4a5a', '#8ae0f0', '#0e2a36', 'saber', 'topknot', 0.95), 1.05, 118, 1.15, 'charge',
    [{ type: 'charge', n: 3, tele: 0.55, speed: 980, len: 360 }, { type: 'array', n: 3, gap: 100, len: 720, w: 36, tele: 0.9 }],
    [{ type: 'array', n: 5, gap: 110, len: 900, w: 34, tele: 0.9, zig: 1 }, { type: 'lead', n: 3, r: 70, tele: 0.75, gap: 0.3, spread: 1.1 }, { type: 'ring', n: 18, speed: 240, waves: 3, tele: 0.55, spin: 0.17 }]),
  D('mengxu', '盟煦', '烈日聖衛', L('#8a7a3a', '#fff0a0', '#5a4a1a', 'sun', 'crown', 1.1), 1.2, 80, 1.15, 'slam',
    [{ type: 'mortar', n: 8, r: 70, tele: 1.1, spread: 220 }, { type: 'fan', n: 7, arc: 1.4, speed: 210, waves: 2, tele: 0.6 }],
    [{ type: 'beam', n: 4, dur: 3.6, len: 460, w: 30, spin: 0.55, tele: 1.2, slow: 0.65 }, { type: 'ring', n: 24, speed: 200, waves: 2, tele: 0.6 }]),
  D('kaizhe', '楷輒', '古林長槍', L('#3a4a24', '#b0c070', '#1e2812', 'spear', 'hood', 1.05), 1.15, 86, 1.15, 'charge',
    [{ type: 'cross', n: 1, len: 700, w: 46, tele: 0.85 }, { type: 'pools', n: 3, r: 72, dur: 4, tele: 1.0, spread: 150 }],
    [{ type: 'cross', n: 6, len: 600, w: 42, tele: 0.95 }, { type: 'mortar', n: 13, r: 48, tele: 0.95, spread: 290 }]),
  D('huiling', '彙靈', '冥渡鎖手', L('#24383a', '#6ad0c0', '#101e20', 'chain', 'skull', 1.05), 1.15, 80, 1.2, 'charge',
    [{ type: 'pull', n: 1, tele: 0.95, len: 560, w: 40, stun: 0.5 }, { type: 'slam', n: 2, at: 'self', tele: 0.9, r: 150, gap: 0.5 }],
    [{ type: 'blades', n: 12, r: 160, dur: 4.5, spin: 1.8, tele: 0.6 }, { type: 'mortar', n: 10, r: 60, tele: 0.95, spread: 240 }, { type: 'pull', n: 2, tele: 0.8, len: 600, w: 40, gap: 0.5, stun: 0.5 }, { type: 'chain', n: 5, r: 60, gap: 0.22, tele: 0.8, stun: 0.6 }]),
  D('hongyin', '虹胤', '烽火將軍', L('#7a241a', '#ffb050', '#4a0e08', 'torch', 'crown', 1.2), 1.35, 92, 1.25, 'shot',
    [{ type: 'mortar', n: 9, r: 58, tele: 1.1, spread: 260, hazard: 2.4 }, { type: 'charge', n: 1, tele: 0.85, speed: 760, len: 600 }],
    [{ type: 'mortar', n: 22, r: 62, tele: 1.15, spread: 480, gap: 0.05 }, { type: 'ring', n: 24, speed: 210, waves: 3, vis: 'fire', tele: 0.6, spin: 0.13 }, { type: 'charge', n: 2, tele: 0.75, speed: 800, len: 560 }]),
  D('yinhao', '陰嚎', '喪鐘巨人', L('#3a3440', '#9a8ab0', '#1c1822', 'bell', 'skull', 1.35), 1.4, 58, 1.2, 'slam',
    [{ type: 'push', tele: 0.8, r: 260, stun: 0.5 }, { type: 'ring', n: 22, speed: 170, waves: 2, tele: 0.65 }],
    [{ type: 'quake', n: 4, w: 85, tele: 0.85, stun: 0.4 }, { type: 'cage', n: 10, r: 160, tele: 0.9, stun: 0.6 }, { type: 'slam', n: 6, at: 'player', tele: 0.85, r: 92, gap: 0.28 }]),
  D('yingxiang', '鷹橡', '荒野獵長', L('#5a4424', '#d8b070', '#302412', 'bow', 'beast', 1.05), 1.1, 100, 1.15, 'shot',
    [{ type: 'lead', n: 3, r: 62, tele: 0.9, gap: 0.35 }, { type: 'fan', n: 2, arc: 0.5, speed: 210, waves: 3, vis: 'bolt', homing: 1.1, tele: 0.6, slow: 0.7 }, { type: 'pools', n: 4, r: 54, dur: 3.5, tele: 0.95, spread: 200 }],
    [{ type: 'ring', n: 28, speed: 220, waves: 2, vis: 'bolt', tele: 0.65 }, { type: 'orbit', dur: 3, r: 0, speed: 260, n: 6, tele: 0.6 }]),
];
/** 鷹橡之後、進入下一輪之前，依序以普通首領身分登場的傳奇；grey＝附加灰血。雙生組見 TWIN_PAIRS（只在這裡成對） */
export const TAIL: readonly { id: LegendId; grey?: boolean }[] = [{ id: 'hourglass', grey: true }, { id: 'archer', grey: true }, { id: 'tree' }, { id: 'bird' }, { id: 'lighthouse', grey: true }, { id: 'prism', grey: true }, { id: 'editor' }, { id: 'walker' }];
/**
 * 輪替登場的傳奇：生命為同序號一般首領的 base 倍。本局每擊敗一次從封印地解封的傳奇就扣 full，
 * 只踩一種顏色提前解封的扣 half；同一位最多算 cap 次，優先計完整解封的
 */
export const TAIL_HP = { base: 5, full: 0.2, half: 0.1, cap: 2 };
/** 一整輪的首領數：具名首領＋輪替傳奇 */
export const ROSTER = BOSSES.length + TAIL.length;
/** 名單順序的版本：改動 BOSSES 或 TAIL 的順序時加 1，舊存檔載入時會重排（見 saveState.ts） */
export const ROSTER_VER = 2;
/** 這個序號若是輪替傳奇，回傳 LEGENDS 的索引；否則 -1 */
export function tailOf(order: number): number { const k = (order % ROSTER) - BOSSES.length; return isLegend(order) || k < 0 ? -1 : LEGENDS.findIndex((l) => l.id === TAIL[k].id); }
/** 計算生命時用的順位：哨虞、哨騎提前後，原本在牠們之前的首領只晚一個登場時段，生命也只多算一位 */
export function rankOf(order: number): number { const k = order % ROSTER; return isLegend(order) || k < 5 || k > 18 ? order : order - 1; }
/** 該序號的首領代號 */
export const rosterId = (order: number): string => bossDefAt(order).id;
export const cycleOf = (order: number): number => Math.floor(order / ROSTER);
export const CYCLE_NAMES = ['', '貳階', '參階', '肆階', '伍階', '陸階', '柒階', '捌階', '玖階', '拾階'];
/** 序號 → 首領資料（含地方傳奇） */
export const bossDefAt = (order: number): BossDef => { if (isLegend(order)) return LEGENDS[order - LEGEND_BASE]; const t = tailOf(order); return t >= 0 ? LEGENDS[t] : BOSSES[order % ROSTER]; };
export function bossName(order: number): string {
  if (isLegend(order)) return bossDefAt(order).name;
  const cycle = cycleOf(order), base = bossDefAt(order).name;
  if (cycle === 0) return base;
  return `${base}・${CYCLE_NAMES[cycle] ?? `${cycle + 1}階`}`;
}
