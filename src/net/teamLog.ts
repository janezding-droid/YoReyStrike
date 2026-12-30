/** 合作的通關次數與長局紀錄：撐過 30 分鐘的隊伍各留一筆（stats/coopLog/<房間>）。 */
import type { FxSet } from '../config/multiFx';
import type { Sum } from '../sim/runLog';
import { get, put, SERVER_TIME, transact } from './cloud';

export const LONG_TEAM = 30 * 60;
export interface TeamMember { n: string; /** 目前由人機操作（中途退出的玩家仍記本名，不算人機） */ bot?: 1; lv: number; /** 裝備摘要（fullCode） */ g: string; k: number; /** 被復活、救人次數 */ rv: number; sv: number }
export interface TeamLog { t: number; won?: boolean; /** 當時的合作效果 */ fx?: FxSet; /** 最後一位存活玩家死於誰 */ kb: string; /** 擊殺首領總數（含地方傳奇） */ b: number; u: TeamMember[]; at: number }
/** 被復活次數＝總共活過幾條命減一 */
export const revived = (s: Pick<Sum, 'lives'>): number => Math.max(0, s.lives - 1);
export const saveTeam = (cid: string, r: Omit<TeamLog, 'at'>): Promise<boolean> => put(`stats/coopLog/${cid}`, { ...r, at: SERVER_TIME });
export const addWin = (): Promise<unknown> => transact<number>('stats/coopWins', (v) => (v ?? 0) + 1);
export const fetchWins = async (): Promise<number> => (await get<number>('stats/coopWins')) ?? 0;
export async function fetchTeams(): Promise<TeamLog[] | null> { const d = await get<Record<string, TeamLog>>('stats/coopLog'); return d ? Object.values(d).filter((r) => r && r.t >= LONG_TEAM && Array.isArray(r.u)).sort((a, b) => b.t - a.t) : []; }
