import type { EnemyId } from './enemies';

export const WAVES = {
  /** 首位首領登場秒數與隨機抖動；間隔中心值見 difficulty.ts 的 bossEvery */
  firstBoss: 80, bossJitter: 8,
  /** 首領存活過久時，下一位最多延後到間隔的此倍數（避免無限堆疊，也不會拖過 120 秒） */
  bossMax: 118,
  /** 首領登場前幾秒自動吸取全場經驗 */
  vacuum: 3,
  /** 同場首領上限（雙生算兩位） */
  maxBosses: 3,
  startBurst: 22,
  /** 各兵種登場分鐘與權重：weight = base + perMin * (m - from)，夾在 [0,max] */
  mix: [
    { id: 'serf', from: 0, base: 10, perMin: -0.25, min: 4, max: 10 },
    { id: 'goblin', from: 0.5, base: 4, perMin: 0.2, min: 0, max: 9 },
    { id: 'shield', from: 1.6, base: 1.4, perMin: 0.2, min: 0, max: 4 },
    { id: 'archer', from: 2.4, base: 1, perMin: 0.1, min: 0, max: 2.2 },
    { id: 'cavalry', from: 3.4, base: 1, perMin: 0.12, min: 0, max: 2.6 },
    { id: 'heavy', from: 5, base: 0.12, perMin: 0.03, min: 0, max: 0.7 },
  ] as { id: EnemyId; from: number; base: number; perMin: number; min: number; max: number }[],
  /** 同屏遠程兵上限（避免彈幕不可讀） */
  maxArchers: 26, maxCavalry: 40,
  eliteChance: 0.004, eliteChancePerMin: 0.0012, eliteChanceMax: 0.05,
  /** 重甲菁英巡遊：固定節奏保底寶箱 */
  heavyEvery: 70, heavyFirst: 48,
  /** 潮湧事件：包圍環 */
  surge: { first: 60, every: 47, base: 14, perMin: 3, max: 60, radiusMul: 1.0 },
  /** 舊王降格 */
  exElite: { lag: 3, every: 34, min: 2, max: 3 },
  exGrunt: { lag: 5, chance: 0.14, chancePerCycle: 0.05, max: 0.38, clusterMin: 3, clusterMax: 6 },
  spawnBatchMax: 6,
};
