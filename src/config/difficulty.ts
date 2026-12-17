/** 三段難度。`ultra` 即原始曲線（除經驗加成外倍率皆為 1），調整平衡時以它為基準。 */
export type DifficultyId = 'normal' | 'hell' | 'ultra';
export interface DifficultyDef {
  id: DifficultyId; name: string; color: string; desc: string;
  /** 威脅時間倍率：敵方血量、傷害、速度、數量的成長曲線走多快 */
  pace: number;
  hp: number; bossHp: number; dmg: number; speed: number; spawn: number; xp: number;
  /** 同屏敵數軟上限 */
  cap: number;
  /** 首領登場間隔（秒，60–120） */
  bossEvery: number;
}
export const DIFFICULTIES: readonly DifficultyDef[] = [
  { id: 'normal', name: '正常', color: '#8fb8a0', desc: '敵人較慢、較脆，成長也放緩。適合看完首領輪番登場。', pace: 0.62, hp: 0.8, bossHp: 0.6, dmg: 0.6, speed: 0.86, spawn: 0.95, xp: 1.8, cap: 360, bossEvery: 62 },
  { id: 'hell', name: '地獄', color: '#e08a3c', desc: '中期開始吃緊，需要湊出超武才能站穩。', pace: 0.8, hp: 0.9, bossHp: 0.78, dmg: 0.8, speed: 0.93, spawn: 0.97, xp: 1.55, cap: 430, bossEvery: 75 },
  { id: 'ultra', name: '超地獄', color: '#e2324a', desc: '原始強度。怪海很早成形，活過十分鐘就是高手。', pace: 1, hp: 1, bossHp: 1, dmg: 1, speed: 1, spawn: 1, xp: 1.3, cap: 500, bossEvery: 90 },
];
export const DIFFICULTY_MAP = Object.fromEntries(DIFFICULTIES.map((d) => [d.id, d])) as Record<DifficultyId, DifficultyDef>;
export const DEFAULT_DIFFICULTY: DifficultyId = 'normal';
