export const GEM_VALUES = [1, 5, 25, 125, 625] as const;
export const PICKUPS = {
  gem: { recoil: 130, recoilT: 0.12, accel: 1500, startSpeed: 240, maxSpeed: 1100, catchR: 18, radius: 7 },
  itemRadius: 16,
  /** 道具與寶箱開始被吸過來的距離 */
  pull: 77, chestPull: 231, /** 首領登場時寶箱飛向玩家的基本速度 */ vacSpeed: 700,
  /** 高等級後的掉落調整：bombLv 級起不再掉炸彈，雞腿機率乘上 meatMul */
  late: { lv: 100, meatMul: 0.7 },
  meatHeal: 0.3,
  /** 金幣：移動速度倍率與秒數（重複撿到重新計時）；對戰模式改給戰意 */
  coin: { move: 1.2, dur: 30 },
  bomb: { dmgBase: 160, perMin: 110, bossPct: 0.08, bossCapMul: 6, r: 900 },
  /** 一般敵人掉落機率 */
  enemyDrop: { meat: 0.003, bomb: 0.0006 },
  /** 木箱掉落權重（chest 隨幸運提高） */
  crate: { meat: 30, coin: 26, xp: 30, bomb: 9, chest: 1.2, chestPerLuck: 0.06 },
  crateXp: 8,
  eliteChest: 0.3, heavyChest: 0.5, exEliteChest: 0.35,
  /** 非首領寶箱的最短間隔秒數：避免後期菁英過多導致寶箱氾濫、成長失控 */
  chestGap: 32,
  chestHeal: 0.1,
};
