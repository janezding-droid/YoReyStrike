/** 合作模式：全隊共用同一片戰場。 */
export const COOP = {
  min: 2, max: 4,
  /** 救援：半徑、秒數、施救者分出去的目前生命比例、救起後的無敵秒數；reviveBack：圈內沒人時每秒倒退幾秒；reviveMax：最多幾人加速 */
  reviveBack: 1, reviveMax: 2, reviveR: 190, reviveSec: 5, share: 0.5, reviveIframe: 3,
  /** 雜兵與精英的移動速度倍率（懸賞首腦另有自己的速度） */
  mobSpeed: 1.2,
  /** 不滅誓約：幾級起倒下時能復活自己、每次扣幾級；圓滿時全隊一起復活並回滿血 */
  oathMin: 4, oathCost: 3,
  /** 產怪與回收的位置離任何一位隊員的畫面邊緣至少多遠 */
  spawnPad: 70,
  /** 每多一人增加的：首領生命、敵人數量、同場敵人上限、上限最多幾倍 */
  bossHp: 0.8, spawn: 0.85, cap: 0.4, capMax: 1.9,
  /** 毫秒：多久沒消息視為離線；帶隊者多久沒消息就換人接手 */
  stale: 15_000, leadStale: 2600,
  /** 送出間隔（毫秒）：自己的狀態、戰場快照、事件批次、雲端存活訊號（全員直連／需要備援時） */
  sendState: 66, sendWorld: 100, sendFx: 50, beatFast: 1500, beatSlow: 500, keyframe: 2000,
  /** 快照只含離隊友這麼近的敵人；副本多久沒出現在快照裡就移除 */
  sight: 1500, vanish: 0.9,
  /** 落後超過幾秒就跟上隊伍的時間；補等到隊友平均的比例 */
  lag: 4, catchLv: 0.85,
  /** 傳送到隊友身旁的距離與冷卻；地方傳奇出場幾秒後禁止傳送 */
  warpR: 46, warpCd: 3, legendWarp: 5,
  /** 集合目標的優先級：螢幕內每顆符文石、每座地方傳奇 */
  gatherRune: 1, gatherLegend: 1.6, gatherR: 70,
  /** 共識倍速：幾秒內要有第二個人按；任何人低於這個生命比例就回到 1 倍 */
  voteSec: 5, slowHp: 0.5,
  /** 雜兵與首領多久重新挑一次目標（秒） */
  aim: 0.5, aimBoss: 3,
  /** 隊友在畫面外這麼遠以內才重現他的武器 */
  ghostPad: 260,
};
/** 隊友快捷訊息 */
export const QUICK: readonly string[] = ['快來救我！', '到我這裡集合', '一起打首領', '去開地方傳奇', '小心！', '謝謝'];
