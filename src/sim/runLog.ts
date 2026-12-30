/** 合作結算用的個人紀錄：每一條命的長短、救人、解封、最後一擊。 */
import type { World } from './world';

export interface RunLog { /** 目前這條命從何時開始；倒下時為 −1 */ born: number; lives: number[]; saves: number; seals: number; boss: number; /** 累計「人人都有」的寶箱數 */ all: number; /** 頂替人機或交接前累計的輸出、對王輸出 */ old: [number, number]; /** 全隊最近一位倒下的人死於誰 */ kb?: string }
export const newLog = (): RunLog => ({ born: 0, lives: [], saves: 0, seals: 0, boss: 0, all: 0, old: [0, 0] });
/** 這條命結束（倒下、不滅誓約觸發） */
export function lifeEnd(w: World): void { const L = w.log; if (L.born < 0) return; L.lives.push(Math.max(0, w.time - L.born)); L.born = -1; }
export function lifeStart(w: World): void { w.log.born = w.time; }
/** 送給隊友的統計，順序固定 */
export interface Sum { lv: number; kills: number; chests: number; bosses: number; dmg: number; deaths: number; top: number; bdmg: number; best: number; seals: number; lost: number; saves: number; fast: number; life: number; lives: number }
const KEYS: readonly (keyof Sum)[] = ['lv', 'kills', 'chests', 'bosses', 'dmg', 'deaths', 'top', 'bdmg', 'best', 'seals', 'lost', 'saves', 'fast', 'life', 'lives'];
export function sumOf(w: World): number[] {
  const L = w.log, now = L.born >= 0 ? Math.max(0, w.time - L.born) : -1, l = now >= 0 ? [...L.lives, now] : L.lives; let [dmg, bdmg] = L.old; for (const i of w.weapons) if (!i.temp) { dmg += i.dmgDone; bdmg += i.bossDmg; } for (const r of w.retired) if (!r.loan) { dmg += r.dmg; bdmg += r.bossDmg; }
  const s: Sum = { lv: w.level, kills: w.stats.kills, chests: w.stats.chests, bosses: L.boss, dmg, deaths: L.lives.length, top: w.wave.defeated.reduce((a, b) => Math.max(a, b), -1), bdmg, best: Math.max(0, ...l), seals: L.seals, lost: w.stats.damageTaken, saves: L.saves, fast: L.lives.length ? Math.min(...L.lives) : -1, life: l.reduce((a, b) => a + b, 0), lives: l.length };
  return KEYS.map((k) => Math.round(s[k] * 10) / 10);
}
export const readSum = (l: readonly number[]): Sum => Object.fromEntries(KEYS.map((k, i) => [k, Number(l[i]) || 0])) as unknown as Sum;
