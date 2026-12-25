/** 符文石的限時增益：借用一組未持有的武器與被動、攻擊範圍；以及被封印被動的到期處理。 */
import { SHRINE } from '../config/biomes';
import { passiveCap, PASSIVE_MAP, PASSIVE_MAX, type PassiveId } from '../config/passives';
import { WEAPONS, WEAPON_MAX } from '../config/weapons';
import type { WeaponInst } from './contracts';
import { bankWeapon, findPassive, findWeapon, newWeapon, refreshStats } from './progression';
import type { World } from './world';

const top = (l: readonly { level: number; temp?: boolean }[]): number => l.reduce((m, x) => (x.temp ? m : Math.max(m, x.level)), 1);
/** 清掉一把武器在場上的投射物、區域與召喚物 */
export function clearWeapon(w: World, i: WeaponInst): void {
  for (const p of w.projectiles.live) if (p.src === i) p.alive = false;
  for (const z of w.zones.live) if (z.src === i) z.alive = false;
  for (let k = w.companions.length - 1; k >= 0; k--) if (w.companions[k].src === i) w.companions.splice(k, 1);
}
/** 借用：雙方都尚未持有的「武器＋突破被動」。等級＝目前最高的武器等級與被動等級（有上限的被動以上限為準）；達進化門檻時直接以超武形態出借 */
export function grantLoan(w: World): string | null {
  endLoan(w);
  const pool = WEAPONS.filter((d) => d.evo.passive && d.evo.passive !== 'undying_oath' && !findWeapon(w, d.id) && !w.consumed.has(d.id) && !findPassive(w, d.evo.passive));
  if (!pool.length) return null;
  const d = pool[w.rng.int(pool.length)], pid = d.evo.passive as PassiveId, lw = top(w.weapons), lp = Math.min(passiveCap(pid), top(w.passives));
  const i = newWeapon(w, d.id); i.level = lw; i.temp = true; i.evolved = lw >= WEAPON_MAX;
  w.weapons.push(i); w.passives.push({ id: pid, level: lp, temp: true });
  w.loan = { until: w.time + SHRINE.dur, wid: d.id, pid }; refreshStats(w);
  return `借得 ${i.evolved ? d.evo.name : d.name}（${lw > WEAPON_MAX ? `超限 +${lw - WEAPON_MAX}` : `Lv.${lw}`}）與 ${PASSIVE_MAP[pid].name}（${lp > PASSIVE_MAX ? `超限 +${lp - PASSIVE_MAX}` : `Lv.${lp}`}）${SHRINE.dur} 秒`;
}
/** 歸還借用武器；into 有值時把傷害併入正式取得的同一把 */
export function returnWeapon(w: World, into?: WeaponInst): void {
  const k = w.weapons.findIndex((x) => x.temp); if (k < 0) return;
  const i = w.weapons[k]; w.weapons.splice(k, 1); clearWeapon(w, i);
  for (const e of w.enemies.live) { if (e.burnSrc === i) e.burnSrc = null; if (e.poisonSrc === i) e.poisonSrc = null; if (e.bleedSrc === i) e.bleedSrc = null; if (e.shoveSrc === i) e.shoveSrc = null; }
  if (into) { into.dmgDone += i.dmgDone; into.kills += i.kills; into.bossDmg += i.bossDmg; } else bankWeapon(w, i);
}
export function returnPassive(w: World): void { const k = w.passives.findIndex((x) => x.temp); if (k >= 0) w.passives.splice(k, 1); }
export function endLoan(w: World): void { if (!w.loan) return; w.loan = null; returnWeapon(w); returnPassive(w); refreshStats(w); }
export function updateBoons(w: World): void {
  if (w.loan && w.time >= w.loan.until) endLoan(w);
  if (w.wideT && w.time >= w.wideT) { w.wideT = 0; refreshStats(w); }
  if (w.offT && w.time >= w.offT) { w.offT = 0; refreshStats(w); }
}
