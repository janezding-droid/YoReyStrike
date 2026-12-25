/** 對戰模式的局內介面：倒數、計分列（點擊可指定目標）、決鬥生命、戰意商店，以及結束後的名次與 Elo。 */
import { PVP, SHOP, SIDE_COLORS, type ShopId } from '../config/pvp';
import { eloDeltas, sidesOf, tierOf, tierText } from '../sim/pvpRules';
import type { World } from '../sim/world';
import { btn, el, Modal } from './dom';
import type { PvpGame } from './pvpGame';

const mmss = (ms: number): string => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
export class PvpHud {
  readonly root = el('div', 'pvphud'); private count = el('div', 'duelcount'); private head = el('div', 'pvphead'); private chips = el('div', 'pvpchips'); private me = el('div', 'pvpme'); private bar = el('i'); private barT = el('span');
  private shop = el('div', 'pvpshop'); private will = el('div', 'pvpwill'); private sig = ''; private btns = new Map<ShopId, HTMLButtonElement>(); private game: PvpGame | null = null; private w: World | null = null; private t = 0;
  constructor(host: HTMLElement) {
    const b = el('div', 'pvphp'); b.append(this.bar, this.barT); this.me.append(b);
    const row = el('div', 'pvpbtns');
    SHOP.forEach((s, i) => { const q = btn('', 'pvpbuy', () => { if (this.game && this.w) { this.game.buy(this.w, s.id); this.sig = ''; this.t = 1; } }); q.title = `${s.desc}（數字鍵 ${i + 1}）`; q.append(el('b', '', s.name), el('small', '', String(s.cost))); this.btns.set(s.id, q); row.append(q); });
    this.shop.append(this.will, row); this.root.append(this.head, this.chips, this.me); this.root.hidden = this.shop.hidden = this.count.hidden = true; host.append(this.root, this.shop, this.count);
  }
  start(g: PvpGame): void { document.body.dataset.pvp = '1'; this.game = g; this.sig = ''; this.t = 1; this.root.hidden = false; }
  stop(): void { delete document.body.dataset.pvp; this.game = null; this.w = null; this.root.hidden = this.shop.hidden = this.count.hidden = true; }
  key(code: string): boolean { const i = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5'].indexOf(code); if (i < 0 || !this.game || !this.w || this.w.phase !== 'playing') return false; this.game.buy(this.w, SHOP[i].id); this.t = 1; return true; }
  update(w: World, dt: number): void {
    const g = this.game; if (!g) return; this.w = w; const wait = g.waitMs(), P = w.pvp!, st = g.st, now = g.link.now(); this.count.hidden = wait <= 0; if (wait > 0) this.count.textContent = String(Math.ceil(wait / 1000));
    this.me.hidden = !P.on; if (P.on) { this.bar.style.transform = `scaleX(${(P.hp / 100).toFixed(3)})`; this.barT.textContent = `決鬥生命 ${Math.ceil(P.hp)}%`; }
    if ((this.t += dt) < 0.2) return; this.t = 0;
    const d = g.link.data, toward = g.aim();
    this.head.textContent = !st ? '準備開戰' : st.phase === 'clash' ? `第 ${st.k + 1}／${PVP.rounds} 輪決鬥　${mmss(st.at + PVP.clash - now)}` : `獵場　第 ${st.k + 1} 輪決鬥 ${mmss(st.at - now)} 後開始`;
    const on = st?.phase === 'clash'; this.head.classList.toggle('hot', on || (!!st && st.phase === 'hunt' && st.at - now < 10_000));
    const info = sidesOf(d).map((i) => { const s = d.s?.[i], hp = i === g.side ? (P.on ? P.hp : (100 * w.player.hp) / w.player.stats.maxHp) : g.rivalHp(w, i); return { i, n: d.u[i]?.name ?? '', p: st?.pts[i] ?? 0, lv: i === g.side ? w.level : s?.lv ?? 1, hp: Math.round(hp), off: !!d.q?.[i], down: on && d.r?.[st!.k]?.[i] != null && d.r[st!.k][i] < 1000 }; });
    const sig = JSON.stringify(info) + toward;
    if (sig !== this.sig) {
      this.sig = sig;
      this.chips.replaceChildren(...info.map((x) => {
        const c = btn('', 'pvpchip' + (x.i === g.side ? ' me' : '') + (x.i === toward ? ' aim' : '') + (x.off || x.down ? ' off' : ''), () => { if (x.i !== g.side) { g.target = x.i; this.t = 1; } }); c.style.setProperty('--pc', SIDE_COLORS[x.i]);
        const hp = el('i'); hp.style.width = `${Math.max(0, Math.min(100, x.hp))}%`; const top = el('div'); top.append(el('b', '', x.i === g.side ? '你' : x.n), el('strong', '', `${x.p} 分`)); const bar = el('u'); bar.append(hp); c.append(top, el('small', '', x.off ? '離線' : x.down ? '倒下' : `Lv.${x.lv}${x.i === toward ? '　目標' : ''}`), bar); return c;
      }));
    }
    this.shop.hidden = P.on || !st || st.phase !== 'hunt' || w.phase !== 'playing'; if (this.shop.hidden) return;
    this.will.textContent = `戰意 ${Math.floor(P.will)}　磨刃 ${P.blade}　護符 ${P.guard}${P.curseT > 0 ? `　詛咒中 ${Math.ceil(P.curseT)} 秒` : ''}`;
    for (const [id, q] of this.btns) { const why = g.blocked(w, id); q.disabled = !!why; }
  }
}
/** 對戰結束：名次、得分、Elo 變化 */
export class PvpResult extends Modal {
  constructor(host: HTMLElement, private again: () => void, private home: () => void) { super(host, 'pvpend'); }
  present(g: PvpGame, order: number[], pts: number[]): void {
    const d = g.link.data, us = sidesOf(d).map((i) => d.u[i]), ds = eloDeltas(us, order), p = el('div', 'panel'), rank = order.indexOf(g.side) + 1, list = el('div', 'pvprank');
    p.append(el('h2', '', rank === 1 ? '第一名！' : `第 ${rank} 名`));
    order.forEach((i, k) => {
      const u = us[i], e = u.elo + ds[i], r = el('div', 'pvprow' + (i === g.side ? ' me' : '')); r.style.setProperty('--pc', SIDE_COLORS[i]);
      const el2 = el('span', 'elo', g.link.practice ? '練習' : `${e}（${ds[i] >= 0 ? '+' : '−'}${Math.abs(ds[i])}）`), t = el('span', 'tier', g.link.practice ? '' : tierText(e)); t.style.color = tierOf(e).color;
      r.append(el('b', 'no', String(k + 1)), el('span', 'nm', i === g.side ? `${u.name}（你）` : u.name), el('span', '', d.q?.[i] ? '離線' : `${pts[i]} 分`), el('span', '', `擊殺 ${(d.s?.[i]?.k ?? 0).toLocaleString()}`), t, el2); list.append(r);
    });
    const bar = el('div', 'bar'); bar.append(btn('再來一場', 'btn primary', () => this.again()), btn('回到標題', 'btn', () => this.home()));
    p.append(list, el('p', 'hint', g.link.practice ? '練習場不影響 Elo 與勝率。' : '名次在自己之前的對手讓你扣分、之後的讓你加分；對手 Elo 越高，贏了加越多。'), bar); this.root.replaceChildren(p); this.show();
  }
}
