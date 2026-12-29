/** 難度 × 時間 → 敵方當下強度。生成與攻擊一律經由這裡，不直接呼叫原始曲線。 */
import { foeDmgScale } from './coop';
import { rankOf } from '../config/bosses';
import { AGGRO, BOSS_PRESS, PLAYER } from '../config/balance';
import { bossHp, clamp, dmgMult, hpMult, spawnRate, spdMult } from './math';
import { minutes, type World } from './world';

export const threatMin = (w: World): number => minutes(w) * w.diff.pace;
export const foeHp = (w: World): number => hpMult(threatMin(w)) * w.diff.hp;
export const foeDmg = (w: World): number => dmgMult(threatMin(w)) * w.diff.dmg * foeDmgScale(w);
export const foeSpeed = (w: World): number => spdMult(threatMin(w)) * w.diff.speed;
export const foeSpawnRate = (w: World): number => spawnRate(threatMin(w)) * w.diff.spawn;
/** order 為 0-based；首領序號成長同樣依 pace 放緩 */
export const foeBossHp = (w: World, order: number): number => bossHp(1 + rankOf(order) * w.diff.pace, threatMin(w)) * w.diff.bossHp;
/** 首領攻勢升級量 0..max */
export const press = (w: World): number => Math.min(BOSS_PRESS.max, BOSS_PRESS.perMin * threatMin(w));
/** 首領攻勢從開局到全強度的進度 0..1：讓前幾位首領留有學習空間 */
export const bossRamp = (w: World): number => clamp((threatMin(w) - BOSS_PRESS.rampFrom) / (BOSS_PRESS.rampTo - BOSS_PRESS.rampFrom), 0, 1);
/** 由開局折扣過渡到 1 */
export const eased = (w: World, from: number): number => from + (1 - from) * bossRamp(w);
/** 出手頻率倍率（冷卻除以此值） */
export const aggro = (w: World): number => Math.min(AGGRO.atkMax, 1 + AGGRO.atkPerMin * threatMin(w));
/** 預警時間倍率：後期更短；玩家越快越短 */
export const react = (w: World): number => Math.max(AGGRO.reactMin, 1 - AGGRO.reactPerMin * threatMin(w)) * clamp(PLAYER.speed / Math.max(1, w.player.stats.moveSpeed), AGGRO.bootsMin, 1);
/** 敵人韌性：縮短暈眩與緩速 */
export const tenacity = (w: World): number => Math.min(AGGRO.tenMax, AGGRO.tenPerMin * threatMin(w));
export const kbResistBonus = (w: World): number => Math.min(AGGRO.kbMax, AGGRO.kbPerMin * threatMin(w));
