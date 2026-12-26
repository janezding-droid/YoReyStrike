/** 武器排程器：冷卻推進與行為器分派。 */
import type { WeaponId } from '../config/weapons';
import { EX_RULE } from '../config/balance';
import { LEGEND_FX } from '../config/legends';
import type { World } from './world';
import { ARCANE } from './weapons/arcane';
import { MELEE } from './weapons/melee';
import { RANGED } from './weapons/ranged';
import { SUMMONS, updateCompanions } from './weapons/summons';
import { PACK2A } from './weapons/pack2a';
import { PACK2B } from './weapons/pack2b';
import type { WeaponBehavior } from './weapons/types';
import { ZONAL } from './weapons/zonal';

export const BEHAVIORS: Record<WeaponId, WeaponBehavior> = { ...MELEE, ...RANGED, ...ZONAL, ...SUMMONS, ...ARCANE, ...PACK2A, ...PACK2B };
const RETRY = 0.12, ECHO = 0.35;

export function updateWeapons(w: World, dt: number): void {
  const K = w.field.dark, slow = K && (w.player.x - K.x) ** 2 + (w.player.y - K.y) ** 2 < K.r * K.r ? LEGEND_FX.night.haste : 1; // 站在黑夜射手的黑暗裡出手變慢
  const list = w.weapons, X = w.player.stats.ex, hasteDt = dt * slow * (1 + w.buffHaste + X.combo * Math.min(1, w.stats.streak / EX_RULE.comboFull));
  for (let k = 0; k < list.length; k++) {
    const i = list[k], b = BEHAVIORS[i.id];
    if (i.offUntil && w.time < i.offUntil) continue;
    if (b.fire) i.cdT -= hasteDt;
    if (i.id !== 'knight_sword') i.t += dt;
    if (b.fire && i.cdT <= 0) {
      const ok = b.fire(w, i) !== false; i.cdT = ok ? Math.max(i.cdT, -dt) + i.s.cd : RETRY;
      // 備用刀匣：立刻再出手一次
      if (ok && X.echo > 0 && i.s.cd > ECHO && w.rng.next() < X.echo) i.cdT = ECHO;
    }
    b.update?.(w, i, dt);
  }
  updateCompanions(w, dt);
}
