/** 新手導引的數值：全部在安全的練習場內進行，生命不會低於 1。 */
export const GUIDE = {
  seed: 20261226, /** 場地淨空的半邊長 */ clear: 2400,
  foes: 7, kills: 5, /** 寶箱在說明出現幾秒後才掉 */ chestWait: 5,
  /** 紅圈與藍條：需要成功的次數、每次間隔、讀條、半徑、傷害 */
  need: 2, gap: 0.9, red: { r: 120, tele: 1.7, dmg: 12 }, blue: { from: 430, speed: 300, arm: 0.7, half: 14, len: 1100, dmg: 12 },
  ring: 12, ringR: 150,
  /** 首領生命倍率與陪襯的雜兵 */
  bossHp: 1.2, bossMobs: 24,
  /** 完成一步後停頓多久再進下一步 */
  rest: 1,
};
