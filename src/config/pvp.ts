/** 對戰模式：獵場清怪養成，定時全員進決鬥場混戰；五輪定勝負。 */
import type { SchoolId } from './schools';

export const PVP = {
  diff: 'normal' as const, xp: 1.15,
  /** 毫秒：開打倒數、第一次決鬥前的獵場時間、之後每次獵場時間、決鬥時間、約戰提前到幾毫秒後、兩場最短間隔 */
  countdown: 5000, firstHunt: 80_000, hunt: 60_000, clash: 30_000, callLead: 8000, minHunt: 12_000,
  rounds: 5, /** 達到（人數−1）×goal 分提前獲勝 */ goal: 3,
  /** 結果最晚等多久；多久沒消息視為離線 */
  settle: 6000, stale: 20_000,
  sendHunt: 1000, sendClash: 220,
  /** 決鬥場半徑、起始站位半徑；離原點至少幾個區塊 */
  arenaR: 430, startR: 300, far: 40,
  /** 決鬥生命以百分比計：起始值＝進場時的生命比例，但不低於 minHp */
  minHp: 50,
  /** 依全場平均的單體火力，持續命中一個對手約幾秒打空；第一次決鬥前以獵場 DPS × duelRatio 估計，之後用上一輪實測；最後幾秒傷害逐漸加倍 */
  ttk: 17, duelRatio: 2.5, ratioMin: 0.3, ratioMax: 25, rampAt: 12, rampMul: 2.2,
  /** 流派彈幕：間隔秒數、每次命中的百分比 */
  shotEvery: 1.7, shotPct: 5.5, powMin: 0.6, powMax: 1.6,
  /** 獵場倒下：扣一分，原地以這個比例的生命重生 */
  reviveHp: 0.6, reviveIframe: 3,
  /** 戰意來源 */
  will: { start: 20, kill: 1, elite: 6, boss: 45, coin: 15, /** 每輪決鬥第一名搶走其他人的比例 */ steal: 0.3 },
  /** 落後補償：每輪最後一名得到的寶箱獎數 */
  comeback: 3 as const,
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
export const SIDE_COLORS = ['#8fd8ff', '#ff7a6a', '#8fe08a', '#ffd25a'] as const;
/** 對手的主要流派決定牠朝你放出的彈幕 */
export const SCHOOL_PATTERN: Record<SchoolId | 'free', 'fan' | 'slam' | 'ring' | 'pool' | 'line' | 'home'> = { throw: 'fan', heavy: 'slam', guard: 'ring', blight: 'pool', amp: 'line', summon: 'home', free: 'fan' };

export const ELO = { start: 1000, k: 32, kNew: 48, newGames: 10, floor: 100 };
export const TIERS: readonly { min: number; name: string; color: string }[] = [
  { min: 0, name: '見習', color: '#a39a90' }, { min: 900, name: '侍從', color: '#c99a4a' }, { min: 1050, name: '騎士', color: '#cfd8e6' }, { min: 1200, name: '男爵', color: '#f3c65b' },
  { min: 1350, name: '伯爵', color: '#7ad0ff' }, { min: 1500, name: '公爵', color: '#c08aff' }, { min: 1700, name: '王者', color: '#ff5a4a' },
];
