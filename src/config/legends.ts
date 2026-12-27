/** 地方傳奇：地圖上被封印的特殊首領，共九種。紅技能同一般首領；藍技能＝站著不動就不受傷。 */
import type { BossDef, BossLook, SkillSpec } from './bosses';

/** Enemy.boss 與事件序號：LEGEND_BASE + 索引，與輪替首領區隔 */
export const LEGEND_BASE = 1000;
export const isLegend = (order: number): boolean => order >= LEGEND_BASE;
export type LegendId = 'tree' | 'doctor' | 'prism' | 'editor' | 'archer' | 'hourglass' | 'lighthouse' | 'bird' | 'walker';
/** bars：整排長條掃過；wave：由傳奇向外擴散的環；field：玩家腳下的巨大圓；spin：旋轉長臂 */
export interface BlueSpec { kind: 'bars' | 'wave' | 'field' | 'spin'; n: number; w: number; speed: number; gap: number; cross?: boolean }
export interface LegendDef extends BossDef { id: LegendId; color: string; /** 每局第一次解封時的機制介紹：只講機制、不寫數值 */ hint: string; still: boolean; blue: BlueSpec[] }

export const LEGEND = {
  /** 解封當下以最近一位一般首領為基準的生命倍率（各難度相同）；傷害與一般首領相同 */
  /** 死前鎖血秒數 */ deathLock: 10, hp: 3.6, xp: 2, chests: 3, /** 藍技能的額外傷害倍率 */ blueDmg: 1.5,
  /** 壓力板：數量、離中心距離、觸發半徑；解封演出秒數 */
  plates: 6, plateR: 190, plateHit: 48, plateScale: 1.4, wake: 1.8,
  /** 每幾顆符文石配一座封印地（排在交錯格點上，彼此至少隔兩個地標格）；離起點至少幾個區塊 */
  perRune: 10, away: 2,
  /** 出生點旁保證各有一顆符文石與一座封印地；離那座封印地幾格內不再排其他封印地 */
  homeGap: 2,
  /** 封印地連線兩側多少距離內的石頭與樹會移除 */
  linkClear: 44,
  /** 玩家離封印地多近（畫面外再加這段距離）才決定封印的是哪一位 */
  reveal: 320,
  /** 以玩家為中心先算好多少區塊內的封印地；搜尋鄰居的範圍；每座與最近的幾座以地面刻線相連 */
  scan: 18, reach: 36, links: 2,
  /** 不會移動的傳奇：距離超過幾個畫面就脫戰 */
  leave: 2,
  gap: 1.05, gapRage: 0.7,
  /** 每幾招施放一次藍技能（一般、狂暴） */
  blueEvery: 3, blueEveryRage: 2, blueArm: 0.95, barLen: 1300, barFrom: 560,
};
/** 專屬機制數值 */
export const LEGEND_FX = {
  /** dur：每次被夜鴉命中增加的秒數；max：疊加上限 */
  plague: { pct: 0.02, dur: 10, max: 50 },
  /** images：虛影數（另有一個本體）；虛影會被索敵但打不死 */
  prism: { images: 3, r: 540, time: 24, dmgOut: 0.18, every: 1.25 },
  /** again：同一把武器多久內不會再被針對；per：每擁有幾種武器或被動就隨機多封一個 */
  editor: { every: 10, dur: 10, again: 30, per: 5 },
  /** area：黑暗佔畫面面積比例，開戰到倒下都不會散去 */
  night: { area: 0.1, /** 玩家待在黑暗裡的攻擊速度倍率 */ haste: 0.6 },
  /** 每 every 現實秒在 min～max 倍速之間跳一次，單位 step；flight：投射物離手多久後釘住；maxPins：同時釘住的數量上限 */
  sand: { every: 0.5, min: 0.5, max: 3, step: 0.25, flight: 0.09, maxPins: 420 },
  /** dmg：黑潮型態首領的傷害倍率；max：同時存在上限；eat：每隔幾秒吞噬一種召喚武器 */
  tide: { dmg: 0.5, max: 8, eat: 1.2, first: 2 },
  /**
   * 廚餘飛鳥。gas：毒霧的間距、半徑、持續秒數與每秒扣最大生命比例；bomb：每輪間隔、顆數、顆間間隔、速度、爆炸半徑；
   * dying：倒下後的俯衝速度、自爆前秒數、固定傷害
   */
  bird: { gasGap: 44, gasR: 40, gasDur: 20, gasPct: 0.05, every: 5, shots: 3, gap: 0.5, speed: 330, blastR: 64, keep: 270, dive: 1700, fuse: 2, pop: 1 },
  /** 空間行者。every：兩次斬擊的間隔；blue／red：兩段讀條；r／arc：斬擊扇形；front：傳送後彼此的距離；push：推開經驗與寶箱的半徑與速度 */
  walker: { every: 10, first: 3, /** 斬擊前舉刀的秒數：前半刀身全藍、後半全紅 */ raise: 0.5, blue: 0.5, red: 1, r: 193.5, /** 空間禁制：出場時至少幾塊、同時最多幾塊（滿了先消失最舊的）、嘗試次數、邊長一半的範圍、彼此沒相貼時至少留多寬、離玩家多遠、飛彈最多彈幾次、彈射後至少再飛幾秒、撞擊面與玩家方向的最小餘弦 */ wall: { least: 12, most: 24, tries: 240, min: 16, max: 20, gap: 46, clear: 125, hops: 2, life: 4, angle: 0.12 }, arc: 2.5, front: 95, keep: 150, pushR: 170, push: 260, portalR: 30, portalCd: 1.2, /** 傳送門：同時幾座、嘗試次數、離玩家與彼此多遠 */ gates: 3, gateTries: 200, gateAway: 170, gateGap: 210, pad: 26, /** 兩次斬擊之間的一般招式：第一招延遲、間隔（狂暴後）、斬擊前幾秒停手 */ skillFirst: 1.1, skillEvery: 2.2, skillRage: 1.6, quiet: 1.7, fanLen: 620, fanW: 40, orbs: 14, orbSpd: 190, rifts: 5, riftR: 78 },
};
/**
 * 枯竭沙漏會釘住的投射物（依外觀代號）：離手後不會回來的才算。
 * 不列入：會回到手中的（獵月回刃、雙刃飛鐮、碎骨巨錘、誓約戰錘）、環身的、從天而降的、活的召喚物，以及沒有投擲動作的法陣與近身斬擊。
 */
export const PINNED: ReadonlySet<string> = new Set([
  'throwing_dagger', 'hunter_bolt', 'war_axe', 'cavalry_lance', 'ballista_bolt', 'ricochet_chakram', 'holy_nails', 'needle_fan', 'spiral_kunai',
  'spirit_wave', 'blood_wave', 'dragon_wave', 'bastion_wave', 'trebuchet_rock', 'rock_roll', 'rock_bit', 'fire_pot', 'acid_mortar',
  'splinter_star', 'splinter_bit', 'turret_bolt', 'mirror_shard', 'holy_sword', 'star_orb', 'blood_page', 'ghost_bolt', 'ice_shard',
]);
/** 主要輸出會被釘住的武器（圖示變灰提示）；迴旋戰斧進化成巨錘後會繞回來，不受影響 */
const PINNED_GEAR: ReadonlySet<string> = new Set(['throwing_dagger', 'war_axe', 'cavalry_lance', 'ballista_bolt', 'ricochet_chakram', 'holy_nails', 'needle_fan', 'spiral_kunai', 'bastion_wave', 'trebuchet_rock', 'fire_pot', 'acid_mortar', 'splinter_star', 'siege_turret', 'mirror_aegis', 'star_orb', 'blood_codex', 'soul_lantern']);
export const gearPinned = (id: string, evolved: boolean): boolean => PINNED_GEAR.has(id) && !(id === 'war_axe' && evolved);
const LOOK: BossLook = { body: '#444444', trim: '#888888', cape: '#222222', weapon: 'staff', helm: 'hood', bulk: 1 };
const L = (id: LegendId, name: string, title: string, color: string, r: number, speed: number, dmg: number, still: boolean, hint: string, blue: BlueSpec[], p1: SkillSpec[], p2: SkillSpec[]): LegendDef =>
  ({ id, name, title, color, look: LOOK, hpMul: 1, speed, r, dmg, still, hint, blue, p1, p2, mini: 'slam' });
export const LEGENDS: readonly LegendDef[] = [
  L('tree', '枯藤老樹', '不肯倒下的守墓者', '#c08a4a', 46, 0, 1, true, '不會移動，走遠就會脫戰',
    [{ kind: 'spin', n: 3, w: 58, speed: 0.75, gap: 5 }, { kind: 'wave', n: 2, w: 74, speed: 300, gap: 0.9 }],
    [{ type: 'cross', n: 6, len: 760, w: 46, tele: 1.0 }, { type: 'snipe', n: 3, tele: 0.85, w: 44, len: 900, gap: 0.42 }, { type: 'mortar', n: 9, r: 58, tele: 1.0, spread: 250 }],
    [{ type: 'array', n: 5, gap: 116, len: 900, w: 42, tele: 0.95, zig: 1 }, { type: 'cross', n: 9, len: 820, w: 44, tele: 0.95 }, { type: 'mortar', n: 15, r: 60, tele: 0.95, spread: 320 }]),
  L('doctor', '瘟疫醫生', '送葬的行醫人', '#9ad05a', 30, 92, 1, false, '被夜鴉啄中會染上瘟疫，持續失血',
    [{ kind: 'field', n: 2, w: 430, speed: 0, gap: 1.1 }, { kind: 'bars', n: 2, w: 110, speed: 330, gap: 300 }],
    [{ type: 'fan', n: 4, arc: 1.1, speed: 185, waves: 2, vis: 'crow', homing: 1.3, tele: 0.6 }, { type: 'pools', n: 4, r: 66, dur: 3.5, tele: 1.0, spread: 170 }, { type: 'lead', n: 3, r: 68, tele: 0.85, gap: 0.35 }],
    [{ type: 'ring', n: 9, speed: 165, waves: 2, vis: 'crow', homing: 1.0, tele: 0.65 }, { type: 'fan', n: 6, arc: 1.5, speed: 200, waves: 2, vis: 'crow', homing: 1.2, tele: 0.6 }, { type: 'pools', n: 6, r: 70, dur: 4, tele: 0.95, spread: 220 }]),
  L('prism', '錯位棱鏡', '千面折光', '#7ae8ff', 32, 74, 1, false, '會分裂出打不死的虛影，光屑最多的才是本體',
    [{ kind: 'bars', n: 2, w: 96, speed: 350, gap: 270, cross: true }, { kind: 'spin', n: 4, w: 44, speed: 0.6, gap: 4.4 }],
    [{ type: 'cross', n: 6, len: 700, w: 40, tele: 0.95 }, { type: 'snipe', n: 4, tele: 0.8, w: 30, len: 900, gap: 0.32 }, { type: 'ring', n: 16, speed: 190, waves: 2, tele: 0.6 }],
    [{ type: 'array', n: 5, gap: 112, len: 900, w: 34, tele: 0.9, zig: 1 }, { type: 'ring', n: 22, speed: 200, waves: 3, tele: 0.6, spin: 0.14 }, { type: 'snipe', n: 6, tele: 0.75, w: 30, len: 900, gap: 0.26 }]),
  L('editor', '逆編輯者', '刪改世界的手', '#ff6ab0', 30, 86, 1, false, '會不斷封印你的武器與被動',
    [{ kind: 'bars', n: 4, w: 70, speed: 370, gap: 210 }, { kind: 'field', n: 1, w: 470, speed: 0, gap: 1 }],
    [{ type: 'array', n: 4, gap: 120, len: 860, w: 40, tele: 0.95 }, { type: 'gapwall', n: 18, gap: 3, speed: 190, waves: 2, tele: 0.75 }, { type: 'slam', n: 3, at: 'player', tele: 0.9, r: 92, gap: 0.35 }],
    [{ type: 'array', n: 5, gap: 116, len: 900, w: 40, tele: 0.9, zig: 1 }, { type: 'mortar', n: 14, r: 54, tele: 0.95, spread: 290 }, { type: 'gapwall', n: 20, gap: 3, speed: 205, waves: 3, tele: 0.7 }]),
  L('archer', '黑夜射手', '不點燈的獵人', '#8a7aff', 28, 100, 1, false, '躲在黑暗裡，所有會瞄準的武器都找不到它',
    [{ kind: 'wave', n: 3, w: 70, speed: 330, gap: 0.8 }, { kind: 'bars', n: 3, w: 80, speed: 400, gap: 250 }],
    [{ type: 'snipe', n: 3, tele: 0.8, w: 28, len: 950, gap: 0.35 }, { type: 'fan', n: 5, arc: 0.7, speed: 260, waves: 2, vis: 'bolt', tele: 0.55 }, { type: 'lead', n: 3, r: 64, tele: 0.8, gap: 0.32 }],
    [{ type: 'ring', n: 22, speed: 215, waves: 2, vis: 'bolt', tele: 0.6 }, { type: 'snipe', n: 6, tele: 0.7, w: 28, len: 950, gap: 0.24 }, { type: 'mortar', n: 13, r: 50, tele: 0.9, spread: 270 }]),
  L('hourglass', '枯竭沙漏', '倒數眾生之人', '#ffcf6a', 34, 66, 1, false, '會打亂遊戲速度，並把你射出的投擲物釘在原地',
    [{ kind: 'field', n: 3, w: 380, speed: 0, gap: 0.95 }, { kind: 'wave', n: 2, w: 84, speed: 280, gap: 1.1 }],
    [{ type: 'slam', n: 3, at: 'player', tele: 0.95, r: 96, gap: 0.45 }, { type: 'quake', n: 3, w: 82, tele: 0.95 }, { type: 'cross', n: 5, len: 640, w: 46, tele: 0.95 }],
    [{ type: 'mortar', n: 11, r: 60, tele: 0.95, spread: 260 }, { type: 'sweep', n: 2, arc: 2.3, r: 260, tele: 0.9, gap: 0.6 }, { type: 'spiral', n: 3, dur: 2.4, speed: 180, spin: 2.1, tele: 0.6 }]),
  L('lighthouse', '黑潮燈塔', '沉沒海岸的最後一盞燈', '#5ac8e8', 44, 0, 1, true, '會吞噬召喚物，也會讓倒下的首領化為黑潮',
    [{ kind: 'spin', n: 2, w: 96, speed: 0.95, gap: 5.6 }, { kind: 'spin', n: 1, w: 150, speed: 1.5, gap: 5 }],
    [{ type: 'ring', n: 18, speed: 180, waves: 2, tele: 0.65 }, { type: 'mortar', n: 9, r: 62, tele: 1.0, spread: 230 }, { type: 'quake', n: 3, w: 84, tele: 0.95 }],
    [{ type: 'ring', n: 24, speed: 195, waves: 3, tele: 0.6, spin: 0.13 }, { type: 'slam', n: 5, at: 'player', tele: 0.85, r: 88, gap: 0.26 }, { type: 'mortar', n: 16, r: 60, tele: 0.95, spread: 300 }]),
  L('bird', '廚餘飛鳥', '剩飯堆裡的王', '#8ad04a', 32, 118, 1, false, '飛過的地方會留下毒霧；殘血後改用衝刺，倒下時還會撲過來自爆', [],
    [], [{ type: 'charge', n: 3, tele: 0.7, speed: 760, len: 640 }]),
  L('walker', '空間行者', '折疊距離之人', '#b07aff', 32, 88, 1, false, '困住這片空間並禁用閃現；紅色方塊是空間禁制，會擋路並把首領的飛彈朝你彈過來。踏進傳送門會隨機到另一座，用過的門與每次傳送的原處都會變成禁制。舉刀閃藍再閃紅後才開始斬擊：藍光時站定，刀身轉紅後離開斬擊範圍再站定', [], [], []),
];
