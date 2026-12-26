/** 合作模式控制器：把隊友的狀態套進本機，並定期回報自己。暫停與選牌時本機戰場凍結，所以不會受傷。 */
import { COOP } from '../config/coop';
import { DIFFICULTY_MAP } from '../config/difficulty';
import { seats, type CoopNet } from '../net/coop';
import { short } from '../render/fxRenderer';
import { addMate, coopCatchUp, coopRevive, mateOf } from '../sim/coop';
import type { World } from '../sim/world';
import { clock } from './dom';

export interface CoopHooks { say(t: string, c?: string): void; over(): void }
export const dpsOf = (w: World): number => { let s = 0; for (const i of w.weapons) s += i.dmgDone; for (const r of w.retired) s += r.dmg; return s / Math.max(1, w.time); };
export class CoopGame {
  private sendT = 0; private at = [0, 0, 0, 0]; private gone = new Set<number>(); private back = new Set<number>(); private ended = false; private first = true; private wasHold = false;
  constructor(readonly net: CoopNet, private h: CoopHooks) {}
  get diffName(): string { return DIFFICULTY_MAP[this.net.data.diff]?.name ?? ''; }
  online(i: number): boolean { const d = this.net.data, s = d.s?.[i]; return !d.q?.[i] && !!s && this.net.now() - s.at < COOP.stale; }
  /** hold：本機正在暫停、選牌或開箱 */
  update(w: World, raw: number, hold: boolean): void {
    const c = w.coop; if (!c || this.ended) return; const N = this.net, d = N.data, now = N.now(); let lead = 0, lv = 0, n = 0, alive = 0;
    if (d.state === 'over') { this.finish(w); return; }
    for (const i of seats(d)) {
      if (i === c.side) continue; const q = d.q?.[i], u = d.u[i];
      if (q && !this.gone.has(i)) { this.gone.add(i); this.back.delete(i); if (!this.first) this.h.say(`${u.name} 退出了遊戲｜存活 ${clock(q.t)}　Lv.${q.lv}　擊殺 ${q.k.toLocaleString()}　首領 ${q.bk}　DPS ${short(q.dps)}`, 'ex'); }
      else if (!q && this.gone.has(i)) { this.gone.delete(i); this.h.say(`${u.name} 回來了`, 'good'); }
      const s = d.s?.[i]; if (!this.online(i) || !s) { w.mates = w.mates.filter((m) => m.side !== i); if (s && !q && !this.back.has(i) && !this.first) { this.back.add(i); this.h.say(`${u.name} 暫時離線`, ''); } continue; }
      this.back.delete(i); const m = mateOf(w, i) ?? addMate(w, i, u.name, s.x, s.y); n++; lv += s.lv; lead = Math.max(lead, s.t); if (!s.down) alive++;
      if (s.at !== this.at[i]) { this.at[i] = s.at; const lag = s.hold ? 0 : Math.min(0.6, Math.max(0, (now - s.at) / 1000)); m.tx = s.x + s.vx * lag; m.ty = s.y + s.vy * lag; m.vx = s.vx; m.vy = s.vy; m.hp = s.hp; m.lv = s.lv; m.hold = s.hold; m.pw = s.pw; m.down = s.down && (c.res[i] ?? 0) < s.dn; c.team[i] = s.b ?? {}; m.dn = s.dn; }
      if (c.down && (s.res?.[c.side] ?? 0) >= c.downs) coopRevive(w);
    }
    this.first = false; c.active = 1 + n; if (n && !hold) coopCatchUp(w, lead, lv / n);
    // 線上的人全部倒下：本局結束
    if (c.down && alive === 0 && !hold) { this.finish(w); void N.over(); return; }
    if (hold !== this.wasHold) { this.wasHold = hold; this.sendT = 0; }
    if ((this.sendT -= raw * 1000) <= 0) { this.sendT = hold ? 2500 : COOP.send; this.report(w, hold); }
  }
  private report(w: World, hold: boolean): void {
    const c = w.coop!, p = w.player, r = Math.round, mv = p.moving && !hold && !c.down ? p.stats.moveSpeed * (p.slowT > 0 ? p.slowMul : 1) : 0, b: Record<string, number> = {}; for (const k in c.mine) b[k] = r(c.mine[k] * 1e4) / 1e4;
    this.net.send({ x: r(p.x), y: r(p.y), vx: r(w.input.mx * mv), vy: r(w.input.my * mv), hp: r((100 * p.hp) / p.stats.maxHp) / 100, lv: w.level, k: w.stats.kills, t: r(w.time * 10) / 10, bk: w.stats.bossKills, pw: r(dpsOf(w)), dn: c.downs, down: c.down, hold, res: c.res.slice(), b });
  }
  private finish(w: World): void { if (this.ended) return; this.ended = true; this.net.close(); w.coop!.down = false; w.player.hp = 0; w.phase = 'gameover'; this.h.over(); }
  /** 退出：發送戰報，進度保留在本機的合作存檔 */
  quit(w: World): void { if (this.ended) return; this.ended = true; this.net.bye({ t: Math.round(w.time), lv: w.level, k: w.stats.kills, bk: w.stats.bossKills, dps: Math.round(dpsOf(w)) }); }
}
