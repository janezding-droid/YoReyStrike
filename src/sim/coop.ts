/**
 * 合作模式的共用部分：帶隊者負責敵人的行動與生死，其他人的畫面是副本；傷害、命中判定與撿拾由各自的裝置決定。
 * 帶隊端在 coopHost.ts，跟隨端在 coopGuest.ts，網路收送在 ui/coopGame.ts。
 */
import { COOP } from '../config/coop';
import { fxMul } from '../config/multiFx';
import { PVP } from '../config/pvp';
import { PLAYER } from '../config/balance';
import { LEGENDS } from '../config/legends';
import type { Enemy, Player } from './contracts';
import { newMate, tickMates, type Mate } from './mates';
import { resolveMap, sep } from './movement';
import { clearWeapon } from './boons';
import { addXp } from './progression';
import type { BotRec } from './bots';
import { lifeEnd, lifeStart } from './runLog';
import { emit, type World } from './world';

export interface CoopSim {
  side: number; /** 目前在線的真人數（含自己）；強度用的人數（人機打折） */ active: number; pow: number; /** 人機的交接資料；半路加入、還沒領到補給；已通關 */ bots: BotRec[]; fresh: boolean; won: boolean; down: boolean; /** 累計倒下次數 */ downs: number; /** 倒下時：被救的進度（秒）；倒下當下每位隊友累計的經驗 */ res: number; xp0: number[]; warpT: number;
  /** 是否由我帶隊；任期（換人接手就加一）；目前帶隊的座位 */ lead: boolean; term: number; leadSide: number;
  /** 正在暫停、選牌或開箱：不出手、不移動、不會被攻擊 */ hold: boolean; /** 沒有任何人能行動：整個戰場凍結 */ frozen: boolean;
  speed: number; /** 全隊最高幸運 */ luck: number; /** 接下來幾個寶箱的獎數（全隊相同） */ tiers: (1 | 3 | 5)[];
  /** 帶隊端代替隊友思考時，暫存真正的自己；cur：目前代替的座位 */ me: Player | null; cur: number;
}
export const newCoop = (side: number): CoopSim => ({ side, active: 1, pow: 1, bots: [], fresh: false, won: false, down: false, downs: 0, res: 0, xp0: [], warpT: 0, lead: side === 0, term: side === 0 ? 1 : 0, leadSide: 0, hold: false, frozen: false, speed: 1, luck: 0, tiers: [], me: null, cur: side });
/** 事件：to＝−1 為全隊 */
export interface CoopMsg { to: number; d: CoopEvent }
export type CoopEvent = { k: string } & Record<string, unknown>;
/** 待送出的事件與跟隨端的暫存；不存檔 */
export interface CoopRt { out: CoopMsg[]; /** 帶隊端：待清除的敵方攻擊 [uid, 種類] */ wipe: [number, number][]; kills: number[]; /** 跟隨端：未送出的傷害、已送出待確認的批次、宣告擊殺、控場、擊退 */ dmg: Map<number, number>; pend: { q: number; m: Map<number, number> }[]; q: number; claim: number[]; cc: number[]; kb: Map<number, [number, number]>; dead: Map<number, number>; want: Set<number>; pid: number; evAt: number }
const RT = new WeakMap<World, CoopRt>();
export function rtOf(w: World): CoopRt { let r = RT.get(w); if (!r) RT.set(w, (r = { out: [], wipe: [], kills: [], dmg: new Map(), pend: [], q: 0, claim: [], cc: [], kb: new Map(), dead: new Map(), want: new Set(), pid: 0, evAt: 0 })); return r; }
export function say(w: World, d: CoopEvent, to = -1): void { if (w.coop) rtOf(w).out.push({ to, d }); }
/** 合作：把空間禁制傳給隊友的格式 */
export const packWalls = (w: World): number[][] => w.map.seals.map((o) => [Math.round(o.x * 10) / 10, Math.round(o.y * 10) / 10, o.hw, o.hh, o.v]);
export const isGuest = (w: World): boolean => w.coop !== null && !w.coop.lead;
export const bossScale = (w: World): number => (w.pvp || w.host?.pvp ? ((w.host ?? w).pvp?.mode !== 'team' ? PVP.bossHp : crowd(w)) : w.coop ? crowd(w) : 1);
/** 合作與 NvN：首領與傳奇的生命＝人數倍；人數含人機，NvN 只算自己這一隊 */
const crowd = (w: World): number => w.mates.length + 1;
/** 精英的生命＝1＋每人 hpPer */
export const eliteScale = (w: World): number => 1 + COOP.hpPer * (w.mates.length + 1);
export const spawnScale = (w: World): number => (w.coop ? 1 + COOP.spawn * (w.coop.pow - 1) : 1);
export const mobHpScale = (w: World): number => { const n = w.coop ? w.coop.pow - 1 : 0; return 1 + (COOP.mobHp * n + COOP.mobHp2 * n * n) * ramp(w); };
export const foeDmgScale = (w: World): number => (w.coop ? 1 + COOP.foeDmg * (w.coop.pow - 1) * ramp(w) : 1);
const ramp = (w: World): number => COOP.ramp0 + (1 - COOP.ramp0) * Math.min(1, w.time / 60 / COOP.rampMin);
export const capOf = (w: World): number => (w.coop ? Math.min(COOP.capTop, Math.round(w.diff.cap * Math.min(COOP.capMax, 1 + COOP.cap * (w.coop.pow - 1)))) : w.diff.cap);
/** 救援需要的秒數與半徑（受多人增益影響） */
export const reviveSec = (w: World): number => COOP.reviveSec * fxMul(w.fx, 'rtime');
export const reviveR = (w: World): number => COOP.reviveR * fxMul(w.fx, 'rrange');
/** 自己現在能不能行動 */
export const idle = (w: World): boolean => { const c = w.coop; return !!c && (c.down || c.hold || w.phase !== 'playing'); };
export const canAct = (m: Mate): boolean => !m.down && !m.hold;
export const mateOf = (w: World, side: number): Mate | undefined => w.mates.find((m) => m.side === side);
export function addMate(w: World, side: number, name: string, x: number, y: number): Mate { const o = mateOf(w, side); if (o) return o; const m = newMate(side, name, x, y); w.mates.push(m); return m; }
export const nameOf = (w: World, side: number): string => mateOf(w, side)?.name ?? '你';
/** 某座位目前的位置（自己或隊友） */
const at = { x: 0, y: 0 };
export function seatPos(w: World, side: number): { x: number; y: number } { const c = w.coop, m = c && side !== c.side && side >= 0 ? mateOf(w, side) : undefined, p = m ?? c?.me ?? w.player; at.x = p.x; at.y = p.y; return at; }

/** 生命歸零：不結束遊戲，等隊友救援。所有武器與它們留在場上的東西一起停掉，直到復活 */
export function coopDown(w: World): void {
  const c = w.coop!, p = w.player; if (c.down) return; c.down = true; c.downs++; c.res = 0; c.xp0 = []; for (const m of w.mates) if (!m.down) c.xp0[m.side] = m.xg;
  if (w.pvp) w.pvp.deaths++; // NvN：決鬥前倒下一樣扣自己的分
  for (const i of w.weapons) clearWeapon(w, i); for (const e of w.enemies.live) e.burnT = e.poisonT = e.bleedT = 0;
  lifeEnd(w); w.log.kb = w.stats.killer; say(w, { k: 'fell', by: w.stats.killer }); p.hp = 0; p.moving = false; p.pushX = p.pushY = 0; emit(w, 'coop', p.x, p.y, 0);
}
/** 倒下期間該補的經驗：站著的人裡拿到最少的那一份 */
export function reviveGain(w: World, xp0: readonly number[], side: number): number { const c = w.coop!; let g = Infinity; if (!c.down && side !== c.side && xp0[c.side] != null) g = Math.max(0, w.stats.xpGained - xp0[c.side]); for (const m of w.mates) if (m.side !== side && !m.down && xp0[m.side] != null) g = Math.min(g, Math.max(0, m.xg - xp0[m.side])); return Number.isFinite(g) ? g : 0; }
/** 復活：補上倒下期間的經驗（目前站著的隊友裡，這段時間拿到最少的那一份） */
export function coopRevive(w: World, hp: number, by = '', kind = 1): void {
  const c = w.coop!, p = w.player; if (!c.down) return; c.down = false; c.res = 0; p.hp = Math.max(1, Math.min(p.stats.maxHp, hp)); p.iframe = p.shotT = p.blueT = COOP.reviveIframe; p.plagueT = p.stunT = 0; lifeStart(w);
  const g = reviveGain(w, c.xp0, c.side); c.xp0 = []; if (g > 0) addXp(w, g);
  emit(w, 'coop', p.x, p.y, kind, 0, 0, 0, by);
}
/** 倒下的人自己計算被救進度：圈內有人就前進（兩人快一倍），圈內的人都在選牌或暫停就停住，沒人才倒退 */
function rescue(w: World, dt: number): void {
  const c = w.coop!, p = w.player, d = (m: Mate): number => Math.hypot(m.x - p.x, m.y - p.y), near = w.mates.filter((m) => !m.down && d(m) <= reviveR(w)), act = near.filter((m) => !m.hold).sort((a, b) => d(a) - d(b));
  if (!near.length) { c.res = Math.max(0, c.res - dt * COOP.reviveBack); return; } if (!act.length) return;
  if ((c.res += dt * Math.min(COOP.reviveMax, act.length)) < reviveSec(w)) return;
  // 離得最近的人分出一半目前生命
  const m = act[0]; say(w, { k: 'gave' }, m.side); coopRevive(w, m.hp * m.mh * COOP.share, m.name);
}
/** 我救起了隊友：付出一半目前生命 */
export function coopGave(w: World, name: string): void { const p = w.player; if (w.coop!.down) return; p.hp = Math.max(1, p.hp * (1 - COOP.share)); p.iframe = p.shotT = p.blueT = Math.max(p.iframe, 1); w.log.saves++; emit(w, 'coop', p.x, p.y, 2, 0, 0, 0, name); }
/** 隊友的不滅誓約圓滿觸發：倒下的復活，站著的回滿血 */
export function coopBless(w: World, name: string): void { const p = w.player; if (w.coop!.down) coopRevive(w, p.stats.maxHp, name, 5); else { p.hp = p.stats.maxHp; emit(w, 'coop', p.x, p.y, 5, 0, 0, 0, name); } }
/** 場上有交戰中的地方傳奇，且出場已超過時限 */
const legendLock = (w: World): string => { for (const e of w.enemies.live) { const L = e.alive ? e.bossRt?.lg : null; if (L && L.fight && w.time - L.born > COOP.legendWarp) return LEGENDS[L.i].name; } return ''; };
export function moveSelf(w: World, x: number, y: number, r: number, a: number): void {
  const p = w.player, x0 = p.x, y0 = p.y; resolveMap(w.map, x + Math.cos(a) * r, y + Math.sin(a) * r, PLAYER.radius + 2); p.x = p.px = sep.x; p.y = p.py = sep.y; p.pushX = p.pushY = 0; p.iframe = Math.max(p.iframe, 1); p.shotT = Math.max(p.shotT, 1);
  for (const q of w.companions) { q.x = q.px = p.x; q.y = q.py = p.y; q.targetIdx = -1; q.state = 0; } emit(w, 'warp', x0, y0, p.x, p.y);
}
/** 傳送到隊友身旁；回傳不能傳送的原因 */
export function coopWarp(w: World, side: number): string {
  const c = w.coop!, m = mateOf(w, side), L = legendLock(w); if (!m) return '隊友不在線上'; if (c.down) return '倒下時不能傳送'; if (m.down) return '不能傳送到倒下的隊友身旁'; if (w.field.lock) return '空間行者的結界內不能傳送'; if (w.field.lawEnd.length) return '五大法則異常，暫時不能傳送';
  if (L) return `${L} 出場已超過 ${COOP.legendWarp} 秒，不能傳送`; if (c.warpT > 0) return `${Math.ceil(c.warpT)} 秒後可再傳送`;
  moveSelf(w, m.x, m.y, COOP.warpR, w.rng.angle()); c.warpT = COOP.warpCd; return '';
}
/** 跟上隊伍的時間；離開太久再回來，等級補到隊友平均的一定比例 */
export function coopCatchUp(w: World, t: number, avgLv: number): void {
  const d = t - w.time; if (Math.abs(d) < COOP.lag) return; w.time = t; if (w.log.born >= 0) w.log.born += d; if (d < 45 || w.coop!.fresh) return;
  const want = Math.floor(avgLv * COOP.catchLv); for (let i = 0; i < 80 && w.level < want; i++) addXp(w, w.xpNext - w.xp + 0.01);
}
/** 每 tick：隊友移動、救援、傳送冷卻 */
export function updateCoop(w: World, dt: number): void {
  const c = w.coop!; tickMates(w, dt); if (c.warpT > 0) c.warpT -= dt; if (c.down) rescue(w, dt);
}
/** 副本使用的網路狀態 */
export interface NetEnemy { x: number; y: number; vx: number; vy: number; hp: number; seen: number; st: number; sl: number }
export const findUid = (w: World, uid: number): Enemy | null => { for (const e of w.enemies.live) if (e.alive && e.uid === uid) return e; return null; };
