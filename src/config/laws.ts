/** 合作模式的紅色壓力板「五大法則」：踩滿秒數後對全隊（含人機）生效，用過就永久消失。 */
import { LEGEND } from './legends';

export const LAW = {
  name: '五大法則異常', color: '#ff3b30',
  /** 每幾顆符文石配一塊；半徑是普通壓力板的 2 倍、厚度 1.5 倍；要踩住幾秒、離開後每秒退幾秒 */
  every: 20, r: LEGEND.plateHit * 2, scale: 2, thick: 1.5, hold: 5, back: 2,
  /** 持續秒數；每位玩家身邊的怪與黑潮、離玩家多遠；場上放不下時平均分配，保留 spare 個位置給首領與召喚 */
  dur: 30, mobs: 300, tide: 10, near: 230, far: 820, spare: 60,
  /** 封印 1／per 的武器與被動；結束後每人幾個寶箱 */ per: 5, chests: 2,
};
