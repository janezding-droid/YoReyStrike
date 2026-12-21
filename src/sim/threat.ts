/** 難度 × 時間 → 敵方當下強度。生成與攻擊一律經由這裡，不直接呼叫原始曲線。 */
import { AGGRO, PLAYER } from '../config/balance';
import { bossHp, clamp, dmgMult, hpMult, spawnRate, spdMult } from './math';
import { minutes, type World } from './world';

export const threatMin = (w: World): number => minutes(w) * w.diff.pace;
export const foeHp = (w: World): number => hpMult(threatMin(w)) * w.diff.hp;
export const foeDmg = (w: World): number => dmgMult(threatMin(w)) * w.diff.dmg;
export const foeSpeed = (w: World): number => spdMult(threatMin(w)) * w.diff.speed;
export const foeSpawnRate = (w: World): number => spawnRate(threatMin(w)) * w.diff.spawn;
/** order 為 0-based；首領序號成長同樣依 pace 放緩 */
export const foeBossHp = (w: World, order: number): number => bossHp(1 + order * w.diff.pace, threatMin(w)) * w.diff.bossHp;
/** 出手頻率倍率（冷卻除以此值） */
export const aggro = (w: World): number => Math.min(AGGRO.atkMax, 1 + AGGRO.atkPerMin * threatMin(w));
/** 預警時間倍率：後期更短；玩家越快越短 */
export const react = (w: World): number => Math.max(AGGRO.reactMin, 1 - AGGRO.reactPerMin * threatMin(w)) * clamp(PLAYER.speed / Math.max(1, w.player.stats.moveSpeed), AGGRO.bootsMin, 1);
/** 敵人韌性：縮短暈眩與緩速 */
export const tenacity = (w: World): number => Math.min(AGGRO.tenMax, AGGRO.tenPerMin * threatMin(w));
export const kbResistBonus = (w: World): number => Math.min(AGGRO.kbMax, AGGRO.kbPerMin * threatMin(w));
