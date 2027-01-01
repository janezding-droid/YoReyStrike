/** 地方傳奇：地圖上被封印的特殊首領，共十種。紅技能同一般首領；藍技能＝站著不動就不受傷。 */
import type { BossDef, BossLook, SkillSpec } from './bosses';

/** Enemy.boss 與事件序號：LEGEND_BASE + 索引，與輪替首領區隔 */
export const LEGEND_BASE = 1000;
export const isLegend = (order: number): boolean => order >= LEGEND_BASE;
export type LegendId = 'tree' | 'doctor' | 'prism' | 'editor' | 'archer' | 'hourglass' | 'lighthouse' | 'bird' | 'walker' | 'thor';
/** bars：整排長條掃過；wave：由傳奇向外擴散的環；field：玩家腳下的巨大圓；spin：旋轉長臂 */
export interface BlueSpec { kind: 'bars' | 'wave' | 'field' | 'spin'; n: number; w: number; speed: number; gap: number; cross?: boolean }
export interface LegendDef extends BossDef { id: LegendId; color: string; /** 每局第一次解封時的機制介紹：只講機制、不寫數值 */ hint: string; /** 第二代表色：封印的壓力板與鎖鏈兩色交替 */ alt?: string; still: boolean; blue: BlueSpec[] }

export const LEGEND = {
  /** 解封當下以最近一位一般首領為基準的生命倍率（各難度相同）；傷害與一般首領相同 */
  /** 死前鎖血秒數 */ deathLock: 10, /** 擊殺首領後，指向最近封印地的箭頭顯示幾秒 */ guide: 3, hp: 3.6, xp: 2, chests: 3, /** 藍技能的額外傷害倍率 */ blueDmg: 1.5, /** 靠近任何會動手的傳奇就持續失血：半徑與每秒比例；空間行者除外，枯藤老樹與黑夜射手自有領域。slow：待在任何傳奇的領域或毒霧裡的移動速度倍率（重疊只算一次） */ near: { r: 120, pct: 0.1, slow: 0.7 },
  /** 藍色圓形衝擊：幾秒灌滿、同一輪前後兩圈差幾秒由各招的 gap 決定 */ fill: 2,
  /** 壓力板：數量、離中心距離、觸發半徑；解封演出秒數 */
  plates: 6, plateR: 190, plateHit: 48, plateScale: 1.4, wake: 1.8,
  /** 兩種顏色交替的壓力板：偶數格原色、奇數格淺藍；只踩滿其中一色就提前掙脫，以 hp 比例的生命登場，只掉 chests 個寶箱，封印陣直接消失 */
  half: { sets: [0b010101, 0b101010] as readonly number[], color: '#a9dcff', hp: 0.5, chests: 1 },
  /** 每幾顆符文石配一座封印地（排在交錯格點上，彼此至少隔兩個地標格）；離起點至少幾個區塊 */
  perRune: 8, away: 2,
  /** 出生點旁保證有一顆符文石與兩座封印地（連線正好穿過出生點）；離那兩座幾格內不再排其他封印地 */
  homeGap: 2,
  /** 封印地連線兩側多少距離內的石頭與樹會移除 */
  linkClear: 44,
  /** 玩家離封印地多近（畫面外再加這段距離）才決定封印的是哪一位 */
  reveal: 320,
  /** 以玩家為中心先算好多少區塊內的封印地；搜尋鄰居的範圍；每座與最近的幾座以地面刻線相連 */
  scan: 18, reach: 36, links: 2,
  /** 不會移動的傳奇：距離超過幾個畫面就先停手（不會重新封印） */
  leave: 2,
  gap: 1.05, gapRage: 0.7,
  /** 每幾招施放一次藍技能（一般、狂暴） */
  blueEvery: 3, blueEveryRage: 2, blueArm: 0.95, barLen: 2600, barFrom: 560, /** 旋轉長臂的長度、擴散環的射程（後半段不占用出招時間） */ beamLen: 1900, waveFar: 1800, /** 長條同時瞄準所有玩家；離已瞄準的人這麼近就不重複放 */ barNear: 90,
};
/** 專屬機制數值 */
export const LEGEND_FX = {
  /** dur：每次被夜鴉命中增加的秒數；max：疊加上限 */
  plague: { pct: 0.02, dur: 10, max: 50 },
  /** images：虛影數（另有一個本體）；虛影會被索敵但打不死 */
  prism: { images: 3, r: 540, time: 24, dmgOut: 0.18, every: 1.25, /** 分裂時的藍色旋轉光：長度、寬度、轉速、秒數 */ beam: { len: 1900, w: 40, spin: 0.55, dur: 4.4 } },
  /** 對王輸出最高的一把必封，另外封 1／per 的武器與被動（分開算、向上取整） */
  editor: { every: 10, dur: 10, per: 5 },
  /** area：黑暗佔畫面面積比例，開戰到倒下都不會散去 */
  night: { area: 0.1, /** 玩家待在黑暗裡的攻擊速度倍率、每秒失血比例；seek：靠向其他首領時的速度倍率 */ haste: 0.8, pct: 0.1, seek: 1.4, /** 存在時所有敵方飛行物的速度倍率 */ shot: 1.25 },
  /** 倍速以現實時間 period 秒為週期，在 min～max 之間照正弦平滑變化；flight：投射物離手多久後釘住；hold：釘住幾秒後消失；maxPins：同時釘住的數量上限 */
  sand: { min: 0.5, max: 3, period: 2, flight: 0.09, hold: 10, maxPins: 420 },
  /** 枯藤老樹的樹根領域：起始半徑、每秒失血比例、每秒擴大起始半徑的幾成、最多幾倍 */
  root: { r: 240, pct: 0.1, grow: 0.1, max: 2 },
  /** dmg：黑潮型態的傷害倍率；max／mobs：首領與其他敵人同時存在上限；mob：雜兵化為黑潮的機率（菁英必定）；eat：每隔幾秒吞噬一種召喚武器 */
  tide: { dmg: 0.5, max: 8, mobs: 60, mob: 0.1, eat: 1.2, first: 2, /** 移動速度＝玩家基礎速度的幾倍（不隨玩家的加速改變）：多人、單機；燈塔倒下後幾秒消失 */ speed: 1.2, solo: 1.1, linger: 10 },
  /**
   * 廚餘飛鳥。gas：毒霧的間距、半徑、持續秒數與每秒扣最大生命比例；bomb：每輪間隔、顆數、顆間間隔、速度、爆炸半徑；
   * dying：倒下後的俯衝速度、自爆前秒數、固定傷害
   */
  bird: { gasGap: 44, gasR: 40, gasDur: 20, gasPct: 0.1, /** 毒彈爆炸後留下的毒霧半徑；飛行路徑的毒霧：半徑、飛完後再留幾秒 */ cloudR: 96, laneR: 32, laneDur: 5, /** 未狂暴時丟完毒彈後多久開始衝刺 */ dashGap: 1.1, /** 每次衝刺同時丟出的毒彈顆數與張角 */ dashShots: 2, dashFan: 0.42, /** 狂暴時的圓周毒彈顆數 */ ring: 10, /** 毒彈最遠飛到衝刺距離的幾倍才爆炸 */ reach: 2, /** 狂暴時第三次衝刺的偏轉角 */ trap: 0.175, every: 5, shots: 3, gap: 0.5, speed: 330, blastR: 64, keep: 270, dive: 1700, fuse: 2, pop: 1 },
  /** 空間行者。every：兩次斬擊的間隔；blue／red：兩段讀條；r／arc：斬擊扇形；front：傳送後彼此的距離；push：推開經驗與寶箱的半徑與速度 */
  walker: { every: 10, first: 3, /** 斬擊前舉刀的秒數：前半刀身全藍、後半全紅 */ raise: 0.5, blue: 0.5, red: 1, r: 154.8, /** 生命高於這個值時，藍色攻擊不會直接致死 */ mercy: 10, /** 空間禁制：出場時至少幾塊、同時最多幾塊（滿了先消失最舊的）、嘗試次數、邊長一半的範圍、彼此沒相貼時至少留多寬、離玩家多遠、飛彈最多彈幾次、彈射後至少再飛幾秒、撞擊面與玩家方向的最小餘弦 */ wall: { least: 15, most: 30, tries: 240, min: 16, max: 20, gap: 46, clear: 125, hops: 2, life: 4, angle: 0.12 }, arc: 2, front: 95, keep: 150, pushR: 170, push: 260, portalR: 30, portalCd: 1.2, /** 傳送門：同時幾座、嘗試次數、離玩家與彼此多遠 */ gates: 3, gateTries: 200, gateAway: 170, gateGap: 210, pad: 26, /** 兩次斬擊之間的一般招式：第一招延遲、間隔（狂暴後）、斬擊前幾秒停手 */ skillFirst: 1.1, skillEvery: 2.2, skillRage: 1.6, quiet: 1.7, fanLen: 620, fanW: 40, orbs: 14, orbSpd: 190, rifts: 5, riftR: 78 },
  /** 愛上雷神。air：起跳到落地的秒數；r：落地秒殺的半徑（一般傳奇領域的兩倍）；kill：傷害；blast：沒被命中的人被推開的初速；high：跳躍的視覺高度；gap：衝刺完多久再起跳 */
  thor: { air: 3, r: 240, kill: 1e6, blast: 1500, high: 250, gap: 0.8 },
};
/**
 * 枯竭沙漏會釘住的投射物（依外觀代號）：離手後不會回來的才算。
 * 不列入：會回到手中的（獵月回刃、碎骨巨錘、誓約戰錘）、環身的、從天而降的、活的召喚物，以及沒有投擲動作的法陣與近身斬擊。
 */
export const PINNED: ReadonlySet<string> = new Set([
  'throwing_dagger', 'hunter_bolt', 'war_axe', 'cavalry_lance', 'ballista_bolt', 'ricochet_chakram', 'holy_nails', 'needle_fan', 'spiral_kunai',
  'spirit_wave', 'blood_wave', 'dragon_wave', 'bastion_wave', 'trebuchet_rock', 'rock_roll', 'rock_bit', 'fire_pot', 'acid_mortar',
  'splinter_star', 'splinter_bit', 'turret_bolt', 'mirror_shard', 'holy_sword', 'star_orb', 'blood_page', 'ghost_bolt', 'ice_shard', 'clock_spider', 'twin_scythes',
]);
/** 主要輸出會被釘住的武器（圖示變灰提示）；迴旋戰斧進化成巨錘後會繞回來，不受影響 */
const PINNED_GEAR: ReadonlySet<string> = new Set(['throwing_dagger', 'war_axe', 'cavalry_lance', 'ballista_bolt', 'ricochet_chakram', 'holy_nails', 'needle_fan', 'spiral_kunai', 'bastion_wave', 'trebuchet_rock', 'fire_pot', 'acid_mortar', 'splinter_star', 'siege_turret', 'mirror_aegis', 'star_orb', 'blood_codex', 'soul_lantern', 'clock_spider', 'twin_scythes']);
export const gearPinned = (id: string, evolved: boolean): boolean => PINNED_GEAR.has(id) && !(id === 'war_axe' && evolved);
const LOOK: BossLook = { body: '#444444', trim: '#888888', cape: '#222222', weapon: 'staff', helm: 'hood', bulk: 1 };
const L = (id: LegendId, name: string, title: string, color: string, r: number, speed: number, dmg: number, still: boolean, hint: string, blue: BlueSpec[], p1: SkillSpec[], p2: SkillSpec[]): LegendDef =>
  ({ id, name, title, color, look: LOOK, hpMul: 1, speed, r, dmg, still, hint, blue, p1, p2, mini: 'slam' });
/** 逆編輯者與空間行者的傷害倍率 */
const SOFT = 0.7;
export const LEGENDS: readonly LegendDef[] = [
  L('tree', '枯藤老樹', '不肯倒下的守墓者', '#c08a4a', 46, 0, 1, true, '',
    [{ kind: 'spin', n: 5, w: 58, speed: 0.6, gap: 5 }, { kind: 'wave', n: 2, w: 74, speed: 300, gap: 0.9 }],
    [{ type: 'cross', n: 6, len: 760, w: 46, tele: 1.0 }, { type: 'snipe', n: 3, tele: 0.85, w: 44, len: 900, gap: 0.42 }, { type: 'mortar', n: 9, r: 58, tele: 1.0, spread: 250 }],
    [{ type: 'array', n: 5, gap: 116, len: 900, w: 42, tele: 0.95, zig: 1 }, { type: 'cross', n: 9, len: 820, w: 44, tele: 0.95 }, { type: 'mortar', n: 15, r: 60, tele: 0.95, spread: 320 }]),
  L('doctor', '瘟疫醫生', '送葬的行醫人', '#9ad05a', 30, 92, 1, false, '生命法則異常',
    [{ kind: 'field', n: 2, w: 430, speed: 0, gap: 1.1 }, { kind: 'bars', n: 2, w: 110, speed: 330, gap: 300 }],
    [{ type: 'fan', n: 4, arc: 1.1, speed: 185, waves: 2, vis: 'crow', homing: 1.3, tele: 0.6 }, { type: 'pools', n: 4, r: 66, dur: 3.5, tele: 1.0, spread: 170 }, { type: 'lead', n: 3, r: 68, tele: 0.85, gap: 0.35 }],
    [{ type: 'ring', n: 9, speed: 165, waves: 2, vis: 'crow', homing: 1.0, tele: 0.65 }, { type: 'fan', n: 6, arc: 1.5, speed: 200, waves: 2, vis: 'crow', homing: 1.2, tele: 0.6 }, { type: 'pools', n: 6, r: 70, dur: 4, tele: 0.95, spread: 220 }]),
  L('prism', '錯位棱鏡', '千面折光', '#7ae8ff', 32, 74, 1, false, '',
    [{ kind: 'bars', n: 2, w: 96, speed: 350, gap: 270, cross: true }, { kind: 'spin', n: 4, w: 44, speed: 0.6, gap: 4.4 }],
    [{ type: 'cross', n: 6, len: 700, w: 40, tele: 0.95 }, { type: 'snipe', n: 4, tele: 0.8, w: 30, len: 900, gap: 0.32 }, { type: 'ring', n: 16, speed: 190, waves: 2, tele: 0.6 }],
    [{ type: 'array', n: 5, gap: 112, len: 900, w: 34, tele: 0.9, zig: 1 }, { type: 'ring', n: 22, speed: 200, waves: 3, tele: 0.6, spin: 0.14 }, { type: 'snipe', n: 6, tele: 0.75, w: 30, len: 900, gap: 0.26 }]),
  L('editor', '逆編輯者', '刪改世界的手', '#ff6ab0', 30, 86, SOFT, false, '理之法則異常',
    [{ kind: 'bars', n: 4, w: 70, speed: 370, gap: 210 }, { kind: 'field', n: 1, w: 470, speed: 0, gap: 1 }],
    [{ type: 'array', n: 4, gap: 120, len: 860, w: 40, tele: 0.95 }, { type: 'gapwall', n: 18, gap: 3, speed: 190, waves: 2, tele: 0.75 }, { type: 'slam', n: 3, at: 'player', tele: 0.9, r: 92, gap: 0.35 }],
    [{ type: 'array', n: 5, gap: 116, len: 900, w: 40, tele: 0.9, zig: 1 }, { type: 'mortar', n: 14, r: 54, tele: 0.95, spread: 290 }, { type: 'gapwall', n: 20, gap: 3, speed: 205, waves: 3, tele: 0.7 }]),
  L('archer', '黑夜射手', '不點燈的獵人', '#8a7aff', 28, 100, 1, false, '黑夜射手無法被索敵',
    [{ kind: 'wave', n: 3, w: 70, speed: 330, gap: 0.8 }, { kind: 'bars', n: 3, w: 80, speed: 400, gap: 250 }],
    [{ type: 'snipe', n: 3, tele: 0.8, w: 28, len: 950, gap: 0.35 }, { type: 'fan', n: 5, arc: 0.7, speed: 260, waves: 2, vis: 'bolt', tele: 0.55 }, { type: 'lead', n: 3, r: 64, tele: 0.8, gap: 0.32 }],
    [{ type: 'ring', n: 22, speed: 215, waves: 2, vis: 'bolt', tele: 0.6 }, { type: 'snipe', n: 6, tele: 0.7, w: 28, len: 950, gap: 0.24 }, { type: 'mortar', n: 13, r: 50, tele: 0.9, spread: 270 }]),
  L('hourglass', '枯竭沙漏', '倒數眾生之人', '#ffcf6a', 34, 0, 1, true, '時間法則異常',
    [{ kind: 'field', n: 3, w: 380, speed: 0, gap: 0.95 }, { kind: 'wave', n: 2, w: 84, speed: 280, gap: 1.1 }],
    [{ type: 'slam', n: 3, at: 'player', tele: 0.95, r: 96, gap: 0.45 }, { type: 'quake', n: 3, w: 82, tele: 0.95 }, { type: 'cross', n: 5, len: 640, w: 46, tele: 0.95 }],
    [{ type: 'mortar', n: 11, r: 60, tele: 0.95, spread: 260 }, { type: 'sweep', n: 2, arc: 2.3, r: 260, tele: 0.9, gap: 0.6 }, { type: 'spiral', n: 3, dur: 2.4, speed: 180, spin: 2.1, tele: 0.6 }]),
  L('lighthouse', '黑潮燈塔', '沉沒海岸的最後一盞燈', '#5ac8e8', 44, 0, 1, true, '死亡法則異常',
    [{ kind: 'spin', n: 4, w: 88, speed: 0.75, gap: 5.6 }, { kind: 'spin', n: 6, w: 64, speed: 0.5, gap: 5 }],
    [{ type: 'ring', n: 18, speed: 180, waves: 2, tele: 0.65 }, { type: 'mortar', n: 9, r: 62, tele: 1.0, spread: 230 }, { type: 'quake', n: 3, w: 84, tele: 0.95 }],
    [{ type: 'ring', n: 24, speed: 195, waves: 3, tele: 0.6, spin: 0.13 }, { type: 'slam', n: 5, at: 'player', tele: 0.85, r: 88, gap: 0.26 }, { type: 'mortar', n: 16, r: 60, tele: 0.95, spread: 300 }]),
  L('bird', '廚餘飛鳥', '剩飯堆裡的王', '#8ad04a', 32, 118, 1, false, '', [],
    [{ type: 'charge', n: 3, tele: 0.8, speed: 700, len: 560 }], [{ type: 'charge', n: 3, tele: 0.7, speed: 760, len: 640 }]),
  L('walker', '空間行者', '折疊距離之人', '#b07aff', 32, 88, SOFT, false, '空間法則異常', [], [], []),
  { ...L('thor', '愛上雷神', '抱著巨刃跳下來的人', '#ffd02e', 34, 112, 1, false, '卑鄙我去吧', [],
    [{ type: 'charge', n: 2, tele: 0.75, speed: 720, len: 560 }], [{ type: 'charge', n: 2, tele: 0.6, speed: 800, len: 640 }]), alt: '#9a4bff' },
];
