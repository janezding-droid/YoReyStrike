/** 難度 × 時間 → 敵方當下強度。生成與攻擊一律經由這裡，不直接呼叫原始曲線。 */
import { bossHp, dmgMult, hpMult, spawnRate, spdMult } from './math';
import { minutes, type World } from './world';

export const threatMin = (w: World): number => minutes(w) * w.diff.pace;
export const foeHp = (w: World): number => hpMult(threatMin(w)) * w.diff.hp;
export const foeDmg = (w: World): number => dmgMult(threatMin(w)) * w.diff.dmg;
export const foeSpeed = (w: World): number => spdMult(threatMin(w)) * w.diff.speed;
export const foeSpawnRate = (w: World): number => spawnRate(threatMin(w)) * w.diff.spawn;
/** order 為 0-based；首領序號成長同樣依 pace 放緩 */
export const foeBossHp = (w: World, order: number): number => bossHp(1 + order * w.diff.pace, threatMin(w)) * w.diff.bossHp;
