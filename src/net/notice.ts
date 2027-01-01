/** 公告（stats/notice）：只有測試身分的介面能編輯。 */
import { get, isAdmin, put, SERVER_TIME } from './cloud';
export interface Notice { t: string; at: number }
export const NOTICE_MAX = 1000;
export async function fetchNotice(): Promise<Notice | null> { const n = await get<Notice>('stats/notice'); return n && typeof n.t === 'string' && typeof n.at === 'number' ? n : null; }
export const saveNotice = (t: string): Promise<boolean> => (isAdmin() ? put('stats/notice', { t: t.slice(0, NOTICE_MAX), at: SERVER_TIME }) : Promise.resolve(false));
