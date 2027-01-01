/** 核心資料契約：模擬層輸出、渲染／UI 層只讀。此檔不得依賴 DOM。 */
import type { ExKey, PassiveId } from '../config/passives';
import type { WeaponId, WeaponDef } from '../config/weapons';
import type { BossDef, SkillSpec } from '../config/bosses';
import type { EnemyDef } from '../config/enemies';
import type { NetEnemy } from './coop';

// ── 物件池 ────────────────────────────────────────────────
export interface Poolable {
  /** 在池中的固定槽位，亦作為空間網格的實體 id */
  idx: number;
  /** 在 live 陣列中的位置（swap-remove 用） */
  livePos: number;
  alive: boolean;
}

// ── 玩家 ──────────────────────────────────────────────────
export interface PlayerStats {
  maxHp: number; armor: number; regenFlat: number; regenPct: number;
  moveSpeed: number; pickupRadius: number;
  dmgMult: number; critRate: number; critMult: number; projSpeed: number;
  amount: number; pierce: number; durMult: number; haste: number;
  kbMult: number; leech: number; areaMult: number; luck: number; xpMult: number;
  bossDmg: number; execDmg: number; rage: number; dodge: number;
  /** 受控時間縮短比例；iframe 為受傷後無敵秒數 */
  /** 守護流派減傷比例 */ cut: number; ccRes: number; iframe: number;
  /** 第二批被動換算後的數值 */
  ex: Record<ExKey, number>;
}
export interface Player {
  x: number; y: number; px: number; py: number;
  /** 面向（單位向量） */
  fx: number; fy: number;
  moving: boolean;
  hp: number; iframe: number; hurtFlash: number;
  leechCd: number;
  /** 外力位移（Boss 拉拽、震退） */
  pushX: number; pushY: number;
  /** 瘟疫剩餘秒數：每秒流失生命並隱藏血量數值 */
  plagueT: number;
  slowT: number; slowMul: number;
  /** 暈眩剩餘秒數；ccImmuneT 為暈眩後的免疫時間，避免連續控死 */
  stunT: number; ccImmuneT: number;
  /** 首領飛行物的獨立命中間隔 */
  shotT: number;
  /** 正在毒霧裡（畫面提示用） */ gasT: number; /** 正在傳奇的領域或毒霧裡：移動變慢 */ mireT: number;
  /** 藍色攻擊的獨立命中間隔；閃現剩餘次數、充能秒數、無敵剩餘秒數 */
  blueT: number; blinkN: number; blinkCd: number; blinkT: number; /** 閃現後的加速剩餘秒數 */ fastT: number;
  stats: PlayerStats;
}

// ── 敵人 ──────────────────────────────────────────────────
export type EnemyRole = 'normal' | 'elite' | 'boss' | 'exElite' | 'exGrunt';
export const enum EState { Chase = 0, Windup = 1, Dash = 2, Recover = 3, Cast = 4 }

export interface Enemy extends Poolable {
  uid: number;
  def: EnemyDef;
  role: EnemyRole;
  /** 首領索引（0-based，對應 BOSSES）；-1 表示一般兵種 */
  boss: number;
  x: number; y: number; px: number; py: number;
  vx: number; vy: number;
  kbx: number; kby: number;
  /** 面向角（盾兵前弧、渲染鏡像） */
  face: number;
  r: number; mass: number; kbResist: number;
  hp: number; maxHp: number; armor: number; speed: number; dmg: number; xp: number;
  density: number;
  state: EState; stateT: number; atkCd: number;
  dashX: number; dashY: number; dashSpd: number;
  touchCd: number;
  // 異常狀態
  slowT: number; slowMul: number; stunT: number; frozen: boolean;
  /** 韌性：縮短受到的暈眩／緩速（0–1，生成時依威脅時間決定） */
  ten: number;
  /** 控場疲勞：暈眩免疫剩餘秒數、擊退疲勞值 */
  stunCd: number; kbFat: number;
  vulnT: number; vuln: number; markT: number; mark: number;
  shredT: number; shred: number; silenceT: number;
  burnT: number; burnDps: number; burnSrc: WeaponInst | null;
  poisonT: number; poisonN: number; poisonDps: number; poisonSrc: WeaponInst | null;
  bleedT: number; bleedN: number; bleedDps: number; bleedSrc: WeaponInst | null;
  statusT: number;
  /** 被能量盾牆推擠的剩餘時間與撞牆傷害 */
  shoveT: number; shoveDmg: number; shoveSrc: WeaponInst | null;
  // 視覺回饋
  flash: number; dmgAcc: number; dmgTier: number; dmgT: number;
  bossRt: BossRuntime | null;
  /** 紫色符文的懸賞敵群：1＝小怪、2＝首腦 */
  bounty: number;
  /** 所屬的懸賞敵群 */
  group: number;
  /** 錯位棱鏡的虛影 */
  /** 對戰模式的對手座位，-1＝不是 */ rival: number; phantom: boolean;
  /** 合作：目前追誰（座位）與多久後重新挑選；net＝這是帶隊者送來的副本 */ tgt: number; tgtT: number; net: NetEnemy | null;
  /** 黑潮型態：不死、傷害減半，燈塔倒下才消散 */
  tide: boolean; /** 到這個時間就消失（五大法則召來的），不給獎勵；0＝一般敵人 */ dieAt: number;
}

export interface BossRuntime { /** 合作：最後一位打到牠的座位 */ ls?: number;
  def: BossDef; cycle: number; order: number;
  phase: 1 | 2; enraging: number;
  skillIdx: number; gapT: number;
  skill: SkillSpec | null; step: number; stepT: number; skillT: number;
  ang: number; guardT: number; guardShotT: number;
  /** 招式記下的落點（包圍、冰霜） */
  memX: number; memY: number;
  /** 連續落在畫面外的秒數 */
  offT: number;
  /** 壓制射擊倒數 */
  volT: number;
  /** 灰血：0 無、-1 紅血中、>0 灰血階段剩餘秒數；gf：灰血佔整條血的比例（見 sim/grey.ts） */
  grey: number; gf: number;
  /** 解封當下的傷害係數（0＝隨時間成長） */
  foe: number;
  /** 各武器對這位首領的傷害（逆編輯者針對、戰報用）；seen：合作模式已回報的總量；at：登場時刻 */
  by: Record<string, number>; seen?: number; at?: number;
  /** 地方傳奇的執行期狀態 */
  lg: LegendRt | null;
}

/** i：傳奇索引；site：封印地索引；seq：出招計數；blueT：藍技能剩餘秒數；cd/a/b 為專屬機制暫存；hx/hy：固定位置 */
export interface LegendRt { i: number; site: number; born: number; fight: boolean; seq: number; blueT: number; cd: number; a: number; b: number; split: number; hx: number; hy: number; gate: number; /** 死前鎖血剩餘秒數；沒有＝還沒觸發，0＝已結束 */ lockT?: number; /** 空間行者一般招式的輪替序 */ n?: number }

// ── 投射物 ────────────────────────────────────────────────
export const enum Motion {
  Linear, Homing, Arc, Boomerang, Orbit, Lob, Spiral, Sine, Bounce, Roll, Flail, Wall, SpikeLine,
  /** Return：飛出後追回玩家；Hammer：由身旁向外螺旋 */
  Return, Hammer,
}
export interface Projectile extends Poolable {
  /** 視覺種類：通常為武器 id 或子彈名 */
  vis: string;
  evolved: boolean;
  motion: Motion;
  x: number; y: number; px: number; py: number;
  vx: number; vy: number;
  ox: number; oy: number; tx: number; ty: number;
  ang: number; angV: number; spin: number;
  r: number; z: number;
  dmg: number; kb: number; flags: number;
  pierce: number; bounces: number;
  life: number; age: number; /** 已被枯竭沙漏釘住幾秒 */ pin: number;
  /** 生成時就在障礙裡：離開前不受地形攔截 */
  inWall: boolean;
  rehit: number; rehitT: number;
  a: number; b: number; c: number;
  targetUid: number; targetIdx: number;
  src: WeaponInst;
  hits: Int32Array; hitN: number;
}

// ── 地面區域 ──────────────────────────────────────────────
export type ZoneKind =
  | 'fire' | 'ember' | 'poison' | 'thunder' | 'shock' | 'frost' | 'mine' | 'banner'
  | 'chrono' | 'acid' | 'ring' | 'blast' | 'net' | 'windup' | 'ghostfire'
  | 'vortex' | 'turret' | 'beam' | 'sword' | 'pillar' | 'swarm' | 'curse' | 'prism' | 'song' | 'aegis';
export interface Zone extends Poolable {
  kind: ZoneKind; evolved: boolean;
  x: number; y: number; r: number; r0: number; r1: number;
  age: number; life: number; delay: number;
  tick: number; tickT: number;
  dmg: number; kb: number; src: WeaponInst;
  a: number; b: number; c: number;
  fired: boolean;
  /** 聖銀鎖鏈網的節點座標 [x0,y0,x1,y1…] */
  nodes: Float32Array; nodeN: number;
}

// ── 召喚物 ────────────────────────────────────────────────
export type CompanionKind = 'falcon' | 'knight' | 'lantern' | 'wolf' | 'bone';
export interface Companion {
  kind: CompanionKind; src: WeaponInst; slot: number;
  x: number; y: number; px: number; py: number; ang: number;
  state: number; t: number; cd: number;
  tx: number; ty: number; targetIdx: number; targetUid: number;
}

// ── 敵方攻擊 ──────────────────────────────────────────────
export type TeleShape = 'circle' | 'line' | 'sector' | 'donut';
export interface Telegraph extends Poolable {
  shape: TeleShape;
  x: number; y: number; ang: number;
  /** circle/sector: 半徑；donut: 外徑；line: 長度 */
  r: number;
  /** line: 寬度；sector: 弧角；donut: 內徑 */
  w: number;
  t: number; dur: number;
  /** 0 = 純預警（實際傷害由衝撞本體造成） */
  dmg: number;
  owner: number; ownerUid: number;
  arrow: boolean;
  /** 引爆後附帶：n 枚環形彈、持續危險區秒數 */
  burstN: number; burstSpd: number; hazard: number;
  /** 命中時拉拽玩家的力道 */
  pull: number;
  /** 命中時附帶：暈眩秒數、緩速倍率（0＝無）與秒數；殘留區域也沿用 slow */
  stun: number; slow: number; slowT: number;
  /** 讀條完成時朝 ang 方向射出的瞄準彈數（首領壓制射擊） */
  volley: number;
  /** 沒被命中的人被震開的初速（愛上雷神的跳劈） */ blast: number;
  /** 藍技能：站著不動就不受傷 */
  blue: boolean;
  /** −1＝一般；其他＝決鬥場中央的瘟疫醫生（綠色） */
  side: number; /** 合作：已送給隊友 */ sent: boolean;
  /** 反轉範圍：形狀以外的整個空間結界都是危險區 */
  inv: boolean;
}
export interface EnemyShot extends Poolable {
  vis: 'bolt' | 'orb' | 'fire' | 'stone' | 'crow' | 'bomb';
  /** 毒彈（廚餘飛鳥）：穿過玩家，飛到壽命結束、撞到障礙或被攔截才引爆 */ fuse: boolean; /** 毒彈沿路留下的毒霧 */ lane: Hazard | null; /** 剛穿過傳送門，age 到這之前不再傳送 */ port: number;
  x: number; y: number; px: number; py: number; vx: number; vy: number;
  /** 被空間禁制彈過幾次 */ hop: number;
  r: number; dmg: number; life: number; age: number;
  turn: number; homing: number;
  owner: number; ownerUid: number; orbitR: number; orbitA: number;
  /** 命中時緩速倍率（0＝無） */
  slow: number;
  /** 發射者名稱（發射者可能已死）；inWall：生成時就在障礙裡，離開後才會被障礙擋下 */
  by: string; inWall: boolean;
  /** 首領重彈：攔截耗較多額度、不吃接觸無敵 */
  heavy: boolean;
  side: number; /** 合作：已送給隊友；追蹤哪個座位（−1＝自己） */ sent: boolean; tgt: number;
}
/** 敵方持續危險區／旋轉光束 */
export interface Hazard extends Poolable {
  /** bar：長條（中心 x,y、方向 ang、長 len、半寬 r）；wave：擴散環（半徑 len、半厚 r、擴散速度 spin） */
  kind: 'pool' | 'beam' | 'bar' | 'wave' | 'gas';
  /** 光束被障礙擋下後的實際長度 */
  cut: number;
  /** touch：藍色攻擊正碰著玩家（只在剛碰到的瞬間判定一次） */
  blue: boolean; arm: number; vx: number; vy: number; touch: boolean;
  x: number; y: number; r: number; ang: number; spin: number; len: number;
  dmg: number; t: number; dur: number; owner: number; ownerUid: number; /** 合作：已送給隊友 */ sent: boolean;
  /** 站在範圍內持續緩速（0＝無） */
  slow: number;
}

// ── 掉落物 ────────────────────────────────────────────────
export interface Gem extends Poolable {
  x: number; y: number; px: number; py: number;
  value: number; tier: number;
  /** 0 靜置、1 回彈、2 加速吸附 */
  state: number; t: number; vx: number; vy: number; spd: number;
}
export type PickupKind = 'meat' | 'bomb' | 'coin' | 'chest';
export interface Pickup extends Poolable {
  kind: PickupKind; x: number; y: number; t: number; value: number; /** 合作：全隊共用的編號（0＝單機） */ nid: number;
}

// ── 武器執行期 ────────────────────────────────────────────
export interface WStat {
  dmg: number; cd: number; count: number; pierce: number; speed: number;
  radius: number; range: number; dur: number; kb: number; tick: number;
}
export interface WeaponInst {
  /** 流派加成中只對本武器生效的暴擊率、對首領增傷 */
  mCrit?: number; mBoss?: number;
  /** 這把武器自己的攔截額度 */
  parry?: number;
  /** 殉道血印：本次爆發由受傷觸發 */
  venge?: boolean;
  /** 符文石借來的；offUntil：被禁用到何時；lgDmg：近期對傳奇傷害 */
  temp?: boolean; offUntil?: number; lgDmg?: number;
  def: WeaponDef; id: WeaponId;
  level: number; evolved: boolean;
  cdT: number; t: number; seq: number; n: number;
  s: WStat; p: Record<string, number>;
  dmgDone: number; kills: number; gotAt: number;
  /** 對首領的傷害；bossAt＝取得時的累計首領在場秒數（算對首領 DPS 用） */
  bossDmg: number; bossAt: number;
  /** 最近 60 秒對首領傷害：以整秒分格，stamp 記該格屬於第幾秒 */
  bossRing: number[]; bossStamp: number[];
}
export interface PassiveInst { id: PassiveId; level: number; temp?: boolean; /** 被逆編輯者封印到何時 */ offUntil?: number }

// ── 升級／寶箱 ────────────────────────────────────────────
export type ChoiceKind = 'weapon' | 'passive' | 'blessing' | 'evolve';
export interface Choice {
  kind: ChoiceKind; id: string;
  name: string; desc: string; tag: string;
  isNew: boolean; toLevel: number;
  /** 選下去即可湊齊某超武配方 */
  enablesEvo: string | null;
}
export type Phase = 'playing' | 'levelup' | 'chest' | 'gameover';

// ── 地圖 ──────────────────────────────────────────────────
export interface Obstacle { x: number; y: number; hw: number; hh: number; kind: 'pillar' | 'wall' | 'seal'; v: number }
export interface Crate { /** 符文石類型索引 */ v?: number; x: number; y: number; r: number; hp: number; broken: boolean; kind: 'crate' | 'jar' | 'shrine'; bit: number; flash: number }
export interface Chunk { cx: number; cy: number; key: number; biome: number; seed: number; obstacles: Obstacle[]; crates: Crate[] }

// ── 事件（模擬 → 渲染／UI） ─────────────────────────
export type SimEventType =
  | 'dmg' | 'kill' | 'bossKill' | 'playerHurt' | 'playerCC' | 'heal' | 'gem' | 'levelup' | 'pickup' | 'shot'
  | 'arc' | 'line' | 'burst' | 'ring' | 'chain' | 'crate' | 'bomb' | 'bossSpawn' | 'bossRage'
  | 'exBoss' | 'slam' | 'evolve' | 'gameover' | 'block' | 'execute' | 'chestOpen' | 'toast' | 'dash' | 'dodge' | 'autoUp' | 'ult' | 'revive' | 'shrine' | 'plate' | 'legendWake' | 'law' | 'shotBlock' | 'sealHit' | 'timeStop' | 'devour' | 'tideRise' | 'tideEnd' | 'blueHint' | 'ban' | 'plague' | 'prismHit' | 'prismSplit' | 'blink' | 'blinkLost' | 'warp' | 'rift' | 'splat' | 'deathLock' | 'coop' | 'pvp' | 'greyBlood' | 'greyEnd' | 'vacuum' | 'twinFall' | 'twinRise' | 'sig';
export interface SimEvent {
  type: SimEventType; x: number; y: number;
  a: number; b: number; c: number; d: number; s: string;
}

// ── 輸入 ──────────────────────────────────────────────────
export interface SimInput {
  mx: number; my: number;
  /** 滑鼠導向：aim=true 時 ax/ay 為單位向量 */
  aim: boolean; ax: number; ay: number;
  /** 按下閃現：模擬處理後自行清除 */
  blink?: boolean;
}

// ── 統計 ──────────────────────────────────────────────────
export interface RunStats {
  kills: number;
  bossKills: number; defeated: string[]; topEx: number;
  damageTaken: number; healed: number; gemMerges: number; xpGained: number; chests: number;
  bossTimes: number[];
  /** 同時在場首領數最高值；首領擊殺耗時總和（秒，用於平均） */
  peakBosses: number; bossLifeSum: number;
  /** 使用過除錯面板／作弊：不上傳雲端 */
  tainted: boolean;
  /** 本局擊敗的封印傳奇：[完整解封, 提前解封] 次數，以傳奇索引為鍵 */
  felled?: Record<number, [number, number]>;
  /** AI 模式開的局：成績走榮譽榜 */
  ai?: boolean;
  /** 至少一位首領在場的累計秒數 */
  bossTime: number;
  /** 被首領飛行物命中次數、攔截掉的敵彈數 */
  shotHits: number; parried: number;
  /** 升級選項中「新取得」武器／被動出現與被選的次數（雲端統計選取率） */
  offers: Record<string, number>; picks: Record<string, number>;
  /** 各地方傳奇被解除封印的次數（重新封印後再解封也算） */ called?: number[];
  /** 與各傳奇的交戰：[總秒數, 次數] */ fights?: Record<string, [number, number]>;
  exEliteSpawned: number; exGruntSpawned: number; evolutions: number;
  /** 玩家主動提早結算 */
  endedEarly: boolean; /** 開局時是測試身分：整局有權限，也永遠不計入封神榜 */ adm?: boolean; /** 已擊倒過本局第一個精英（必掉寶箱） */ elite1?: boolean;
  /** 給玩家最後一擊的敵人 */
  killer: string;
}
/** 已退場武器（合體素材）的傷害帳本，避免結算遺失 */
export interface DamageRow { /** 符文石借用品 */ loan?: boolean; id: WeaponId; name: string; evolved: boolean; level: number; dmg: number; dps: number; kills: number; bossDmg: number; bossDps: number; boss60: number;
  /** dps／bossDps 以整局時間為分母（各列相加＝總 DPS）；own 開頭者自取得後起算 */
  ownDps: number; ownBossDps: number;
  /** 合體後移除的素材武器保留分格，讓「最近 60 秒」持續正確 */
  ring?: { bossRing: number[]; bossStamp: number[] };
}

/** 自動化驗證用的精簡快照 */
export interface WorldSnapshot {
  tick: number; time: number; x: number; y: number; hp: number; level: number; xp: number;
  kills: number; enemies: number; rng: number; hash: number;
}
