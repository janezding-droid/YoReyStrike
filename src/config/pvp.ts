/** 對戰模式：獵場清怪養成，定時全員進決鬥場混戰；五輪定勝負。 */
import { WAVES } from './waves';

export const PVP = {
  /** 一律超地獄 */ diff: 'ultra' as const, xp: 1.3,
  /** 毫秒：開打倒數、第一次決鬥前的獵場時間、之後每次獵場時間、決鬥時間、約戰提前到幾毫秒後、兩場最短間隔 */
  countdown: 5000, firstHunt: 80_000, hunt: 60_000, clash: 40_000, callLead: 8000, minHunt: 12_000,
  /** 開局：遊戲時刻（秒）、起始武器的等級（進化＋超限 1）、之後新拿到的武器等級、每秒自然回復的生命 */
  /* 第一位首領登場的時刻 */ startTime: WAVES.firstBoss, startLv: 6, newLv: 3, regen: 1,
  /** 對戰中的地方傳奇：生命為一般首領幾倍、多掉幾個寶箱 */ legendHp: 2, legendChest: 1,
  /** 首領生命倍率（NvN 改依每隊人數，見 COOP.hpPer）、雜兵與精英移速、發育時沒被救起就進場的生命（%） */ bossHp: 1.5, mobSpeed: 1.2, halfHp: 50, /** 整隊站在同一點時的間距 */ pack: 46,
  /** 比分與看裝備：決鬥開始前、結束後各顯示幾毫秒 */ glance: 3000,
  rounds: 5, /** 先得幾分獲勝；大亂鬥為（人數−1）×goal */ goal: 3, /** 大亂鬥人數範圍 */ min: 2, /** 含人機 */ max: 10,
  /** 結果最晚等多久；多久沒消息視為離線 */
  settle: 6000, stale: 20_000,
  sendHunt: 1000, sendClash: 220, /** 直連時：決鬥中每次回報間隔、雲端只留存活訊號的間隔 */ sendFast: 50, sendSlow: 1500,
  /** 決鬥場半徑、起始站位半徑；離原點至少幾個區塊 */
  arenaR: 1290, startR: 600, far: 40,
  /**
   * 最後一局決鬥場上的兩座封印陣：離中心距離、範圍判定、換目標的間隔；hpSec＝全場平均火力打幾秒會倒；
   * foe／touch：招式傷害係數與接觸傷害（決鬥生命的百分比）；drain：失血類機制的折扣
   */
  arena: { r: 800, far: 2300, aim: 3, hpSec: 16, foe: 0.3, touch: 5, drain: 0.35 },
  /** 依全場平均的單體火力，持續命中一個對手約幾秒打空；第一次決鬥前以獵場 DPS × duelRatio 估計，之後用上一輪實測；最後幾秒傷害逐漸加倍 */
  /** 防秒殺：武器傷害每秒最多扣多少 %、最多累積多少 % 的額度 */ capRate: 14, capBurst: 24,
  ttk: 8, duelRatio: 2.5, ratioMin: 0.08, ratioMax: 25, rampAt: 12, rampMul: 2.2,
  /** 對手武器命中我時，每隔幾秒結算一次（畫面回饋用）；冷卻差多少秒就校正 */
  flush: 0.15, cdSync: 0.35,
  /** 對手武器附帶的控場打在我身上時壓縮成的輕緩速 */
  hitSlow: 0.75, hitSlowT: 0.35,
  /** 決鬥前倒下：扣幾分，原地滿血再起 */
  downPts: 1, reviveIframe: 3,
  /** 賽點（2:2）：倍速每 rateEvery 毫秒在 rateMin～rateMax 之間跳動；加注選項（主動方追加的比例，跟注方為一半） */
  rateEvery: 1000, rateMin: 0.75, rateMax: 1.5, raise: [100, 50] as const, raiseClose: 3000,
  /** 中央瘟疫醫生：第一次施法、間隔、各招每次命中的百分比與尺寸（所有人受到相同的攻擊） */
  doc: { first: 2.2, every: 3.4, pct: 6, r: 120, tele: 0.95, line: 78, orbs: 8, orbSpd: 250, wave: 430, clear: 170 },
  /** 戰意來源 */
  will: { start: 20, kill: 1, elite: 6, boss: 45, coin: 15, /** 每輪決鬥第一名搶走其他人的比例 */ steal: 0.3 },
  /** 落後補償：每輪輸的一方得到的戰意 */
  comeback: 40,
  raid: { n: 5, perRound: 3, xp: 0.35 }, curse: { speed: 1.35, dur: 15 }, blade: 0.25, guard: 0.2, stackMax: 2,
};
export type ShopId = 'raid' | 'curse' | 'blade' | 'guard' | 'call';
export const SHOP: readonly { id: ShopId; name: string; cost: number; desc: string; target: boolean }[] = [
  { id: 'raid', name: '派兵', cost: 40, desc: '派一隊精兵闖進目標的獵場，經驗很少又難纏', target: true },
  { id: 'curse', name: '詛咒', cost: 45, desc: '目標獵場的敵人加速 35%，持續 15 秒', target: true },
  { id: 'blade', name: '磨刃', cost: 45, desc: '下一場決鬥傷害 +25%（最多 2 層）', target: false },
  { id: 'guard', name: '護符', cost: 45, desc: '下一場決鬥受到傷害 −20%（最多 2 層）', target: false },
  { id: 'call', name: '約戰', cost: 90, desc: '8 秒後立刻開始下一場決鬥', target: false },
];
/** 中央瘟疫醫生的攻擊：綠色，與玩家武器、首領紅圈都不同 */
export const DOC_SIDE = 90, DOC_COLOR = '#9ad05a';
export const SIDE_COLORS = ['#8fd8ff', '#ffa03c', '#8fe08a', '#d99aff', '#ffe45a', '#4ff0d0', '#ff8fb8', '#b8c4ff', '#c8e86a', '#e8c8a0'] as const;

/** 積分制：每人下注＝K × 預期勝率（標準 Elo），贏家拿走整個獎池。前 fresh 場用 kNew，杯數達 high 後用 kHigh */
export const ELO = { /** 每人每天幾場會改變杯數 */ perDay: 5, start: 1000, floor: 100, k: 32, kNew: 48, kHigh: 24, fresh: 10, high: 1500 };
export type PvpMode = 'duel' | 'team' | 'ffa';
const MODE_NAME: Record<PvpMode, string> = { duel: '1v1', team: 'NvN', ffa: '大亂鬥' };
/** 模式名稱：n 給 0 是分頁名稱，否則隊伍模式依人數為 2v2、3v3 */
export const modeName = (m: PvpMode, n: number): string => (m === 'team' && n ? `${n / 2}v${n / 2}` : MODE_NAME[m]);
export const TEAM_NAMES = ['一隊', '二隊'] as const;
export const TIERS: readonly { min: number; name: string; color: string }[] = [
  { min: 0, name: '見習', color: '#a39a90' }, { min: 900, name: '侍從', color: '#c99a4a' }, { min: 1050, name: '騎士', color: '#cfd8e6' }, { min: 1200, name: '男爵', color: '#f3c65b' },
  { min: 1350, name: '伯爵', color: '#7ad0ff' }, { min: 1500, name: '公爵', color: '#c08aff' }, { min: 1700, name: '王者', color: '#ff5a4a' },
];
