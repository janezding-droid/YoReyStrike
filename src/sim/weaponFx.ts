/** 武器特殊效果的數值清單：增幅、控場、附加傷害都列出，供選牌、圖鑑與暫停頁共用。 */
import { WEAPON_MAX, type WeaponDef } from '../config/weapons';
import type { WStat } from './contracts';

export interface FxLine { label: string; v: number; text: string }
type Kind = 'dmg' | 'pct' | 'inv' | 'num' | 'sec' | 'mul' | 'px';
/** dmg＝以每擊傷害換算；pct＝百分比；inv＝1−值（緩速） */
const P: Record<string, [string, Kind]> = {
  haste: ['自身攻速', 'pct'], crit: ['自身暴擊率', 'pct'], auraHaste: ['自身攻速', 'pct'], auraCrit: ['自身暴擊率', 'pct'],
  vuln: ['敵人易傷', 'pct'], mark: ['標記易傷', 'pct'], brittle: ['冰凍易傷', 'pct'], shockVuln: ['感電易傷', 'pct'],
  slow: ['敵人緩速', 'inv'], shotSlow: ['敵彈減速', 'inv'], stun: ['暈眩', 'sec'], silence: ['沉默弓手', 'sec'], pull: ['拉扯力', 'num'],
  shred: ['破甲', 'num'], shredMax: ['破甲上限', 'num'], leech: ['吸血值', 'num'], reflect: ['反彈傷害', 'dmg'],
  bleed: ['每層流血／秒', 'dmg'], burn: ['燃燒／秒', 'dmg'], stack: ['每層瘟疫／秒', 'dmg'], stackMax: ['瘟疫層數上限', 'num'],
  record: ['記錄比例', 'pct'], recordCap: ['記錄傷害上限', 'dmg'], rest: ['重新充能', 'sec'],
  waveDmg: ['劍波傷害', 'dmg'], pulseDmg: ['震波傷害', 'dmg'], pulseCd: ['震波間隔', 'sec'], blast: ['爆裂傷害', 'dmg'], blastR: ['爆裂半徑', 'px'],
  shockDmg: ['感電傷害', 'dmg'], implode: ['內爆傷害', 'dmg'], scorch: ['焦土傷害', 'dmg'], netDmg: ['鎖網傷害', 'dmg'], netDur: ['鎖網持續', 'sec'],
  gate: ['處決門檻', 'pct'], exec: ['處決倍率', 'mul'], outer: ['外圈斬波', 'dmg'], refund: ['處決返還冷卻', 'pct'],
  rollDmg: ['滾動傷害', 'dmg'], interrupt: ['對衝鋒敵人', 'mul'], wall: ['撞牆傷害', 'dmg'], split: ['分裂數', 'num'], bitDmg: ['碎星傷害', 'dmg'], shardDmg: ['冰錐傷害', 'dmg'],
  big: ['對首領與菁英', 'mul'], cross: ['十字斬傷害', 'dmg'], splash: ['濺射傷害', 'dmg'], low: ['殘血最多增傷', 'pct'], vengeCd: ['受傷反擊間隔', 'sec'],
  ramp: ['每次遞增', 'pct'], rampMax: ['遞增上限', 'pct'], rush: ['衝刺增傷（依移速）', 'pct'], skewer: ['每貫穿一名增傷', 'pct'], skewerMax: ['貫穿增傷上限', 'pct'], focus: ['連劈遞增', 'pct'], shots: ['每次射擊', 'num'],
  soulHold: ['囚魂：雙生復活倒數延長', 'sec'], perBoss: ['每位首領分出提燈', 'num'], bossSplit: ['打中首領裂出幽火', 'num'], bossSplitDmg: ['裂出幽火傷害', 'dmg'],
  catchCd: ['接住縮短冷卻', 'pct'], back: ['回程傷害', 'mul'], close: ['貼身最多增傷', 'pct'], finisher: ['第三拳', 'mul'], meteors: ['隕星數', 'num'], meteorDmg: ['隕星傷害', 'dmg'], thrust: ['刺擊倍率', 'mul'],
  after: ['第二波衝擊', 'dmg'], minis: ['小劍數', 'num'], miniDmg: ['小劍傷害', 'dmg'], charge: ['每攔一彈光刃增傷', 'pct'], chargeMax: ['蓄能上限', 'num'], link: ['光壁傷害', 'dmg'], wallSlow: ['光壁拖慢精英', 'inv'], pin: ['定身', 'sec'], bossSlow: ['首領緩速', 'inv'],
  hops: ['咒印轉移次數', 'num'], spread: ['傳染數', 'num'], spreadDmg: ['傳染傷害', 'pct'], rays: ['折射目標數', 'num'], songHaste: ['高潮：全武器攻速', 'pct'], songCrit: ['高潮：全武器暴擊', 'pct'], songDur: ['高潮持續', 'sec'],
  nova: ['消失爆發', 'dmg'], alpha: ['狼王傷害', 'mul'], cap: ['同場上限', 'num'], brood: ['小蜘蛛數', 'num'], broodDmg: ['小蜘蛛傷害', 'dmg'], tailDmg: ['軌跡傷害', 'dmg'], trailDmg: ['毒跡傷害', 'dmg'], cost: ['每次消耗生命', 'pct'], legion: ['英靈數', 'num'],
};
const num = (v: number): string => (Math.abs(v) >= 100 ? v.toFixed(0) : Math.abs(v - Math.round(v)) < 1e-6 ? String(Math.round(v)) : v.toFixed(Math.abs(v) < 1 ? 2 : 1));
const pct = (v: number): string => `${(v * 100).toFixed(1).replace(/\.0$/, '')}%`;
/** 不屈王旗的成長倍率：超出 Lv.5 的每一級都擴大範圍與加成（有上限） */
export function bannerGrowth(i: { level: number; p: Record<string, number> }): { r: number; buff: number } {
  const over = Math.max(0, i.level - WEAPON_MAX);
  return { r: 1 + Math.min(i.p.growRMax ?? 0, over * (i.p.growR ?? 0)), buff: 1 + Math.min(i.p.growBuffMax ?? 0, over * (i.p.growBuff ?? 0)) };
}
export function weaponFx(d: WeaponDef, level: number, s: WStat, p: Record<string, number>): FxLine[] {
  const out: FxLine[] = [], g = d.id === 'cursed_banner' && p.follow ? bannerGrowth({ level, p }) : null;
  for (const k of Object.keys(P)) {
    let v = p[k]; if (!v) continue;
    const [label, kind] = P[k];
    if (g && (k === 'haste' || k === 'crit' || k === 'vuln')) v *= g.buff;
    if (kind === 'dmg') v *= s.dmg; else if (kind === 'inv') v = 1 - v;
    out.push({ label, v, text: kind === 'pct' || kind === 'inv' ? pct(v) : kind === 'sec' ? `${num(v)} 秒` : kind === 'mul' ? `×${num(v)}` : num(v) });
  }
  if (g) out.unshift({ label: '領域半徑', v: s.radius * g.r, text: num(s.radius * g.r) });
  return out;
}
