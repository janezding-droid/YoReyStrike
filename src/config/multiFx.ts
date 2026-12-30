/** 多人增益：全體玩家共用的對戰效果與合作效果，由測試身分設定。數值是百分比。 */
export type FxKind = 'pvp' | 'coop';
export type FxId = 'cup' | 'pmove' | 'pblink' | 'reach' | 'cmove' | 'cblink' | 'boss' | 'rtime' | 'rrange';
export const FX_ITEMS: readonly { id: FxId; kind: FxKind; name: string }[] = [
  { id: 'cup', kind: 'pvp', name: '對戰改變的杯數' }, { id: 'pmove', kind: 'pvp', name: '玩家移動速度' }, { id: 'pblink', kind: 'pvp', name: '閃現冷卻' },
  { id: 'reach', kind: 'coop', name: '攻擊範圍與攻擊速度' }, { id: 'cmove', kind: 'coop', name: '玩家移動速度' }, { id: 'cblink', kind: 'coop', name: '閃現冷卻' }, { id: 'boss', kind: 'coop', name: '首領傷害（含地方傳奇）' }, { id: 'rtime', kind: 'coop', name: '救人時間' }, { id: 'rrange', kind: 'coop', name: '救人半徑' },
];
export const FX_TITLE: Record<FxKind, string> = { pvp: '對戰效果', coop: '合作效果' };
export const FX_LIMIT = 90;
export type FxSet = Partial<Record<FxId, number>>;
/** 輸入的數值是否可用：−90～90 的數字 */
export const fxOk = (v: unknown): boolean => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= FX_LIMIT;
/** 只留下某一類、合法而且不是 0 的項目 */
export const cleanFx = (s: FxSet | null | undefined, kind: FxKind): FxSet => Object.fromEntries(FX_ITEMS.filter((x) => x.kind === kind && fxOk(s?.[x.id]) && s![x.id] !== 0).map((x) => [x.id, s![x.id]!]));
/** 倍率：沒有設定就是 1 */
export const fxMul = (s: FxSet | null | undefined, id: FxId): number => 1 + (s?.[id] ?? 0) / 100;
export const fxText = (v: number): string => `${v >= 0 ? '+' : '−'}${Math.abs(v)}%`;
/** 懸賞的輸入範圍 */
export const BOUNTY = { kills: [1, 99], cups: [1, 30], slots: [1, 3], delayMax: 7 * 24 * 60, /** 領完或下架後保留多久（毫秒） */ keep: 24 * 3_600_000 } as const;
