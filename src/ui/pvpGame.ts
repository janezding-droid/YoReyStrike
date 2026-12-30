/** 對戰模式控制器：把房間資料轉成模擬端的動作（進出決鬥、受擊、派兵），並定期送出自己的狀態。 */
import { PVP, SHOP, type ShopId } from '../config/pvp';
import type { PvpLink } from '../net/pvp';
import { BotDriver } from '../net/pvpBots';
import { botSides, botWorld, wakeBots } from '../sim/bots';
import { teamSpent } from '../sim/combat';
import { enterClash, leaveClash, mainSchool, measurePower, receiveCurse, receiveRaid, rivalOf } from '../sim/pvp';
import { legendHear, legendReport } from '../sim/pvpLegends';
import { clashPoints, finalOrder, fullCode, mpRate, pvpState, realsOf, scorers, sidesOf, teamOf, type PvpSnap, type PvpState } from '../sim/pvpRules';
import { moveSpeed } from '../sim/movement';
import type { World } from '../sim/world';

/** 面向、螢幕大小與武器冷卻：供本機重現他的攻擊 */
function pose(o: { f: number; vw: number; vh: number; cds: number[] | null }, s: PvpSnap, lag: number): void { o.f = s.f ?? o.f; o.vw = s.vw ?? o.vw; o.vh = s.vh ?? o.vh; o.cds = s.cd ? s.cd.map((v) => v - lag) : null; }
export interface PvpHooks { say(t: string, c?: string): void; over(order: number[], st: PvpState): void }
export class PvpGame {
  st: PvpState | null = null; target = -1; private raids: number[]; private curses: number[]; private raidSeen: number[]; private curseSeen: number[]; private at: number[]; private sent = new Set<number>(); private entered = new Set<number>(); private told = 0; private sendT = 0; private ended = false; private calls = 0; private mpTold = false; private rbTold = false; private gearT = 0; private gearSent = ''; private docked = 0; private fell = new Set<number>(); private botGear = new Map<number, string>(); private driver: BotDriver; private w: World | null = null; private snap: PvpSnap | null = null; private spent = new Map<number, Record<string, number>>();
  constructor(readonly link: PvpLink, private h: PvpHooks) { const z = (): number[] => new Array<number>(link.data.n).fill(0); this.raids = z(); this.curses = z(); this.raidSeen = z(); this.curseSeen = z(); this.at = z();
    this.driver = new BotDriver((k, i, v) => link.result(k, v, i), (i, c) => link.gear(c, i), (link as { rnd?: () => number }).rnd, (i) => { const g = this.w && botWorld(this.w, i); return g ? { lv: g.level, k: g.stats.kills, down: this.fell.has(i) } : null; });
  }
  /** 場上只有我一位真人：暫停時整場停住 */
  get solo(): boolean { const d = this.link.data; return realsOf(d).filter((i) => !d.q?.[i]).length < 2; }
  isBot(i: number): boolean { return !!this.link.data.u[i]?.bot; }
  /** 由我代打的人機：隊伍模式由同隊座位最前面的真人負責，其餘由全場最前面的真人負責 */
  private mine(): number[] {
    const d = this.link.data, on = realsOf(d).filter((i) => !d.q?.[i]); return sidesOf(d).filter((b) => { if (!d.u[b]?.bot) return false; const t = d.mode === 'team' ? on.filter((i) => teamOf(d, i) === teamOf(d, b)) : on; return (t[0] ?? on[0]) === this.side; });
  }
  get side(): number { return this.link.side; }
  /** 對手（不含隊友與離線者） */
  foes(): number[] { return this.others().filter((i) => teamOf(this.link.data, i) !== teamOf(this.link.data, this.side)); }
  mates(): number[] { return this.others().filter((i) => teamOf(this.link.data, i) === teamOf(this.link.data, this.side)); }
  /** 目前倍速：只有賽點期間會跳動 */
  get rate(): number { return this.st?.mp ? mpRate(this.link.data.seed, this.link.now()) : 1; }
  others(): number[] { return sidesOf(this.link.data).filter((i) => i !== this.side && !this.link.data.q?.[i]); }
  /** 目前鎖定的對象：玩家指定，否則是分數最高的對手 */
  aim(): number { const o = this.foes(); if (o.includes(this.target)) return this.target; const p = this.st?.pts ?? []; return [...o].sort((a, b) => (p[b] ?? 0) - (p[a] ?? 0))[0] ?? -1; }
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
    this.w = w; const bots = this.driver.pump(d, this.mine(), w, raw, now, L.startAt, this.snap);
    if (!P.on) { for (const m of w.mates) if (m.bot) { if (m.down) this.fell.add(m.side); else this.fell.delete(m.side); } }
    if (P.deaths > this.docked) { this.docked = P.deaths; L.dock(P.deaths); this.h.say(`決鬥前倒下：扣${d.mode === 'team' ? '自己' : ''} ${PVP.downPts} 分${d.mode === 'team' ? '，等隊友救援' : '，滿血再起'}`, 'boss-in'); }
    const st = (this.st = pvpState(d, L.startAt, now)), k = st.k;
    if (d.q?.[this.side] || st.phase === 'over') { this.finish(w, st); return; }
    if (st.resolved > this.told) { this.settleRound(w, this.told); this.told++; }
    // 進場
    if (st.phase === 'clash' && !P.on && !this.sent.has(k) && !this.entered.has(k) && w.phase !== 'gameover') {
      this.entered.add(k); enterClash(w, k, (st.at + PVP.clash - now) / 1000, this.foes().map((i) => ({ side: i, bot: this.isBot(i), name: d.u[i].name, pw: d.s?.[i]?.pw ?? P.pw, sc: d.s?.[i]?.sc ?? 'free', bl: d.s?.[i]?.bl ?? 0, load: d.l?.[i] ?? '' })), this.mates().map((i) => ({ side: i, bot: this.isBot(i), name: d.u[i].name, load: d.l?.[i] ?? '' }))); this.sendT = 0; this.spent.clear();
    }
    if (P.on) { P.left = Math.max(0, (st.times[P.k] + PVP.clash - now) / 1000); this.fight(w, st, now); }
    if (st.mp && !this.mpTold) { this.mpTold = true; this.h.say('賽點 2：2！可以加注，倍速每秒跳動', 'boss-in'); }
    if (d.rb && !this.rbTold) { this.rbTold = true; const mine = teamOf(d, d.rb.side) === teamOf(d, this.side); this.h.say(mine ? `我方加注 ${d.rb.pct}%，對手被迫跟注 ${d.rb.pct / 2}%` : `${d.u[d.rb.side].name} 加注 ${d.rb.pct}%，我方跟注 ${d.rb.pct / 2}%`, mine ? 'good' : 'boss-in'); }
    if ((this.gearT -= raw) <= 0) { this.gearT = P.on ? 0.5 : 3; const c = fullCode(w); if (c !== this.gearSent) { this.gearSent = c; L.gear(c); } if (w.coop?.lead) for (const s of botSides(w)) { const g = fullCode(botWorld(w, s)!); if (this.botGear.get(s) !== g) { this.botGear.set(s, g); L.gear(g, s); } } }
    // 整輪都沒進場（切到背景）：以倒下計
    for (let i = 0; i <= k; i++) if (!P.on && !this.sent.has(i) && now > st.times[i] + PVP.clash) { this.sent.add(i); L.result(i, 0); }
    if (!P.on && w.phase === 'playing') this.incoming(w);
    for (const i of this.others()) { if (this.isBot(i)) continue; const s = d.s?.[i]; if (now - (s?.at ?? L.startAt) > PVP.stale) { L.quit(i); this.h.say(`${d.u[i].name} 已離線`, ''); } }
    if ((this.sendT -= raw * 1000) <= 0) { this.sendT = P.on ? (this.link.fast ? PVP.sendFast : PVP.sendClash) : PVP.sendHunt; this.report(w); L.sendBots(bots); }
  }
  private report(w: World): void {
    const P = w.pvp!, p = w.player, r = Math.round, v = (a: number): number => r(a * 10) / 10, sp = w.input, mv = moveSpeed(w) * (p.slowT > 0 ? p.slowMul : 1);
    const o: Omit<PvpSnap, 'at'> = { x: v(p.x), y: v(p.y), vx: p.moving ? r(sp.mx * mv) : 0, vy: p.moving ? r(sp.my * mv) : 0, hp: v(P.on ? P.hp : (100 * p.hp) / p.stats.maxHp), lv: w.level, k: w.stats.kills, pw: r(measurePower(w)), sc: mainSchool(w), bl: P.blade, inv: p.blinkT > 0, dead: P.deaths, wl: r(P.will), cn: P.on ? P.k : -1, out: P.out.map(r), raid: this.raids.slice(), curse: this.curses.slice(), f: Math.round(Math.atan2(p.fy, p.fx) * 100) / 100, vw: r(w.view.hw), vh: r(w.view.hh), ...(P.on ? { cd: w.weapons.filter((i) => !i.temp).map((i) => ((i.offUntil ?? 0) > w.time ? 99 : Math.round(i.cdT * 100) / 100)), ...(P.leg.length ? legendReport(w) : {}), ...(P.teams.length ? { pu: Object.fromEntries(Object.entries(P.used).map(([k, n]) => [k, r(n)])) } : {}) } : {}) }; this.snap = { ...o, at: this.link.now() }; this.link.send(o);
  }
  private fight(w: World, st: PvpState, now: number): void {
    const L = this.link, d = L.data, P = w.pvp!, k = P.k;
    for (const r of P.rivals) {
      const s = d.s?.[r.side]; r.down = d.r?.[k]?.[r.side] != null || !!d.q?.[r.side]; if (!s || s.cn !== k) continue;
      if (s.at !== this.at[r.side]) { this.at[r.side] = s.at; const lag = Math.min(0.45, Math.max(0, (now - s.at) / 1000)); r.tx = s.x + s.vx * lag; r.ty = s.y + s.vy * lag; r.vx = s.vx; r.vy = s.vy; r.hp = s.hp; r.inv = s.inv; r.bl = s.bl; pose(r, s, lag); legendHear(w, r.side, s); }
      r.load = d.l?.[r.side] ?? r.load;
    }
    for (const m of w.mates) {
      const s = d.s?.[m.side]; m.down = d.r?.[k]?.[m.side] != null || !!d.q?.[m.side]; if (!s || s.cn !== k) continue; m.hp = s.hp / 100; m.lv = s.lv; m.inv = s.inv;
      if (s.at !== this.at[m.side]) { this.at[m.side] = s.at; const lag = Math.min(0.45, Math.max(0, (now - s.at) / 1000)); m.tx = s.x + s.vx * lag; m.ty = s.y + s.vy * lag; m.vx = s.vx; m.vy = s.vy; pose(m, s, lag); legendHear(w, m.side, s); if (s.pu) { const was = this.spent.get(m.side) ?? {}; for (const id in s.pu) { const q = s.pu[id] - (was[id] ?? 0); if (q > 0) teamSpent(w, id, q); } this.spent.set(m.side, { ...s.pu }); } }
      m.load = d.l?.[m.side] ?? m.load;
    }
    const out = P.hp <= 0, last = P.rivals.every((r) => r.down), time = now >= st.times[k] + PVP.clash;
    if (!out && !last && !time) return; const first = !this.sent.has(k);
    // NvN：倒下的人留在場上觀戰，等這一輪有結果才整隊一起回獵場
    const stay = P.teams.length > 0 && out && !last && !time && w.mates.some((m) => !m.down); if (stay && !first) return;
    if (first) { this.report(w); this.sent.add(k); L.result(k, out ? Math.min(999, Math.round((now - st.times[k]) / 100) / 10) : 1000 + Math.round(P.hp * 100) / 100); }
    if (stay) { this.h.say('你倒下了，隊友還在奮戰', 'boss-in'); return; }
    this.h.say(out ? (P.teams.length ? '這一輪結束，回獵場' : '你倒下了，先回獵場') : last ? '全數擊倒！' : '時間到', out ? 'boss-in' : 'good'); leaveClash(w); wakeBots(w); this.fell.clear(); this.sendT = 0;
  }
  /** 收到的派兵與詛咒 */
  private incoming(w: World): void {
    // NvN：同隊共用獵場，打在任何一位隊友身上的派兵都由帶隊者生成；詛咒全隊一起算
    const d = this.link.data, team = sidesOf(d).filter((i) => teamOf(d, i) === teamOf(d, this.side)), sum = (l: number[] | undefined): number => team.reduce((n, i) => n + (l?.[i] ?? 0), 0);
    for (const i of sidesOf(this.link.data)) {
      if (team.includes(i)) continue; const s = this.link.data.s?.[i], a = sum(s?.raid), b = sum(s?.curse), nm = this.link.data.u[i].name;
      if (a > this.raidSeen[i]) { if (!w.coop || w.coop.lead) receiveRaid(w, a - this.raidSeen[i]); this.raidSeen[i] = a; this.h.say(`${nm} 派兵來襲！`, 'boss-in'); }
      if (b > this.curseSeen[i]) { receiveCurse(w, b - this.curseSeen[i]); this.curseSeen[i] = b; this.h.say(`${nm} 詛咒了你的獵場：敵人加速`, 'boss-in'); }
    }
  }
  private settleRound(w: World, k: number): void {
    const d = this.link.data, pt = clashPoints(d, k), top = Math.max(...pt), low = Math.min(...scorers(d).map((i) => pt[i])), mine = pt[this.side], P = w.pvp!, W = PVP.will.steal, ffa = d.mode === 'ffa';
    const best = new Set(sidesOf(d).filter((i) => pt[i] === top).map((i) => teamOf(d, i)));
    if (best.size === 1 && top > 0) {
      const t = [...best][0], win = teamOf(d, this.side) === t, who = d.mode === 'team' ? '對方' : d.u[pt.indexOf(top)].name;
      if (win) { let g = 0; for (const i of this.foes()) g += Math.floor((d.s?.[i]?.wl ?? 0) * W); g = Math.floor(g / sidesOf(d).filter((i) => teamOf(d, i) === t).length); P.will += g; this.h.say(`第 ${k + 1} 輪獲勝！＋${mine} 分，奪得 ${g} 戰意`, 'good'); }
      else { P.will = Math.floor(P.will * (1 - W)); this.h.say(`第 ${k + 1} 輪由 ${who} 獲勝${ffa ? `，你得 ${mine} 分` : ''}`, ''); }
    } else this.h.say(`第 ${k + 1} 輪平手`, '');
    if (mine === low && low < top) P.will += PVP.comeback;
  }
  private finish(w: World, st: PvpState): void { this.ended = true; if (w.pvp!.on) leaveClash(w); this.h.over(finalOrder(this.link.data, st.pts), st); }
  /** 中途離開：視同放棄 */
  forfeit(): void { if (!this.ended) { this.ended = true; this.link.quit(this.side); } this.link.close(); }
  rivalHp(w: World, side: number): number { return rivalOf(w, side)?.hp ?? this.link.data.s?.[side]?.hp ?? 100; }
}
