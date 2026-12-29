/** 第二批被動屬性的顯示方式與計算規則。 */
import { EX_CAP, EX_RULE as R, GROWTH, type Cap } from '../config/balance';
import { COOP } from '../config/coop';
import { OATH_COST, OATH_FULL, type ExKey } from '../config/passives';
import { capCurve, diminish } from '../sim/math';
import type { World } from '../sim/world';

interface Info { label: string; raw: (v: number) => string; eff?: (v: number, w: World | null) => string; rule: (w: World | null) => string }
const pc = (v: number, d = 1): string => `${(v * 100).toFixed(d).replace(/\.0$/, '')}%`;
const knee = GROWTH.ex as Record<string, number>, caps = EX_CAP as unknown as Record<string, Cap>;
/** 線性、超過門檻後遞減 */
const lin = (k: ExKey, label: string, what: string): Info => ({ label, raw: (v) => `+${pc(v)}`, eff: (v) => `實際 +${pc(diminish(v, knee[k]))}`, rule: () => `${what}合計 +${pc(knee[k], 0)} 以內線性，之後仍會增加但越疊越少。` });
/** 有上限 */
const asy = (k: ExKey, label: string, what: string, sign = '+'): Info => ({ label, raw: (v) => pc(v), eff: (v) => `實際 ${sign}${pc(capCurve(v, caps[k]))}`, rule: () => `${what}上限 ${pc(caps[k][0], 0)}，對應被動超限 +15（MAX）時剛好到頂；每級增量緩降。` });
export const EX_INFO: Record<ExKey, Info> = {
  far: lin('far', '遠距增傷', `與目標距離超過 ${R.farFrom} 起逐漸提高，距離 ${R.farFrom + R.farSpan} 時達到全額。`),
  combo: lin('combo', '擊殺攻速', `依本局擊殺數比例生效，擊殺 ${R.comboFull} 名時全額，不會中斷。`),
  heft: lin('heft', '長冷卻增傷', `依武器的基礎冷卻比例生效，${R.heftFull} 秒以上為全額。`),
  fresh: lin('fresh', '對滿血敵人傷害', `敵人生命高於 ${pc(R.freshGate, 0)} 時生效（含首領）。`),
  dot: lin('dot', '持續傷害', '只影響燃燒、瘟疫與流血的跳傷。'),
  vulnAmp: lin('vulnAmp', '對弱化敵人傷害', '目標帶有易傷、標記、緩速或凍結時生效。'),
  minion: lin('minion', '召喚武器傷害', '與流派加成相加後，再與全部傷害相乘。'),
  minionHaste: lin('minionHaste', '召喚武器攻速', '與全域攻速相加。'),
  echo: asy('echo', '再出手機率', '出手後立刻再出手一次；冷卻極短的武器不適用。'),
  pen: asy('pen', '無視護甲', '', ''),
  barrier: asy('barrier', '護壁（最大生命）', '每 10 秒補滿一次，與守護流派的護壁相加。', ''),
  parry: asy('parry', '攔截額度', '額度上限與恢復速度一起提高。'),
  blast: asy('blast', '屍爆機率', `爆炸半徑 ${R.blastR}（吃範圍加成），傷害為擊殺武器每擊的 ${pc(R.blastDmg, 0)}，每 ${R.icd} 秒最多一次。`, ''),
  soul: asy('soul', '殘魂機率', `殘魂傷害為擊殺武器每擊的 ${pc(R.soulDmg, 0)}，每 ${R.icd} 秒最多一次。`, ''),
  weaken: asy('weaken', '弱化撞擊傷害', '只影響敵人的近身撞擊，不影響首領招式與飛行物。', '−'),
  setPower: asy('setPower', '湊件效果', '各流派 3／5／7 件、額外增幅、額外效果與奧義的數值都乘上這個倍率。'),
  share: { label: '每把召喚武器減傷', raw: (v) => pc(v), eff: (v, w) => { const n = w ? w.weapons.filter((i) => ['scout_falcon', 'phantom_knight', 'soul_lantern', 'siege_turret', 'raven_swarm', 'frost_wolves', 'bone_legion', 'clock_spider'].includes(i.id)).length : 5; return `${n} 把時 −${pc(capCurve(v * n, caps.share))}`; }, rule: () => `層數 × 召喚武器數，上限 ${pc(caps.share[0], 0)}，與其他減傷相乘。` },
  collect: { label: '收藏增傷（每種）', raw: (v) => `+${pc(v, 2)}`, eff: (v, w) => `目前 ${w ? w.weapons.length + w.passives.length : 20} 種 → +${pc(v * (w ? w.weapons.length + w.passives.length : 20))}`, rule: () => '乘上持有的武器與被動種類數，併入全部傷害計算。' },
  minionCount: { label: '召喚數量', raw: (v) => `+${v}`, rule: () => '加算；超過該武器數量上限時按比例轉成傷害。' },
  undying: { label: '復活', raw: (v) => `${v} 級`, eff: (v) => (v >= OATH_FULL ? '已圓滿：可復活一次' : `尚差 ${OATH_FULL - v} 級`), rule: () => `升到 5+1 級才具備復活。倒下時回復 ${pc(R.reviveHp, 0)} 最大生命並無敵 ${R.reviveIframe} 秒，隨後扣 ${OATH_COST} 級退回 Lv.1，重新進入升級池。未圓滿時倒下不會觸發。合作模式：${COOP.oathMin} 級起倒下時復活自己，圓滿時全隊復活並回滿血，每次扣 ${COOP.oathCost} 級。` },
};
