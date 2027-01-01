/** 測試身分用：各玩家的個人累計（遊玩、傳奇、被誰擊殺）。只讀取，不寫入。 */
import { killerKey, addKill, type KillTally, type RunUpload } from './board';
import { ADMIN, get } from './cloud';
import { liveNames, withNames } from './names';
import { addMine, type Mine } from './tally';
import { expired, releases } from './version';
import { MIN_RUN } from '../config/balance';

export interface PlayerSum { pid: string; name: string; m: Mine; kills: KillTally }
type Run = RunUpload & { ts?: number };
let memo: { at: number; p: Promise<PlayerSum[] | null> } | null = null;
/** 一分鐘內重複打開不再重讀 */
export function fetchPlayers(): Promise<PlayerSum[] | null> { const now = Date.now(); if (!memo || now - memo.at > 60_000) { const p = load(now); memo = { at: now, p }; void p.then((r) => { if (!r) memo = null; }); } return memo.p; }
async function load(now: number): Promise<PlayerSum[] | null> {
  const [mine, runs, own, pvp, list, names] = await Promise.all([get<Record<string, Mine>>('stats/mine'), get<Record<string, Run>>('runs'), get<Record<string, { t?: KillTally }>>('stats/ownKills'), get<Record<string, { name?: string }>>('stats/pvp'), releases(), liveNames()]);
  return mine || runs ? withNames(mergePlayers(mine ?? {}, Object.values(runs ?? {}), own ?? {}, pvp ?? {}, now, (r) => expired(r.build, r.ts ?? 0, list)), names) : null;
}
/** 還沒有個人累計的玩家由逐局明細補算（純函式） */
export function mergePlayers(mine: Record<string, Mine>, runs: readonly Run[], own: Record<string, { t?: KillTally }>, pvp: Record<string, { name?: string }>, now: number, old: (r: Run) => boolean): PlayerSum[] {
  const name = new Map<string, { n: string; at: number }>(), m = new Map<string, Mine>(Object.entries(mine).filter(([, x]) => !!x?.tab)), kills = new Map<string, KillTally>(Object.entries(own).filter(([, x]) => !!x?.t).map(([k, x]) => [k, x.t!])), calc = new Map<string, Mine>(), kc = new Map<string, KillTally>();
  for (const r of runs) {
    if (!r?.pid || r.name === ADMIN || !(r.time >= MIN_RUN)) continue; if ((r.ts ?? 0) >= (name.get(r.pid)?.at ?? -1)) name.set(r.pid, { n: r.name, at: r.ts ?? 0 });
    if (!m.has(r.pid)) calc.set(r.pid, addMine(calc.get(r.pid) ?? null, r.ai ? 'aiAll' : r.diff, r, r.ts ?? 0, now)); if (!kills.has(r.pid) && killerKey(r.kb) && !old(r)) kc.set(r.pid, addKill(kc.get(r.pid) ?? null, r.kb));
  }
  return [...new Set([...m.keys(), ...calc.keys(), ...kills.keys()])].map((pid) => ({ pid, name: m.get(pid)?.n || name.get(pid)?.n || pvp[pid]?.name || '無名騎士', m: m.get(pid) ?? calc.get(pid) ?? { v: 1, tab: {} }, kills: kills.get(pid) ?? kc.get(pid) ?? {} })).filter((p) => p.name !== ADMIN);
}
