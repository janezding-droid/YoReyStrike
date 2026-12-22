/** 武器排程器：冷卻推進與行為器分派。 */
import type { WeaponId } from '../config/weapons';
import type { World } from './world';
import { ARCANE } from './weapons/arcane';
import { MELEE } from './weapons/melee';
import { RANGED } from './weapons/ranged';
import { SUMMONS, updateCompanions } from './weapons/summons';
import type { WeaponBehavior } from './weapons/types';
import { ZONAL } from './weapons/zonal';

export const BEHAVIORS: Record<WeaponId, WeaponBehavior> = { ...MELEE, ...RANGED, ...ZONAL, ...SUMMONS, ...ARCANE };
const RETRY = 0.12;

export function updateWeapons(w: World, dt: number): void {
  const list = w.weapons, hasteDt = dt * (1 + w.buffHaste);
  for (let k = 0; k < list.length; k++) {
    const i = list[k], b = BEHAVIORS[i.id];
    if (b.fire) i.cdT -= hasteDt;
    if (i.id !== 'knight_sword') i.t += dt;
    if (b.fire && i.cdT <= 0) i.cdT = b.fire(w, i) === false ? RETRY : Math.max(i.cdT, -dt) + i.s.cd;
    b.update?.(w, i, dt);
  }
  updateCompanions(w, dt);
}
