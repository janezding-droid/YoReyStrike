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
/** 區域邊長（區塊數）；地標與祭壇 */
export const BIOME_SPAN = 4;
export const LANDMARK = { chance: 0.13, ringR: 204, ringN: 9, shrineHp: 90 };
export type ShrineKind = 'fury' | 'gale' | 'aegis' | 'star';
export const SHRINES: Record<ShrineKind, { name: string; desc: string; color: string }> = {
  fury: { name: '怒火祭壇', desc: '全部傷害 +25%，持續 25 秒', color: '#ff6a4a' },
  gale: { name: '疾風祭壇', desc: '全部武器攻速 +25%，持續 25 秒', color: '#8fe8ff' },
  aegis: { name: '聖佑祭壇', desc: '立刻獲得最大生命 30% 的護壁', color: '#ffe8a0' },
  star: { name: '星隕祭壇', desc: '吸來全場寶石並降下聖炎', color: '#c8a0ff' },
};
export const SHRINE_KINDS: readonly ShrineKind[] = ['fury', 'gale', 'aegis', 'star'];
export const SHRINE = { dmg: 0.25, haste: 0.25, dur: 25, ward: 0.3 };
