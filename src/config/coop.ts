/** 合作模式：各自清怪、共同打首領。 */
export const COOP = {
  min: 2, max: 4,
  /** 救援：半徑、秒數、救起後雙方的生命比例、救起後的無敵秒數 */
  reviveR: 95, reviveSec: 5, reviveHp: 0.3, reviveIframe: 3,
  /** 首領生命：每多一人增加的倍率；敵人數量：每多一人增加的倍率 */
  bossHp: 0.8, spawn: 0.12,
  /** 支援火力：隊友在這個距離內會幫你打附近的敵人；間隔、射程、傷害佔隊友 DPS 的比例 */
  supportR: 520, supportEvery: 0.45, supportRange: 330, supportK: 0.55,
  /** 毫秒：回報間隔、多久沒消息視為離線 */
  send: 330, stale: 15_000,
  /** 落後超過幾秒就跟上隊伍的時間；補等到隊友平均的比例 */
  lag: 4, catchLv: 0.85,
  /** 傳送到隊友身旁的距離與冷卻 */
  warpR: 46, warpCd: 3,
};
