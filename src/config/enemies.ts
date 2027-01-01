export type EnemyId = 'serf' | 'goblin' | 'shield' | 'cavalry' | 'archer' | 'heavy';
export type EnemyAI = 'swarm' | 'shield' | 'cavalry' | 'archer' | 'heavy';
export interface EnemyDef {
  id: EnemyId; name: string; ai: EnemyAI;
  hp: number; speed: number; dmg: number; r: number; mass: number; kbResist: number; armor: number; xp: number;
  /** 預算成本 */
  cost: number;
  p: Record<string, number>;
}
export const ENEMIES: Record<EnemyId, EnemyDef> = {
  serf: { id: 'serf', name: '農奴', ai: 'swarm', hp: 13, speed: 72, dmg: 7, r: 12, mass: 1, kbResist: 0, armor: 0, xp: 1, cost: 1, p: {} },
  goblin: { id: 'goblin', name: '哥布林', ai: 'swarm', hp: 9, speed: 104, dmg: 6, r: 10, mass: 0.7, kbResist: 0, armor: 0, xp: 1, cost: 1, p: {} },
  shield: { id: 'shield', name: '持盾重步兵', ai: 'shield', hp: 34, speed: 54, dmg: 11, r: 15, mass: 2.2, kbResist: 0.25, armor: 30, xp: 3, cost: 2.2, p: { turn: 2.2 } },
  cavalry: { id: 'cavalry', name: '衝鋒騎兵', ai: 'cavalry', hp: 30, speed: 92, dmg: 15, r: 17, mass: 2.4, kbResist: 0.2, armor: 10, xp: 4, cost: 3,
    p: { trigger: 290, windup: 0.75, dashSpeed: 560, dashLen: 400, recover: 0.8, cd: 3.2, width: 34 } },
  archer: { id: 'archer', name: '弓弩手', ai: 'archer', hp: 17, speed: 66, dmg: 9, r: 12, mass: 0.9, kbResist: 0, armor: 0, xp: 3, cost: 2.4,
    p: { range: 330, aim: 0.6, cd: 2.38, shotSpeed: 250, shotR: 6, near: 210 } },
  heavy: { id: 'heavy', name: '菁英重甲兵', ai: 'heavy', hp: 210, speed: 58, dmg: 20, r: 22, mass: 5, kbResist: 0.7, armor: 60, xp: 30, cost: 12,
    p: { trigger: 120, windup: 0.85, slamR: 82, cd: 4, slamMul: 1.3 } },
};

/** 菁英化：任意兵種皆可被授予菁英倍率 */
export const ELITE = { hp: 5, dmg: 1.4, size: 1.35, xp: 8, kbResist: 0.4, speed: 1.05 };
/** 舊王降格後的體型與倍率（相對於當前基準） */
export const EX_BOSS = {
  elite: { scale: 0.7, dmg: 1.4, xp: 40, speed: 72, kbResist: 0.6, armor: 25, mass: 4 },
  grunt: { scale: 0.45, dmg: 1.2, xp: 4, speed: 80, kbResist: 0.1, armor: 5, mass: 1.4 },
  skill: { trigger: 260, windup: 0.8, cd: 4.5, dashSpeed: 480, dashLen: 300, slamR: 74, width: 34, shotSpeed: 220, shotN: 6 },
};
