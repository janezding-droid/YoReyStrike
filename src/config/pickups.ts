export const GEM_VALUES = [1, 5, 25, 125, 625] as const;
export const PICKUPS = {
  gem: { recoil: 130, recoilT: 0.12, accel: 1500, startSpeed: 240, maxSpeed: 1100, catchR: 18, radius: 7 },
  itemRadius: 16,
  meatHeal: 0.3,
  coin: 120,
  bomb: { dmgBase: 160, perMin: 110, bossPct: 0.08, bossCapMul: 6, r: 900 },
  /** 一般敵人掉落機率 */
  enemyDrop: { meat: 0.003, magnet: 0.0007, bomb: 0.0005 },
  /** 木箱掉落權重（chest 隨幸運提高） */
  crate: { meat: 30, coin: 26, xp: 24, magnet: 9, bomb: 8, chest: 1.2, chestPerLuck: 0.06 },
  crateXp: 8,
  eliteChest: 0.3, heavyChest: 0.5, exEliteChest: 0.35,
  /** 非首領寶箱的最短間隔秒數：避免後期菁英過多導致寶箱氾濫、成長失控 */
  chestGap: 32,
  chestHeal: 0.1,
};
