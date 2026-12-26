/** 玩家直連的參數（毫秒）。 */
export const RTC = {
  stun: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'],
  /** 收集候選最多等多久；多久沒連上就放棄、隔多久再試；連線中斷多久才視為斷線 */
  gather: 1500, giveUp: 12_000, again: 15_000, lost: 6000,
  /** 雲端備援：狀態最短間隔、事件環長度；直連佇列超過這麼多位元組就略過這一份狀態 */
  relayMs: 260, ring: 64, buffer: 60_000,
};
