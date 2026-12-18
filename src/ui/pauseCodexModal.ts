/** 暫停選單：戰況、完整合成圖鑑、設定。 */
import { BLESSING_MAP, PASSIVES, PASSIVE_MAP, PASSIVE_MAX } from '../config/passives';
import { WEAPONS, WEAPON_MAP, WEAPON_MAX } from '../config/weapons';
import { canEvolve, findPassive, findWeapon, weaponName } from '../sim/progression';
import type { World } from '../sim/world';
import type { AimMode, ControlMode } from '../input/inputManager';
import { btn, clock, el, iconEl, Modal } from './dom';

export interface Settings { mode: ControlMode; aim: AimMode; muted: boolean; shake: boolean; fx: 'full' | 'clear'; dmgText: 'all' | 'crit' | 'off' }
export interface PauseHooks { resume(): void; restart(): void; quit(): void; endRun(): void; settings: Settings; apply(): void; debug(): void; diag(): void }
type Tab = 'state' | 'codex' | 'set';
export class PauseModal extends Modal {
  private tab: Tab = 'state'; private w: World | null = null;
  constructor(host: HTMLElement, private h: PauseHooks) { super(host, 'pause'); }
  present(w: World): void { this.w = w; this.render(); this.show(); }
  private render(): void {
    const tabs = el('nav', 'tabs'); for (const [t, n] of [['state', '戰況'], ['codex', '合成圖鑑'], ['set', '設定']] as const) tabs.append(btn(n, 'tab' + (this.tab === t ? ' on' : ''), () => { this.tab = t; this.render(); }));
    const body = el('div', 'body'); body.append(this.tab === 'state' ? this.state() : this.tab === 'codex' ? this.codex() : this.sets());
    const bar = el('div', 'bar'); bar.append(btn('繼續戰鬥', 'btn primary', () => this.h.resume()), btn('提早結算', 'btn', () => this.h.endRun()), btn('重新開始', 'btn', () => this.h.restart()), btn('回到標題', 'btn', () => this.h.quit()));
    const p = el('div', 'panel wide'); p.append(tabs, body, bar); this.root.replaceChildren(p);
  }
  private state(): HTMLElement {
    const w = this.w!, s = w.player.stats, d = el('div', 'state'), pc = (v: number): string => `${Math.round(v * 100)}%`;
    const rows: [string, string][] = [['難度', w.diff.name], ['存活', clock(w.time)], ['等級', String(w.level)], ['生命', `${Math.ceil(w.player.hp)} / ${Math.round(s.maxHp)}`], ['傷害', pc(s.dmgMult)], ['暴擊率', pc(s.critRate)], ['攻速', `+${pc(s.haste)}`], ['範圍', pc(s.areaMult)], ['護甲', s.armor.toFixed(0)], ['移速', s.moveSpeed.toFixed(0)], ['幸運', s.luck.toFixed(0)], ['經驗', pc(s.xpMult)], ['回復／秒', (s.regenFlat + s.regenPct * s.maxHp).toFixed(1)]];
    const dl = el('dl', 'stats'); for (const [a, b] of rows) { const r = el('div'); r.append(el('dt', '', a), el('dd', '', b)); dl.append(r); }
    const list = el('div', 'owned'); for (const i of w.weapons) { const r = el('div', 'own'); r.append(iconEl(i.id, i.evolved), el('b', '', weaponName(i)), el('span', '', i.level > WEAPON_MAX ? `超限 +${i.level - WEAPON_MAX}` : `Lv.${i.level}`)); list.append(r); }
    for (const i of w.passives) { const r = el('div', 'own'); r.append(iconEl(i.id), el('b', '', PASSIVE_MAP[i.id].name), el('span', '', i.level > PASSIVE_MAX ? `超限 +${i.level - PASSIVE_MAX}` : `Lv.${i.level}`)); list.append(r); }
    for (const [id, n] of w.blessings) { const r = el('div', 'own'); r.append(iconEl(id), el('b', '', BLESSING_MAP[id].name), el('span', '', `${n} 層`)); list.append(r); }
    d.append(dl, list, el('p', 'seed', `種子碼 ${w.seed}`)); return d;
  }
  private codex(): HTMLElement {
    const w = this.w!, d = el('div', 'codex');
    for (const x of WEAPONS) {
      if (x.fusesInto) continue;
      const o = findWeapon(w, x.id), e = x.evo, pas = e.passive ? findPassive(w, e.passive) : undefined, par = e.partner ? findWeapon(w, e.partner) : undefined;
      const ready = o ? canEvolve(w, o) : false, r = el('article', `rec${o ? ' have' : ''}${ready ? ' ready' : ''}${o?.evolved ? ' done' : ''}`);
      const eq = el('div', 'eq'), cell = (id: string, on: boolean, label: string, evo = false): HTMLElement => { const q = el('div', 'cell' + (on ? ' on' : '')); q.append(iconEl(id, evo), el('small', '', label)); return q; };
      eq.append(cell(x.id, !!o, `${x.name} Lv.5`), el('i', '', '＋'), e.partner ? cell(e.partner, !!par || !!o?.evolved, `${WEAPON_MAP[e.partner].name} Lv.5`) : cell(e.passive!, !!pas, PASSIVE_MAP[e.passive!].name), el('i', '', '→'), cell(x.id, !!o?.evolved, e.name, true));
      const st = o?.evolved ? (o.level > WEAPON_MAX ? `已超限 +${o.level - WEAPON_MAX}` : '已進化') : ready ? '就緒可進化：擊破首領或菁英取得寶箱' : o ? `已擁有 Lv.${o.level}` : '';
      r.append(eq, el('p', '', e.desc)); if (st) r.append(el('span', 'st', st)); d.append(r);
    }
    const ph = el('div', 'plist'); for (const p of PASSIVES) { const o = findPassive(w, p.id), r = el('div', 'own' + (o ? ' have' : '')); r.append(iconEl(p.id), el('b', '', p.name), el('span', '', o ? `Lv.${o.level}` : ''), el('small', '', p.desc)); ph.append(r); }
    const all = el('div'); all.append(el('h3', '', '超武配方（29 組）'), d, el('h3', '', '被動（14 種，可無限疊加）'), ph); return all;
  }
  private sets(): HTMLElement {
    const S = this.h.settings, d = el('div', 'sets');
    const grp = <T extends string>(label: string, cur: T, opts: [T, string][], set: (v: T) => void): void => { const r = el('div', 'set'); r.append(el('b', '', label)); const g = el('div', 'seg'); for (const [v, n] of opts) g.append(btn(n, v === cur ? 'on' : '', () => { set(v); this.h.apply(); this.render(); })); r.append(g); d.append(r); };
    grp('操作模式', S.mode, [['auto', '自動'], ['landscape', '橫屏搖桿'], ['portrait', '直屏拖曳']], (v) => (S.mode = v));
    grp('攻擊朝向', S.aim, [['auto', '自動鎖敵'], ['mouse', '滑鼠導向']], (v) => (S.aim = v));
    grp('音效', S.muted ? 'off' : 'on', [['on', '開啟'], ['off', '靜音']], (v) => (S.muted = v === 'off'));
    grp('我方特效', S.fx, [['clear', '清晰（淡化）'], ['full', '標準']], (v) => (S.fx = v));
    grp('傷害數字', S.dmgText, [['all', '全部'], ['crit', '只看暴擊'], ['off', '關閉']], (v) => (S.dmgText = v));
    grp('畫面震動', S.shake ? 'on' : 'off', [['on', '開啟'], ['off', '關閉']], (v) => (S.shake = v === 'on'));
    const r = el('div', 'set'); r.append(el('b', '', '測試工具'), btn('開關除錯面板（F3）', 'btn', () => this.h.debug()), btn('觸控診斷', 'btn', () => this.h.diag())); d.append(r);
    d.append(el('p', 'hint', 'WASD／方向鍵移動。Esc 或 P 暫停。升級時按 1、2、3 選牌，R 重抽、X 排除、C 跳過。空白鍵或 Enter 跳過轉盤。'));
    return d;
  }
}
