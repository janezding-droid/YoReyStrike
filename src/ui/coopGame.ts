/** 合作模式控制器：選出帶隊者、收送戰場快照與事件、共識倍速、訊息。連不上直連的隊友自動改走雲端。 */
import { COOP } from '../config/coop';
import { DIFFICULTY_MAP } from '../config/difficulty';
import { RTC } from '../config/net';
import { seats, type CoopLink } from '../net/coop';
import { newAsks, PARTY } from '../net/party';
import { fromB64, toB64 } from '../net/rtc';
import { short } from '../render/fxRenderer';
import { botEvent, botRecs, botSides, botsYield, botWorld, clearBots, dropBot, ensureBot, recOf, recOfMate, type BotRec } from '../sim/bots';
import { heal } from '../sim/combat';
import { holyBomb } from '../sim/pickupsSystem';
import { fullCode, loadParse } from '../sim/pvpRules';
import { revived, type TeamLog, type TeamMember } from '../net/teamLog';
import { readSum, sumOf } from '../sim/runLog';
import { claimGear, newTeam, setPool, syncTeam } from '../sim/team';
import { coopHello, coopWelcome, poseOf, takeBots, type Pose } from './coopKit';
import { ROSTER } from '../config/bosses';
import { addMate, coopBless, coopCatchUp, coopGave, idle, mateOf, moveSelf, nameOf, packWalls, rtOf, type CoopEvent } from '../sim/coop';
import { applyFx, applySnap, askUnknown, coopGrant, flushHits, onCrate, onPickup } from '../sim/coopGuest';
import { ackOf, flushFx, inSight, onGuestBounty, onGuestHits, statOf, tooFar, type Known } from '../sim/coopHost';
import { packSnap, readSnap, type SnapHead } from '../sim/coopWire';
import { birdPop } from '../sim/legendAI2';
import { spendGates } from '../sim/voidGates';
import { lawBegin, lawStep } from '../sim/laws';
import type { Mate } from '../sim/mates';
import { onPlate } from '../sim/plates';
import { emit, type World } from '../sim/world';
import { clock } from './dom';

export interface CoopHooks { say(t: string, c?: string): void; over(win?: boolean): void; /** 擊敗最後一位一階首領 */ win?(): void; /** 收到隊友訊息 */ chat?(side: number, name: string, text: string): void; /** 有人申請加入 */ ask?(pid: string, name: string): void; /** 隊伍結束（由帶隊者或最後離開的人回報） */ record?(r: Omit<TeamLog, 'at'>, won: boolean): void }
export const dpsOf = (w: World): number => { let s = 0; for (const i of w.weapons) if (!i.temp) s += i.dmgDone; for (const r of w.retired) if (!r.loan) s += r.dmg; return s / Math.max(1, w.time); };
const TAU = Math.PI * 2;
/** 對全隊生效、人機也要處理的事件 */
const ALL = new Set(['bless', 'heal', 'bomb']);
export class CoopGame {
  private gone = new Set<number>(); private back = new Set<number>(); private ended = false; private first = true; private pose: (Pose | undefined)[] = []; private seen: number[] = []; private inbox: [number, CoopEvent][] = []; private snaps: [number, ArrayBuffer][] = []; private slow: CoopEvent[][] = Array.from({ length: COOP.max }, () => []);
  private tm = { pose: 0, world: 0, fx: 0, beat: 0, slow: 0, key: 0, gear: 0, hit: 0, bots: 0, sum: 0, cds: 0 }; private known = new Map<number, Known>(); private leadAt: number; private gear = ''; private votes = new Map<number, number>(); private granted = new Set<number>(); private hidden = false; private beater = 0; private last: World | null = null; private chatAt = 0; private botGear = new Map<number, string>(); private poolSig = ''; private winAt = 0; private listAt = 0; private standing = new Set<number>(); private asked = new Map<string, number>(); /** 我是回來接手自己的座位 */ returning = false; /** 被頂替的人機進度：等那位玩家來領 */ private hand = new Map<number, BotRec>(); private helloAt = 0; /** 各座位的結算統計 */ readonly sums = new Map<number, number[]>();
  /** nvn：對戰的整隊發育，沒有通關與全滅，只共用守護類 */
  constructor(readonly net: CoopLink, private h: CoopHooks, private nvn = false) {
    this.leadAt = net.now();
    net.hooks = { state: (i, d) => this.onState(i, d), event: (i, d) => this.take(i, d as CoopEvent), link: (i, on) => { this.known.delete(i); if (on) this.gear = ''; } };
    if (typeof document !== 'undefined') this.beater = window.setInterval(() => { if (document.hidden && this.last) this.away(this.last); }, 1000);
  }
  get diffName(): string { return DIFFICULTY_MAP[this.net.data.diff]?.name ?? ''; }
  isBot(i: number): boolean { return !!this.net.data.u[i]?.bot; }
  online(i: number): boolean { const d = this.net.data; if (d.u[i]?.bot && this.last?.coop?.lead) return true; const s = d.s?.[i], t = Math.max(s?.at ?? 0, this.pose[i]?.at ?? 0); return !d.q?.[i] && t > 0 && this.net.now() - t < COOP.stale; }
  // ── 收 ──
  private onState(i: number, d: ArrayBuffer | string): void {
    if (typeof d !== 'string') { this.snaps.push([i, d]); return; }
    try { const m = JSON.parse(d) as { p?: Pose; w?: string; b?: [number, Pose][] }; for (const [k, p] of m.b ?? []) if (p.at > (this.pose[k]?.at ?? 0)) this.pose[k] = p; if (m.p && m.p.at > (this.pose[i]?.at ?? 0)) this.pose[i] = m.p; if (m.w) this.snaps.push([i, fromB64(m.w)]); } catch { /* 壞封包 */ }
  }
  private take(i: number, d: CoopEvent): void { if (d.k === 'sum') { for (const [s, l] of d.l as [number, number[]][]) this.sums.set(s, l); return; } if (d.k === 'many') for (const x of d.l as CoopEvent[]) this.inbox.push([i, x]); else this.inbox.push([i, d]); }
  // ── 送：直連的立即送，走雲端的先累積再一起送 ──
  private others(): number[] { const s = this.net.side; return seats(this.net.data).filter((i) => i !== s && !this.net.data.u[i].bot && !this.net.data.q?.[i]); }
  private post(d: CoopEvent, to = -1): void {
    // 給人機的事件交給帶隊者
    if (to >= 0 && this.isBot(to)) { const w = this.last, c = w?.coop; if (!w || !c) return; if (c.lead) { botEvent(w, to, d, -1); return; } d = { ...d, _b: to }; to = c.leadSide; }
    for (const i of to < 0 ? this.others() : [to]) if (this.net.linked(i)) this.net.event(d, i); else if (this.online(i)) this.slow[i].push(d); }
  /** hold：本機正在暫停、選牌或開箱 */
  update(w: World, raw: number, hold: boolean): void {
    const c = w.coop; if (!c || this.ended) return; this.last = w; this.hidden = false; const N = this.net, d = N.data, now = N.now(), dt = raw * 1000; c.hold = hold; if (!w.team) { w.team = newTeam(c.side, this.nvn); claimGear(w); }
    if (this.winAt) { this.send(w, dt, now); if (now >= this.winAt) { this.finish(w, true); void N.over(); } return; }
    if (d.state === 'over') { this.finish(w); return; }
    N.tick(this.others()); const lv = this.syncMates(w, now); this.receive(w, now, lv); this.elect(w, now);
    if (!this.nvn && c.down && w.mates.every((m) => m.down)) { this.finish(w); void N.over(); return; }
    if (!this.nvn && c.lead && !c.won && w.wave.bossOrder >= ROSTER && this.cleared(w)) { this.post({ k: 'clear' }); this.clear(w); }
    if (c.fresh && !c.lead && now > this.helloAt) { this.helloAt = now + 1500; this.post(coopHello(this.returning), c.leadSide); }
    if (!this.nvn) { this.doorbell(now); if (c.lead && now > this.listAt) { this.listAt = now + PARTY.list; N.announce?.(w.time); } }
    this.team(w); this.speed(w, now); this.send(w, dt, now); this.first = false;
  }
  /** 有人申請加入：每一份申請跳一次戰報 */
  private doorbell(now: number): void { for (const [pid, n] of newAsks(this.net.data.a, now, this.asked)) this.h.ask?.(pid, n); }
  /** 帶隊者：離線或退出的座位改由人機代打，名字前面加上「人機」 */
  private standIn(w: World, i: number, now: number): void {
    const N = this.net, d = N.data, u = d.u[i], q = d.q?.[i]; if (this.nvn || !N.standIn || this.standing.has(i) || w.coop!.won) return; if (this.who[i] !== u.pid) { this.who[i] = u.pid; this.since[i] = now; } const seen = Math.max(d.s?.[i]?.at ?? 0, this.pose[i]?.at ?? 0), t = seen > this.since[i] ? seen : this.since[i] + 15_000; if (!q && now - t < COOP.stale) return;
    this.standing.add(i); let r: BotRec | null = null; try { r = q?.rec ? { ...(JSON.parse(q.rec) as BotRec), side: i } : null; } catch { r = null; } const m = this.lost.get(i) ?? mateOf(w, i); r ??= m ? recOfMate(w, m, this.sums.get(i)) : null;
    // 進度要先放好：雲端的回音可能比寫入的回應更早到
    const C = w.coop!; if (r) { C.bots = [...C.bots.filter((b) => b.side !== i), r]; if (w.team) w.team.by[i] = { ...r.own }; }
    void N.standIn(i, { pid: `bot${i}`, name: `人機${u.name}`.slice(0, 18), starter: u.starter, bot: 1, was: u.pid, wn: u.name }).then((ok) => { this.standing.delete(i); if (!ok || this.ended) return; this.gone.delete(i); this.back.delete(i); this.lost.delete(i); this.h.say(`${u.name} 離開，由人機代打`, ''); });
  }
  /** 各座位是誰、從何時開始算：剛坐下的人有一段連線時間 */
  private who: string[] = []; private since: number[] = [];
  /** 剛斷線的隊友最後的樣子 */
  private lost = new Map<number, Mate>();
  /** 所有一階首領（含隨時間登場的傳奇）都已擊敗 */
  private cleared(w: World): boolean { const s = new Set(w.wave.defeated); for (let k = 0; k < ROSTER; k++) if (!s.has(k)) return false; return true; }
  private clear(w: World): void { if (this.winAt) return; w.coop!.won = true; this.winAt = this.net.now() + COOP.winMs; this.h.win?.(); }
  /** 共用裝備、計件與不能再選的武器：有人換裝備才重算 */
  private team(w: World): void {
    const T = w.team!, c = w.coop!, me = fullCode(w), sig = me + w.mates.map((m) => m.side + m.load).join('/') + JSON.stringify(T.by); if (sig === this.poolSig) return; this.poolSig = sig; syncTeam(w);
    const real = w.mates.filter((m) => !m.bot).map((m) => loadParse(m.load).w), every = w.mates.map((m) => loadParse(m.load).w); setPool(w, every, real); for (const G of w.ghosts) if (G.w.ghost === 2) { G.w.team = T; }
    if (!c.lead) return; const mine = loadParse(me).w; botsYield(w, [...mine, ...real.flat()], botSides(w).filter((s) => !!this.net.data.u[s]?.was));
    for (const s of botSides(w)) { const g = botWorld(w, s)!, o = [mine, ...w.mates.filter((m) => m.side !== s).map((m) => (m.bot ? loadParse(fullCode(botWorld(w, m.side) ?? w)).w : loadParse(m.load).w))]; syncTeam(g); setPool(g, o, o); }
  }
  /** 隊友的位置與狀態；回傳隊友平均等級 */
  private syncMates(w: World, now: number): number {
    const c = w.coop!, d = this.net.data; let n = 0, lv = 0, pow = 1, luck = w.player.stats.luck; if (!c.lead) clearBots(w); this.takeOver(w);
    for (const i of seats(d)) {
      if (i === c.side) continue; const q = d.q?.[i], u = d.u[i], s = d.s?.[i], p = this.pose[i];
      if (u.bot) { this.who[i] = u.pid; this.gone.delete(i); this.back.delete(i); } else if (c.lead) this.standIn(w, i, now);
      if (q && !this.gone.has(i)) { this.gone.add(i); this.back.delete(i); if (!this.first) this.h.say(`${u.name} 退出了遊戲｜存活 ${clock(q.t)}　Lv.${q.lv}　擊殺 ${q.k.toLocaleString()}　首領 ${q.bk}　DPS ${short(q.dps)}`, 'ex'); }
      else if (!q && this.gone.has(i)) { this.gone.delete(i); this.h.say(`${u.name} 回來了`, 'good'); this.gear = ''; }
      if (!this.online(i) || (!s && !p && !(u.bot && c.lead))) { const gone = mateOf(w, i); if (gone && !gone.bot) this.lost.set(i, gone); w.mates = w.mates.filter((m) => m.side !== i); this.known.delete(i); if (s && !q && !this.back.has(i) && !this.first) { this.back.add(i); this.h.say(`${u.name} 暫時離線`, ''); } continue; }
      this.lost.delete(i); if (this.back.delete(i)) this.gear = ''; if (!mateOf(w, i) && !u.bot) { this.gear = ''; this.botGear.clear(); } /* 新來的人：把自己與人機的裝備、投入等級再送一次，共用裝備才會到齊 */ const m = mateOf(w, i) ?? addMate(w, i, u.name, p?.x ?? s?.x ?? w.player.x + Math.cos(i * 2.4) * 150, p?.y ?? s?.y ?? w.player.y + Math.sin(i * 2.4) * 150), at = Math.max(p?.at ?? 0, s?.at ?? 0); m.bot = !!u.bot; m.name = u.name; pow += u.bot ? COOP.botWeight : 1; if (!u.bot) n++; if (u.bot && c.lead) { ensureBot(w, m, u.starter); luck = Math.max(luck, m.luck); continue; }
      if (at !== this.seen[i]) { this.seen[i] = at; if (p && p.at === at) this.apply(m, p, now); else if (s) { m.tx = s.x; m.ty = s.y; m.vx = m.vy = 0; m.hp = s.hp; m.lv = s.lv; m.hold = s.hold; m.down = s.down; m.dn = s.dn; } }
      if (p) m.luck = p.lk; if (!u.bot) lv += m.lv; luck = Math.max(luck, m.luck);
    }
    c.active = 1 + n; c.pow = pow; c.luck = luck; return n ? lv / n : w.level;
  }
  private apply(m: Mate, p: Pose, now: number): void {
    const lag = p.h ? 0 : Math.min(0.5, Math.max(0, (now - p.at) / 1000)); m.tx = p.x + p.vx * lag; m.ty = p.y + p.vy * lag; m.vx = p.vx; m.vy = p.vy; m.f = p.f; m.hp = p.hp; m.lv = p.lv; m.hold = p.h || p.bg; m.down = p.d; m.mh = p.mh; m.xg = p.xg ?? 0; m.res = p.rs ?? 0; m.dn = p.dn; m.vw = p.vw; m.vh = p.vh; if (p.cd) m.cds = p.cd.map((v) => v - lag);
    if (m.body) { m.body.stats.moveSpeed = p.ms; m.body.stats.maxHp = p.mh; }
  }
  private receive(w: World, now: number, lv: number): void {
    const c = w.coop!;
    // 快照：任期較新的帶隊者為準
    for (const [i, b] of this.snaps.splice(0)) {
      let h: SnapHead; try { h = readSnap(b).h; } catch { continue; } if (h.n < c.term || (h.n === c.term && c.lead && c.side < i) || (h.n === c.term && !c.lead && c.leadSide !== i && c.leadSide < i)) continue;
      if (c.lead) { this.keep(w); c.lead = false; this.known.clear(); clearBots(w); } c.term = h.n; c.leadSide = i; this.leadAt = now; const lag = Math.min(0.6, Math.max(0, (now - h.at) / 1000)), t = h.t + (h.z ? 0 : lag * h.s), dT = t - w.time;
      if (Math.abs(dT) > COOP.lag) coopCatchUp(w, t, lv); else if (Math.abs(dT) > 0.2) w.time += dT * 0.25;
      applySnap(w, b, h.z ? 0 : Math.min(0.4, lag));
    }
    for (const [i, d] of this.inbox.splice(0)) try { if (d._b != null) { if (c.lead) botEvent(w, Number(d._b), d, -1); } else { this.on(w, d._f == null ? i : Number(d._f), d, now, i); if (c.lead && ALL.has(d.k)) botEvent(w, -1, d, i); } } catch (e) { console.error('[coop]', d.k, e); }
  }
  private on(w: World, i: number, d: CoopEvent, now: number, src = i): void {
    const c = w.coop!, lead = c.lead, from = src === c.leadSide && !lead, nm = nameOf(w, i), x = Number(d.x), y = Number(d.y);
    switch (d.k) {
      case 'fx': if (from) applyFx(w, d, Math.min(0.5, Math.max(0, (now - Number(d.at)) / 1000))); break;
      case 'stat': if (from) applyFx(w, d, 0); break;
      case 'key': if (from) this.keyIn(w, d); break;
      case 'seal': if (from) this.walls(w, d.l as number[][]); break;
      case 'boss': if (!this.granted.has(Number(d.u))) { this.granted.add(Number(d.u)); coopGrant(w, d); } break;
      case 'hit': if (lead) onGuestHits(w, i, d); break;
      case 'want': if (lead) { const l = new Set(d.l as number[]), n = w.enemies.live.filter((e) => e.alive && l.has(e.uid)).map((e) => statOf(w, e)); if (n.length) this.post({ k: 'stat', n }, i); } break;
      case 'bounty': if (lead) onGuestBounty(w, d); break;
      case 'gave': coopGave(w, nm); break;
      case 'bless': coopBless(w, nm); break;
      case 'heal': if (!c.down) heal(w, w.player.stats.maxHp * Number(d.v)); break;
      case 'bomb': if (!c.down) holyBomb(w); break;
      case 'clear': this.clear(w); break;
      case 'hello': if (lead) { const m = d.o ? this.lost.get(i) ?? mateOf(w, i) : undefined; this.post(coopWelcome(w, i, this.hand.get(i) ?? c.bots.find((b) => b.side === i) ?? (m?.load ? recOfMate(w, m, this.sums.get(i)) : undefined)), i); } break;
      case 'welcome': if (c.fresh) { takeBots(w, d); this.gear = ''; this.h.say(d.r ? `接手 ${String(d.n)} 的進度` : `已加入戰局：等級 ${w.level}`, 'good'); } break;
      case 'gather': if (from) { const far = d.s === c.side || !!d.q || tooFar(w.player, x, y); if (d.s !== c.side && far) moveSelf(w, x, y, COOP.gatherR, (c.side / COOP.max) * TAU); if (!d.q && far) emit(w, 'coop', x, y, 3, 0, 0, 0, d.s === c.side ? '你' : nameOf(w, Number(d.s))); } break;
      case 'tp': { const p = w.player; emit(w, 'warp', p.x, p.y, x, y); p.x = p.px = x; p.y = p.py = y; p.pushX = p.pushY = 0; w.field.portT = 1.2; break; }
      case 'gate': if (lead) { const l = d.l as number[], m = mateOf(w, i); if (m) { m.x = m.px = m.tx = l[2]; m.y = m.py = m.ty = l[3]; } spendGates(w, { x: l[0], y: l[1] }, { x: l[2], y: l[3] }); } break;
      case 'pop': birdPop(w); break;
      case 'fell': w.log.kb = String(d.by); break;
      case 'pl': case 'wake': case 'open': if (d.k !== 'open' || from) onPlate(w, i, d); break;
      case 'lawq': if (lead) lawStep(w, Number(d.c), i); break;
      case 'law': if (from) lawBegin(w, Number(d.c), Number(d.s)); break;
      case 'call': if (d.who === c.side) w.log.seals++; emit(w, 'coop', 0, 0, 4, 0, 0, 0, `${d.who === c.side ? '你' : nameOf(w, Number(d.who))}|${String(d.n)}`); break;
      case 'p+': case 'p-': onPickup(w, d); break;
      case 'crate': onCrate(w, d); break;
      case 'gear': { const s = d.s == null ? i : Number(d.s), m = mateOf(w, s); if (m) m.load = String(d.c); if (d.t && s !== c.side) w.team!.by[s] = d.t as Record<string, number>; break; }
      case 'v': this.votes.set(i, now); this.h.say(`${nm} 想切換倍速：${COOP.voteSec} 秒內再有一人按就生效`, 'good'); break;
      case 'sp': this.votes.clear(); c.speed = Number(d.s); this.h.say(d.low ? '有人生命低於一半，回到 1 倍速' : `全隊倍速 ${c.speed}×`, ''); break;
      case 'say': this.h.chat?.(i, nm, String(d.t).slice(0, 60)); break;
      case 'yield': if (from) this.leadAt = 0; break;
    }
  }
  // ── 帶隊者 ──
  private elect(w: World, now: number): void {
    const c = w.coop!; if (c.lead || now - this.leadAt < COOP.leadStale) return;
    // 由仍在線、沒有切到背景、座位最前面的人接手
    for (const m of w.mates) { const p = this.pose[m.side]; if (m.side < c.side && !m.bot && p && !p.bg && now - p.at < COOP.leadStale) return; }
    c.lead = true; c.term++; c.leadSide = c.side; this.known.clear(); let top = w.uid; for (const e of w.enemies.live) { top = Math.max(top, e.uid); if (e.alive && e.net && e.net.seen < 0) e.alive = false; e.net = null; e.tgt = -1; } w.uid = top + 5000; const R = rtOf(w); R.dmg.clear(); R.pend.length = R.claim.length = R.cc.length = 0; R.kb.clear(); R.want.clear();
  }
  private speed(w: World, now: number): void {
    const c = w.coop!; for (const [i, t] of this.votes) if (now - t > COOP.voteSec * 1000) this.votes.delete(i); if (!c.lead) return; const p = w.player;
    if (c.speed > 1 && (p.hp < p.stats.maxHp * COOP.slowHp || w.mates.some((m) => m.hp < COOP.slowHp))) { c.speed = 1; this.votes.clear(); this.post({ k: 'sp', s: 1, low: 1 }); this.h.say('有人生命低於一半，回到 1 倍速', ''); return; }
    if (this.votes.size >= Math.min(2, c.active)) { c.speed = c.speed >= 3 ? 1 : c.speed + 1; this.votes.clear(); this.post({ k: 'sp', s: c.speed }); this.h.say(`全隊倍速 ${c.speed}×`, ''); }
  }
  /** 我按了倍速 */
  vote(w: World): void { const c = w.coop!, now = this.net.now(); if (this.votes.has(c.side)) return; if (w.field.speed > 0) return; const p = w.player; if (c.speed === 1 && (p.hp < p.stats.maxHp * COOP.slowHp || w.mates.some((m) => m.hp < COOP.slowHp))) { this.h.say('有人生命低於一半，暫時不能加速', ''); return; } const had = this.votes.size > 0; this.votes.set(c.side, now); this.post({ k: 'v' }); if (!had && c.active > 1) this.h.say(`等另一位隊友在 ${COOP.voteSec} 秒內也按倍速`, ''); }
  /** 送出訊息；太頻繁時回傳 false */
  chat(w: World, t: string): boolean { const now = Date.now(), s = t.replace(/\s+/g, ' ').trim().slice(0, 60); if (!s || now - this.chatAt < 700) return false; this.chatAt = now; this.post({ k: 'say', t: s }); this.h.chat?.(w.coop!.side, '你', s); return true; }
  // ── 定期送出 ──
  private poseOf(w: World, bg: boolean): Pose { const c = w.coop!, z = idle(w) || bg; return poseOf(w, this.net.now(), { d: c.down, h: !c.down && z, bg, dn: c.downs, rs: c.res, sp: c.speed }); }
  private send(w: World, dt: number, now: number): void {
    const c = w.coop!, T = this.tm, N = this.net, on = w.mates.filter((m) => !m.bot).map((m) => m.side), far = on.filter((i) => !N.linked(i)), tick = (k: keyof typeof T, ms: number): boolean => { if ((T[k] -= dt) > 0) return false; T[k] = Math.max(-ms, T[k]) + ms; if (T[k] <= 0) T[k] = ms; return true; };
    const R = rtOf(w); for (const m of R.out.splice(0)) { this.post(m.d, m.to); if (c.lead && m.to < 0 && m.d.k !== 'boss' && ALL.has(m.d.k) && m.d._f == null) botEvent(w, -1, m.d, -1); }
    if (tick('pose', COOP.sendState)) { const b = c.lead && tick('bots', COOP.sendBots) ? this.botPoses(w) : null, s = JSON.stringify({ p: this.poseOf(w, false), ...(b?.length ? { b } : {}) }); for (const i of on) if (N.linked(i)) N.state(i, s); }
    if (tick('gear', 1000)) { const g = fullCode(w), own = g + JSON.stringify(w.team!.by[c.side] ?? {}); if (own !== this.gear) { this.gear = own; this.post({ k: 'gear', c: g, t: w.team!.by[c.side] }); } if (c.lead) for (const s of botSides(w)) { const q = fullCode(botWorld(w, s)!), m = mateOf(w, s); if (m) m.load = q; if (this.botGear.get(s) !== q || this.botGear.get(-1) !== this.gear) { this.botGear.set(s, q); this.post({ k: 'gear', c: q, s, t: w.team!.by[s] }); } } this.botGear.set(-1, this.gear); }
    if (!this.nvn && tick('sum', COOP.sendSum)) this.report(w);
    if (c.lead) {
      if (tick('fx', COOP.sendFx)) for (const [i, d] of flushFx(w, this.known)) if (d.n || d.f || d.e || d.x || d.d) this.post({ ...d, at: now }, i);
      if (tick('world', COOP.sendWorld)) for (const m of w.mates) if (!m.bot && N.linked(m.side)) N.state(m.side, this.snap(w, [m], now));
      if (tick('key', COOP.keyframe)) { this.keep(w); this.post(this.keyOut(w)); }
    } else { R.kills.length = R.wipe.length = 0; if (tick('hit', COOP.sendWorld)) { const d = flushHits(w); if (d) this.post(d, c.leadSide); askUnknown(w); } }
    if (far.length) {
      if (tick('slow', RTC.relayMs)) for (const i of far) { const l = this.slow[i].splice(0); if (l.length) N.event(l.length > 1 ? { k: 'many', l } : l[0], i); }
      N.relay(JSON.stringify({ p: this.poseOf(w, false), ...(c.lead && botSides(w).length ? { b: this.botPoses(w) } : {}), ...(c.lead ? { w: toB64(this.snap(w, w.mates.filter((m) => far.includes(m.side)), now)) } : {}) }));
    }
    if (tick('beat', far.length || !on.length ? COOP.beatSlow : COOP.beatFast)) this.beat(w);
  }
  private beat(w: World): void { const c = w.coop!, p = w.player, r = Math.round; this.net.send({ x: r(p.x), y: r(p.y), hp: r((100 * p.hp) / p.stats.maxHp) / 100, lv: w.level, k: w.stats.kills, t: r(w.time * 10) / 10, bk: w.stats.bossKills, dn: c.downs, down: c.down, hold: idle(w) && !c.down, ...(c.lead && botSides(w).length ? { bl: botSides(w).map((s) => [s, botWorld(w, s)!.level]) } : {}) }); }
  /** 交換結算統計 */
  private report(w: World): void { const c = w.coop!, l: [number, number[]][] = [[c.side, sumOf(w)]]; if (c.lead) for (const s of botSides(w)) l.push([s, sumOf(botWorld(w, s)!)]); for (const [s, v] of l) this.sums.set(s, v); this.post({ k: 'sum', l }); }
  /** 更新交接資料；剛接手、還沒叫出來的人機保留原本那一份 */
  private keep(w: World): void { const c = w.coop!, l = botRecs(w); c.bots = [...l, ...c.bots.filter((b) => this.isBot(b.side) && !l.some((q) => q.side === b.side))]; }
  /** 有人頂替了人機的座位：收起那位人機，進度留給他 */
  private takeOver(w: World): void { const c = w.coop!; if (c.lead) for (const s of botSides(w)) if (!this.isBot(s)) { const r = botRecs(w).find((b) => b.side === s); if (r) this.hand.set(s, r); dropBot(w, s); this.botGear.delete(s); const m = mateOf(w, s); if (m) m.bot = false; delete this.pose[s]; w.mates = w.mates.filter((q) => q.side !== s); } }
  private botPoses(w: World): [number, Pose][] { const cds = (this.tm.cds -= COOP.sendBots) <= 0, now = this.net.now(); if (cds) this.tm.cds = 500; return botSides(w).map((s) => { const g = botWorld(w, s)!, m = mateOf(w, s), q = poseOf(g, now, { d: !!m?.down, h: false, bg: false, dn: m?.dn ?? 0, rs: m?.res ?? 0, sp: w.coop!.speed }); if (!cds) delete q.cd; return [s, q]; }); }
  private snap(w: World, ms: Mate[], now: number): ArrayBuffer {
    const f = w.field, v = w.wave, r = (x: number): number => Math.round(x * 100) / 100, l = inSight(w, ms), L = f.lock;
    // 還沒收過本體資料的先補送
    for (const m of ms) { let K = this.known.get(m.side); if (!K) this.known.set(m.side, (K = new Set())); const n = []; for (const e of l) if (!K.has(e.uid)) { K.add(e.uid); n.push(statOf(w, e)); } if (n.length) this.post({ k: 'stat', n }, m.side); if (K.size > 3000) K.clear(); }
    const b = l.filter((e) => e.bossRt && !e.phantom).map((e) => { const t = e.bossRt!, q = t.lg; return [e.uid, r(e.maxHp), t.phase, r(t.grey), r(t.guardT), r(t.enraging), q ? (q.lockT === undefined ? -1 : r(q.lockT)) : -1, q?.fight ? 1 : 0, q ? r(q.split) : 0, q?.gate ?? 0, q ? r(w.time - q.born) : 0, q ? r(q.a) : 0, r(t.gf)]; });
    return packSnap({ t: r(w.time), at: now, n: w.coop!.term, s: w.coop!.speed, z: w.coop!.frozen ? 1 : 0, a: ackOf(w).slice(), f: f.speed, l: L ? [L.x, L.y, L.hw, L.hh, f.portals.length, ...[...f.portals, ...f.spent].flatMap((q) => [q.x, q.y])].map(r) : 0, b, w: [v.nextBoss, v.bossOrder, v.vacT, v.lastBossAt, v.nextHeavy, v.nextSurge, v.nextExElite, v.nextChest].map(r), o: [Math.round(ms[0]?.x ?? 0), Math.round(ms[0]?.y ?? 0)], c: 0, tw: w.twins }, l);
  }
  private keyOut(w: World): CoopEvent { const m = w.map; return { k: 'key', s: m.sites.map((s) => [s.cx, s.cy, s.i, s.state, s.mask, Math.round(s.t * 10) / 10, s.half ? 1 : 0]), b: w.born, d: w.wave.defeated, h: m.runeLog(), w: packWalls(w), a: w.log.all, bt: w.coop!.bots, lw: w.field.laws }; }
  /** 空間禁制：內容沒變就不換，避免重畫 */
  private walls(w: World, l: number[][] | undefined): void { const m = w.map, v = l ?? []; if (v.length === m.seals.length && v.every((q, i) => q[0] === m.seals[i].x && q[1] === m.seals[i].y)) return; m.seals = v.map(([x, y, hw, hh, k]) => ({ x, y, hw, hh, kind: 'seal' as const, v: k })); }
  private keyIn(w: World, d: CoopEvent): void {
    const m = w.map; for (const k of (d.lw as number[] | undefined) ?? []) if (!w.field.laws.includes(k)) w.field.laws.push(k); if (d.bt) w.coop!.bots = (d.bt as BotRec[]) ?? []; w.log.all = Math.max(w.log.all, Number(d.a) || 0); w.born = (d.b as number[]).slice(); w.wave.defeated = (d.d as number[]).slice(); m.syncRunes(d.h as number[]); this.walls(w, d.w as number[][]);
    for (const [cx, cy, i, state, mask, t, half] of d.s as number[][]) { let s = m.sites.find((q) => q.cx === cx && q.cy === cy); if (!s) { m.scan(w.player.x, w.player.y); m.chunk(cx, cy); s = m.sites.find((q) => q.cx === cx && q.cy === cy); } if (!s) continue; const was = s.state; s.i = i; s.state = state as 0; s.mask = was === 0 && state === 0 ? s.mask | mask : mask; s.t = t; s.half = half > 0; if (was !== state && (state === 2 || was === 2)) m.dropChunk(cx, cy); }
  }
  /** 切到背景：交出帶隊權，只維持存活訊號 */
  away(w: World): void {
    const c = w.coop; if (!c || this.ended) return; c.hold = true; if (!this.hidden) { this.hidden = true; if (c.lead && this.others().some((i) => this.online(i))) { this.keep(w); this.post(this.keyOut(w)); this.post({ k: 'yield' }); c.lead = false; clearBots(w); } }
    this.leadAt = this.net.now(); const s = JSON.stringify({ p: this.poseOf(w, true) }); let far = false; for (const m of w.mates) if (m.bot) continue; else if (this.net.linked(m.side)) this.net.state(m.side, s); else far = true; if (far) this.net.relay(s); this.beat(w);
  }
  /** 結算：先把最後的統計送出去，晚一點才斷線，隊友的統計也才收得到 */
  private finish(w: World, win = false): void { if (this.ended) return; this.report(w); this.stop(); if (w.coop!.lead) { this.net.unlist?.(); this.h.record?.(this.teamLog(w, win), win); } setTimeout(() => this.net.close(), 2500); w.coop!.won = win; w.coop!.down = false; if (!win) w.player.hp = 0; w.phase = 'gameover'; this.h.over(win); }
  /** 對戰結束：直接收掉，不送戰報 */
  close(): void { if (!this.ended) { this.stop(); this.net.close(); } }
  private stop(): void { this.ended = true; if (this.beater) clearInterval(this.beater); }
  /** 長局紀錄：每位成員的裝備與統計；中途退出、由人機代打的仍記本名 */
  private teamLog(w: World, won: boolean): Omit<TeamLog, 'at'> {
    const d = this.net.data, me = w.coop!.side, u = seats(d).map((i): TeamMember => { const q = d.u[i], b = botWorld(w, i), s = readSum(i === me ? sumOf(w) : b ? sumOf(b) : this.sums.get(i) ?? []), g = i === me ? fullCode(w) : b ? fullCode(b) : (mateOf(w, i) ?? this.lost.get(i))?.load ?? ''; return { n: q.wn ?? q.name, ...(q.bot && !q.wn ? { bot: 1 as const } : {}), lv: s.lv, g, k: s.kills, rv: revived(s), sv: s.saves }; });
    return { t: Math.round(w.time), won, ...(w.fx && Object.keys(w.fx).length ? { fx: w.fx } : {}), kb: w.log.kb ?? w.stats.killer, b: w.stats.bossKills, u };
  }
  /** 退出：發送戰報，進度保留在本機的合作存檔 */
  quit(w: World): void { if (this.ended) return; if (w.coop!.lead) { this.keep(w); this.post(this.keyOut(w)); this.post({ k: 'yield' }); } const rec = JSON.stringify(recOf(w, w.coop!.side, w.team?.by[w.coop!.side] ?? {}, w.coop!.down)); if (!this.others().some((i) => this.online(i))) { this.net.unlist?.(); this.h.record?.(this.teamLog(w, false), false); } this.stop(); this.net.bye({ rec, t: Math.round(w.time), lv: w.level, k: w.stats.kills, bk: w.stats.bossKills, dps: Math.round(dpsOf(w)) }); }
}
