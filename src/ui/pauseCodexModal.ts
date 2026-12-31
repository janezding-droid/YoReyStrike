/** 暫停選單：出傷、流派、志願、戰況、圖鑑、設定。 */
import { BLESSING_MAP, PASSIVES, PASSIVE_MAP } from '../config/passives';
import { WEAPONS, WEAPON_MAP, WEAPON_MAX } from '../config/weapons';
import { canEvolve, damageRows, describeDelta, findPassive, findWeapon, weaponName } from '../sim/progression';
import { short } from '../render/fxRenderer';
import { HEAL_NOTES, passiveSheet, weaponSheet } from './statDetail';
import type { AutoPlan, World } from '../sim/world';
import { bySchool } from '../config/schools';
import { glossary } from './glossary';
import { fxSheet, schoolBadge, schoolGroups, schoolPanel } from './schoolUi';
import { affinityText } from '../sim/schools';
import { baseStats } from '../sim/world';
import { passiveLv, poolPanel, wishPanel } from './wishPanel';
import { debugPanel, type DebugHooks } from './debugPanel';
import { PLAYER } from '../config/balance';
import { isAdmin } from '../net/cloud';
import { gmTarget } from '../net/online';
import { mitigate } from '../sim/math';
import { moveSpeed } from '../sim/movement';
import { AUTO_SPEED } from './autoSpeed';
import { btn, clock, el, iconEl, Modal } from './dom';

export interface Settings { dmgText: 'all' | 'crit' | 'off'; detail: boolean; 
  /** 首領在場或低血量時自動回到 1 倍速 */
  autoSlow: boolean;
  /** 本人同意後才生效；只有特定名字會看到這個選項 */
  gm?: boolean;
  /** 降低我方擊退的百分比（0＝原值） */
  kbCut: number;
  auto: AutoPlan;
  /** 對戰剔除池 */ pool?: string[] }
export interface PauseHooks { resume(): void; quit(): void; endRun(): void; settings: Settings; apply(): void; debug: DebugHooks; diag(): void; /** 老玩家的新手導引改放在這裡；null＝不顯示 */ guide?(): (() => void) | null; /** 正在被觀看 */ watched?(): boolean; /** 對戰中：對手目前的裝備 */ rivals?(): HTMLElement[] }
type Tab = 'state' | 'dmg' | 'school' | 'wish' | 'codex' | 'set' | 'debug' | 'report';
/** 目前開著哪些分頁（觀看端據此重現） */
export interface PauseState { tab: Tab; dtab: DmgTab; ctab: CodexTab; wtab?: WishTab }
/** 觀看端自己的選單：只看資訊，另有發送戰報分頁 */
export interface Peek { resume(): void; quit(): void; /** 沒有權限發送戰報時為 null */ report: HTMLElement | null }
type DmgTab = 'all' | 'boss' | 'boss60';
type WishTab = 'plan' | 'pool';
type CodexTab = 'recipe' | 'weapons' | 'passives';
/** 分頁標籤列 */
export function subTabs<T extends string>(cur: T, opts: readonly (readonly [T, string])[], set: (v: T) => void): HTMLElement { const n = el('nav', 'subtabs'); for (const [v, t] of opts) n.append(btn(t, 'stab' + (v === cur ? ' on' : ''), () => set(v))); return n; }
/** 特殊權限只在單機有效 */
const power = (w: World): boolean => isAdmin() && !w.pvp && !w.coop;
export class PauseModal extends Modal {
  private tab: Tab = 'dmg'; private dtab: DmgTab = 'all'; private ctab: CodexTab = 'recipe'; private wtab: WishTab = 'plan'; private w: World | null = null;
  constructor(host: HTMLElement, private h: PauseHooks) { super(host, 'pause'); }
  /** peek：觀看別人時只看資訊，不能操作 */
  private peek: Peek | null = null;
  /** 重現別人的選單；gt＝對方看得到「接受惡整」 */
  private as: { gt: boolean } | null = null;
  get state(): PauseState { return { tab: this.tab, dtab: this.dtab, ctab: this.ctab, wtab: this.wtab }; }
  mirror(w: World, s: PauseState, gt: boolean): void { this.w = w; this.peek = null; this.as = { gt }; this.tab = s.tab === 'debug' || s.tab === 'report' ? 'dmg' : s.tab; this.dtab = s.dtab; this.ctab = s.ctab; this.wtab = s.wtab ?? 'plan'; this.render(); this.show(); }
  present(w: World, tab?: Tab, peek: Peek | null = null): void { this.w = w; this.peek = peek; if (tab) this.tab = tab; if ((this.tab === 'debug' && !power(w)) || (this.tab === 'report' && !peek?.report)) this.tab = 'dmg'; this.render(); this.show(); }
  private render(): void {
    const tabs = el('nav', 'tabs'); for (const [t, n] of [['dmg', '出傷'], ['school', '流派'], ['wish', '志願'], ['state', '戰況'], ...(this.peek ? (this.peek.report ? [['report', '發送戰報']] as const : []) : [['codex', '圖鑑'], ['set', '設定']] as const), ...(this.w && !this.peek && !this.as && power(this.w) ? [['debug', '除錯'] as const] : [])] as const) tabs.append(btn(n, 'tab' + (this.tab === t ? ' on' : ''), () => { this.tab = t; this.render(); }));
    const body = el('div', 'body'); body.append(this.tab === 'report' && this.peek?.report ? this.peek.report : this.tab === 'debug' ? debugPanel(this.w!, this.h.debug) : this.tab === 'state' ? this.status() : this.tab === 'dmg' ? this.dmg() : this.tab === 'school' ? schoolPanel(this.w!, () => this.render()) : this.tab === 'wish' ? this.wish() : this.tab === 'codex' ? this.codex() : this.sets());
    const K = this.peek; if (K) { const b2 = el('div', 'bar two'), q = el('div', 'panel wide peek'); if (this.tab === 'wish' || this.tab === 'school') body.classList.add('lock'); b2.append(btn('繼續觀看', 'btn primary', () => K.resume()), btn('退出觀看', 'btn', () => K.quit())); q.append(tabs, body, b2); this.root.replaceChildren(q); return; }
    const bar = el('div', 'bar three'); bar.append(btn('繼續遊戲', 'btn primary', () => this.h.resume()), btn('提早結算', 'btn', () => this.h.endRun()), btn('回到標題', 'btn', () => this.h.quit()));
    const p = el('div', 'panel wide'); p.append(tabs, body, bar); this.root.replaceChildren(p);
  }
  /** 觀戰狀態改變時更新設定分頁 */
  refresh(): void { if (this.open && this.tab === 'set') this.render(); }
  private wish(): HTMLElement {
    const S = this.h.settings, plan = (): HTMLElement => wishPanel(this.w!, (this.peek || this.as ? this.w!.auto : null) ?? S.auto, () => { if (!this.peek) this.h.apply(); }); if (this.peek) return plan();
    const box = el('div'); box.append(subTabs(this.wtab, [['plan', '升級志願'], ['pool', '對戰剔除池']], (v) => { this.wtab = v; this.render(); }), this.wtab === 'pool' ? poolPanel(() => S.pool ?? [], (v) => { S.pool = v; this.h.apply(); }) : plan()); return box;
  }
  private status(): HTMLElement {
    const w = this.w!, s = w.player.stats, d = el('div', 'state'), pc = (v: number): string => `${Math.round(v * 100)}%`, mv = Math.round((moveSpeed(w) / PLAYER.speed - 1) * 100);
    const rows: [string, string][] = [['難度', w.diff.name], ['存活', clock(w.time)], ['等級', String(w.level)], ['生命', `${Math.ceil(w.player.hp)} / ${Math.round(s.maxHp)}`], ['傷害', pc(s.dmgMult)], ['暴擊率', pc(s.critRate) + (w.buffCrit ? `（增幅 +${pc(w.buffCrit)}）` : '')], ['攻速', `+${pc(s.haste)}` + (w.buffHaste ? `（增幅 ×${(1 + w.buffHaste).toFixed(2)}）` : '')], ['範圍', pc(s.areaMult)], ['護甲／減傷', `${s.armor.toFixed(0)}／${((1 - mitigate(1e4, s.armor) / 1e4) * 100).toFixed(1)}%`], ['移動速度', `${mv >= 0 ? '+' : '−'}${Math.abs(mv)}%`], ['幸運', s.luck.toFixed(0)], ['經驗', pc(s.xpMult)], ['回復／秒', (s.regenFlat + s.regenPct * s.maxHp).toFixed(1)]];
    const dl = el('dl', 'stats'); for (const [a, b] of rows) { const r = el('div'); r.append(el('dt', '', a), el('dd', '', b)); dl.append(r); }
    const list = el('div', 'owned'); for (const i of bySchool(w.weapons.filter((x) => !x.temp), (x) => x.id)) { const r = el('div', 'own'); r.append(iconEl(i.id, i.evolved), el('b', '', weaponName(i)), el('span', '', i.level > WEAPON_MAX ? `超限 +${i.level - WEAPON_MAX}` : `Lv.${i.level}`)); list.append(r); }
    for (const i of bySchool(w.passives.filter((x) => !x.temp), (x) => x.id)) { const r = el('div', 'own'); r.append(iconEl(i.id), el('b', '', PASSIVE_MAP[i.id].name), el('span', '', passiveLv(i.id, i.level))); list.append(r); }
    for (const [id, n] of w.blessings) { const r = el('div', 'own'); r.append(iconEl(id), el('b', '', BLESSING_MAP[id].name), el('span', '', `${n} 層`)); list.append(r); }
    const foes = this.h.rivals?.() ?? []; if (foes.length) { const g = el('div', 'pvpgears'); g.append(...foes); d.append(el('h3', '', '對手裝備'), g); }
    d.append(dl, list, el('p', 'seed', `種子碼 ${w.seed}`)); return d;
  }
  /** 出傷：全部／只算首領／最近 60 秒對首領 */
  private dmg(): HTMLElement {
    const w = this.w!, box = el('div', 'dmgtab');
    box.append(subTabs(this.dtab, [['all', '全部出傷'], ['boss', '對首領'], ['boss60', '最近 60 秒（首領）']], (v) => { this.dtab = v; this.render(); }));
    const rows = damageRows(w), val = (r: (typeof rows)[number]): number => (this.dtab === 'all' ? r.dmg : this.dtab === 'boss' ? r.bossDmg : r.boss60);
    const sorted = rows.filter((r) => val(r) > 0).sort((a, b) => val(b) - val(a)), sum = sorted.reduce((a, r) => a + val(r), 0), top = sorted[0] ? val(sorted[0]) : 1;
    const bt = w.stats.bossTime, total = this.dtab === 'all' ? `總傷害 ${short(sum)}　總 DPS ${short(sum / Math.max(1, w.time))}` : this.dtab === 'boss' ? `對首領總傷害 ${short(sum)}　首領在場 ${clock(bt)}　對首領 DPS ${short(sum / Math.max(1, bt))}` : `最近 60 秒對首領 ${short(sum)}　平均每秒 ${short(sum / 60)}`;
    box.append(el('p', 'note', total));
    if (!sorted.length) { box.append(el('p', 'note', this.dtab === 'all' ? '還沒有造成傷害。' : this.dtab === 'boss' ? '還沒有對首領造成傷害。' : '最近 60 秒沒有對首領造成傷害。')); return box; }
    const tb = el('div', 'dmg');
    for (const r of sorted) {
      const v = val(r), dps = this.dtab === 'all' ? `DPS ${short(r.dps)}（取得後 ${short(r.ownDps)}）` : this.dtab === 'boss' ? `對首領 DPS ${short(r.bossDps)}（取得後 ${short(r.ownBossDps)}）` : `每秒 ${short(v / 60)}`;
      const q = el('div', 'drow'), bar = el('div', 'dbar'), f = el('i'); f.style.transform = `scaleX(${(v / top).toFixed(3)})`; bar.append(f);
      const mid = el('div', 'dmid'), l = el('div', 'dl'); l.append(el('b', '', r.name), el('span', '', `${short(v)}　${((v / (sum || 1)) * 100).toFixed(1)}%　${dps}`)); mid.append(l, bar); q.append(iconEl(r.id, r.evolved), mid); tb.append(q);
    }
    box.append(tb);
    box.append(el('p', 'hint', this.dtab === 'all' ? 'DPS＝該武器傷害 ÷ 本局總時間，各武器相加等於總 DPS。「取得後」只從拿到武器那一刻起算，適合比較較晚取得的武器。' : this.dtab === 'boss' ? '對首領 DPS＝對首領傷害 ÷ 本局首領在場總時間，各武器相加等於總對首領 DPS。' : '只計算最近 60 秒內打在首領身上的傷害。'));
    return box;
  }
  private codex(): HTMLElement {
    const all = el('div');
    all.append(subTabs(this.ctab, [['recipe', '超武配方'], ['weapons', '武器數值'], ['passives', '被動數值']], (v) => { this.ctab = v; this.render(); }));
    if (this.ctab === 'weapons') {
      all.append(el('p', 'hint', '不含任何被動加成的數值。超限 +1＝Lv.5 再升 1 級；進化＋超限 +1＝進化後再超限 1 級。特殊效果依序為 Lv.1 ／ 超限 +1 ／ 進化＋超限 +1。武器升級的百分比互相連乘；超限傷害每級 +18%，超過 +25 後逐漸遞減。'));
      all.append(...schoolGroups(WEAPONS, (x) => x.id, (x) => {
        const r = el('article', 'wsheet' + (findWeapon(this.w!, x.id) ? ' have' : '')), h = el('div', 'wsh');
        h.append(iconEl(x.id), el('b', '', x.name), schoolBadge(x.id), el('small', '', x.fusesInto ? `合體素材 → ${WEAPON_MAP[x.fusesInto].evo.name}` : `進化 → ${x.evo.name}（${describeDelta(x.evo.mul)}）`));
        r.append(h, el('p', '', x.desc), weaponSheet(x)); const fx = fxSheet(x, x.fusesInto ? [{ lv: 1, evo: false }, { lv: 6, evo: false }] : [{ lv: 1, evo: false }, { lv: 6, evo: false }, { lv: 6, evo: true }], baseStats()); if (fx) r.append(fx); return r;
      }));
      return all;
    }
    if (this.ctab === 'passives') {
      all.append(el('p', 'hint', '原始值為各層相加的結果，括號內為套用上限後實際生效的數值。治療相關的難度倍率另計。'));
      all.append(...schoolGroups(PASSIVES, (p) => p.id, (p) => { const r = el('article', 'wsheet' + (findPassive(this.w!, p.id) ? ' have' : '')), h = el('div', 'wsh'); h.append(iconEl(p.id), el('b', '', p.name), schoolBadge(p.id), el('small', '', p.desc)); const a1 = affinityText(p.id, 1), a5 = affinityText(p.id, 5), tail = (s: string): string => s.slice(s.indexOf('+'));
        r.append(h, passiveSheet(p.id), el('p', '', `${a1.pair}（Lv.5 ${tail(a5.pair)}）`), el('p', '', `${a1.ally}（Lv.5 ${tail(a5.ally)}）`)); return r; }));
      const hn = el('article', 'wsheet'); hn.append(el('b', '', '其他治療來源')); for (const s of HEAL_NOTES()) hn.append(el('p', '', s)); all.append(hn);
      return all;
    }
    const w = this.w!, d = el('div', 'codex');
    d.append(...schoolGroups(WEAPONS.filter((x) => !x.fusesInto), (x) => x.id, (x) => {
      const o = findWeapon(w, x.id), e = x.evo, pas = e.passive ? findPassive(w, e.passive) : undefined, par = e.partner ? findWeapon(w, e.partner) : undefined;
      const ready = o ? canEvolve(w, o) : false, r = el('article', `rec${o ? ' have' : ''}${ready ? ' ready' : ''}${o?.evolved ? ' done' : ''}`);
      const eq = el('div', 'eq'), cell = (id: string, on: boolean, label: string, evo = false): HTMLElement => { const q = el('div', 'cell' + (on ? ' on' : '')); q.append(iconEl(id, evo), el('small', '', label)); return q; };
      eq.append(cell(x.id, !!o, `${x.name} Lv.5`), el('i', '', '＋'), e.partner ? cell(e.partner, !!par || !!o?.evolved, `${WEAPON_MAP[e.partner].name} Lv.5`) : cell(e.passive!, !!pas, PASSIVE_MAP[e.passive!].name), el('i', '', '→'), cell(x.id, !!o?.evolved, e.name, true));
      const st = o?.evolved ? (o.level > WEAPON_MAX ? `已超限 +${o.level - WEAPON_MAX}` : '已進化') : ready ? '就緒可進化：擊破首領或菁英取得寶箱' : o ? `已擁有 Lv.${o.level}` : '';
      r.append(eq, el('p', '', e.desc)); if (st) r.append(el('span', 'st', st)); return r;
    }));
    const ph = el('div', 'plist'); ph.append(...schoolGroups(PASSIVES, (p) => p.id, (p) => { const o = findPassive(w, p.id), r = el('div', 'own' + (o ? ' have' : '')); r.append(iconEl(p.id), el('b', '', p.name), el('span', '', o ? passiveLv(p.id, o.level) : ''), el('small', '', p.desc)); return r; }));
    all.append(el('h3', '', '名詞說明'), glossary(), el('h3', '', `超武配方（${WEAPONS.filter((x) => !x.fusesInto).length} 組）`), d, el('h3', '', `被動（${PASSIVES.length} 種；標示 MAX 者最高超限 +15，其餘可無限升級）`), ph); return all;
  }
  private sets(): HTMLElement {
    const S = this.h.settings, d = el('div', 'sets');
    const grp = <T extends string>(label: string, cur: T, opts: [T, string][], set: (v: T) => void): void => { const r = el('div', 'set'); r.append(el('b', '', label)); const g = el('div', 'seg'); for (const [v, n] of opts) g.append(btn(n, v === cur ? 'on' : '', () => { set(v); this.h.apply(); this.render(); })); r.append(g); d.append(r); };
    grp('傷害數字', S.dmgText, [['all', '全部'], ['crit', '只看暴擊'], ['off', '關閉']], (v) => (S.dmgText = v));
    if (this.as ? this.as.gt : gmTarget()) grp('接受惡整', S.gm ? 'on' : 'off', [['on', '開啟'], ['off', '關閉']], (v) => (S.gm = v === 'on'));
    grp('自動回到 1 倍速', S.autoSlow ? 'on' : 'off', [['on', '開啟'], ['off', '關閉']], (v) => (S.autoSlow = v === 'on'));
    d.append(el('p', 'hint', `首領在場，或生命降到 ${AUTO_SPEED.low * 100}% 以下時改為 1×；首領清空且生命回到 ${AUTO_SPEED.safe * 100}% 以上超過 ${AUTO_SPEED.hold} 秒後恢復原倍速。期間手動改過倍速就以你的設定為準。`));
    grp('降低擊退', String(S.kbCut), [['0', '不降低（原值）'], ['25', '−25%'], ['50', '−50%'], ['75', '−75%'], ['100', '完全不擊退']], (v) => (S.kbCut = Number(v)));
    d.append(el('p', 'hint', `你的武器把敵人推開的力道${S.kbCut ? `目前為原本的 ${100 - S.kbCut}%` : '目前為原值'}。覺得敵人被推出攻擊範圍時可以調低。`));
    grp('升級計算方式', S.detail ? 'on' : 'off', [['off', '收起'], ['on', '展開']], (v) => (S.detail = v === 'on'));
    const r = el('div', 'set'); r.append(el('b', '', '測試工具'), btn('觸控診斷', 'btn', () => this.h.diag())); if (this.h.watched?.()) r.append(el('span', 'eyeline', '觀戰中：有人正在觀看你的畫面')); d.append(r); const G = this.h.guide?.(); if (G) { const q = el('div', 'set'); q.append(el('b', '', '新手導引'), btn('再看一次', 'btn', G)); d.append(q); }
    d.append(el('p', 'hint', 'WASD／方向鍵移動。Esc 或 P 暫停。升級時按 1、2、3 選牌，R 重抽、X 排除、C 跳過、V 計算方式。戰鬥中按 Shift、空白鍵或滑鼠右鍵閃現。湊齊兩個以上流派時，按 G 或點左上角的流派標籤切換額外效果。遊戲速度：畫面右上角的倍速鈕或按 F 切換 1×／2×／3×。'));
    return d;
  }
}
