/** 灰血：BossRuntime.grey 為 0＝沒有、-1＝目前是紅血、>0＝灰血階段剩餘秒數；gf＝灰血佔整條的比例（從右往左）。 */
import { GREY } from '../config/bosses';
import { schoolOf } from '../config/schools';
import type { BossRuntime, Enemy } from './contracts';
import { loadParse } from './pvpRules';
import { emit, type World } from './world';

const extra = (ws: readonly { id: string }[], ps: readonly { id: string }[]): number => ws.filter((x) => schoolOf(x.id) === 'blight').length * GREY.perWeapon + ps.filter((x) => schoolOf(x.id) === 'blight').length * GREY.perPassive;
/** 灰血階段的長度；合作取全隊最長的一位 */
export function greySpan(w: World): number { let k = extra(w.weapons, w.passives); for (const m of w.mates) if (m.load) { const L = loadParse(m.load); k = Math.max(k, extra(L.w, L.p)); } return GREY.time + k; }
export const inGrey = (e: Enemy): boolean => (e.bossRt?.grey ?? 0) > 0;
/** 灰血階段受傷：灰血往左長；佔滿整條時生命歸零 */
export function greyFill(e: Enemy, dmg: number): void { const rt = e.bossRt!; rt.gf = Math.min(1, rt.gf + dmg / e.maxHp); e.hp = rt.gf >= 1 ? 0 : 1; }
/** 紅血打空：進入灰血階段。回傳 true＝還沒倒下 */
export function greyStart(w: World, e: Enemy): boolean {
  const rt = e.bossRt; if (!rt || rt.grey === 0) return false;
  if (rt.gf >= 1) { rt.grey = 0; return false; }
  rt.grey = greySpan(w); e.hp = 1; emit(w, 'greyBlood', e.x, e.y, e.boss, 0, 0, 0, rt.def.name); return true;
}
/** 灰血階段倒數；時間到就以剩下的紅血再起 */
export function greyTick(w: World, e: Enemy, rt: BossRuntime, dt: number): void {
  if (rt.grey <= 0 || (rt.grey -= dt) > 0) return;
  rt.grey = -1; e.hp = Math.max(1, e.maxHp * (1 - rt.gf)); emit(w, 'greyEnd', e.x, e.y, e.boss, 0, 0, 0, rt.def.name);
}
