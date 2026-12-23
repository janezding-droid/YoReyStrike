/**
 * 數值說明：圖鑑的 Lv1／超限 +1 數值表、升級選項的詳細數值與計算方式。
 * 公式皆直接讀 config 常數，改平衡時說明會自動跟著變。
 */
import { GROWTH, AREA, ARMOR, CAPS, COOLDOWN, CRIT, LEVELUP, MOVE, OVERLEVEL, PLAYER, SUSTAIN, TRAITS } from '../config/balance';
import { BLESSING_MAP, ASYMPTOTIC, PASSIVE_CAP, PASSIVE_MAP, PASSIVE_MAX, passiveCap, type PassiveId, type RawBonus } from '../config/passives';
import { PICKUPS } from '../config/pickups';
import { OVER_CD_MUL, OVER_CD_STEPS, WEAPON_MAP, WEAPON_MAX, type WeaponDef } from '../config/weapons';
import type { Choice, WStat } from '../sim/contracts';
import { areaMult, areaOverflowDmg, diminish, mitigate, moveSpeed, softCap } from '../sim/math';
import { findPassive, findWeapon, weaponStatsFor } from '../sim/progression';
import { baseStats, emptyRaw, type World } from '../sim/world';
import { el } from './dom';

const pc = (v: number, d = 0): string => `${(v * 100).toFixed(d)}%`;
const num = (v: number, d = 1): string => (Math.abs(v - Math.round(v)) < 1e-6 ? String(Math.round(v)) : v.toFixed(d));

// ── 武器數值表 ───────────────────────────────────────────
const WLABEL: [keyof WStat, string, (v: number) => string][] = [
  ['dmg', '每擊傷害', (v) => num(v)], ['cd', '冷卻', (v) => `${v.toFixed(2)} 秒`], ['count', '數量', (v) => String(v)], ['pierce', '穿透', (v) => String(v)],
  ['speed', '速度', (v) => num(v)], ['radius', '範圍', (v) => num(v)], ['range', '距離', (v) => num(v)], ['dur', '持續', (v) => `${v.toFixed(2)} 秒`],
  ['kb', '擊退', (v) => num(v, 0)], ['tick', '打擊間隔', (v) => `${v.toFixed(2)} 秒`],
];
/** 這把武器有意義的欄位（基礎值為 0 的不顯示；打擊間隔只給有持續時間的武器） */
const fieldsOf = (d: WeaponDef): [keyof WStat, string, (v: number) => string][] =>
  WLABEL.filter(([k]) => (k === 'tick' ? d.base.dur > 0 && (d.base.speed < 20 || d.base.tick !== 0.5) : k === 'count' || k === 'cd' || k === 'dmg' || d.base[k] !== 0));

/** 不含任何被動加成的 Lv1 與超限 +1（未進化／進化後）數值表 */
export function weaponSheet(d: WeaponDef): HTMLElement {
  const st = baseStats(), cols: [string, WStat][] = [['Lv.1', weaponStatsFor(d, 1, false, st).s], [`超限 +1`, weaponStatsFor(d, WEAPON_MAX + 1, false, st).s]];
  if (!d.fusesInto) cols.push([`進化＋超限 +1`, weaponStatsFor(d, WEAPON_MAX + 1, true, st).s]);
  const f = fieldsOf(d), t = el('div', 'sheet'); t.style.setProperty('--n', String(f.length));
  const head = el('div', 'sh head'); head.append(el('span'), ...f.map(([, n]) => el('span', '', n))); t.append(head);
  for (const [name, s] of cols) { const r = el('div', 'sh'); r.append(el('b', '', name), ...f.map(([k, , fmt]) => el('span', '', fmt(s[k])))); t.append(r); }
  return t;
}
/** 被動在某等級的原始累積值 */
export function passiveRawAt(id: PassiveId, level: number): RawBonus {
  const d = PASSIVE_MAP[id], raw = emptyRaw();
  const add = (g: Partial<RawBonus>, m: number): void => { for (const k in g) raw[k as keyof RawBonus] += (g[k as keyof RawBonus] ?? 0) * m; };
  add(d.per, level);
  if (d.at) for (const lv in d.at) if (level >= Number(lv)) add(d.at[lv as unknown as number], 1);
  if (d.overEvery && level > PASSIVE_MAX) add(d.overEvery.give, Math.floor((level - PASSIVE_MAX) / d.overEvery.n));
  return raw;
}

/** 高疊層遞減的共同說明與換算 */
type Grow = keyof typeof GROWTH.raw;
const gv = (k: Grow, v: number): number => diminish(v, GROWTH.raw[k]);
const PLAIN = new Set<Grow>(['luck']);
const ge = (k: Grow) => (v: number): string => (PLAIN.has(k) ? `實際 +${num(gv(k, v))}` : `實際 +${pc(gv(k, v), 1)}`);
const gr = (k: Grow): string => { const n = GROWTH.raw[k], t = PLAIN.has(k) ? `+${n}` : `+${pc(n)}`; return `合計 ${t} 以內完全線性；超過後為 ${t} ×（1 + ln(合計 ÷ ${t})），仍會增加但越疊越少。`; };
// ── 每種屬性：顯示方式與計算規則 ─────────────────────────
interface Info { label: string; raw: (v: number) => string; eff?: (v: number, w: World | null) => string; rule: (w: World | null) => string }
const heal = (w: World | null): number => w?.diff.heal ?? 1;
const healNote = (w: World | null): string => (w ? `（目前難度治療倍率 ×${heal(w)}）` : '（再乘上難度治療倍率：正常 ×0.8、地獄 ×0.65、超地獄 ×0.55）');
export const RAW_INFO: Record<keyof RawBonus, Info> = {
  dmg: { label: '全部傷害', raw: (v) => `+${pc(v)}`, eff: ge('dmg'), rule: () => '加算：每層直接相加（+10% 兩層＝+20%，不是 ×1.21），加總後再乘上武器本身的倍率。' + gr('dmg') },
  crit: { label: '暴擊率', raw: (v) => `+${pc(v)}`, eff: (v) => `暴擊率 ${pc(Math.min(1, PLAYER.critRate + v))}`, rule: () => `加算，基礎 ${pc(PLAYER.critRate)}，最高 100%。超過 100% 的部分每 1% 轉成暴擊傷害 +${CRIT.overflowToMult}%（基礎暴擊傷害 ×${PLAYER.critMult}）；溢出超過 ${pc(GROWTH.critKnee)} 後逐漸遞減。` },
  projSpeed: { label: '投射物速度', raw: (v) => `+${pc(v)}`, eff: (v) => `+${pc(Math.min(1, v))}`, rule: () => '加算，上限 +100%。' },
  amount: { label: '數量', raw: (v) => `+${num(v)}`, rule: () => '加算。多發武器超過該武器的數量上限時，超出部分按比例轉成傷害；單發武器每 +1 數量改為傷害 +12%（加算）。' },
  pierce: { label: '穿透', raw: (v) => `+${num(v)}`, rule: () => '加算，無上限。' },
  armor: { label: '護甲', raw: (v) => num(v), eff: (v) => { const a = softCap(v, SUSTAIN.armorMax, SUSTAIN.armorTau); return `實際護甲 ${a.toFixed(1)}，減傷 ${pc(1 - mitigate(1000, a) / 1000, 1)}`; },
    rule: () => `漸近上限：實際護甲 = ${SUSTAIN.armorMax} ×（1 − e^(−原始值 ÷ ${SUSTAIN.armorTau})），永遠到不了 ${SUSTAIN.armorMax}。受到傷害 × ${ARMOR.k} ÷（${ARMOR.k} + 實際護甲），上限約減傷 ${pc(1 - ARMOR.k / (ARMOR.k + SUSTAIN.armorMax), 1)}，每擊至少 1 點。` },
  dur: { label: '持續時間', raw: (v) => `+${pc(v)}`, eff: (v) => `+${pc(Math.min(2, v))}`, rule: () => '加算，上限 +200%。' },
  move: { label: '移動速度', raw: (v) => `+${pc(v)}`, eff: (v) => `移速 ${moveSpeed(PLAYER.speed, v).toFixed(0)}（+${pc(moveSpeed(PLAYER.speed, v) / PLAYER.speed - 1, 1)}）`,
    rule: () => `漸近上限：移速 = ${PLAYER.speed} ×（1 + ${MOVE.gain} ×（1 − e^(−加成 ÷ ${MOVE.tau})）），上限 +${pc(MOVE.gain)}（約 ${(PLAYER.speed * (1 + MOVE.gain)).toFixed(0)}），越疊越少。` },
  hp: { label: '最大生命', raw: (v) => `+${pc(v)}`, eff: (v) => `最大生命 ${(PLAYER.hp * (1 + gv('hp', v))).toFixed(0)}`, rule: () => `加算（基礎 ${PLAYER.hp}）；提高上限時目前生命按比例一起提高。${gr('hp')}` },
  haste: { label: '攻擊速度', raw: (v) => `+${pc(v)}`, eff: ge('haste'), rule: () => `加算。${gr('haste')}冷卻 = 基礎冷卻 ÷（1 + 攻速），但不低於基礎冷卻的 ${pc(COOLDOWN.floorPct)}，也不低於 ${COOLDOWN.floorAbs} 秒。持續傷害的打擊間隔只吃一半攻速。` },
  kb: { label: '擊退力', raw: (v) => `+${pc(v)}`, eff: (v) => `+${pc(Math.min(2, v))}`, rule: () => '加算，上限 +200%。' },
  leech: { label: '吸血值', raw: (v) => num(v, 2), eff: (v, w) => `每次回復 ${(softCap(v, SUSTAIN.leechMax, SUSTAIN.leechTau) * heal(w)).toFixed(2)} 點`,
    rule: (w) => `命中敵人時觸發，每 ${CAPS.leechIcd} 秒最多一次，滿血不觸發。每次回復 = ${SUSTAIN.leechMax} ×（1 − e^(−吸血值 ÷ ${SUSTAIN.leechTau})）× 難度治療倍率${healNote(w)}。漸近上限：每次最多 ${SUSTAIN.leechMax} × 治療倍率，等於每秒最多 ${(SUSTAIN.leechMax / CAPS.leechIcd).toFixed(0)} × 治療倍率點。武器自帶的吸血（血色連斬劍氣）與被動相加後一起套公式。` },
  area: { label: '攻擊範圍', raw: (v) => `+${pc(v)}`, eff: (v) => `範圍 ×${areaMult(v).toFixed(2)}`,
    rule: () => `漸近上限：範圍倍率 = 1 + ${AREA.softMax} ×（1 − e^(−加成 ÷ ${AREA.tau})），上限 +${pc(AREA.softMax)}。加成中沒有生效的部分 × ${AREA.overflowToDmg} 轉成傷害（與其他傷害相乘）。` },
  luck: { label: '幸運', raw: (v) => `+${num(v)}`, eff: ge('luck'), rule: () => gr('luck') + '提高寶箱轉盤 3 獎、5 獎的機率（轉盤上的扇區比例就是實際機率）。' },
  xp: { label: '經驗獲取', raw: (v) => `+${pc(v)}`, eff: ge('xp'), rule: () => '加算。' + gr('xp') },
  regen: { label: '固定回復', raw: (v) => num(v, 2), eff: (v, w) => `每秒 ${(softCap(v, SUSTAIN.regenFlatMax, SUSTAIN.regenFlatTau) * heal(w)).toFixed(2)} 點`,
    rule: (w) => `漸近上限：每秒回復 = ${SUSTAIN.regenFlatMax} ×（1 − e^(−原始值 ÷ ${SUSTAIN.regenFlatTau})）× 難度治療倍率${healNote(w)}，上限每秒 ${SUSTAIN.regenFlatMax} × 治療倍率點。` },
  regenPct: { label: '百分比回復', raw: (v) => pc(v, 2), eff: (v, w) => `每秒 ${pc(softCap(v, SUSTAIN.regenPctMax, SUSTAIN.regenPctTau) * heal(w), 3)} 最大生命`,
    rule: (w) => `漸近上限：每秒回復最大生命的 ${pc(SUSTAIN.regenPctMax, 1)} ×（1 − e^(−原始值 ÷ ${SUSTAIN.regenPctTau})）× 難度治療倍率${healNote(w)}，上限每秒 ${pc(SUSTAIN.regenPctMax, 1)} × 治療倍率。` },
  bossDmg: { label: '對首領與菁英傷害', raw: (v) => `+${pc(v)}`, eff: ge('bossDmg'), rule: () => '各層加算後，再與全部傷害、暴擊等相乘。' + gr('bossDmg') },
  exec: { label: '對低血量敵人傷害', raw: (v) => `+${pc(v)}`, eff: ge('exec'), rule: () => `敵人生命低於 ${pc(TRAITS.execGate)} 時生效（含首領）。各層加算後，再與其他傷害加成相乘。${gr('exec')}` },
  thorns: { label: '反傷', raw: (v) => pc(v), rule: () => `受傷時對半徑 ${TRAITS.thornsR}（吃範圍加成）內的敵人造成「減傷前的傷害 × 反傷 × 全部傷害倍率」。各層加算；閃避與無敵時間內不觸發。${gr('thorns')}` },
  rage: { label: '殘血增傷', raw: (v) => `最多 +${pc(v)}`, eff: (v, w) => (w ? `目前血量 +${pc(gv('rage', v) * Math.max(0, 1 - w.player.hp / w.player.stats.maxHp), 1)}` : '半血時 +' + pc(gv('rage', v) / 2)), rule: () => '傷害 ×（1 + 數值 × 已損失生命比例），依血量即時變化。各層加算。' + gr('rage') },
  dodge: { label: '閃避', raw: (v) => pc(v), eff: (v) => `閃避率 ${pc(softCap(v, TRAITS.dodgeMax, TRAITS.dodgeTau), 1)}`, rule: () => `漸近上限：閃避率 = ${pc(TRAITS.dodgeMax)} ×（1 − e^(−原始值 ÷ ${TRAITS.dodgeTau})），永遠到不了 ${pc(TRAITS.dodgeMax)}。閃避時完全不受傷也不受控，並無敵 ${TRAITS.dodgeIframe} 秒。` },
  tough: { label: '不屈', raw: (v) => num(v, 2), eff: (v) => { const k = softCap(v, TRAITS.toughMax, TRAITS.toughTau); return `受控時間 −${pc(k, 1)}，受傷後無敵 ${(PLAYER.iframe * (1 + k * TRAITS.toughIframe)).toFixed(2)} 秒`; }, rule: () => `漸近上限：受控時間縮短 = ${pc(TRAITS.toughMax)} ×（1 − e^(−原始值 ÷ ${TRAITS.toughTau})），上限 ${pc(TRAITS.toughMax)}。受傷後無敵 = ${PLAYER.iframe} 秒 ×（1 + 縮短比例 × ${TRAITS.toughIframe}），上限 ${(PLAYER.iframe * (1 + TRAITS.toughMax * TRAITS.toughIframe)).toFixed(2)} 秒。` },
  pickup: { label: '拾取半徑', raw: (v) => `+${pc(v)}`, eff: (v) => `半徑 ${(PLAYER.pickup * (1 + gv('pickup', v))).toFixed(0)}`, rule: () => `加算（基礎 ${PLAYER.pickup}）。${gr('pickup')}` },
};
/** 其他治療來源（不在升級選項裡，但玩家常問） */
export const HEAL_NOTES = (): string[] => [
  `升級時選「跳過」：回復 ${pc(LEVELUP.skipHealPct)} 最大生命（不受難度治療倍率影響），沒有其他上限。`,
  `開寶箱：回復 ${pc(PICKUPS.chestHeal)} 最大生命，沒有其他上限。`,
];
const keysOf = (g: Partial<RawBonus>): (keyof RawBonus)[] => (Object.keys(g) as (keyof RawBonus)[]).filter((k) => (g[k] ?? 0) !== 0);

/** 被動 Lv1 與超限 +1 的數值表（原始值 → 生效值） */
export function passiveSheet(id: PassiveId): HTMLElement {
  const a = passiveRawAt(id, 1), b = passiveRawAt(id, PASSIVE_MAX + 1), t = el('div', 'psheet');
  const ks = [...new Set([...keysOf(a), ...keysOf(b)])];
  for (const k of ks) {
    const I = RAW_INFO[k], r = el('div', 'ps');
    r.append(el('b', '', I.label), el('span', '', `Lv.1 ${I.raw(a[k])}${I.eff ? `（${I.eff(a[k], null)}）` : ''}`), el('span', '', `超限 +1 ${I.raw(b[k])}${I.eff ? `（${I.eff(b[k], null)}）` : ''}`), el('small', '', I.rule(null)));
    t.append(r);
  }
  if (PASSIVE_MAP[id].capped) {
    const m = passiveRawAt(id, passiveCap(id));
    for (const k of keysOf(m)) {
      const I = RAW_INFO[k], lim = ASYMPTOTIC.includes(k), r = el('div', 'ps');
      r.append(el('b', '', `${I.label} MAX`), el('span', '', lim ? `${I.eff!(1e6, null)}` : `${I.raw(m[k])}${I.eff ? `（${I.eff(m[k], null)}）` : ''}`), el('small', '', `超限 +${PASSIVE_CAP} 封頂。${lim ? '漸近屬性直接取趨近無限的定值。' : '加算屬性凍結在這個數值。'}${k === 'area' ? `溢出轉傷害凍結為 ×${areaOverflowDmg(m.area, areaMult(1e6)).toFixed(2)}。` : ''}`));
      t.append(r);
    }
  }
  return t;
}

// ── 升級選項詳細數值 ──────────────────────────────────────
/** 依玩家目前屬性比較「現在 → 選了之後」 */
export function choiceDetail(w: World, c: Choice): HTMLElement {
  const box = el('div', 'detail'), line = (a: string, b = ''): void => { const r = el('div', 'dl2'); r.append(el('b', '', a), el('span', '', b)); box.append(r); };
  const note = (s: string): void => { box.append(el('small', 'rule', s)); };
  if (c.kind === 'weapon') {
    const d = WEAPON_MAP[c.id as keyof typeof WEAPON_MAP], o = findWeapon(w, d.id), st = w.player.stats;
    const now = o ? weaponStatsFor(d, o.level, o.evolved, st).s : null, nx = weaponStatsFor(d, c.toLevel, o?.evolved ?? false, st).s;
    for (const [k, n, fmt] of fieldsOf(d)) {
      if (now && Math.abs(now[k] - nx[k]) < 1e-9) continue;
      line(n, now ? `${fmt(now[k])} → ${fmt(nx[k])}` : fmt(nx[k]));
    }
    if (!o) note('以上已含你目前的被動加成。');
    else if (c.toLevel <= WEAPON_MAX) note('武器升級的百分比為乘算：與前幾級的加成連乘（例：+25% 兩次＝×1.5625）。數值已含你目前的被動加成。');
    else note(`超限傷害：n 級＝×（1 + ${OVERLEVEL.dmgPer} × n），不是 ${1 + OVERLEVEL.dmgPer} 的 n 次方；n 超過 ${GROWTH.weaponKnee} 後改以 ${GROWTH.weaponKnee} ×（1 + ln(n ÷ ${GROWTH.weaponKnee})）計算，越高越少。冷卻每級 ×${OVER_CD_MUL}（最多 ${OVER_CD_STEPS} 級）。每 ${OVERLEVEL.milestone} 級里程碑：範圍 +${pc(OVERLEVEL.areaPerMilestone)}（最多 ${OVERLEVEL.areaMilestones} 次）、數量 +${OVERLEVEL.countPerMilestone}（最多 ${OVERLEVEL.countMilestones} 次）。`);
    return box;
  }
  if (c.kind === 'passive' || c.kind === 'blessing') {
    let give: Partial<RawBonus>;
    if (c.kind === 'passive') {
      const lv = findPassive(w, c.id)?.level ?? 0, a = passiveRawAt(c.id as PassiveId, lv), b = passiveRawAt(c.id as PassiveId, lv + 1);
      give = {}; for (const k of Object.keys(b) as (keyof RawBonus)[]) if (b[k] !== a[k]) give[k] = b[k] - a[k];
    } else give = BLESSING_MAP[c.id].give;
    const raw = w.raw;
    for (const k of keysOf(give)) {
      const I = RAW_INFO[k], v0 = raw[k], v1 = v0 + (give[k] ?? 0);
      line(I.label, `${I.raw(v0)} → ${I.raw(v1)}${I.eff ? `　｜　${I.eff(v0, w)} → ${I.eff(v1, w)}` : ''}`);
      note(I.rule(w));
    }
    if (c.kind === 'passive' && c.toLevel >= passiveCap(c.id as PassiveId)) note(`這一級達到超限 +${PASSIVE_CAP} 封頂（MAX）：漸近屬性直接取極限值，之後不再出現在升級與寶箱。`);
    if (c.kind === 'passive' && PASSIVE_MAP[c.id as PassiveId].at) note('另有指定等級的額外獎勵，見描述。');
    return box;
  }
  note('進化後武器數值見暫停 → 合成圖鑑 → 武器數值。');
  return box;
}
