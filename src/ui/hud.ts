/** 局內 HUD：僅在數值變動時寫入 DOM。 */
import { MAP } from '../config/balance';
import { BIOMES } from '../config/biomes';
import { BOSSES, bossName } from '../config/bosses';
import { PASSIVE_MAX, passiveCap } from '../config/passives';
import { WEAPON_MAX } from '../config/weapons';
import { SCHOOLS, SET, type SchoolId } from '../config/schools';
import { SLOTTED } from '../sim/progression';
import { activeFx } from '../sim/schools';
import type { Enemy } from '../sim/contracts';
import type { World } from '../sim/world';
import { btn, clock, el, iconEl } from './dom';

interface BossBar { root: HTMLElement; name: HTMLElement; fill: HTMLElement; tag: HTMLElement }
export class Hud {
  readonly root: HTMLElement;
  private xp = el('i'); private lv = el('b', 'lv'); private time = el('div', 'time'); private diff = el('div', 'diff'); private kills = el('div', 'kills'); private streak = el('div', 'streak');
  private hp = el('i'); private hpT = el('span'); private ws = el('div', 'slots'); private ps = el('div', 'slots p'); private sch = el('div', 'schbar'); private tiers: Record<string, number> = {}; private bosses = el('div', 'bosses'); private banners = el('div', 'banners');
  private bars: BossBar[] = []; private memo: Record<string, string> = {}; private sig = ''; private queue: { t: string; c: string }[] = []; private busy = 0;
  private lootEl = el('div', 'lootwrap'); private lootT = 0; private autoEl = el('div', 'autowrap'); private autoN: { t: number; e: HTMLElement }[] = [];
  private speed = el('button', 'speedbtn', '1×');
  constructor(host: HTMLElement, onPause: () => void, onSpeed: () => void, private onFx: (id: SchoolId) => void) {
    this.speed.type = 'button'; this.speed.title = '遊戲速度（F）'; this.speed.addEventListener('click', (e) => { e.stopPropagation(); this.speed.blur(); onSpeed(); });
    this.root = el('div', 'hud'); this.root.hidden = true;
    const xp = el('div', 'xpbar'); xp.append(this.xp);
    const hp = el('div', 'hpbar'); hp.append(this.hp, this.hpT);
    const left = el('div', 'hud-l'); const row = el('div', 'hud-row'); row.append(this.lv, hp); left.append(row, this.ws, this.ps, this.sch);
    const right = el('div', 'hud-r'); const tr = el('div', 'hud-btns'); tr.append(this.speed, btn('暫停', 'pausebtn', onPause)); right.append(tr, this.diff, this.kills, this.streak);
    this.root.append(xp, left, this.time, right, this.bosses, this.banners, this.lootEl, this.autoEl); host.append(this.root);
  }
  private set(k: string, e: HTMLElement, v: string): void { if (this.memo[k] !== v) { this.memo[k] = v; e.textContent = v; } }
  private style(k: string, e: HTMLElement, v: string): void { if (this.memo[k] !== v) { this.memo[k] = v; e.style.transform = v; } }
  reset(): void { this.memo = {}; this.sig = ''; this.queue = []; this.busy = 0; this.banners.replaceChildren(); this.tiers = {}; this.sch.replaceChildren(); this.lootEl.replaceChildren(); this.lootT = 0; this.autoN = []; this.autoEl.replaceChildren(); this.ws.replaceChildren(); this.ps.replaceChildren(); }
  update(w: World, dt: number): void {
    const p = w.player, s = w.stats;
    this.style('xp', this.xp, `scaleX(${Math.min(1, w.xp / w.xpNext).toFixed(3)})`); this.set('lv', this.lv, `Lv.${w.level}`);
    this.set('d', this.diff, `${w.diff.name}・${BIOMES[w.map.chunk(Math.floor(w.player.x / MAP.chunk), Math.floor(w.player.y / MAP.chunk)).biome % BIOMES.length].name}`); this.set('t', this.time, clock(w.time)); this.set('k', this.kills, `擊殺 ${s.kills.toLocaleString()}`);
    this.set('s', this.streak, s.streak >= 15 ? `${s.streak} 連殺` : '');
    const big = s.streak >= 100 ? 'streak hot' : 'streak'; if (this.memo.sc !== big) { this.memo.sc = big; this.streak.className = big; }
    this.style('hp', this.hp, `scaleX(${Math.max(0, p.hp / p.stats.maxHp).toFixed(3)})`); this.set('hpt', this.hpT, `${Math.min(Math.ceil(p.hp), Math.round(p.stats.maxHp))} / ${Math.round(p.stats.maxHp)}${w.ward >= 1 ? `　護壁 ${Math.ceil(w.ward)}` : ''}`);
    this.slots(w); this.bossBars(w);
    if (this.lootT > 0 && w.phase === 'playing' && (this.lootT -= dt) <= 0) this.lootEl.replaceChildren();
    if (this.autoN.length) { for (const n of this.autoN) n.t -= dt; while (this.autoN.length && (this.autoN[0].t <= 0 || this.autoN.length > 4)) this.autoN.shift()!.e.remove(); }
    this.busy -= dt;
    if (this.busy <= 0 && this.queue.length) { const q = this.queue.shift()!; const b = el('div', `banner ${q.c}`, q.t); this.banners.replaceChildren(b); this.busy = q.c === 'ex' ? 3.6 : 2.4; b.addEventListener('animationend', () => b.remove()); b.style.animationDuration = `${this.busy}s`; }
  }
  private slots(w: World): void {
    const sig = w.weapons.map((i) => i.id + i.level + i.evolved).join() + '|' + w.passives.map((i) => i.id + i.level).join() + w.slotsW + w.slotsP + activeFx(w);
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
    const pad = (n: number): HTMLElement[] => Array.from({ length: Math.max(0, n) }, () => el('div', 'slot empty'));
    // 持有種類多時縮小圖示，避免佔掉戰場
    this.ws.classList.toggle('many', w.weapons.length > 10); this.ps.classList.toggle('many', w.passives.length > 12);
    this.ws.replaceChildren(...w.weapons.map((i) => mk(i.id, i.level, WEAPON_MAX, i.evolved)), ...(SLOTTED ? pad(w.slotsW - w.weapons.length) : []));
    this.ps.replaceChildren(...w.passives.map((i) => mk(i.id, i.level, PASSIVE_MAX, false, passiveCap(i.id))), ...(SLOTTED ? pad(w.slotsP - w.passives.length) : []));
  }
  private bar(n: number): BossBar {
    let b = this.bars[n];
    if (!b) { b = { root: el('div', 'boss'), name: el('span', 'bn'), fill: el('i'), tag: el('span', 'bt') }; const bar = el('div', 'bossbar'); bar.append(b.fill); const top = el('div', 'bosstop'); top.append(b.name, b.tag); b.root.append(top, bar); this.bosses.append(b.root); this.bars[n] = b; }
    return b;
  }
  private bossBars(w: World): void {
    let n = 0, below = Infinity;
    // 最多三條，最新登場者在最上
    for (let pass = 0; pass < 3; pass++) {
      let e: Enemy | null = null;
      for (const x of w.enemies.live) if (x.role === 'boss' && x.alive && x.boss < below && (!e || x.boss > e.boss)) e = x;
      if (!e) break;
      below = e.boss;
      const b = this.bar(n);
      const k = `b${n}`, rage = e.bossRt?.phase === 2;
      this.set(k + 'n', b.name, bossName(e.boss)); this.set(k + 't', b.tag, `${BOSSES[e.boss % BOSSES.length].title}${rage ? '｜狂暴' : ''}`); this.style(k + 'f', b.fill, `scaleX(${(e.hp / e.maxHp).toFixed(3)})`);
      const c = rage ? 'boss rage' : 'boss'; if (b.root.className !== c) b.root.className = c;
      if (b.root.hidden) b.root.hidden = false; n++;
    }
    for (const t of w.twins) {
      const s = t.soul; if (!s) continue;
      const b = this.bar(n), k = `b${n}`;
      this.set(k + 'n', b.name, bossName(s.order)); this.set(k + 't', b.tag, `殘魂｜${Math.ceil(s.left)} 秒後復活`); this.style(k + 'f', b.fill, `scaleX(${(s.left / s.total).toFixed(3)})`);
      if (b.root.className !== 'boss soul') b.root.className = 'boss soul';
      if (b.root.hidden) b.root.hidden = false; n++;
    }
    for (let i = n; i < this.bars.length; i++) if (!this.bars[i].root.hidden) this.bars[i].root.hidden = true;
  }
  /** wish：被自動降速時玩家原本的倍速 */
  setSpeed(n: number, wish = n): void { this.speed.textContent = wish > n ? `${n}×（自動）` : `${n}×`; this.speed.className = 'speedbtn' + (n > 1 ? ' fast' : wish > n ? ' held' : ''); }
  /** 自動升級提示：角落小字條，數秒後自行消失 */
  private autoNote(id: string, name: string, tag: string): void {
    const d = el('div', 'autoit'); if (id === 'heal') d.classList.add('heal'); else d.append(iconEl(id)); d.append(el('span', '', `${name}　${tag}`)); this.autoEl.append(d); this.autoN.push({ t: 4, e: d });
  }
  /** 跳過轉盤時的獎勵清單：獨立於橫幅佇列，戰鬥畫面中停留數秒，不會被擠掉或蓋住 */
  loot(tier: number, items: { id: string; name: string; tag: string; evo: boolean }[]): void {
    const d = el('div', 'lootbox'), l = el('div', 'loots'); d.append(el('b', '', `寶箱 ${tier} 獎`), l);
    for (const x of items) { const r = el('span', 'lootit'); r.append(iconEl(x.id, x.evo), el('span', '', `${x.name}　${x.tag}`)); l.append(r); }
    this.lootEl.prepend(d); while (this.lootEl.children.length > 2) this.lootEl.lastChild?.remove();
    this.lootT = 5;
  }
  banner(t: string, c = ''): void { if (this.queue.length < 6) this.queue.push({ t, c }); }
  consume(w: World): void {
    for (let i = 0; i < w.evN; i++) {
      const e = w.events[i];
      if (e.type === 'bossSpawn') this.banner(e.b ? `雙生首領　${e.s}　降臨：須接連擊殺` : `${BOSSES[e.a % BOSSES.length].title}　${e.s}　降臨`, 'boss-in');
      else if (e.type === 'twinFall') this.banner(`${e.s} 化為殘魂！${Math.round(e.b)} 秒內擊殺另一位${e.c > 0 ? `（囚魂 +${Math.round(e.c)} 秒）` : ''}`, 'boss-in');
      else if (e.type === 'twinRise') this.banner(`${e.s} 復活（${e.b}／${e.c}）`, 'boss-in');
      else if (e.type === 'runes') this.banner('符文石重新點亮', 'good');
      else if (e.type === 'bossRage') this.banner(`${e.s} 進入狂暴`, 'boss-in');
      else if (e.type === 'bossKill') this.banner(`${e.s} 已伏誅`, 'good');
      else if (e.type === 'exBoss') this.banner(e.s, 'ex');
      else if (e.type === 'evolve') this.banner(`超武覺醒：${e.s}`, 'good');
      else if (e.type === 'revive') this.banner('不滅誓約：再起！誓約退回 Lv.1', 'good');
      else if (e.type === 'shrine') this.banner(e.s, 'good');
      else if (e.type === 'autoUp') { const [id, name, tag] = e.s.split('|'); this.autoNote(id, name, tag); }
      else if (e.type === 'slot') this.banner(`${e.s}，軍械槽突破 +1`, 'good');
    }
  }
}
