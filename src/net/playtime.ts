/** 最近 48 小時在線時間：每 5 分鐘把累積的秒數加進自己那一小時的格子（stats/play/<pid>/h/<小時>），48 小時以前的格子由本人順手清掉。 */
import { ADMIN, del, get, isAdmin, profile, put, transact } from './cloud';
import { hourOf, lastHours } from './tally';

export const PLAY = { flush: 300, hours: 48 };
interface PlayRow { n?: string; h?: Record<string, number> }
const KEY = 'yourui-tegong-play';
export class PlayTime {
  private sec = 0; private busy = false; private kept = 0;
  constructor() { try { this.sec = Math.min(PLAY.flush, Math.max(0, Number(localStorage.getItem(KEY)) || 0)); } catch { /* 無 */ } }
  /** 每幀呼叫；分頁在背景時瀏覽器不會呼叫，因此只算真正開著畫面的時間 */
  tick(raw: number): void {
    if (isAdmin()) return; this.sec += Math.min(1, raw);
    if (this.sec - this.kept > 20 || this.sec < this.kept) { this.kept = this.sec; try { localStorage.setItem(KEY, String(Math.round(this.sec))); } catch { /* 無 */ } }
    if (this.busy || this.sec < PLAY.flush) return; const s = Math.round(this.sec), path = `stats/play/${profile().pid}`, now = Date.now(), old = hourOf(now) - PLAY.hours; this.busy = true;
    void transact<number>(`${path}/h/${hourOf(now)}`, (v) => (v ?? 0) + s).then(async (ok) => {
      if (ok === null) return; this.sec -= s; const r = await get<PlayRow>(path), name = profile().name || '無名騎士'; if (r && r.n !== name) await put(`${path}/n`, name);
      for (const k of Object.keys(r?.h ?? {})) if (Number(k) <= old) await del(`${path}/h/${k}`);
    }).finally(() => { this.busy = false; if (this.sec >= PLAY.flush) this.sec = PLAY.flush - 60; }); // 連不上時一分鐘後再試，不無限累積
  }
}
/** 各玩家最近 48 小時的在線秒數，由多到少 */
export async function fetchPlay(): Promise<{ pid: string; name: string; sec: number }[] | null> {
  const d = await get<Record<string, PlayRow>>('stats/play'), now = Date.now(); if (!d) return null;
  return Object.entries(d).map(([pid, r]) => ({ pid, name: r?.n || '無名騎士', sec: lastHours(r?.h, now, PLAY.hours) })).filter((r) => r.sec > 0 && r.name !== ADMIN).sort((a, b) => b.sec - a.sec);
}
export const hm = (sec: number): string => { const m = Math.max(1, Math.round(sec / 60)); return `${Math.floor(m / 60)} 小時 ${m % 60} 分`; };
