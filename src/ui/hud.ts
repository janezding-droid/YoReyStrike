/** 局內 HUD：僅在數值變動時寫入 DOM。 */
import { bossDefAt, bossName } from '../config/bosses';
import { bySchool } from '../config/schools';
import { LEGEND, gearPinned, LEGEND_BASE, LEGENDS } from '../config/legends';
import { PASSIVE_MAX, passiveCap } from '../config/passives';
import { WEAPON_MAX } from '../config/weapons';
import { SCHOOLS, SET, type SchoolId } from '../config/schools';
import { WAVES } from '../config/waves';
import { activeFx } from '../sim/schools';
import { twinPartner } from '../sim/twins';
import { inArena } from '../sim/pvpLegends';
import type { Enemy } from '../sim/contracts';
import type { World } from '../sim/world';
import { btn, clock, el, iconEl } from './dom';
import { Minimap } from './minimap';

/** 達到這個等級後，不再提示舊首領淪為精英或雜兵 */
const EX_NOTICE_LV = 50;
interface BossBar { root: HTMLElement; name: HTMLElement; fill: HTMLElement; ash: HTMLElement; tag: HTMLElement }
/** 合作模式的戰報 */
function coopText(k: number, s: string): string {
  if (k === 4) { const [who, n] = s.split('|'); return `${who === '你' ? '你' : who + '玩家'}召喚${n}，五秒內傳送以支援`; }
  if (k === 5) return `${s || '隊友'}的不滅誓約：全隊復活並回滿生命`;
  return k === 0 ? '你倒下了：等隊友進到圈內救援' : k === 1 ? `被${s || '隊友'}救起` : k === 2 ? `救起 ${s}，分給他一半生命` : `首領登場：全隊集合到${s === '你' ? '你' : ` ${s} `}身邊`;
}
export class Hud {
  readonly root: HTMLElement;
  private xp = el('i'); private lv = el('b', 'lv'); private time = el('div', 'time'); private diff = el('div', 'diff'); private kills = el('div', 'kills'); private next = el('div', 'nextboss'); private duelt = el('div', 'duelt');
  private hp = el('i'); private hpT = el('span'); private ws = el('div', 'slots'); private ps = el('div', 'slots p'); private sch = el('div', 'schbar'); private tiers: Record<string, number> = {}; private bosses = el('div', 'bosses'); private banners = el('div', 'banners');
  private nextB = el('div', 'nextb'); private hl!: HTMLElement; private hr!: HTMLElement; private fitT = 0;
  private bars: BossBar[] = []; private memo: Record<string, string> = {}; private sig = ''; private busy = 0; private hold = 0; private pin = 0; private eye = el('div', 'eye'); private rates = el('div', 'rates'); private setRate: (v: number) => void = () => undefined;
  private lootEl = el('div', 'lootwrap'); private lootT = 0; private autoEl = el('div', 'autowrap'); private autoN: { t: number; e: HTMLElement }[] = [];
  private speed = el('button', 'speedbtn', '1×'); private map = new Minimap();
  constructor(host: HTMLElement, onPause: () => void, onSpeed: () => void, private onFx: (id: SchoolId) => void) {
    this.speed.type = 'button'; this.speed.title = '遊戲速度（F）'; this.speed.addEventListener('click', (e) => { e.stopPropagation(); this.speed.blur(); onSpeed(); });
    this.root = el('div', 'hud'); this.root.hidden = true;
    const xp = el('div', 'xpbar'); xp.append(this.xp);
    const hp = el('div', 'hpbar'); hp.append(this.hp, this.hpT);
    const left = el('div', 'hud-l'); const row = el('div', 'hud-row'); row.append(this.lv, hp); left.append(row, this.ws, this.ps, this.sch, this.map.root);
    const right = el('div', 'hud-r'); const tr = el('div', 'hud-btns'); tr.append(this.speed, btn('暫停', 'pausebtn', onPause)); const dk = el('div', 'dk'); dk.append(this.diff, this.kills); right.append(tr, this.time, dk, this.next, this.duelt);
    this.hl = left; this.hr = right; this.bosses.append(this.nextB); this.root.append(xp, left, right, this.bosses, this.banners, this.lootEl, this.autoEl, this.rates); this.eye.title = '觀戰中'; this.eye.setAttribute('role', 'img'); this.eye.setAttribute('aria-label', '觀戰中'); this.eye.hidden = this.rates.hidden = true; tr.prepend(this.eye); host.append(this.root);
  }
  /** 測試身分的倍速列：直接在戰鬥畫面點選；null＝不顯示 */
  speeds(cur: number | null, set: (v: number) => void = () => undefined): void {
    // 每幀都會呼叫：內容沒變就完全不碰畫面。重建按鈕會讓按下與放開落在不同元素上，點擊因此失效
    this.setRate = set; const k = String(cur); if (this.memo.rates === k) return; this.memo.rates = k;
    this.rates.hidden = cur === null; this.speed.hidden = cur !== null; if (cur === null) return;
    if (!this.rates.children.length) this.rates.append(...[0.5, 1, 3, 5, 10].map((v) => { const b = btn(`${v}×`, '', () => { b.blur(); this.setRate(v); }); b.dataset.v = String(v); return b; }));
    for (const b of this.rates.children) b.classList.toggle('on', (b as HTMLElement).dataset.v === k);
  }
  private set(k: string, e: HTMLElement, v: string): void { if (this.memo[k] !== v) { this.memo[k] = v; e.textContent = v; } }
  private style(k: string, e: HTMLElement, v: string): void { if (this.memo[k] !== v) { this.memo[k] = v; e.style.transform = v; } }
  reset(): void { this.map.reset(); this.memo = {}; this.sig = ''; this.busy = this.hold = this.pin = 0; this.banners.replaceChildren(); this.tiers = {}; this.sch.replaceChildren(); this.lootEl.replaceChildren(); this.lootT = 0; this.autoN = []; this.autoEl.replaceChildren(); this.ws.replaceChildren(); this.ps.replaceChildren(); }
  update(w: World, dt: number): void {
    const p = w.player, s = w.stats; { const v = w.pvp ? '1' : ''; if (this.memo.vs !== v) { this.memo.vs = v; this.root.classList.toggle('vs', !!w.pvp); } }
    this.style('xp', this.xp, `scaleX(${Math.min(1, w.xp / w.xpNext).toFixed(3)})`); this.set('lv', this.lv, `Lv.${w.level}`);
    this.set('d', this.diff, w.diff.name); this.set('t', this.time, clock(w.time)); this.set('k', this.kills, `擊殺 ${s.kills.toLocaleString()}`);
    { const v = w.wave, k = v.bossOrder, t = twinPartner(k), left = Math.ceil(Math.max(v.nextBoss, v.vacT ? v.vacT + WAVES.vacuum : 0) - w.time); const has = v.bossesAlive + v.legendsAlive > 0 || w.twins.some((x) => x.soul), s0 = w.pvp?.on || (w.cheats.noSpawn && !document.body.dataset.guide) ? '' : w.cheats.noBoss ? '首領倒數已停止' : `${bossName(k)}${t >= 0 ? `＆${bossName(t)}` : ''}　${left > 0 ? clock(left) : '即將登場'}`; this.set('nb', this.next, has ? '' : s0); this.set('nb2', this.nextB, has && !w.cheats.noBoss && left <= 30 ? s0 : ''); }
    const life = w.pvp?.on ? (w.pvp.hp / 100) * p.stats.maxHp : p.hp; // 決鬥中顯示的是決鬥生命
    this.style('hp', this.hp, `scaleX(${Math.max(0, life / p.stats.maxHp).toFixed(3)})`); { const pl = p.plagueT > 0 ? 'hpbar plague' : 'hpbar'; if (this.memo.pl !== pl) { this.memo.pl = pl; this.hp.parentElement!.className = pl; } } this.set('hpt', this.hpT, p.plagueT > 0 ? `瘟疫 ${Math.ceil(p.plagueT)}` : `${Math.min(Math.ceil(life), Math.round(p.stats.maxHp))} / ${Math.round(p.stats.maxHp)}${w.ward >= 1 ? `　護壁 ${Math.ceil(w.ward)}` : ''}`);
    this.slots(w); this.bossBars(w); this.map.update(w, dt); if ((this.fitT -= dt) <= 0) { this.fitT = 0.4; this.fit(); }
    if (this.lootT > 0 && w.phase === 'playing' && (this.lootT -= dt) <= 0) this.lootEl.replaceChildren();
    if (this.autoN.length) { for (const n of this.autoN) n.t -= dt; while (this.autoN.length && (this.autoN[0].t <= 0 || this.autoN.length > 4)) this.autoN.shift()!.e.remove(); }
    if (this.busy > 0) this.busy -= dt; if (this.hold > 0) this.hold -= dt;
  }
  /** 對戰：下一場決鬥（或本場剩餘）的時間 */
  duel(t: string, hot: boolean): void { this.set('du', this.duelt, t); const c = hot ? 'duelt hot' : 'duelt'; if (this.duelt.className !== c) this.duelt.className = c; }
  /** 直向：血條緊貼上方介面的下緣，裝備圖示換行時跟著下移 */
  private fit(): void { const d = document.body.dataset, on = d.layout === 'portrait' && !d.guide; const v = on ? `${Math.round(Math.max(this.hl.getBoundingClientRect().bottom, this.hr.getBoundingClientRect().bottom) + 6)}px` : ''; if (this.memo.fit !== v) { this.memo.fit = v; this.bosses.style.top = v; } }
  private slots(w: World): void {
    const sig = w.weapons.map((i) => i.id + i.level + i.evolved).join() + '|' + w.passives.map((i) => i.id + i.level).join() + activeFx(w) + (w.coop?.down ? 'd' : '') + w.weapons.map((i) => ((i.offUntil ?? 0) > w.time || (w.field.stop > w.time && gearPinned(i.id, i.evolved)) ? 'x' : i.temp ? 't' : '')).join('.') + w.passives.map((i) => ((i.offUntil ?? 0) > w.time ? 'x' : '')).join('.');
    if (sig === this.sig) return; const first = this.sig === ''; this.sig = sig;
    // 流派件數：2 件以上才顯示；跨過門檻時以橫幅提示
    const chips: HTMLElement[] = [], act = activeFx(w);
    for (const s of SCHOOLS) {
      const x = w.sets[s.id], was = this.tiers[s.id] ?? 0; this.tiers[s.id] = x.tier;
      if (!first && x.tier > was) this.banner(`${s.name} ${SET.tiers[x.tier - 1]} 件效果啟動${x.tier === 2 ? `：${s.fxName}` : x.tier === 3 ? `：奧義 ${s.ultName}` : ''}`, 'good');
      if (x.n < 2) continue;
      // 湊齊的流派可點擊切換額外效果；使用中的以實底標示
      const c = el(x.tier === 2 ? 'button' : 'span', 'schip' + (x.tier ? ' on' : '') + (act === s.id || x.tier === 3 ? ' act' : ''), x.tier === 3 ? `${s.name}・${s.ultName}` : x.tier === 2 ? `${s.name}${act === s.id ? `【${s.fxName}】` : ''} ${x.n}/${SET.tiers[2]}` : `${s.name} ${x.n}/${SET.tiers[x.tier]}`);
      if (x.tier === 2) c.addEventListener('click', (e) => { e.stopPropagation(); c.blur(); this.onFx(s.id); }); c.style.setProperty('--sc', s.color); chips.push(c);
    }
    this.sch.replaceChildren(...chips);
    const mk = (id: string, lv: number, max: number, evo: boolean, cap = Infinity): HTMLElement => { const d = el('div', 'slot' + (evo ? ' evo' : lv >= max ? ' max' : '')); d.append(iconEl(id, evo), el('em', lv >= cap ? 'mx' : '', lv >= cap ? 'MAX' : lv > max ? `+${lv - max}` : String(lv))); return d; };
    /** 借用中：虛線框；被封印：灰色 */
    const mark = (d: HTMLElement, loan?: boolean, off?: boolean): HTMLElement => { if (loan) d.classList.add('loan'); if (off) d.classList.add('off'); return d; };
    // 持有種類多時縮小圖示，避免佔掉戰場
    this.ws.classList.toggle('many', w.weapons.length > 10); this.ps.classList.toggle('many', w.passives.length > 12);
    this.ws.replaceChildren(...bySchool(w.weapons, (x) => x.id).map((i) => mark(mk(i.id, i.level, WEAPON_MAX, i.evolved), i.temp, !!w.coop?.down || (i.offUntil ?? 0) > w.time || (w.field.stop > w.time && gearPinned(i.id, i.evolved)))));
    this.ps.replaceChildren(...bySchool(w.passives, (x) => x.id).map((i) => mark(mk(i.id, i.level, PASSIVE_MAX, false, passiveCap(i.id)), i.temp, (i.offUntil ?? 0) > w.time)));
  }
  private bar(n: number): BossBar {
    let b = this.bars[n];
    if (!b) { b = { root: el('div', 'boss'), name: el('span', 'bn'), fill: el('i'), ash: el('u'), tag: el('span', 'bt') }; const bar = el('div', 'bossbar'); bar.append(b.fill, b.ash); const top = el('div', 'bosstop'); top.append(b.name, b.tag); b.root.append(top, bar); this.bosses.append(b.root); this.bars[n] = b; }
    return b;
  }
  private bossBars(w: World): void {
    let n = 0, below = Infinity;
    // 最多三條，最新登場者在最上
    for (let pass = 0; pass < 4; pass++) {
      let e: Enemy | null = null;
      for (const x of w.enemies.live) if (x.role === 'boss' && x.alive && x.rival < 0 && !x.phantom && !x.tide && x.bossRt?.lg?.fight !== false && (!w.pvp?.on || inArena(w, x)) && x.boss < below && (!e || x.boss > e.boss)) e = x;
      if (!e) break;
      below = e.boss;
      const b = this.bar(n);
      const k = `b${n}`, rage = e.bossRt?.phase === 2, grey = e.bossRt?.grey ?? 0, lock = e.bossRt?.lg?.lockT ?? 0, lg = (e.bossRt?.lg?.site ?? -1) >= 0;
      this.set(k + 'n', b.name, `${lg ? '地方傳奇' : bossDefAt(e.boss).title}•${bossName(e.boss)}`); this.set(k + 't', b.tag, lock > 0 ? `鎖血 ${Math.ceil(lock)} 秒` : grey > 0 ? '灰血' : rage ? '狂暴' : ''); this.style(k + 'f', b.fill, `scaleX(${(lock > 0 ? lock / LEGEND.deathLock : grey > 0 ? 0 : e.hp / e.maxHp).toFixed(3)})`); this.style(k + 'g', b.ash, `scaleX(${(lock > 0 ? 0 : e.bossRt?.gf ?? 0).toFixed(3)})`);
      const c = lock > 0 ? 'boss lock lg' : grey > 0 ? 'boss grey' : (rage ? 'boss rage' : 'boss') + (lg ? ' lg' : ''); if (b.root.className !== c) b.root.className = c;
      if (b.root.hidden) b.root.hidden = false; n++;
    }
    for (const t of w.twins) {
      const s = t.soul; if (!s) continue;
      const b = this.bar(n), k = `b${n}`;
      this.set(k + 'n', b.name, bossName(s.order)); this.set(k + 't', b.tag, `殘魂｜${Math.ceil(s.left)} 秒後復活`); this.style(k + 'f', b.fill, `scaleX(${(s.left / s.total).toFixed(3)})`); this.style(k + 'g', b.ash, 'scaleX(0)');
      if (b.root.className !== 'boss soul') b.root.className = 'boss soul';
      if (b.root.hidden) b.root.hidden = false; n++;
    }
    for (let i = n; i < this.bars.length; i++) if (!this.bars[i].root.hidden) this.bars[i].root.hidden = true;
  }
  /** wish：被自動降速時玩家原本的倍速 */
  /** locked：枯竭沙漏在場，倍速亂跳且不能調整 */
  setSpeed(n: number, wish = n, locked = false): void {
    const k = `${n}|${wish}|${locked}`; if (this.memo.spd === k) return; this.memo.spd = k;
    this.speed.disabled = locked; if (locked) { this.speed.textContent = `${n.toFixed(1)}×`; this.speed.className = 'speedbtn sand'; return; }
    this.speed.textContent = wish > n ? `${n}×（自動）` : `${n}×`; this.speed.className = 'speedbtn' + (n > 1 ? ' fast' : wish > n ? ' held' : ''); }
  /** 自動升級提示：角落小字條，數秒後自行消失 */
  private autoNote(id: string, name: string, tag: string): void {
    const d = el('div', 'autoit'); if (id === 'heal') d.classList.add('heal'); else d.append(iconEl(id)); d.append(el('span', '', `${name}　${tag}`)); this.autoEl.append(d); this.autoN.push({ t: 4, e: d });
  }
  /** 開箱獎勵清單：獨立於橫幅佇列，戰鬥畫面中停留數秒，不會被擠掉或蓋住 */
  loot(tier: number, items: { id: string; name: string; tag: string; evo: boolean }[]): void {
    const d = el('div', 'lootbox'), l = el('div', 'loots'); d.append(el('b', '', `寶箱 ${tier} 獎`), l);
    for (const x of items) { const r = el('span', 'lootit'); r.append(iconEl(x.id, x.evo), el('span', '', `${x.name}　${x.tag}`)); l.append(r); }
    this.lootEl.replaceChildren(d); // 連開多個寶箱時只留最新一則
    this.lootT = 5;
  }
  /** hold：傳奇首次介紹顯示期間，牠自己的招式提示先不蓋掉介紹 */
  /** 戰報：新的一則立刻取代舊的，不排隊。minor 為次要提示，不蓋掉正在顯示的戰報 */
  banner(t: string, c = '', minor = false, dur = 0): void {
    if (this.pinned || (minor && this.busy > 0)) return;
    const b = el('div', `banner ${c}`, t); this.busy = dur || (c === 'ex' ? 3.6 : 2.4); b.style.animationDuration = `${this.busy}s`; b.addEventListener('animationend', () => b.remove()); this.banners.replaceChildren(b);
  }
  /** 固定顯示：這段時間內不會被其他戰報取代 */
  fixed(t: string, sec: number): void { this.pin = 0; this.banner(t, 'pin', false, sec); this.pin = performance.now() + sec * 1000; }
  /** 固定戰報顯示中。用實際時間計算：暫停時動畫照樣會播完，不能只算遊戲時間 */
  get pinned(): boolean { return performance.now() < this.pin; }
  /** 有人在觀看這一局 */
  watched(on: boolean): void { this.eye.hidden = !on; }
  consume(w: World): void {
    for (let i = 0; i < w.evN; i++) {
      const e = w.events[i];
      if (e.type === 'bossSpawn') { const h = e.b === 2 && e.c ? LEGENDS[e.a - LEGEND_BASE].hint : ''; this.banner(h || (e.b === 2 ? `地方傳奇　${e.s}　解封` : e.b ? `雙生首領　${e.s}　降臨：須接連擊殺` : `${bossDefAt(e.a).title}　${e.s}　降臨`), 'boss-in', false, h ? 4 : 0); if (h) this.hold = 4; }
      else if (e.type === 'twinFall') this.banner(`${e.s} 化為殘魂！${Math.round(e.b)} 秒內擊殺另一位${e.c > 0 ? `（囚魂 +${Math.round(e.c)} 秒）` : ''}`, 'boss-in');
      else if (e.type === 'twinRise') this.banner(`${e.s} 復活（${e.b}／${e.c}）`, 'boss-in');
      else if (e.type === 'plate') { if (e.a < e.b) this.banner(`${e.s}　封印 ${e.a}／${e.b}`, 'ex'); }
      else if (e.type === 'legendWake') this.banner(e.b ? `${e.s}正在掙脫束縛` : `${e.s} 的封印正在崩解`, 'boss-in');
      else if (e.type === 'blueHint') this.banner('藍色攻擊：站著不動就不會受傷', 'blue');
      else if (e.type === 'ban') this.banner(`${e.c ? '法則異常禁用了' : '逆編輯者封印了'}【${e.s}】${e.b > 1 ? `等 ${e.b} 件` : ''}`, 'boss-in', this.hold > 0 || e.c > 0);
      else if (e.type === 'devour') this.banner(`黑潮吞噬了【${e.s}】`, 'boss-in', this.hold > 0);
      else if (e.type === 'tideRise') this.banner(`${e.s} 化為黑潮型態`, 'boss-in');
      else if (e.type === 'plague') this.banner('染上瘟疫', 'boss-in');
      else if (e.type === 'prismSplit') { if (e.a) this.banner('錯位棱鏡分裂：虛影打不死，旋轉十字的才是本體', 'boss-in', false, 4); }
      else if (e.type === 'greyBlood') this.banner(`${e.s} 進入灰血：趁現在猛攻，讓灰血佔滿整條血`, 'boss-in');
      else if (e.type === 'greyEnd') this.banner(`${e.s} 帶著剩下的紅血再起`, 'boss-in');
      else if (e.type === 'bossRage') this.banner(`${e.s} 進入狂暴`, 'boss-in');
      else if (e.type === 'bossKill') this.banner(e.b ? `${e.s}已被討伐` : `${e.s} 已伏誅`, 'good');
      else if (e.type === 'exBoss') { if (w.level < EX_NOTICE_LV) this.banner(e.s, 'ex'); }
      else if (e.type === 'evolve') this.banner(`超武覺醒：${e.s}`, 'good');
      else if (e.type === 'revive') this.banner(w.coop ? '不滅誓約：再起！誓約降 3 級' : '不滅誓約：再起！誓約退回 Lv.1', 'good');
      else if (e.type === 'shrine') { if (e.b) this.banner(e.s, 'good'); }
      else if (e.type === 'coop') this.banner(coopText(e.a, e.s), e.a === 1 || e.a === 2 || e.a === 5 ? 'good' : 'boss-in');
      else if (e.type === 'law') this.fixed(e.s, 3);
      else if (e.type === 'rift') this.banner('空間裂隙：首領闖進結界', 'boss-in');
      else if (e.type === 'blinkLost') this.banner('閃現碰到藍色攻擊：次數全部進入冷卻', 'boss-in');
      else if (e.type === 'toast') this.banner(e.s, 'boss-in');
      else if (e.type === 'pvp') { if (e.a === 2) this.banner('倒下！原地滿血再起', 'boss-in'); else if (e.a === 5) this.banner(`${e.s} 倒下了`, 'good', true); }
      else if (e.type === 'autoUp') { const [id, name, tag] = e.s.split('|'); this.autoNote(id, name, tag); }
    }
  }
}
