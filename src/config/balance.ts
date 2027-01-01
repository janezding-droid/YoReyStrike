/** 全域平衡常數。數值皆為可調參數；調整後請跑 `npm run sim` 驗證。 */
export const FIXED_DT = 1 / 60;
export const MAX_FRAME_DT = 0.05;


export const POOL = {
  enemies: 1200, projectiles: 1300, zones: 420, shots: 700, telegraphs: 160, hazards: 600,
  gems: 420, pickups: 64, events: 1024,
  particles: 900, texts: 160,
};

export const GRID = { enemyCell: 64, gemCell: 48, shotCell: 96, buckets: 4096 };

export const PLAYER = {
  radius: 13, hp: 100, speed: 185, pickup: 220, critRate: 0.05, critMult: 1.6,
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
  /** 超長局再加一段成長：讓任何配裝終究有極限（24 威脅分鐘前完全不變） */
  hpLate: 1.075, hpLateFrom: 24,
  dmgLin: 0.16, dmgPow: 0.015, dmgExp: 1.6,
  spdMax: 0.45, spdTau: 18,
  spawnBase: 2.8, spawnLin: 1.5, spawnPow: 0.32, spawnExp: 1.5, spawnMax: 60,
  bossBase: 480, bossPer: 360, bossGrow: 1.03, bossGrowFrom: 3,
  /** 首領血量對時間曲線取此次方：後期首領不再與雜兵同步暴漲，避免同時堆積四五位 */
  bossTimePow: 0.9,
  /** 首領血量的指數成長也有起點偏移，避免第一位過硬 */
  firstBossEase: 0.8,
  exEliteHp: 1.15, exGruntHp: 2.0,
};

/** 前期緩和：開局乘上這些倍率，於 minutes 分鐘時線性回到 1（之後的曲線完全不變） */
export const EARLY_EASE = { minutes: 7, hp: 0.85, dmg: 0.7, spawn: 0.85 };

/**
 * 有上限的屬性一律寫成 [最大值, 到頂所需的原始累積值, 曲線指數]，由 math.capCurve 換算：
 * 比例 t＝原始值÷到頂值，效果＝最大值×(1−(1−t)^指數)。到頂值對應該被動的 MAX（超限 +15），所以每一級都有感。
 */
export type Cap = readonly [max: number, full: number, pow: number];
/** 吸血、回復再乘上難度的 heal 倍率；吸血為每次觸發（間隔 CAPS.leechIcd）的回復量 */
export const SUSTAIN: Record<'leech' | 'regenFlat' | 'regenPct' | 'armor', Cap> = {
  leech: [2.8, 4, 2.2],
  regenFlat: [2.4, 8, 2.2],
  regenPct: [0.0034, 0.024, 2.2],
  /** 105 護甲約減傷 51% */
  armor: [105, 200, 1.8],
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
  bossGapPerOrder: 0.017, bossGapMin: 0.5,
};
/** 玩家受控上限：暈眩最長秒數與其後的免疫秒數、最低緩速倍率與最長秒數 */
export const PLAYER_CC = { stunMax: 0.9, immune: 1.5, slowMin: 0.45, slowTMax: 2.5 };

/** 新被動的規則常數：漸近上限與觸發門檻 */
export const TRAITS = {
  execGate: 0.35,
  dodge: [0.3, 1.2, 1.8] as Cap, dodgeIframe: 0.25,
  tough: [0.8, 3, 2.2] as Cap, toughIframe: 0.35,
};

export const ARMOR = { k: 100, minDenom: 40 };
export const COOLDOWN = { floorAbs: 0.08, floorPct: 0.25 };
export const CRIT = { overflowToMult: 1.5, tier2: 1.0, tier3: 2.0 };
export const OVERLEVEL = {
  dmgPer: 0.18, milestone: 5,
  areaPerMilestone: 0.05, areaMilestones: 6,
  countPerMilestone: 1, countMilestones: 3,
};
/**
 * 高疊層遞減：原始值在 knee 以內完全線性，之後改為 knee ×（1 + ln(值 ÷ knee)）。
 * 傷害、暴擊溢出、攻速、對首領增傷等彼此相乘，若全部線性，疊到 +100 以上會以五六次方膨脹並輾過敵人成長。
 */
export const GROWTH = {
  /** 武器超限等級 */
  weaponKnee: 25,
  /** 暴擊率超過 100% 的溢出量 */
  critKnee: 0.8,
  raw: { dmg: 1.5, hp: 1.5, haste: 1.5, bossDmg: 0.6, exec: 0.6, rage: 0.8, xp: 0.8, luck: 40 },
  /** 第二批被動的線性屬性 */
  ex: { far: 0.8, combo: 0.8, heft: 0.8, fresh: 0.8, dot: 1, vulnAmp: 0.7, minion: 1.1, minionHaste: 0.8 },
};
/**
 * 攔截額度：所有能消除敵彈的武器（聖盾、鐘槌、黑洞、石柱光壁）各有一份，互不影響。
 * 首領飛行物是重彈，消耗 boss 點；沙鐘對它的減速效果也只剩 bossSlow 比例。
 */
export const PARRY = { cap: 6, regen: 2.2, /** 首領、傳奇與對戰對手的飛行物，消耗是雜兵的幾倍 */ boss: 2, /** 庇護石柱的光壁：額度是一般的幾倍 */ wall: 2, bossSlow: 0.35 };
/** 首領飛行物：體積、速度、傷害倍率；mobility＝跟隨玩家移速加成的比例；icd＝連續命中的最短間隔（不受接觸無敵影響） */
export const BOSS_SHOT = {
  size: 1.35, speed: 1.45, dmg: 1.45, mobility: 0.85, icd: 0.4, leadMax: 1.1,
  /** 瞄準彈的短時間追蹤（弧度／秒、秒數） */
  homing: 0.55, homingT: 1.1,
  /** 環形彈附帶的瞄準彈；招式空檔的壓制射擊（間隔、預警、發數、扇角、彈速） */
  ringAimed: 5, volleyEvery: 2.0, volleyTele: 0.5, volleyN: 3, volleyArc: 0.4, volleySpeed: 290,
};
/** 首領攻勢隨威脅時間升級：落點範圍、招式寬度、額外數量；early＝第一位首領的起點 */
export const BOSS_PRESS = { perMin: 0.017, max: 0.8, area: 0.36, count: 0.65, dmg: 0.9, lead: 0.55, rampFrom: 2, rampTo: 11,
  /** 開局時的折扣，隨 ramp 回到 1：出招間隔、傷害、彈速、壓制射擊頻率 */
  easeGap: 1.35, easeDmg: 0.78, easeSpeed: 0.84, easeVolley: 0.2 };
/** 控場疲勞：暈眩結束後的免疫秒數（再加上韌性）、連續擊退遞減 */
export const FATIGUE = { stunImmune: 1.2, stunImmuneTen: 1.6, kbUnit: 260, kbMax: 4, kbDecay: 0.7 };
/** 第二批被動的上限曲線 */
export const EX_CAP = {
  echo: [0.5, 1, 1.8], pen: [0.85, 2.4, 2.2], barrier: [0.22, 0.6, 1.8], parry: [1.8, 4, 2.2], blast: [0.45, 1.2, 2.2], weaken: [0.45, 1.2, 2.2], setPower: [0.55, 0.8, 1.8], soul: [0.45, 1.2, 2.2], share: [0.24, 1, 2.2],
} as const satisfies Record<string, Cap>;
export const EX_RULE = {
  farFrom: 160, farSpan: 260, comboFull: 1500, heftFull: 2.4, freshGate: 0.8,
  /** 屍爆與殘魂的傷害倍率、半徑、最短間隔 */
  blastDmg: 1.1, blastR: 72, soulDmg: 1.4, icd: 0.12,
  /** 不滅誓約：再起生命比例、無敵秒數 */
  reviveHp: 1, reviveIframe: 3,
};
/** 收藏加成：武器或被動超過 from 種後，每多一種的加成 */
export const COLLECT = { from: 6, dmg: 0.025, hp: 0.02 };
export const MOVE = { cap: [0.95, 2.4, 2.4] as Cap };
/** 領域卷軸超限 15 級時剛好 +50% */
export const AREA = { cap: [0.5, 2, 1.4] as Cap };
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
  /** 雜兵（含降格為雜兵的舊王）的移動速度倍率，所有模式 */ mobSpeed: 1.2,
  separation: 260, separationRadiusMul: 1.05, steer: 7,
  recycleDist: 1.35, spawnPad: 70, spawnRetries: 8,
  hitIframeTouch: 0.5, obstacleIgnoreR: 30,
  flash: 0.075, flashGap: 0.2, dmgTextWindow: 0.07, statusTick: 0.5,
  bossStunMul: 0.15, bossSlowMul: 0.35, eliteStunMul: 0.5,
  shieldArc: (120 * Math.PI) / 180, shieldReduce: 0.75,
};

export const LEVELUP = {
  choices: 3, autoChoices: 7, /** 依比例自動升級的容許誤差：目標等級的比例＋固定級數 */ ratioErr: 0.2, ratioPad: 5, rerolls: 3, banishes: 3, rerollEveryLevels: 10,
  skipHealPct: 0.5,
  /** 跳過回血疲勞：連續使用時每次乘上 skipDecay，每 skipRecover 秒恢復一階 */
  skipDecay: 0.6, skipRecover: 20,
  /** 達此等級後祝福也會出現在一般選項 */
  blessLevel: 50,
  autoLevel: 50,
  /** newWeapon/newPassive 為「整組」總權重，均分給所有新候選，避免 30 把武器稀釋選牌池 */
  weight: {
    ownedWeapon: 9, ownedPassive: 6, evoPassiveBoost: 1.5, evoMissing: 15, newWeaponGroup: 15, newPassiveGroup: 12, pairedWeapon: 4,
    overEvolved: 5, overPassive: 3, unevolvedOver: 1.2, blessing: 2,
  },
};

export const CHEST = { one: [79, -2.0, 15], three: [18, 2.5], five: [3, 1.8] } as const;

export const HITSTOP = { execute: 0.03, bomb: 0.05, bossKill: 0.06, max: 0.06, executeIcd: 1.2 };


/** 地形攔截我方飛行物：判定半徑上限（大型劍氣以中心為準，不會擦邊就消失）；多近才噴火花 */
export const TERRAIN = { shotR: 14, sparkD: 700 };
/** 閃現：冷卻、儲存次數、距離（再乘上目前移速相對基礎移速的倍率）、無敵秒數、震開半徑與力道、讓雜兵停頓的秒數 */
export const BLINK = { cd: 8, /** 用過後移速倍率與持續秒數；連用時秒數累加、倍率不疊 */ fast: 1.2, fastT: 5, max: 3, /** 疾行皮靴到這些等級時，存量上限各加一 */ boots: [1, 5], dist: 285, iframe: 0.45, /** 吸取路徑兩側多遠以內的掉落物 */ sweep: 70, pushR: 150, push: 620, stun: 0.35 };
/** 開局未滿這麼多秒的局，不以任何形式計入紀錄 */
export const MIN_RUN = 60;
/** AI 模式：難度固定；擊敗二階右鋭才列入榮譽榜與數據總覽（world.ts 的 honored），否則完全不留紀錄 */
/** 封神榜上撐過幾秒就算老玩家：新手導引改放在暫停的設定 */
export const VETERAN = 600;
export const HONOR = { need: '右鋭・貳階', diff: 'ultra' as const, /** AI 模式敵方飛行物的速度倍率 */ shotSpeed: 1.25 };
export const MAP = {
  chunk: 512, slots: 4, safeRadius: 240,
  obstacleChance: 0.2, crateChance: 0.12, slotMargin: 30, crateHp: 18,
  cacheChunks: 120,
};

export const VIEW = {
  landscapeArea: 1180 * 664, portraitArea: 560 * 1080, maxDpr: 2,
};

/** 單位是每幀毫秒，不是 FPS：平均超過 up（約 50 FPS 以下）降一階，低於 down（約 57 FPS 以上）才升回；升回後很快又掉下來，下次升階的等待加倍，不會來回抖動 */
export const LOD = { window: 30, up: 20, down: 17.4, holdFrames: 60, /** 升階前要先穩定幾幀；每次抖動加倍，最多幾倍 */ calm: 180, backoff: 16, /** 升階後這麼多幀內又降階算抖動 */ flap: 600, particleRates: [1, 0.5, 0.25, 0.25], maxLevel: 3 };
