import { bossDefAt, tailOf } from './bosses';
import { isLegend, LEGENDS, LEGEND_BASE } from './legends';
/** 三十位首領的專屬絕技與代表色。圖案類型的行為在 sim/bossSigs.ts。 */
export type SigKind = 'star' | 'phantom' | 'clock' | 'chess' | 'flower' | 'helix' | 'arena' | 'starfall' | 'guillotine' | 'wings' | 'vortex' | 'judge';
export interface SigDef { name: string; kind: SigKind; color: string; n: number; vis?: 'bolt' | 'orb' | 'fire' | 'stone'; stun?: number; slow?: number }
const S = (name: string, kind: SigKind, color: string, n: number, x: Partial<SigDef> = {}): SigDef => ({ name, kind, color, n, ...x });
export const BOSS_SIGS: Record<string, SigDef> = {
  yourui: S('百影裂突', 'phantom', '#ff5a4a', 6), binghan: S('熾日隕輪', 'starfall', '#ff9a3c', 20, { vis: 'fire' }), xinkai: S('鐵壁圍城', 'arena', '#c8d4ec', 16, { stun: 0.4 }),
  chengli: S('碎城棋局', 'chess', '#d8bc88', 2, { vis: 'stone' }), shihong: S('五輪破戒', 'star', '#ffcc4a', 5), yongzhi: S('孤狼連環', 'phantom', '#9fb4ff', 8),
  yuhuai: S('陰林葉舞', 'flower', '#8adc7a', 6, { vis: 'bolt' }), yanbo: S('澤國輪戟', 'clock', '#6ad8e0', 12, { slow: 0.65 }), guancheng: S('萬騎踏陣', 'guillotine', '#e0a860', 9),
  junqin: S('斷崖崩落', 'chess', '#a8c088', 2), jinhua: S('負山墜星', 'starfall', '#d8964a', 18, { vis: 'stone' }), yanxu: S('群鴉蔽日', 'helix', '#b8a0f0', 2),
  weiting: S('霜天凍域', 'arena', '#a8e4ff', 18, { slow: 0.55, stun: 0.3 }), cisong: S('紫藤鎖獄', 'vortex', '#d890ff', 3, { slow: 0.6 }), honggang: S('天罡北斗', 'star', '#ffd86a', 7, { stun: 0.4 }),
  zhipu: S('玉碎連城', 'judge', '#9af0c0', 5), shangting: S('綾羅殘影', 'phantom', '#ff8ac0', 9), shaoyu: S('寒塞箭輪', 'clock', '#c8e08a', 14),
  shaoqi: S('烽堡絞殺', 'wings', '#e0c890', 3), guanyi: S('八卦歸元', 'star', '#7ae8ff', 8, { slow: 0.65 }), juncheng: S('銳矛千列', 'guillotine', '#ffb08a', 10),
  xinfu: S('墨符天書', 'judge', '#a08aff', 6), chongyi: S('霸陣乾坤', 'wings', '#ff6a5a', 4, { stun: 0.4 }), dingyu: S('急流雙龍', 'helix', '#5ac8ff', 2, { slow: 0.7 }),
  mengxu: S('烈陽金輪', 'flower', '#ffe05a', 8, { vis: 'fire' }), kaizhe: S('古林穿雲', 'guillotine', '#7ad08a', 11), yinhao: S('喪鐘送終', 'vortex', '#c0a8d8', 4, { stun: 0.5 }),
  yingxiang: S('荒野獵圍', 'arena', '#d0b060', 18), huiling: S('冥渡牽魂', 'vortex', '#6affd8', 4, { slow: 0.55 }), hongyin: S('烽火燎原', 'starfall', '#ff7a3a', 26, { vis: 'fire' }),
};
/** 序號 → 代表色（含地方傳奇） */
export const bossColorAt = (order: number): string => { const i = isLegend(order) ? order - LEGEND_BASE : tailOf(order); return i >= 0 ? LEGENDS[i].color : BOSS_SIGS[bossDefAt(order).id].color; };
