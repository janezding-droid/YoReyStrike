/** 三段難度。`ultra` 即原始曲線（除經驗加成外倍率皆為 1），調整平衡時以它為基準。 */
export type DifficultyId = 'normal' | 'hell' | 'ultra';
export interface DifficultyDef {
  id: DifficultyId; name: string; color: string; desc: string;
  /** 威脅時間倍率：敵方血量、傷害、速度、數量的成長曲線走多快 */
  pace: number;
  hp: number; bossHp: number; dmg: number; speed: number; spawn: number; xp: number;
  /** 同屏敵數軟上限 */
  cap: number;
  /** 吸血與自然回復倍率 */
  heal: number;
  /** 首領登場間隔（秒，60–120） */
  bossEvery: number;
}
export const DIFFICULTIES: readonly DifficultyDef[] = [
  { id: 'normal', name: '正常', color: '#8fb8a0', desc: '敵人成長較慢，仍需走位。適合看完首領輪番登場。', pace: 0.76, hp: 0.9, bossHp: 0.66, dmg: 0.78, speed: 0.91, spawn: 0.94, xp: 1.78, cap: 380, bossEvery: 60, heal: 0.8 },
  { id: 'hell', name: '地獄', color: '#e08a3c', desc: '中期開始吃緊，需要湊出超武才能站穩。', pace: 0.88, hp: 0.95, bossHp: 0.85, dmg: 0.92, speed: 0.95, spawn: 0.97, xp: 1.62, cap: 430, bossEvery: 68, heal: 0.65 },
  { id: 'ultra', name: '超地獄', color: '#e2324a', desc: '原始強度。怪海很早成形，活過十分鐘就是高手。', pace: 1, hp: 1, bossHp: 1, dmg: 1, speed: 1, spawn: 1, xp: 1.44, cap: 500, bossEvery: 82, heal: 0.55 },
];
export const DIFFICULTY_MAP = Object.fromEntries(DIFFICULTIES.map((d) => [d.id, d])) as Record<DifficultyId, DifficultyDef>;
export const DEFAULT_DIFFICULTY: DifficultyId = 'normal';
