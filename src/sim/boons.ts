/** 符文石的限時增益：借用一組未持有的武器與被動、體系共鳴。 */
import { SHRINE } from '../config/biomes';
import { PASSIVE_MAP, PASSIVE_MAX, type PassiveId } from '../config/passives';
import { SCHOOLS } from '../config/schools';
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
/** 借用：雙方都尚未持有的「武器＋突破被動」。等級＝目前最高等級 −5（至少 1）；達進化門檻時直接以超武形態出借 */
export function grantLoan(w: World): string | null {
  endLoan(w);
  const pool = WEAPONS.filter((d) => d.evo.passive && d.evo.passive !== 'undying_oath' && !findWeapon(w, d.id) && !w.consumed.has(d.id) && !findPassive(w, d.evo.passive));
  if (!pool.length) return null;
  const d = pool[w.rng.int(pool.length)], pid = d.evo.passive as PassiveId, lw = Math.max(1, top(w.weapons) - SHRINE.loanGap), lp = Math.max(1, top(w.passives) - SHRINE.loanGap);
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
/** 體系共鳴：某流派的三件與五件增益，對全部武器生效 */
export function grantSchool(w: World): string {
  const s = SCHOOLS[w.rng.int(SCHOOLS.length)];
  w.resonance = { id: s.id, lv: Math.max(SHRINE.schoolLv, top(w.weapons) - SHRINE.loanGap), until: w.time + SHRINE.dur }; refreshStats(w);
  return `${s.name}體系共鳴：3 件與 5 件增益對全部武器生效 ${SHRINE.dur} 秒`;
}
export function updateBoons(w: World): void {
  if (w.loan && w.time >= w.loan.until) endLoan(w);
  if (w.resonance && w.time >= w.resonance.until) { w.resonance = null; refreshStats(w); }
}
