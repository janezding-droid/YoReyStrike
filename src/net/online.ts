/**
 * 線上玩家狀態與互動。
 * 狀態放在 stats/online/<pid>（遊戲中每 10 秒更新一次），指令放在 stats/gm/<pid>。
 * 指令只對名字含「定逾」、而且本人在設定裡開啟「接受惡整」的玩家有效：由對方的遊戲自行判斷，不開就不會讀取。
 */
import type { World } from '../sim/world';
import { bossName, tailOf } from '../config/bosses';
import { isLegend, LEGENDS } from '../config/legends';
import { loadCode } from '../sim/pvpRules';
import { ADMIN, get, isAdmin, patch, profile, put, SERVER_TIME, serverOffset, shownName } from './cloud';

export const GM = { target: '定逾', every: 10_000, poll: 2000, fresh: 35_000, menu: 30_000, /** 多久沒操作算離線 */ idle: 300_000 };
export interface OnlineRow { name: string; at: number; mode: string; diff: string; t: number; lv: number; hp: number; mhp: number; k: number; g: string; /** 本人已允許互動 */ gm?: boolean; /** 詳細數值 */ st?: Record<string, string>; /** 上一位擊殺的隨時間首領 */ lb?: string; /** 本局擊殺的地方傳奇 */ kl?: Record<string, number>; /** 不在局內：只有狀態 */ menu?: boolean; /** 停在主選單或暫停畫面超過五分鐘沒有操作 */ idle?: boolean; /** 暫停中 */ pz?: boolean; /** 遊戲版本：兩邊相同才能觀看 */ v?: string; /** 被封印的武器 */ off?: string; sp?: number }
export interface GmCmd { a: 'mob' | 'boss' | 'legend' | 'blink' | 'speed' | 'seal' | 'last' | 'heal' | 'plague' | 'bosslock'; v: number | string; at: number }
/** 測試身分不列入在線清單 */
const me = (): string => (isAdmin() ? ADMIN : shownName());
export const gmTarget = (name = profile().name): boolean => name.includes(GM.target);
export const modeText = (w: World): string => (w.pvp ? '對戰' : w.coop ? '合作' : w.stats.ai ? 'AI' : '單機');
const pc = (v: number): string => `${Math.round(v * 100)}%`;
export function onlineRow(w: World, gm: boolean, speed: number): Omit<OnlineRow, 'at'> {
  const p = w.player, s = p.stats, r: Omit<OnlineRow, 'at'> = { name: me(), mode: modeText(w), diff: w.diff.name, t: Math.round(w.time), lv: w.level, hp: Math.max(0, Math.ceil(p.hp)), mhp: Math.round(s.maxHp), k: w.stats.kills, g: loadCode(w.weapons, w.passives) };
  const lb = w.wave.defeated.filter((k) => !isLegend(k)).at(-1); if (lb !== undefined) r.lb = bossName(lb); r.kl = legendKills(w);
  if (gm) { r.gm = true; r.off = w.weapons.filter((i) => (i.offUntil ?? 0) >= SEALED).map((i) => i.id).join(); }
  r.sp = speed; r.v = __BUILD__; r.st = { 傷害: pc(s.dmgMult), 暴擊率: pc(s.critRate), 攻速: `+${pc(s.haste)}`, 範圍: pc(s.areaMult), 護甲: s.armor.toFixed(0), 減傷: pc(s.cut), 閃避: pc(s.dodge), 移速: s.moveSpeed.toFixed(0), 幸運: s.luck.toFixed(0), 每秒回復: (s.regenFlat + s.regenPct * s.maxHp).toFixed(1), 擊破首領: String(w.stats.bossKills), 場上敵人: String(w.enemies.count) };
  return r;
}
/** 封印武器用的時限：大到不會自然到期，又與燈塔吞噬（1e9）區隔 */
export const SEALED = 5e8;
/** 本局擊殺的封印傳奇（隨時間登場的那幾位算一般首領，不列入） */
export function legendKills(w: World): Record<string, number> { const o: Record<string, number> = {}; for (const n of w.stats.defeated) if (LEGENDS.some((l) => l.name === n)) o[n] = (o[n] ?? 0) + 1; for (const k of w.wave.defeated) if (tailOf(k) >= 0) { const n = bossName(k); if (--o[n] <= 0) delete o[n]; } return o; }
export class Presence {
  private t = 0; private pt = 0; private busy = false; private seen = 0; private primed = false; private mark = ''; private on = false;
  /** 每幀呼叫：w＝null 代表不在局內 */
  update(w: World | null, gm: boolean, speed: number, run: (c: GmCmd) => void, lobby = '主選單', paused = false, last = Date.now()): void {
    const now = Date.now(), idle = now - last > GM.idle, mark = `${paused}${idle}${me()}`; if (mark !== this.mark) { this.mark = mark; this.t = Math.min(this.t, now - GM.menu - 1); } // 狀態一變就更新
    // 不在局內：只更新狀態，間隔較長
    if (!w || w.phase === 'gameover') { if (this.on || now - this.t > GM.menu) { this.on = false; this.t = now; void put(`stats/online/${profile().pid}`, { name: me(), at: SERVER_TIME, menu: true, mode: lobby, v: __BUILD__, ...(idle ? { idle: true } : {}) }); } this.primed = false; return; }
    if (!this.on) { this.on = true; this.t = 0; } if (now - this.t > (gm ? 2500 : GM.every)) { this.t = now; void put(`stats/online/${profile().pid}`, { ...onlineRow(w, gm, speed), ...(paused ? { pz: true, ...(idle ? { idle: true } : {}) } : {}), at: SERVER_TIME }); }
    if (!gm || this.busy || now - this.pt < GM.poll) return; this.pt = now; this.busy = true;
    void get<Record<string, GmCmd>>(`stats/gm/${profile().pid}`).then((d) => {
      this.busy = false; const l = Object.values(d ?? {}).filter((c) => c && typeof c.at === 'number').sort((a, b) => a.at - b.at), top = l.at(-1)?.at ?? 0;
      // 進場前留下的舊指令不執行
      if (!this.primed) { this.primed = true; this.seen = Math.max(this.seen, top); return; }
      for (const c of l) if (c.at > this.seen) run(c); this.seen = Math.max(this.seen, top);
    });
  }
}
/** 本機時鐘與伺服器的差 */
let skew: number | null = null;
/** 目前在線上的玩家 */
export async function fetchOnline(): Promise<(OnlineRow & { pid: string })[] | null> {
  const d = await get<Record<string, OnlineRow>>('stats/online'); if (d === null) return null; skew ??= await serverOffset(`stats/online/${profile().pid}/at`); const now = Date.now() + skew;
  return Object.entries(d).map(([pid, r]) => ({ ...r, pid })).filter((r) => r.at && now - r.at < (r.menu ? GM.menu * 2.5 : GM.fresh) && r.pid !== profile().pid && r.name !== ADMIN).sort((a, b) => Number(!!a.menu) - Number(!!b.menu) || Number(!!b.gm) - Number(!!a.gm) || (b.t ?? 0) - (a.t ?? 0));
}
let slot = 0;
/** 送出指令；最多保留 12 筆，循環覆寫 */
export async function sendGm(r: { pid: string; name: string; gm?: boolean }, a: GmCmd['a'], v: number | string): Promise<boolean> {
  if (!isAdmin() || !gmTarget(r.name) || !r.gm) return false; slot = (slot + 1) % 12; return patch(`stats/gm/${r.pid}`, { [`c${slot}`]: { a, v, at: SERVER_TIME } });
}
