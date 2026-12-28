/** 每日休息時段（GMT+8）：凌晨 1 點到早上 7 點不開新局，進行中的單機與合作自動存檔並回到標題；對戰打完為止。 */
export const REST = {
  zone: 8, from: 1, to: 7, /** 開始前幾分鐘先提醒 */ warn: 5, warnSec: 5,
  soon: '五分鐘後遊戲暫停直到早上七點', msg: '防沈迷已開啟，早上七點恢復遊戲',
};
/** 台灣時間的當日分鐘數（0–1439） */
export const minuteOf = (ms: number): number => Math.floor(ms / 60_000 + REST.zone * 60) % 1440;
export const dayOf = (ms: number): number => Math.floor((ms / 60_000 + REST.zone * 60) / 1440);
export const resting = (ms: number): boolean => { const m = minuteOf(ms); return m >= REST.from * 60 && m < REST.to * 60; };
/** 是否在提醒的那幾分鐘內 */
export const restSoon = (ms: number): boolean => { const m = minuteOf(ms); return m >= REST.from * 60 - REST.warn && m < REST.from * 60; };
