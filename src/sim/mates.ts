/** 其他真人玩家在本機的分身：只有位置與狀態，傷害由本人的裝置結算（2v2 隊友、合作模式隊友）。 */
import type { Player } from './contracts';
import type { World } from './world';

export interface Mate { side: number; /** 人機 */ bot: boolean; name: string; x: number; y: number; px: number; py: number; tx: number; ty: number; vx: number; vy: number; /** 0～1 */ hp: number; lv: number; down: boolean; inv: boolean; /** 正在暫停或選牌 */ hold: boolean; /** 救援進度（秒）；dn：累計倒下次數 */ res: number; dn: number; gear: string[]; gi: number; cd: number; pw: number; /** 裝備摘要、面向、螢幕、冷卻：在本機重現他的攻擊 */ load: string; f: number; vw: number; vh: number; cds: number[] | null; /** 合作：最大生命、累計獲得的經驗 */ mh: number; xg: number; /** 合作：幸運、帶隊端代他思考用的替身 */ luck: number; body: Player | null }
export const newMate = (side: number, name: string, x: number, y: number): Mate => ({ side, bot: false, name, x, y, px: x, py: y, tx: x, ty: y, vx: 0, vy: 0, hp: 1, lv: 1, down: false, inv: false, hold: false, res: 0, dn: 0, gear: [], gi: 0, cd: 1, pw: 0, load: '', f: 0, vw: 640, vh: 360, cds: null, mh: 100, xg: 0, luck: 0, body: null });
/** 以速度外插補足延遲，再平滑靠近 */
export function tickMates(w: World, dt: number): void {
  for (const m of w.mates) {
    m.px = m.x; m.py = m.y; m.tx += m.vx * dt; m.ty += m.vy * dt; m.vx *= 0.985; m.vy *= 0.985;
    const k = Math.hypot(m.tx - m.x, m.ty - m.y) > 220 ? 1 : 1 - Math.exp(-12 * dt); m.x += (m.tx - m.x) * k; m.y += (m.ty - m.y) * k;
  }
}
