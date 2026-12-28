/**
 * 被動與祝福的升級數值，兩層顯示：
 * 上方＝把目前數值當 100%，這一級實際多多少；下方＝和「完全沒有這個被動」相比，升級前 → 升級後的累計增益。
 * 一律由遊戲實際使用的公式算出，改平衡時文字不會過時。
 */
import { BLINK, EX_CAP, GROWTH, PLAYER, SUSTAIN, TRAITS, type Cap } from '../config/balance';
import { BLESSING_MAP, OATH_FULL, type ExKey, type PassiveId, type RawBonus } from '../config/passives';
import { schoolOf } from '../config/schools';
import type { Choice } from '../sim/contracts';
import { areaMult, capCurve, diminish, mitigate, moveSpeed } from '../sim/math';
import type { World } from '../sim/world';
import { passiveRawAt } from './statDetail';

type Key = keyof RawBonus;
/** mul＝總倍率（1＝沒有加成）；pct＝機率或比例；num＝固定數值 */
interface Gain { label: string; kind: 'mul' | 'pct' | 'num'; f: (v: number, w: World) => number; sign?: '−'; tail?: (v: number) => string }
const G = GROWTH.raw, knee = GROWTH.ex as Record<string, number>, caps = EX_CAP as unknown as Record<string, Cap>;
const grow = (label: string, k: keyof typeof G): Gain => ({ label, kind: 'mul', f: (v) => 1 + diminish(v, G[k]) });
const ex = (label: string, k: ExKey): Gain => ({ label, kind: 'mul', f: (v) => 1 + diminish(v, knee[k]) });
const odds = (label: string, k: ExKey, sign?: '−'): Gain => ({ label, kind: 'pct', f: (v) => capCurve(v, caps[k]), sign });
const summons = (w: World): number => w.weapons.filter((i) => schoolOf(i.id) === 'summon').length;
const kinds = (w: World): number => w.weapons.length + w.passives.length;
export const GAINS: Record<Key, Gain> = {
  dmg: grow('全部傷害', 'dmg'), hp: grow('最大生命', 'hp'), haste: grow('攻擊速度', 'haste'), xp: grow('經驗獲取', 'xp'), bossDmg: grow('對首領與菁英傷害', 'bossDmg'), exec: grow('對低血量敵人傷害', 'exec'), rage: grow('瀕死時傷害', 'rage'),
  projSpeed: { label: '投射物速度', kind: 'mul', f: (v) => 1 + Math.min(1, v) }, dur: { label: '持續時間', kind: 'mul', f: (v) => 1 + Math.min(2, v) }, kb: { label: '擊退力', kind: 'mul', f: (v) => 1 + Math.min(2, v) },
  move: { label: '移動速度', kind: 'mul', f: (v) => moveSpeed(1, v) }, area: { label: '攻擊範圍', kind: 'mul', f: areaMult },
  crit: { label: '暴擊率', kind: 'pct', f: (v) => PLAYER.critRate + v },
  dodge: { label: '閃避率', kind: 'pct', f: (v) => capCurve(v, TRAITS.dodge) }, tough: { label: '受控時間', kind: 'pct', sign: '−', f: (v) => capCurve(v, TRAITS.tough) },
  armor: { label: '護甲', kind: 'num', f: (v) => capCurve(v, SUSTAIN.armor), tail: (v) => `（減傷 ${((1 - mitigate(1e4, v) / 1e4) * 100).toFixed(1)}%）` },
  leech: { label: '每次吸血', kind: 'num', f: (v, w) => capCurve(v, SUSTAIN.leech) * w.diff.heal }, regen: { label: '每秒回復生命', kind: 'num', f: (v, w) => capCurve(v, SUSTAIN.regenFlat) * w.diff.heal },
  regenPct: { label: '每秒回復最大生命', kind: 'pct', f: (v, w) => capCurve(v, SUSTAIN.regenPct) * w.diff.heal },
  amount: { label: '武器數量', kind: 'num', f: (v) => v }, pierce: { label: '穿透', kind: 'num', f: (v) => v }, luck: { label: '幸運', kind: 'num', f: (v) => diminish(v, G.luck) }, minionCount: { label: '召喚數量', kind: 'num', f: (v) => v },
  far: ex('最遠距離時傷害', 'far'), combo: ex('擊殺全額時攻速', 'combo'), heft: ex('長冷卻武器傷害', 'heft'), fresh: ex('對高血量敵人傷害', 'fresh'), dot: ex('持續傷害', 'dot'), vulnAmp: ex('對弱化敵人傷害', 'vulnAmp'), minion: ex('召喚武器傷害', 'minion'), minionHaste: ex('召喚武器攻速', 'minionHaste'),
  echo: odds('再出手機率', 'echo'), pen: odds('無視護甲', 'pen'), barrier: odds('護壁（最大生命）', 'barrier'), blast: odds('屍爆機率', 'blast'), soul: odds('殘魂機率', 'soul'), weaken: odds('受到的撞擊傷害', 'weaken', '−'),
  parry: { label: '攔截額度', kind: 'mul', f: (v) => 1 + capCurve(v, caps.parry) }, setPower: { label: '湊件效果', kind: 'mul', f: (v) => 1 + capCurve(v, caps.setPower) },
  share: { label: '承受傷害', kind: 'pct', sign: '−', f: (v, w) => capCurve(v * Math.max(1, summons(w)), caps.share) },
  collect: { label: '收藏傷害', kind: 'mul', f: (v, w) => 1 + v * kinds(w) },
  undying: { label: '圓滿進度', kind: 'num', f: (v) => v, tail: (v) => (v >= OATH_FULL ? '（圓滿，可復活）' : `／${OATH_FULL}`) },
};
/** 兩位有效數字（100 以上取整數） */
export const sig2 = (v: number): string => { const a = Math.abs(v); return a >= 100 ? a.toFixed(0) : a < 0.005 ? '0' : String(Number(a.toPrecision(2))); };
/** 累計欄位：固定一位小數，太小時補到看得出差別 */
const pc1 = (v: number): string => `${(v * 100).toFixed(Math.abs(v) < 0.01 && v !== 0 ? 3 : 1).replace(/\.0+$/, '')}%`;
const n1 = (v: number): string => (Math.abs(v - Math.round(v)) < 1e-6 ? String(Math.round(v)) : v.toFixed(Math.abs(v) < 10 ? 2 : 1));
export interface GainLine { label: string; /** 這一級的實際增幅 */ up: string; now: string; next: string }
/** 某選項的兩層數值；選牌時尚未套用、列出獎勵時已套用，都由目前累積值回推 */
export function gainLines(w: World, c: Choice): GainLine[] {
  if (c.kind !== 'passive' && c.kind !== 'blessing') return [];
  const at = (lv: number): Partial<RawBonus> => { if (c.kind === 'passive') return passiveRawAt(c.id as PassiveId, lv); const g: Partial<RawBonus> = {}, b = BLESSING_MAP[c.id].give; for (const k of Object.keys(b) as Key[]) g[k] = b[k]! * lv; return g; };
  const own = c.kind === 'passive' ? w.passives.find((p) => p.id === c.id && !p.temp)?.level ?? 0 : w.blessings.get(c.id) ?? 0, cur = at(own), a = at(c.toLevel - 1), b = at(c.toLevel), out: GainLine[] = [];
  for (const k of Object.keys(b) as Key[]) {
    if ((b[k] ?? 0) === (a[k] ?? 0)) continue; const g = GAINS[k], rest = Math.max(0, w.raw[k] - (cur[k] ?? 0)), v = [0, a[k] ?? 0, b[k] ?? 0].map((x) => g.f(rest + x, w));
    const s = g.sign ?? '+';
    if (g.kind === 'mul') out.push({ label: g.label, up: `${s}${sig2((v[2] / v[1] - 1) * 100)}%`, now: pc1(v[1] / v[0]), next: pc1(v[2] / v[0]) });
    else if (g.kind === 'pct') out.push({ label: g.label, up: `${s}${sig2((v[2] - v[1]) * 100)}%`, now: `${s}${pc1(v[1] - v[0])}`, next: `${s}${pc1(v[2] - v[0])}` });
    else out.push({ label: g.label, up: `${s}${sig2(v[2] - v[1])}`, now: n1(v[1] - v[0]), next: n1(v[2] - v[0]) + (g.tail ? g.tail(k === 'armor' ? v[2] : v[2] - v[0]) : '') });
  }
  if (c.id === 'swift_boots' && c.kind === 'passive') { const n = (lv: number): number => BLINK.boots.filter((q) => lv >= q).length; if (n(c.toLevel) > n(c.toLevel - 1)) out.push({ label: '閃現存量上限', up: '+1', now: String(BLINK.max + n(c.toLevel - 1)), next: String(BLINK.max + n(c.toLevel)) }); }
  return out;
}
export const gainText = (l: GainLine[]): string => l.map((x) => `${x.up} ${x.label}`).join('、');
