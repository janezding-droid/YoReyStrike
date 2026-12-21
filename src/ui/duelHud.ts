/** 對決中的畫面：開打倒數、對手即時戰況、勝負結果。網路同步在這裡節流執行。 */
import { DUEL, type Duel, type DuelResult } from '../net/duel';
import type { World } from '../sim/world';
import { clock, el } from './dom';

export class DuelHud {
  readonly root = el('div', 'duelhud'); readonly resultEl = el('div', 'duelres');
  private count = el('div', 'duelcount'); private opp = el('div', 'oppbox'); private hp = el('i');
  duel: Duel | null = null; result: DuelResult = null;
  private drawT = 0; private busyPoll = false; private busyRep = false; private repT = 0; private sentDead = false;
  constructor(host: HTMLElement) {
    this.root.hidden = true; this.count.hidden = true;
    host.append(this.root, this.count);
  }
  start(d: Duel): void { this.duel = d; this.result = null; this.sentDead = false; this.repT = 0; this.root.hidden = false; this.resultEl.replaceChildren(); }
  stop(): void { this.duel = null; this.root.hidden = true; this.count.hidden = true; }
  /** 距開打的毫秒（>0 表示還在倒數） */
  waitMs(): number { return this.duel ? this.duel.startAt - this.duel.now() : 0; }
  /** 每幀呼叫；paused 表示本機暫停中 */
  update(w: World, paused: boolean): void {
    const d = this.duel; if (!d) return;
    const wait = this.waitMs();
    this.count.hidden = wait <= 0;
    if (wait > 0) this.count.textContent = String(Math.ceil(wait / 1000));
    const now = Date.now();
    if (!this.busyPoll && now - d.lastPoll > DUEL.poll) { this.busyPoll = true; void d.sync().finally(() => (this.busyPoll = false)); }
    const dead = w.phase === 'gameover';
    if (wait <= 0 && !this.busyRep && (now - this.repT > DUEL.report || (dead && !this.sentDead))) {
      this.busyRep = true; this.repT = now;
      const p = w.player;
      void d.report({ t: Math.round(w.time * 100) / 100, hp: Math.max(0, Math.round(p.hp)), mhp: Math.round(p.stats.maxHp), lv: w.level, k: w.stats.kills, b: w.stats.bossKills, dead, paused })
        .then((ok) => { if (ok && dead) this.sentDead = true; }).finally(() => (this.busyRep = false));
    }
    if (now - this.drawT > 250 || (w.phase === 'gameover' && !this.result)) { this.drawT = now; this.draw(w); }
  }
  private draw(w: World): void {
    const d = this.duel!, o = d.opp, gone = d.oppGone();
    const status = !o ? (d.startAt ? '連線中' : '') : o.dead ? '陣亡' : gone ? '斷線' : o.paused ? '暫停中' : '戰鬥中';
    const bar = el('div', 'opphp'); this.hp.style.transform = `scaleX(${o && o.mhp ? Math.max(0, o.hp / o.mhp).toFixed(3) : 0})`; bar.append(this.hp);
    const line = el('div', 'oppline'); line.append(el('b', '', d.oppName), el('span', '', o ? clock(o.t) : '--:--'), el('span', '', `Lv.${o?.lv ?? 1}`), el('span', '', `擊殺 ${(o?.k ?? 0).toLocaleString()}`), el('em', '', status));
    if (d.error) line.append(el('em', 'warn', '同步中斷'));
    this.opp.replaceChildren(line, bar); if (!this.root.contains(this.opp)) this.root.append(this.opp);
    const r = d.result(w.time, w.stats.kills, w.phase === 'gameover');
    if (w.phase === 'gameover') {
      this.result = r;
      const t = r === 'win' ? '對決勝利！' : r === 'lose' ? '對決落敗' : r === 'draw' ? '對決平手' : `等待 ${d.oppName} 結束…（對方 ${o ? clock(o.t) : '--:--'}）`;
      const k = 'duelres ' + (r ?? 'wait');
      if (this.resultEl.className !== k || this.resultEl.textContent !== t) { this.resultEl.className = k; this.resultEl.textContent = t; }
    }
  }
}
