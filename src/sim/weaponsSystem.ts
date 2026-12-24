/** 武器排程器：冷卻推進與行為器分派。 */
import type { WeaponId } from '../config/weapons';
import { SHRINE } from '../config/biomes';
import { schoolOf } from '../config/schools';
import { EX_RULE } from '../config/balance';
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
  const list = w.weapons, X = w.player.stats.ex, hasteDt = dt * (1 + w.buffHaste + (w.shrine === 'gale' && w.time < w.shrineT ? SHRINE.haste : 0) + X.combo * Math.min(1, w.stats.streak / EX_RULE.comboFull));
  for (let k = 0; k < list.length; k++) {
    const i = list[k], b = BEHAVIORS[i.id];
    if (i.offUntil && w.time < i.offUntil) continue;
    // 枯竭沙漏：投擲武器時停
    if (w.field.stop > w.time && schoolOf(i.id) === 'throw') continue;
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
