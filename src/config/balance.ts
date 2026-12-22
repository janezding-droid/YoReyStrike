/** 全域平衡常數。數值皆為可調參數；調整後請跑 `npm run sim` 驗證。 */
export const FIXED_DT = 1 / 60;
export const MAX_FRAME_DT = 0.05;

export type SlotMode = 'CLASSIC_THEN_EXPAND' | 'UNLIMITED';
export const SLOT_MODE: SlotMode = 'CLASSIC_THEN_EXPAND';
export const SLOTS = {
  weapons: 6, passives: 6,
  /** 每 N 級軍械槽突破 +1 */
  everyLevels: 25,
  /** 擊敗第 N 位首領時突破 +1 */
  bossMilestones: [6, 12, 18],
};

export const POOL = {
  enemies: 640, projectiles: 900, zones: 320, shots: 700, telegraphs: 160, hazards: 48,
  gems: 420, pickups: 64, events: 1024,
  particles: 900, texts: 160,
};

export const GRID = { enemyCell: 64, gemCell: 48, shotCell: 96, buckets: 4096 };

export const PLAYER = {
  radius: 13, hp: 100, speed: 185, pickup: 78, critRate: 0.05, critMult: 1.6,
  iframe: 0.6, pushDecay: 7,
};

export const XP = {
  /** 前期／中期／後期分段係數，見 math.xpToNextLevel */
  early: { base: 14, step: 11 }, mid: { base: 64, lin: 26, quad: 2.6 },
  late: { base: 1050, lin: 110, mul: 12, pow: 1.45 },
  /** 敵人寶石價值隨分鐘微升 */
  valuePerMin: 0.05, valueQuad: 0.002,
};

export const SCALING = {
  hpLin: 0.24, hpQuad: 0.085, hpExp: 1.09, hpExpFrom: 8,
  dmgLin: 0.16, dmgPow: 0.015, dmgExp: 1.6,
  spdMax: 0.45, spdTau: 18,
  spawnBase: 2.8, spawnLin: 1.5, spawnPow: 0.32, spawnExp: 1.5, spawnMax: 60,
  bossBase: 480, bossPer: 360, bossGrow: 1.03, bossGrowFrom: 3,
  /** 首領血量對時間曲線取此次方：後期首領不再與雜兵同步暴漲，避免同時堆積四五位 */
  bossTimePow: 0.8,
  /** 首領血量的指數成長也有起點偏移，避免第一位過硬 */
  firstBossEase: 0.8,
  exEliteHp: 1.15, exGruntHp: 2.0,
};

/** 前期緩和：開局乘上這些倍率，於 minutes 分鐘時線性回到 1（之後的曲線完全不變） */
export const EARLY_EASE = { minutes: 7, hp: 0.85, dmg: 0.7, spawn: 0.85 };

/**
 * 續航漸近上限：吸血與回復可無限疊層，但實際效果趨近上限，避免站著不動也永遠滿血。
 * 最終值再乘上難度的 heal 倍率。
 */
export const SUSTAIN = {
  /** 每次吸血觸發（間隔 CAPS.leechIcd）回復量上限與成長常數 */
  leechMax: 3, leechTau: 1.5,
  regenFlatMax: 2, regenFlatTau: 2.5,
  regenPctMax: 0.003, regenPctTau: 0.004,
  /** 護甲同樣趨近上限：120 護甲約減傷 55% */
  armorMax: 120, armorTau: 110,
};

/**
 * 後期攻勢：威脅分鐘數（已含難度 pace）越大，敵人出手越頻繁、預警越短、越難被控場。
 * react 另外依玩家移速縮短預警（移速越快縮越多）：專門克制只堆靴子的玩法。
 */
export const AGGRO = {
  atkPerMin: 0.042, atkMax: 2.0,
  reactPerMin: 0.014, reactMin: 0.6, bootsMin: 0.8,
  tenPerMin: 0.018, tenMax: 0.55, kbPerMin: 0.012, kbMax: 0.4,
  /** 首領出招間隔隨登場序號縮短 */
  bossGapPerOrder: 0.015, bossGapMin: 0.6,
};
/** 玩家受控上限：暈眩最長秒數與其後的免疫秒數、最低緩速倍率與最長秒數 */
export const PLAYER_CC = { stunMax: 0.9, immune: 1.5, slowMin: 0.45, slowTMax: 2.5 };

/** 新被動的規則常數：漸近上限與觸發門檻 */
export const TRAITS = {
  execGate: 0.35,
  dodgeMax: 0.4, dodgeTau: 0.6, dodgeIframe: 0.3,
  toughMax: 0.75, toughTau: 0.9, toughIframe: 0.6,
  thornsR: 130,
};

export const ARMOR = { k: 100, minDenom: 40 };
export const COOLDOWN = { floorAbs: 0.08, floorPct: 0.25 };
export const CRIT = { overflowToMult: 1.5, tier2: 1.0, tier3: 2.0 };
export const OVERLEVEL = {
  dmgPer: 0.18, milestone: 5,
  areaPerMilestone: 0.05, areaMilestones: 6,
  countPerMilestone: 1, countMilestones: 3,
};
export const MOVE = { gain: 0.85, tau: 0.85 };
export const AREA = { softMax: 1.4, tau: 1.4, overflowToDmg: 0.5 };
export const KNOCKBACK = { maxResist: 0.95, minMass: 0.25, decay: 9, maxSpeed: 900 };

export const CAPS = {
  maxActiveEnemies: 500, // 超地獄基準；各難度實際值見 difficulty.ts 的 cap
  /** 首領召喚與舊王編隊可短暫超過軟上限的餘裕 */
  eventSlack: 15,
  /** 溢出產怪預算 → 密度：每隻新怪最多攜帶的額外份量 */
  densityCarryMax: 6, densitySpread: 260,
  gemsSoft: 180, gemCellMerge: 6,
  leechIcd: 0.5,
};

export const ENEMY = {
  separation: 260, separationRadiusMul: 1.05, steer: 7,
  recycleDist: 1.35, spawnPad: 70, spawnRetries: 8,
  hitIframeTouch: 0.5, obstacleIgnoreR: 30,
  flash: 0.075, flashGap: 0.2, dmgTextWindow: 0.07, statusTick: 0.5,
  bossStunMul: 0.15, bossSlowMul: 0.35, eliteStunMul: 0.5,
  shieldArc: (120 * Math.PI) / 180, shieldReduce: 0.75,
};

export const LEVELUP = {
  choices: 3, rerolls: 3, banishes: 3, rerollEveryLevels: 10,
  skipHealPct: 0.2, skipScore: 250,
  /** newWeapon/newPassive 為「整組」總權重，均分給所有新候選，避免 30 把武器稀釋選牌池 */
  weight: {
    ownedWeapon: 9, ownedPassive: 6, evoPassiveBoost: 1.5, evoMissing: 15, newWeaponGroup: 15, newPassiveGroup: 12, pairedWeapon: 4,
    overEvolved: 5, overPassive: 3, unevolvedOver: 1.2, blessing: 2,
  },
};

export const CHEST = { one: [79, -2.0, 15], three: [18, 2.5], five: [3, 1.8] } as const;

export const HITSTOP = { execute: 0.03, bomb: 0.05, bossKill: 0.06, max: 0.06, executeIcd: 1.2 };

export const STREAK = { window: 2.2 };

export const MAP = {
  chunk: 512, slots: 4, safeRadius: 240,
  obstacleChance: 0.2, crateChance: 0.12, slotMargin: 30, crateHp: 18,
  cacheChunks: 120,
};

export const VIEW = {
  landscapeArea: 1180 * 664, portraitArea: 560 * 1080, maxDpr: 2,
};

export const LOD = { window: 30, up: 22, down: 18.5, holdFrames: 90, particleRates: [1, 0.5, 0.25, 0.25], maxLevel: 3 };
