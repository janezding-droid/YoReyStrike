/** 對戰模式的局內介面：倒數、計分列（點擊可指定目標）、決鬥生命、戰意商店，以及結束後的名次與 Elo。 */
import { PVP, SHOP, SIDE_COLORS, type ShopId } from '../config/pvp';
import { PASSIVE_MAP, PASSIVE_MAX, type PassiveId } from '../config/passives';
import { WEAPON_MAP, WEAPON_MAX, type WeaponId } from '../config/weapons';
import { ELO } from '../config/pvp';
import { eloDeltas, loadParse, scorers, sidesOf, stakesOf, teamOf, tierOf, tierText, type GearLine, type PvpRoom } from '../sim/pvpRules';
import type { World } from '../sim/world';
import { btn, el, iconEl, Modal } from './dom';
import type { PvpGame } from './pvpGame';

const mmss = (ms: number): string => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
/** 某位玩家目前的武器與被動（圖示＋等級） */
export function gearView(d: PvpRoom, i: number): HTMLElement {
  const g = loadParse(d.l?.[i]), box = el('div', 'pvpgear'); box.style.setProperty('--pc', SIDE_COLORS[i]); box.append(el('b', '', `${d.u[i]?.name ?? ''}　Lv.${d.s?.[i]?.lv ?? 1}`));
  const line = (l: GearLine[], max: number, name: (x: GearLine) => string): HTMLElement => { const r = el('div', 'slots'); for (const x of l) { const q = el('div', 'slot' + (x.evo ? ' evo' : x.lv >= max ? ' max' : '')); q.title = name(x); q.append(iconEl(x.id, x.evo), el('em', '', x.lv > max ? `+${x.lv - max}` : String(x.lv))); r.append(q); } return r; };
  const ws = g.w.filter((x) => x.id in WEAPON_MAP), ps = g.p.filter((x) => x.id in PASSIVE_MAP); if (!ws.length) box.append(el('small', '', '尚未收到裝備資料')); else box.append(line(ws, WEAPON_MAX, (x) => (x.evo ? WEAPON_MAP[x.id as WeaponId].evo.name : WEAPON_MAP[x.id as WeaponId].name)), line(ps, PASSIVE_MAX, (x) => PASSIVE_MAP[x.id as PassiveId].name)); return box;
}
/** 決鬥中的對手列：方位、距離、血條、武器與被動 */
class FoeList {
  readonly root = el('div', 'coophud foelist'); private rows = new Map<number, { b: HTMLElement; arr: HTMLElement; s: HTMLElement; hp: HTMLElement; g: HTMLElement; sig: string }>();
  update(w: World, d: PvpRoom): void {
    const P = w.pvp!; this.root.hidden = !P.on; if (!P.on) { if (this.rows.size) { this.rows.clear(); this.root.replaceChildren(); } return; }
    for (const r of P.rivals) {
      let q = this.rows.get(r.side);
      if (!q) { const b = el('div', 'coopchip'), arr = el('i', 'arr', '➤'), t = el('span'), s = el('small'), bar = el('div', 'cb'), hp = el('u'), g = el('div', 'foegear'); b.style.setProperty('--pc', SIDE_COLORS[r.side]); t.append(el('b', '', r.name), s); bar.append(hp); b.append(arr, t, bar, g); this.root.append(b); q = { b, arr, s, hp, g, sig: '' }; this.rows.set(r.side, q); this.root.classList.toggle('many', P.rivals.length > 4); }
      const e = w.enemies.live.find((x) => x.alive && x.uid === r.uid), dx = (e?.x ?? r.tx) - w.player.x, dy = (e?.y ?? r.ty) - w.player.y; q.b.classList.toggle('off', r.down);
      q.arr.style.transform = `rotate(${Math.atan2(dy, dx).toFixed(2)}rad)`; q.hp.style.width = `${r.down ? 0 : Math.max(0, Math.min(100, r.hp))}%`; const t = `${P.rivals.length > 4 ? '' : `Lv.${d.s?.[r.side]?.lv ?? 1}　`}${r.down ? '倒下' : `${Math.round(Math.hypot(dx, dy) / 10)} 步`}`; if (q.s.textContent !== t) q.s.textContent = t;
      if (q.sig !== r.load) { q.sig = r.load; const L = loadParse(r.load); q.g.replaceChildren(...L.w.filter((x) => x.id in WEAPON_MAP).map((x) => iconEl(x.id, x.evo)), ...L.p.filter((x) => x.id in PASSIVE_MAP).map((x) => iconEl(x.id, false, 'ico p'))); }
    }
  }
}
export class PvpHud {
  private foes = new FoeList();
  private gear = el('div', 'pvpgears'); private gearBtn = btn('看對手裝備', 'pvpsee', () => { this.pin = !this.pin; this.t = 1; }); private pin = false; private gearSig = '';
  private raise = el('div', 'pvpraise'); private raiseT = el('span'); private raising = false;
  readonly root = el('div', 'pvphud'); private count = el('div', 'duelcount'); private chips = el('div', 'pvpchips'); private aim = btn('', 'pvpaim', () => { const g = this.game; if (!g) return; const f = g.foes(); g.target = f[(f.indexOf(g.aim()) + 1) % f.length]; this.t = 1; }); private endT = 0; private was = false; private done = 0;
  private shop = el('div', 'pvpshop'); private will = el('div', 'pvpwill'); private sig = ''; private btns = new Map<ShopId, HTMLButtonElement>(); private game: PvpGame | null = null; private w: World | null = null; private t = 0;
  /** clock：把「決鬥 分:秒」顯示在首領倒數下方 */
  constructor(host: HTMLElement, private clock: (t: string, hot: boolean) => void) {
    const row = el('div', 'pvpbtns');
    SHOP.forEach((s, i) => { const q = btn('', 'pvpbuy', () => { if (this.game && this.w) { this.game.buy(this.w, s.id); this.sig = ''; this.t = 1; } }); q.title = `${s.desc}（數字鍵 ${i + 1}）`; q.append(el('b', '', s.name), el('small', '', String(s.cost))); this.btns.set(s.id, q); row.append(q); });
    const top = el('div', 'rrow'); top.append(this.will, this.aim); this.shop.append(top, row); this.raise.append(this.raiseT, ...PVP.raise.map((p) => btn(`加注 ${p}%`, 'btn small primary', () => { const g = this.game; if (!g || this.raising || g.link.data.rb) return; this.raising = true; void g.link.raise(p).finally(() => { this.raising = false; this.t = 1; }); })));
    this.foes.root.hidden = true; host.append(this.foes.root); this.root.append(this.chips, this.raise, this.gearBtn, this.gear); this.root.hidden = this.shop.hidden = this.count.hidden = true; host.append(this.root, this.shop, this.count);
  }
  start(g: PvpGame): void { document.body.dataset.pvp = '1'; this.game = g; this.sig = this.gearSig = ''; this.pin = false; this.root.classList.toggle('team', g.link.data.mode === 'team'); this.t = 1; this.endT = this.done = 0; this.was = false; this.root.hidden = false; }
  stop(): void { this.foes.root.hidden = true; delete document.body.dataset.pvp; this.game = null; this.w = null; this.root.hidden = this.shop.hidden = this.count.hidden = true; this.clock('', false); }
  key(code: string): boolean { const i = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5'].indexOf(code); if (i < 0 || !this.game || !this.w || this.w.phase !== 'playing') return false; this.game.buy(this.w, SHOP[i].id); this.t = 1; return true; }
  update(w: World, dt: number): void {
    const g = this.game; if (!g) return; this.w = w; const wait = g.waitMs(), P = w.pvp!, st = g.st, now = g.link.now(); this.count.hidden = wait <= 0; if (wait > 0) this.count.textContent = String(Math.ceil(wait / 1000));
    if ((this.t += dt) < 0.2) return; this.t = 0;
    const d = g.link.data, toward = g.aim(); this.foes.update(w, d);
    this.clock(!st || st.phase === 'over' ? '' : `決鬥 ${mmss(st.phase === 'clash' ? st.at + PVP.clash - now : st.at - now)}`, st?.phase === 'clash' || (!!st && st.at - now < 10_000));
    // 比分、對手與看裝備：只在決鬥開始前與結束後各出現幾秒
    if ((this.was && !P.on) || (st && st.resolved > this.done)) this.endT = now; this.was = P.on; this.done = st?.resolved ?? 0;
    const glance = !!st && !P.on && ((st.phase === 'hunt' && st.at - now <= PVP.glance) || now - this.endT <= PVP.glance);
    // 賽點加注：先按的一方成為主動方
    const pot = stakesOf(d).reduce((a, b) => a + b, 0), can = !!st?.mp && st.phase === 'hunt' && !d.rb && st.at - now > PVP.raiseClose && !g.link.practice; this.raise.hidden = !st?.mp; for (const x of this.raise.querySelectorAll('button')) { (x as HTMLButtonElement).hidden = !can; (x as HTMLButtonElement).disabled = this.raising; }
    this.raiseT.textContent = `獎池 ${pot} 杯${can ? '　對手只跟一半' : ''}`;
    const show = glance && this.pin; this.gearBtn.hidden = this.chips.hidden = !glance; this.gearBtn.textContent = this.pin ? '收起裝備' : '看對手裝備'; this.gear.hidden = !show; if (!glance) this.pin = false;
    if (show) { const l = g.foes(), sg = l.map((i) => d.l?.[i] ?? '').join('/') + l.join() + l.map((i) => d.s?.[i]?.lv ?? 1).join(); if (sg !== this.gearSig) { this.gearSig = sg; this.gear.replaceChildren(...l.map((i) => gearView(d, i))); } }
    const on = st?.phase === 'clash';
    const info = sidesOf(d).map((i) => { const s = d.s?.[i], hp = i === g.side ? (P.on ? P.hp : (100 * w.player.hp) / w.player.stats.maxHp) : g.rivalHp(w, i); return { i, n: d.u[i]?.name ?? '', p: st?.pts[i] ?? 0, lv: i === g.side ? w.level : s?.lv ?? 1, hp: Math.round(hp), off: !!d.q?.[i], down: on && d.r?.[st!.k]?.[i] != null && d.r[st!.k][i] < 1000 }; });
    const sig = JSON.stringify(info) + toward;
    if (sig !== this.sig) {
      this.sig = sig;
      this.chips.replaceChildren(...info.map((x) => {
        const c = btn('', 'pvpchip' + (x.i === g.side ? ' me' : '') + (x.i === toward ? ' aim' : '') + (x.off || x.down ? ' off' : ''), () => { if (x.i !== g.side) { g.target = x.i; this.t = 1; } }); c.style.setProperty('--pc', SIDE_COLORS[x.i]);
        const hp = el('i'); hp.style.width = `${Math.max(0, Math.min(100, x.hp))}%`; const top = el('div'); top.append(el('b', '', x.i === g.side ? '你' : (teamOf(d, x.i) === teamOf(d, g.side) ? '友 ' : '') + x.n), el('strong', '', d.u[x.i]?.bot && !g.link.practice && d.mode === 'ffa' ? '人機' : `${x.p} 分`)); const bar = el('u'); bar.append(hp); c.append(top, el('small', '', x.off ? '離線' : x.down ? '倒下' : `Lv.${x.lv}${x.i === toward ? '　目標' : ''}`), bar); return c;
      }));
    }
    this.shop.hidden = P.on || !st || st.phase !== 'hunt' || w.phase !== 'playing'; if (this.shop.hidden) return;
    this.will.textContent = `戰意 ${Math.floor(P.will)}　磨刃 ${P.blade}　護符 ${P.guard}${P.curseT > 0 ? `　詛咒中 ${Math.ceil(P.curseT)} 秒` : ''}`;
    { const f = g.foes(); this.aim.hidden = f.length < 2; this.aim.textContent = `目標：${d.u[toward]?.name ?? ''}`; }
    for (const [id, q] of this.btns) { const why = g.blocked(w, id); q.disabled = !!why; }
  }
}
/** 對戰結束：1v1 只顯示勝者；其餘依名次。附上獎池與 Elo 變化 */
export class PvpResult extends Modal {
  constructor(host: HTMLElement, private again: () => void, private home: () => void) { super(host, 'pvpend'); }
  present(g: PvpGame, order: number[], pts: number[]): void {
    const d = g.link.data, us = sidesOf(d).map((i) => d.u[i]), S = new Set(scorers(d)), ds = eloDeltas(d, order), st = stakesOf(d), pot = st.reduce((a, b) => a + b, 0), p = el('div', 'panel'), list = el('div', 'pvprank'), T = teamOf(d, order[0]), won = teamOf(d, g.side) === T, duel = d.mode === 'duel', prac = g.link.practice, sign = (v: number): string => `${v >= 0 ? '+' : '−'}${Math.abs(v)}`;
    p.append(el('h2', '', d.mode === 'ffa' ? (won ? '第一名！' : `第 ${order.indexOf(g.side) + 1} 名`) : won ? '勝利！' : '落敗'));
    (duel ? order.slice(0, 1) : order).forEach((i, k) => {
      const u = us[i], e = u.elo + ds[i], r = el('div', 'pvprow' + (i === g.side ? ' me' : '')); r.style.setProperty('--pc', SIDE_COLORS[i]);
      const el2 = el('span', 'elo', prac ? '練習' : u.bot ? '人機' : u.cap ? `${u.elo}杯（不計）` : `${e}杯（${sign(ds[i])}）`), t = el('span', 'tier', prac || u.bot ? '' : tierText(e)); t.style.color = tierOf(e).color;
      r.append(el('b', 'no', d.mode === 'ffa' ? (S.has(i) ? String(k + 1) : '—') : teamOf(d, i) === T ? '勝' : '敗'), el('span', 'nm', i === g.side ? `${u.name}（你）` : u.name), el('span', '', d.q?.[i] ? '離線' : S.has(i) ? `${pts[i]} 分` : '不計分'), el('span', '', `擊殺 ${(d.s?.[i]?.k ?? 0).toLocaleString()}`), t, el2); list.append(r);
    });
    const bar = el('div', 'bar'); bar.append(btn('再來一場', 'btn primary', () => this.again()), btn('回到標題', 'btn', () => this.home()));
    p.append(list, el('p', 'hint', prac ? '練習場不影響杯數與勝敗。' : `獎池 ${pot} 杯，你下注 ${st[g.side]} 杯${d.rb ? `（含賽點加注）` : ''}，結果 ${d.u[g.side].cap ? `不計（今天已滿 ${ELO.perDay} 場）` : sign(ds[g.side])}。${d.mode === 'ffa' ? '獎池依名次分配，最後一名拿不到。' : '勝方拿走整個獎池。'}`), bar); this.root.replaceChildren(p); this.show();
  }
}
