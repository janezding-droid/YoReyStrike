/** 對戰模式控制器：把房間資料轉成模擬端的動作（進出決鬥、受擊、派兵），並定期送出自己的狀態。 */
import { PVP, SHOP, type ShopId } from '../config/pvp';
import type { PvpLink } from '../net/pvp';
import { PvpBots } from '../net/pvpBots';
import { dropPickup } from '../sim/loot';
import { openChest } from '../sim/progression';
import { enterClash, leaveClash, mainSchool, measurePower, receiveCurse, receiveRaid, rivalOf, takeHits } from '../sim/pvp';
import { clashPoints, finalOrder, pvpState, sidesOf, type PvpState } from '../sim/pvpRules';
import type { World } from '../sim/world';

export interface PvpHooks { say(t: string, c?: string): void; over(order: number[], st: PvpState): void }
export class PvpGame {
  st: PvpState | null = null; target = -1; private raids: number[]; private curses: number[]; private raidSeen: number[]; private curseSeen: number[]; private hits: number[]; private at: number[]; private sent = new Set<number>(); private entered = new Set<number>(); private told = 0; private sendT = 0; private ended = false; private calls = 0;
  constructor(readonly link: PvpLink, private h: PvpHooks) { const z = (): number[] => new Array<number>(link.data.n).fill(0); this.raids = z(); this.curses = z(); this.raidSeen = z(); this.curseSeen = z(); this.hits = z(); this.at = z(); }
  get side(): number { return this.link.side; }
  others(): number[] { return sidesOf(this.link.data).filter((i) => i !== this.side && !this.link.data.q?.[i]); }
  /** 目前鎖定的對象：玩家指定，否則是分數最高的對手 */
  aim(): number { const o = this.others(); if (o.includes(this.target)) return this.target; const p = this.st?.pts ?? []; return [...o].sort((a, b) => (p[b] ?? 0) - (p[a] ?? 0))[0] ?? -1; }
  waitMs(): number { return this.link.startAt - this.link.now(); }
  /** 商店項目目前能不能買；回傳空字串代表可以 */
  blocked(w: World, id: ShopId): string {
    const P = w.pvp!, s = SHOP.find((x) => x.id === id)!; if (P.on || this.st?.phase !== 'hunt') return '決鬥中'; if (P.will < s.cost) return '戰意不足';
    if (id === 'blade' && P.blade >= PVP.stackMax) return '已滿層'; if (id === 'guard' && P.guard >= PVP.stackMax) return '已滿層'; if (s.target && this.aim() < 0) return '沒有對手';
    if (id === 'call' && (this.st.at - this.link.now() < PVP.callLead + 2000 || this.calls > this.st.k)) return '決鬥將至'; return '';
  }
  buy(w: World, id: ShopId): boolean {
    if (this.blocked(w, id)) return false; const P = w.pvp!, s = SHOP.find((x) => x.id === id)!, t = this.aim(), nm = this.link.data.u[t]?.name ?? ''; P.will -= s.cost;
    if (id === 'raid') { this.raids[t]++; this.h.say(`已向 ${nm} 派兵`, 'good'); } else if (id === 'curse') { this.curses[t]++; this.h.say(`已詛咒 ${nm}`, 'good'); } else if (id === 'blade') P.blade++; else if (id === 'guard') P.guard++;
    else { this.calls = this.st!.k + 1; this.link.call(this.st!.k, this.link.now() + PVP.callLead); }
    this.sendT = 0; return true;
  }
  update(w: World, raw: number): void {
    const L = this.link, d = L.data, P = w.pvp; if (!P || this.ended) return;
    const now = L.now(); if (now < L.startAt) return;
    if (L instanceof PvpBots) L.pump(w, raw);
    const st = (this.st = pvpState(d, L.startAt, now)), k = st.k;
    if (d.q?.[this.side] || st.phase === 'over') { this.finish(w, st); return; }
    if (st.resolved > this.told) { this.settleRound(w, this.told); this.told++; }
    // 進場
    if (st.phase === 'clash' && !P.on && !this.sent.has(k) && !this.entered.has(k) && w.phase !== 'gameover') {
      this.entered.add(k); this.hits.fill(0); enterClash(w, k, (st.at + PVP.clash - now) / 1000, this.others().map((i) => ({ side: i, name: d.u[i].name, pw: d.s?.[i]?.pw ?? P.pw, sc: d.s?.[i]?.sc ?? 'free', bl: d.s?.[i]?.bl ?? 0 }))); this.sendT = 0;
    }
    if (P.on) this.fight(w, st, now);
    // 整輪都沒進場（切到背景）：以倒下計
    for (let i = 0; i <= k; i++) if (!P.on && !this.sent.has(i) && now > st.times[i] + PVP.clash) { this.sent.add(i); L.result(i, 0); }
    if (!P.on && w.phase === 'playing') this.incoming(w);
    for (const i of this.others()) { const s = d.s?.[i]; if (now - (s?.at ?? L.startAt) > PVP.stale) { L.quit(i); this.h.say(`${d.u[i].name} 已離線`, ''); } }
    if ((this.sendT -= raw * 1000) <= 0) { this.sendT = P.on ? PVP.sendClash : PVP.sendHunt; this.report(w); }
  }
  private report(w: World): void {
    const P = w.pvp!, p = w.player, r = Math.round, v = (a: number): number => r(a * 10) / 10, sp = w.input, mv = p.stats.moveSpeed * (p.slowT > 0 ? p.slowMul : 1);
    this.link.send({ x: v(p.x), y: v(p.y), vx: p.moving ? r(sp.mx * mv) : 0, vy: p.moving ? r(sp.my * mv) : 0, hp: v(P.on ? P.hp : (100 * p.hp) / p.stats.maxHp), lv: w.level, k: w.stats.kills, pw: r(measurePower(w)), sc: mainSchool(w), bl: P.blade, inv: p.blinkT > 0, dead: P.deaths, wl: r(P.will), cn: P.on ? P.k : -1, out: P.out.map(r), raid: this.raids.slice(), curse: this.curses.slice() });
  }
  private fight(w: World, st: PvpState, now: number): void {
    const L = this.link, d = L.data, P = w.pvp!, k = P.k;
    for (const r of P.rivals) {
      const s = d.s?.[r.side]; r.down = d.r?.[k]?.[r.side] != null || !!d.q?.[r.side]; if (!s || s.cn !== k) continue;
      if (s.at !== this.at[r.side]) { this.at[r.side] = s.at; const lag = Math.min(0.45, Math.max(0, (now - s.at) / 1000)); r.tx = s.x + s.vx * lag; r.ty = s.y + s.vy * lag; r.vx = s.vx; r.vy = s.vy; r.hp = s.hp; r.inv = s.inv; r.bl = s.bl; }
      const v = s.out?.[this.side] ?? 0; if (v > this.hits[r.side]) { takeHits(w, v - this.hits[r.side], s.bl); this.hits[r.side] = v; }
    }
    const out = P.hp <= 0, last = P.rivals.every((r) => r.down), time = now >= st.times[k] + PVP.clash;
    if (!out && !last && !time) return;
    this.report(w); this.sent.add(k); L.result(k, out ? Math.min(999, Math.round((now - st.times[k]) / 100) / 10) : 1000 + Math.round(P.hp * 100) / 100);
    this.h.say(out ? '你倒下了，先回獵場' : last ? '全數擊倒！' : '時間到', out ? 'boss-in' : 'good'); leaveClash(w); this.sendT = 0;
  }
  /** 收到的派兵與詛咒 */
  private incoming(w: World): void {
    for (const i of sidesOf(this.link.data)) {
      if (i === this.side) continue; const s = this.link.data.s?.[i], a = s?.raid?.[this.side] ?? 0, b = s?.curse?.[this.side] ?? 0, nm = this.link.data.u[i].name;
      if (a > this.raidSeen[i]) { receiveRaid(w, a - this.raidSeen[i]); this.raidSeen[i] = a; this.h.say(`${nm} 派兵來襲！`, 'boss-in'); }
      if (b > this.curseSeen[i]) { receiveCurse(w, b - this.curseSeen[i]); this.curseSeen[i] = b; this.h.say(`${nm} 詛咒了你的獵場：敵人加速`, 'boss-in'); }
    }
  }
  private settleRound(w: World, k: number): void {
    const d = this.link.data, pt = clashPoints(d, k), top = Math.max(...pt), low = Math.min(...pt), mine = pt[this.side], P = w.pvp!, solo = pt.filter((x) => x === top).length === 1, W = PVP.will.steal;
    if (solo && top > 0) {
      if (mine === top) { let g = 0; for (const i of this.others()) g += Math.floor((d.s?.[i]?.wl ?? 0) * W); P.will += g; this.h.say(`第 ${k + 1} 輪奪魁！＋${mine} 分，奪得 ${g} 戰意`, 'good'); }
      else { P.will = Math.floor(P.will * (1 - W)); this.h.say(`第 ${k + 1} 輪由 ${d.u[pt.indexOf(top)].name} 奪魁，你得 ${mine} 分`, ''); }
    } else this.h.say(`第 ${k + 1} 輪平手，你得 ${mine} 分`, '');
    if (mine === low && low < top) { if (w.phase === 'playing' && !P.on) openChest(w, PVP.comeback); else dropPickup(w, 'chest', P.bx, P.by); }
  }
  private finish(w: World, st: PvpState): void { this.ended = true; if (w.pvp!.on) leaveClash(w); this.h.over(finalOrder(this.link.data, st.pts), st); }
  /** 中途離開：視同放棄 */
  forfeit(): void { if (!this.ended) { this.ended = true; this.link.quit(this.side); } this.link.close(); }
  rivalHp(w: World, side: number): number { return rivalOf(w, side)?.hp ?? this.link.data.s?.[side]?.hp ?? 100; }
}
