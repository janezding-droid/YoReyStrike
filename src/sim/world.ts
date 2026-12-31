/** 單局世界狀態容器。所有執行期狀態都在這裡；重開 = 重新 createWorld，保證零殘留。 */
import { ROSTER, ROSTER_VER } from '../config/bosses';
import { LEGENDS } from '../config/legends';
import { BLINK, GRID, PLAYER, POOL, LEVELUP } from '../config/balance';
import { EX_KEYS, type ExKey, type RawBonus } from '../config/passives';
import { SCHOOLS, type SchoolId } from '../config/schools';
import type { PvpSim } from './pvp';
import type { CoopSim } from './coop';
import type { Ghost } from './ghost';
import type { Mate } from './mates';
import { newLog, type RunLog } from './runLog';
import type { Team } from './team';
import type { TwinPair } from './twins';
import type { SetState } from './schools';
import { STARTERS, type WeaponId } from '../config/weapons';
import { DIFFICULTY_MAP, type DifficultyDef } from '../config/difficulty';
import { ENEMIES } from '../config/enemies';
import type {
  Choice, Companion, DamageRow, Enemy, EnemyShot, Gem, Hazard, PassiveInst, Phase, Pickup, Player, PlayerStats,
  Projectile, RunStats, SimEvent, SimEventType, SimInput, Telegraph, WeaponInst, Zone,
} from './contracts';
import { EState, Motion } from './contracts';
import { WorldMap } from './mapGen';
import { Pool } from './pool';
import { SeededRng } from './rng';
import { SpatialGrid } from './spatialGrid';

type FxSet = import('../config/multiFx').FxSet;
export interface LegendField { dark: { x: number; y: number; r: number } | null; /** 枯竭沙漏指定的遊戲倍速；0＝未受影響 */ speed: number; /** 大於目前時間＝投擲物會被釘在原地 */ stop: number; /** 黑潮燈塔存在中 */ tide: boolean; told: boolean; /** 本局已介紹過機制的傳奇（位元） */ met: number; /** 本局已介紹過功能的符文石（位元） */ runes: number; /** 空間行者的結界（鎖住視角）、兩座傳送門與玩家的傳送冷卻 */ lock: { x: number; y: number; hw: number; hh: number } | null; portals: { x: number; y: number }[]; /** 用過、等人離開後變成禁制的傳送門 */ spent: { x: number; y: number }[]; portT: number; /** 廚餘飛鳥自爆的痕跡 */ splats: { x: number; y: number }[]; /** 踩在枯藤老樹的樹根上（到何時為止） */ /** 已手下留情過一次的空間行者 */ mercy: number; /** 擊殺首領後的指引箭頭顯示到何時 */ guideT: number; /** 黑潮何時退去；0＝沒有排定 */ ebb: number; /** 五大法則：用過的板子、各次結束的時間、正踩著哪一塊與秒數、倍速相位 */ laws: number[]; lawEnd: number[]; lawK: number; lawP: number; lawPh: number }
export const newField = (): LegendField => ({ dark: null, speed: 0, stop: 0, tide: false, told: false, met: 0, runes: 0, lock: null, portals: [], spent: [], portT: 0, splats: [], mercy: 0, guideT: 0, ebb: 0, laws: [], lawEnd: [], lawK: 0, lawP: 0, lawPh: 0 });
/** 場上首領總數（含交戰中的地方傳奇） */
export const bossCount = (w: World): number => w.wave.bossesAlive + w.wave.legendsAlive;
export interface ChestPrize { choice: Choice }
export interface ChestState { tier: 1 | 3 | 5; prizes: ChestPrize[] }
/** 依志願自動升級的設定（由 UI 寫入，模擬只讀） */
export interface AutoPlan {
  on: boolean; list: string[];
  /** 血量低於此比例時優先選回血（0＝不使用） */
  healAt: number;
  /** 志願各項的升級比例（沒填＝1）；0 或以上皆可，只看相對大小 */
  ratio?: Record<string, number>;
  /** true＝依比例分配升級，false＝依順序 */
  byRatio?: boolean;
  /** 是否允許自動取得志願內尚未持有的裝備；是否允許志願外的已持有裝備作為備案 */
  takeNew: boolean; others: boolean;
  /** 志願都沒出現時自動重抽；自動排除不在志願內的新裝備 */
  reroll: boolean; banish: boolean;
}
export interface WaveState {
  budget: number; overflow: number; density: number;
  nextBoss: number; bossOrder: number; nextHeavy: number; nextSurge: number; nextExElite: number;
  /** 已擊敗首領序號 */
  defeated: number[]; announced: Set<number>;
  archers: number; cavalry: number; bossesAlive: number;
  /** 交戰中的地方傳奇：不佔一般首領名額 */
  legendsAlive: number; lastBossAt: number; nextChest: number;
  /** 首領名單順序的版本（舊存檔載入時重排） */ rv: number;
  /** 本次首領登場前已自動吸取經驗的時間；0＝尚未 */
  vacT: number;
}
export interface World {
  seed: number; diff: DifficultyDef; rng: SeededRng; map: WorldMap;
  tick: number; time: number; phase: Phase;
  player: Player; input: SimInput;
  weapons: WeaponInst[]; passives: PassiveInst[]; blessings: Map<string, number>;
  /** 已被合體消耗的武器 id（不再進入升級池） */
  consumed: Set<WeaponId>; retired: DamageRow[]; banished: Set<string>;
  raw: RawBonus; buffHaste: number; buffCrit: number;
  /** 各流派目前件數與等級（refreshStats 更新）；五件效果的下次可用時間 */
  sets: Record<SchoolId, SetState>; setCd: Record<SchoolId, number>;
  /** 玩家指定的額外效果；守護護壁剩餘量與下次補滿時間 */
  fxPick: SchoolId | null; ward: number; wardAt: number;
  /** 七件奧義、不滅誓約、屍爆、殘魂的下次可用時間 */
  ultAt: Record<SchoolId, number>; blastAt: number; soulAt: number;
  /** 跳過回血的疲勞階數與計算時間 */
  healFat: number; healFatT: number;
  /** 進行中的雙生首領 */
  twins: TwinPair[]; /** 其他真人玩家的分身 */ mates: Mate[]; /** 合作模式的狀態；單人與對戰為 null */ coop: CoopSim | null; /** 最近一位交手的首領：各武器傷害與交戰秒數（戰報用） */ lastBoss: { name: string; sec: number; by: Record<string, number> } | null;
  /** 祝福與到期時間 */
  /** 綠色符文到期時間；被封印的被動何時恢復（0＝沒有） */
  wideT: number; offT: number;
  /** 上一位倒下的首領承受最多傷害的武器；這份存檔內各地方傳奇已出現的次數 */
  lastTop: string; born: number[];
  /** 借用中的武器與被動；體系共鳴 */
  loan: { until: number; wid: WeaponId; pid: string } | null;
  /** 地方傳奇造成的場地效果：黑暗、枯竭程度與沙粒、黑潮 */
  field: LegendField;
  /** 玩家設定：我方擊退保留比例（1＝原值） */
  kbScale: number;
  /** 志願自動升級設定；null＝手動 */
  auto: AutoPlan | null;
  level: number; xp: number; xpNext: number; pendingLevels: number;
  choices: Choice[]; rerolls: number; banishes: number;
  chestQueue: number; chest: ChestState | null;
  enemies: Pool<Enemy>; projectiles: Pool<Projectile>; zones: Pool<Zone>; shots: Pool<EnemyShot>;
  telegraphs: Pool<Telegraph>; hazards: Pool<Hazard>; gems: Pool<Gem>; pickups: Pool<Pickup>;
  companions: Companion[];
  grid: SpatialGrid; gemGrid: SpatialGrid; shotGrid: SpatialGrid;
  wave: WaveState; stats: RunStats;
  view: { hw: number; hh: number };
  events: SimEvent[]; evN: number; evDropped: number;
  hitStop: number; executeStopT: number; uid: number;
  cheats: { god: boolean; noSpawn: boolean; /** 不掉也不吸經驗 */ noXp: boolean; /** 生命最低鎖在 1 */ last: boolean; /** 首領打不死（互動） */ bossLock: boolean; /** 無限閃現 */ blink: boolean; /** 不隨時間生成首領 */ noBoss: boolean; /** 碰到就倒，不跳傷害數字 */ oneHit: boolean; /** 重抽與排除不限次數 */ freeRoll: boolean };
  /** 查詢緩衝堆疊：巢狀查詢各用一層 */
  scratch: Int32Array[]; depth: number;
  dt: number;
  /** 對決局資訊（null＝一般局）；對決局不存檔 */
  duel: { code: string; side: number } | null;
  /** 對戰模式狀態（null＝不是對戰局） */
  pvp: PvpSim | null;
  /** 其他玩家的武器在本機重現的小世界；ghost：這個世界本身就是重現用（1＝對戰，會打到本機玩家；2＝合作，只有畫面） */
  /** 3＝人機的小世界：真的會打到 host 的敵人；side：它的座位 */
  ghosts: Ghost[]; ghost: 0 | 1 | 2 | 3; host: World | null; side: number;
  /** 全隊共用的裝備（合作、NvN 發育） */ team: Team | null; log: RunLog; /** 多人增益：開局當下的設定 */ fx: FxSet | null;
}

const base = { idx: 0, livePos: -1, alive: false };
const newEnemy = (): Enemy => ({
  ...base, uid: 0, def: ENEMIES.serf, role: 'normal', boss: -1, x: 0, y: 0, px: 0, py: 0, vx: 0, vy: 0, kbx: 0, kby: 0, face: 0,
  r: 10, mass: 1, kbResist: 0, hp: 1, maxHp: 1, armor: 0, speed: 0, dmg: 0, xp: 0, density: 0,
  state: EState.Chase, stateT: 0, atkCd: 0, dashX: 0, dashY: 0, dashSpd: 0, touchCd: 0,
  slowT: 0, slowMul: 1, stunT: 0, frozen: false, ten: 0, stunCd: 0, kbFat: 0, vulnT: 0, vuln: 0, markT: 0, mark: 0, shredT: 0, shred: 0, silenceT: 0,
  burnT: 0, burnDps: 0, burnSrc: null, poisonT: 0, poisonN: 0, poisonDps: 0, poisonSrc: null,
  bleedT: 0, bleedN: 0, bleedDps: 0, bleedSrc: null, statusT: 0, shoveT: 0, shoveDmg: 0, shoveSrc: null,
  flash: 0, dmgAcc: 0, dmgTier: 0, dmgT: 0, bossRt: null, bounty: 0, group: 0, phantom: false, tide: false, dieAt: 0, rival: -1, tgt: -1, tgtT: 0, net: null,
});
const NO_SRC = null as unknown as WeaponInst;
const newProjectile = (): Projectile => ({
  ...base, vis: '', evolved: false, motion: Motion.Linear, x: 0, y: 0, px: 0, py: 0, vx: 0, vy: 0, ox: 0, oy: 0, tx: 0, ty: 0,
  ang: 0, angV: 0, spin: 0, r: 0, z: 0, dmg: 0, kb: 0, flags: 0, pierce: 0, bounces: 0, life: 0, age: 0, rehit: 0, rehitT: 0,
  a: 0, b: 0, c: 0, targetUid: 0, targetIdx: -1, src: NO_SRC, hits: new Int32Array(40), hitN: 0, inWall: false, pin: 0,
});
const newZone = (): Zone => ({
  ...base, kind: 'fire', evolved: false, x: 0, y: 0, r: 0, r0: 0, r1: 0, age: 0, life: 0, delay: 0, tick: 0, tickT: 0,
  dmg: 0, kb: 0, src: NO_SRC, a: 0, b: 0, c: 0, fired: false, nodes: new Float32Array(32), nodeN: 0,
});

const perSchool = <T>(f: () => T): Record<SchoolId, T> => Object.fromEntries(SCHOOLS.map((s) => [s.id, f()])) as Record<SchoolId, T>;
const newSets = (): Record<SchoolId, SetState> => perSchool(() => ({ n: 0, tier: 0, lv3: 0, lv5: 0, lv7: 0, pw: 1 }));
export const emptyEx = (): Record<ExKey, number> => Object.fromEntries(EX_KEYS.map((k) => [k, 0])) as Record<ExKey, number>;
export function emptyRaw(): RawBonus {
  return { dmg: 0, crit: 0, projSpeed: 0, amount: 0, pierce: 0, armor: 0, dur: 0, move: 0, hp: 0, haste: 0, kb: 0, leech: 0, area: 0, luck: 0, xp: 0, regen: 0, regenPct: 0,
    bossDmg: 0, exec: 0, rage: 0, dodge: 0, tough: 0, ...emptyEx() };
}
export function baseStats(): PlayerStats {
  return {
    maxHp: PLAYER.hp, armor: 0, regenFlat: 0, regenPct: 0, moveSpeed: PLAYER.speed, pickupRadius: PLAYER.pickup,
    dmgMult: 1, critRate: PLAYER.critRate, critMult: PLAYER.critMult, projSpeed: 1, amount: 0, pierce: 0, durMult: 1,
    haste: 0, kbMult: 1, leech: 0, areaMult: 1, luck: 0, xpMult: 1,
    bossDmg: 0, execDmg: 0, rage: 0, dodge: 0, ccRes: 0, cut: 0, iframe: PLAYER.iframe, ex: emptyEx(),
  };
}

/** lite：重現其他玩家武器用的小世界，物件池縮到最小 */
export function createWorldState(seed: number, diff: DifficultyDef = DIFFICULTY_MAP.ultra, lite = false): World {
  const s = seed >>> 0, N = lite ? { ...POOL, enemies: 12, projectiles: 420, zones: 160, shots: 1, telegraphs: 1, hazards: 1, gems: 1, pickups: 1, events: 200 } : POOL, B = lite ? 128 : GRID.buckets;
  return {
    seed: s, diff, rng: new SeededRng(s ^ 0xa5a5a5a5), map: new WorldMap(s), tick: 0, time: 0, phase: 'playing',
    player: {
      x: 0, y: 0, px: 0, py: 0, fx: 1, fy: 0, moving: false, hp: PLAYER.hp, iframe: 0, hurtFlash: 0, leechCd: 0, plagueT: 0,
      pushX: 0, pushY: 0, slowT: 0, slowMul: 1, stunT: 0, ccImmuneT: 0, shotT: 0, gasT: 0, mireT: 0, blueT: 0, blinkN: BLINK.max, blinkCd: 0, blinkT: 0, fastT: 0, stats: baseStats(),
    },
    input: { mx: 0, my: 0, aim: false, ax: 1, ay: 0, blink: false },
    weapons: [], passives: [], blessings: new Map(), consumed: new Set(), retired: [], banished: new Set(),
    raw: emptyRaw(), buffHaste: 0, buffCrit: 0, sets: newSets(), setCd: perSchool(() => 0), ultAt: perSchool(() => 0), blastAt: 0, soulAt: 0, healFat: 0, healFatT: 0, wideT: 0, offT: 0, lastTop: '', born: LEGENDS.map(() => 0), loan: null, field: newField(), twins: [], mates: [], coop: null, lastBoss: null, fxPick: null, ward: 0, wardAt: 0, kbScale: 1, auto: null, level: 1, xp: 0, xpNext: 1, pendingLevels: 0,
    choices: [], rerolls: LEVELUP.rerolls, banishes: LEVELUP.banishes,
    chestQueue: 0, chest: null,
    enemies: new Pool(N.enemies, newEnemy), projectiles: new Pool(N.projectiles, newProjectile), zones: new Pool(N.zones, newZone),
    shots: new Pool<EnemyShot>(N.shots, () => ({ ...base, vis: 'orb', x: 0, y: 0, px: 0, py: 0, vx: 0, vy: 0, r: 0, dmg: 0, life: 0, age: 0, turn: 0, homing: 0, owner: -1, ownerUid: 0, orbitR: 0, orbitA: 0, slow: 0, heavy: false, by: '', inWall: false, fuse: false, timed: false, lane: null, port: 0, hop: 0, side: -1, sent: false, tgt: -1 })),
    telegraphs: new Pool<Telegraph>(N.telegraphs, () => ({ ...base, shape: 'circle', x: 0, y: 0, ang: 0, r: 0, w: 0, t: 0, dur: 1, dmg: 0, owner: -1, ownerUid: 0, arrow: false, burstN: 0, burstSpd: 0, hazard: 0, pull: 0, stun: 0, slow: 0, slowT: 0, volley: 0, blue: false, inv: false, side: -1, sent: false })),
    hazards: new Pool<Hazard>(N.hazards, () => ({ ...base, kind: 'pool', x: 0, y: 0, r: 0, ang: 0, spin: 0, len: 0, dmg: 0, t: 0, dur: 0, owner: -1, ownerUid: 0, slow: 0, cut: Infinity, blue: false, arm: 0, vx: 0, vy: 0, touch: false, sent: false })),
    gems: new Pool<Gem>(N.gems, () => ({ ...base, x: 0, y: 0, px: 0, py: 0, value: 0, tier: 0, state: 0, t: 0, vx: 0, vy: 0, spd: 0 })),
    pickups: new Pool<Pickup>(N.pickups, () => ({ ...base, kind: 'meat', x: 0, y: 0, t: 0, value: 0, nid: 0 })),
    companions: [],
    grid: new SpatialGrid(GRID.enemyCell, N.enemies, B), gemGrid: new SpatialGrid(GRID.gemCell, N.gems, B),
    shotGrid: new SpatialGrid(GRID.shotCell, N.shots, lite ? 128 : 1024),
    wave: { budget: 0, overflow: 0, density: 0, nextBoss: 0, bossOrder: 0, nextHeavy: 0, nextSurge: 0, nextExElite: 0, defeated: [], announced: new Set(), archers: 0, cavalry: 0, bossesAlive: 0, legendsAlive: 0, lastBossAt: 0, nextChest: 0, vacT: 0, rv: ROSTER_VER },
    stats: {
      kills: 0, bossKills: 0, defeated: [], topEx: -1, damageTaken: 0, healed: 0,
      gemMerges: 0, xpGained: 0, chests: 0, bossTimes: [], peakBosses: 0, bossLifeSum: 0, tainted: false, bossTime: 0, shotHits: 0, parried: 0, offers: {}, picks: {}, exEliteSpawned: 0, exGruntSpawned: 0, evolutions: 0, endedEarly: false, killer: '',
    },
    view: { hw: 640, hh: 360 },
    events: Array.from({ length: N.events }, () => ({ type: 'dmg' as SimEventType, x: 0, y: 0, a: 0, b: 0, c: 0, d: 0, s: '' })), evN: 0, evDropped: 0,
    hitStop: 0, executeStopT: 0, uid: 1, cheats: { god: false, noSpawn: false, noXp: false, last: false, bossLock: false, blink: false, noBoss: false, oneHit: false, freeRoll: false },
    scratch: Array.from({ length: 6 }, () => new Int32Array(N.enemies)), depth: 0, dt: 1 / 60, duel: null, pvp: null, ghosts: [], ghost: 0, host: null, side: 0, team: null, log: newLog(), fx: null,
  };
}
export const DEFAULT_START: WeaponId = STARTERS[0];

/** 高頻雜訊事件在佇列 70% 滿時先行丟棄，保留關鍵事件 */
export function emit(w: World, type: SimEventType, x = 0, y = 0, a = 0, b = 0, c = 0, d = 0, s = ''): void {
  const noisy = type === 'dmg' || type === 'shotBlock' || type === 'kill' || type === 'gem' || type === 'shot';
  if (w.evN >= (noisy ? w.events.length * 0.7 : w.events.length)) { w.evDropped++; return; }
  const e = w.events[w.evN++];
  e.type = type; e.x = x; e.y = y; e.a = a; e.b = b; e.c = c; e.d = d; e.s = s;
}
export function pushBuf(w: World): Int32Array {
  if (w.depth >= w.scratch.length) w.scratch.push(new Int32Array(POOL.enemies));
  return w.scratch[w.depth++];
}
export function popBuf(w: World): void { w.depth--; }
export const minutes = (w: World): number => w.time / 60;
/** 閃現存量上限：基礎次數，加上疾行皮靴到指定等級時的額外次數 */
export function blinkMax(w: World): number { let lv = 0; for (const p of w.passives) if (p.id === 'swift_boots' && p.level > lv) lv = p.level; let n = BLINK.max; for (const q of BLINK.boots) if (lv >= q) n++; return n; }
/** 榮譽榜門檻：擊敗過第二輪以後的右鋭（名單第一位） */
export const honored = (w: World): boolean => w.wave.defeated.some((k) => k >= ROSTER && k % ROSTER === 0);
