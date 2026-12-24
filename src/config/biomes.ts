/** 地圖生態區：地面色票、障礙密度與外觀、環境粒子。索引即 Chunk.biome。 */
export type Ambient = 'ash' | 'ember' | 'snow' | 'spore' | 'petal' | 'glint';
export interface BiomeDef {
  id: 'ruins' | 'scorch' | 'snow' | 'swamp' | 'blood' | 'crystal'; name: string;
  /** 底色、大面積色塊、石板色、石板縫線、草色、細節強調色 */
  base: string; soil: readonly string[]; stone: readonly string[]; seam: string; tuft: string; accent: string;
  wallTop: string; wallSide: string; wallEdge: string;
  /** 障礙與木箱密度倍率、牆壁佔比、鋪石門檻（越高石板越少） */
  dense: number; crates: number; wall: number; pave: number;
  ambient: Ambient; mote: string;
}
export const BIOMES: readonly BiomeDef[] = [
  { id: 'ruins', name: '無名墓城', base: '#232125', soil: ['#2b2822', '#302c25', '#27241f'], stone: ['#2a2a2e', '#2e2d31', '#26262b', '#313033'], seam: '#19191d', tuft: '#34382a', accent: '#57534a', wallTop: '#5a5a63', wallSide: '#33333b', wallEdge: '#7a7a85', dense: 1, crates: 1, wall: 0.4, pave: 0.62, ambient: 'ash', mote: '#8a8478' },
  { id: 'scorch', name: '餘燼荒原', base: '#241a18', soil: ['#2e1f1a', '#3a241c', '#221614', '#40281c'], stone: ['#2c2220', '#342824', '#241c1b', '#392b26'], seam: '#140e0d', tuft: '#4a3420', accent: '#ff6a24', wallTop: '#4e4240', wallSide: '#2b2220', wallEdge: '#8a5a44', dense: 0.8, crates: 0.9, wall: 0.3, pave: 0.78, ambient: 'ember', mote: '#ff9a4a' },
  { id: 'snow', name: '霜寂雪原', base: '#39424e', soil: ['#465362', '#4d5b6b', '#3f4a58', '#566576'], stone: ['#3c4654', '#434e5d', '#36404c', '#4a5564'], seam: '#29313b', tuft: '#7a8a9a', accent: '#c4dcec', wallTop: '#a8bccc', wallSide: '#465666', wallEdge: '#e2f0fa', dense: 0.7, crates: 1, wall: 0.35, pave: 0.84, ambient: 'snow', mote: '#e8f4ff' },
  { id: 'swamp', name: '腐葉毒沼', base: '#1c241d', soil: ['#222c20', '#283424', '#1b241c', '#2c3622'], stone: ['#262e28', '#2b332c', '#212823', '#303830'], seam: '#141a15', tuft: '#5a7a3a', accent: '#86b04a', wallTop: '#52603e', wallSide: '#2c3424', wallEdge: '#86984e', dense: 0.85, crates: 1.1, wall: 0.25, pave: 0.82, ambient: 'spore', mote: '#b0e070' },
  { id: 'blood', name: '血月枯林', base: '#28191f', soil: ['#331e25', '#3a222a', '#28181d', '#40262b'], stone: ['#2e2228', '#35272d', '#271d22', '#3a2b31'], seam: '#170f13', tuft: '#7a3038', accent: '#c83c4c', wallTop: '#5c444a', wallSide: '#33242a', wallEdge: '#9a6a70', dense: 1.35, crates: 0.9, wall: 0.12, pave: 0.8, ambient: 'petal', mote: '#e04858' },
  { id: 'crystal', name: '幽晶深谷', base: '#1d2036', soil: ['#23284a', '#282c50', '#1c203a', '#2e3056'], stone: ['#282c44', '#2d324c', '#23273c', '#333852'], seam: '#151829', tuft: '#4a5aa0', accent: '#8ab0ff', wallTop: '#4e568c', wallSide: '#292e54', wallEdge: '#9ab0ff', dense: 0.95, crates: 1.1, wall: 0.2, pave: 0.7, ambient: 'glint', mote: '#a8c8ff' },
];
/** 區域邊長（區塊數）；地標與符文石 */
export const BIOME_SPAN = 4;
export const LANDMARK = { chance: 0.13, ringR: 204, ringN: 9 };
/** 符文石刷新間隔（秒）與三種外觀類型 */
export const RUNE_EVERY = 120;
export type RuneKind = 'boon' | 'circle' | 'bounty';
export const RUNES: Record<RuneKind, { name: string; desc: string; color: string }> = {
  boon: { name: '祝福符文石', desc: '隨機獲得一種強化', color: '#8fe8ff' },
  circle: { name: '審判符文石', desc: '原地展開法陣，持續灼傷踏入的敵人', color: '#c8a0ff' },
  bounty: { name: '召戰符文石', desc: '懸賞敵群現身，擊敗首腦可得寶箱或大量經驗', color: '#ff7a4a' },
};
export const RUNE_KINDS: readonly RuneKind[] = ['boon', 'circle', 'bounty'];
/** 祝福類的內容 */
export type ShrineKind = 'fury' | 'gale' | 'aegis' | 'star' | 'thorn' | 'loan' | 'school';
export const BOONS: Record<ShrineKind, { name: string; desc: string }> = {
  fury: { name: '怒火符文', desc: '全部傷害 +25%，持續 25 秒' },
  gale: { name: '疾風符文', desc: '全部武器攻速 +25%，持續 25 秒' },
  aegis: { name: '聖佑符文', desc: '立刻獲得最大生命 30% 的護壁' },
  star: { name: '星隕符文', desc: '降下聖炎並回復 15% 生命' },
  thorn: { name: '荊棘符文', desc: '受到的傷害降低 15%，並以 12 倍反彈給周圍敵人，持續 25 秒' },
  loan: { name: '借武符文', desc: '借得一組尚未持有的武器與突破被動，持續 25 秒' },
  school: { name: '共鳴符文', desc: '某體系的 3 件與 5 件增益對全部武器生效，持續 25 秒' },
};
/** 符文石的功能清單與權重；索引即 Crate.v。每次出現都不會與最近觸發的兩個功能相同 */
export type RuneFn = ShrineKind | 'circle' | 'bounty';
export const RUNE_FNS: readonly { id: RuneFn; kind: RuneKind; w: number }[] = [
  { id: 'fury', kind: 'boon', w: 8 }, { id: 'gale', kind: 'boon', w: 8 }, { id: 'aegis', kind: 'boon', w: 8 }, { id: 'star', kind: 'boon', w: 8 }, { id: 'thorn', kind: 'boon', w: 8 },
  { id: 'loan', kind: 'boon', w: 11 }, { id: 'school', kind: 'boon', w: 11 }, { id: 'circle', kind: 'circle', w: 19 }, { id: 'bounty', kind: 'bounty', w: 19 },
];
export const runeKindOf = (v: number): RuneKind => (RUNE_FNS[v] ?? RUNE_FNS[0]).kind;
/** hit：碰觸半徑；借武等級＝目前最高等級；schoolGap：共鳴的計算等級比目前最高武器低幾級；schoolLv：體系共鳴的最低計算等級 */
export const SHRINE = { dmg: 0.25, haste: 0.25, dur: 25, ward: 0.3, starHeal: 0.15, thorns: 12, thornCut: 0.15, hit: 40, schoolGap: 5, schoolLv: 5 };
/** 審判法陣：每跳造成最大生命的比例傷害（一般、菁英、首領） */
export const CIRCLE = { r: 240, dur: 10, tick: 0.5, grunt: 0.12, elite: 0.05, boss: 0.006, flat: 6 };
/** 召戰：小怪圈＋一名首腦；chest＝掉寶箱機率，否則給予 xpLevels 級份的經驗 */
export const BOUNTY = { minions: 10, ringR: 330, leadR: 300, leadHp: 1.8, minionXp: 3, chest: 0.5, xpLevels: 0.9 };
