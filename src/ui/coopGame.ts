/** 合作模式控制器：選出帶隊者、收送戰場快照與事件、共識倍速、訊息。連不上直連的隊友自動改走雲端。 */
import { COOP } from '../config/coop';
import { DIFFICULTY_MAP } from '../config/difficulty';
import { RTC } from '../config/net';
import { seats, type CoopLink } from '../net/coop';
import { fromB64, toB64 } from '../net/rtc';
import { short } from '../render/fxRenderer';
import { addMate, coopBless, coopCatchUp, coopGave, idle, mateOf, moveSelf, nameOf, packWalls, rtOf, type CoopEvent } from '../sim/coop';
import { applyFx, applySnap, askUnknown, coopGrant, flushHits, onCrate, onPickup } from '../sim/coopGuest';
import { ackOf, flushFx, inSight, onGuestBounty, onGuestHits, statOf, type Known } from '../sim/coopHost';
import { packSnap, readSnap, type SnapHead } from '../sim/coopWire';
import { chestIn } from '../sim/loot';
import { birdPop } from '../sim/legendAI2';
import { spendGates } from '../sim/voidGates';
import type { Mate } from '../sim/mates';
import { fullCode } from '../sim/pvpRules';
import { emit, type World } from '../sim/world';
import { clock } from './dom';

export interface CoopHooks { say(t: string, c?: string): void; over(): void; /** 收到隊友訊息 */ chat?(side: number, name: string, text: string): void }
/** 隊友的即時狀態 */
interface Pose { x: number; y: number; vx: number; vy: number; f: number; hp: number; mh: number; lv: number; d: boolean; h: boolean; bg: boolean; dn: number; vw: number; vh: number; ms: number; lk: number; /** 累計經驗；倒下時被救的進度 */ xg: number; rs: number; cd: number[]; at: number }
export const dpsOf = (w: World): number => { let s = 0; for (const i of w.weapons) if (!i.temp) s += i.dmgDone; for (const r of w.retired) if (!r.loan) s += r.dmg; return s / Math.max(1, w.time); };
const TAU = Math.PI * 2;
export class CoopGame {
  private gone = new Set<number>(); private back = new Set<number>(); private ended = false; private first = true; private pose: (Pose | undefined)[] = []; private seen = [0, 0, 0, 0]; private inbox: [number, CoopEvent][] = []; private snaps: [number, ArrayBuffer][] = []; private slow: CoopEvent[][] = [[], [], [], []];
  private tm = { pose: 0, world: 0, fx: 0, beat: 0, slow: 0, key: 0, gear: 0, hit: 0 }; private known = new Map<number, Known>(); private leadAt: number; private gear = ''; private votes = new Map<number, number>(); private granted = new Set<number>(); private hidden = false; private beater = 0; private last: World | null = null; private chatAt = 0;
  constructor(readonly net: CoopLink, private h: CoopHooks) {
    this.leadAt = net.now();
    net.hooks = { state: (i, d) => this.onState(i, d), event: (i, d) => this.take(i, d as CoopEvent), link: (i, on) => { this.known.delete(i); if (on) this.gear = ''; } };
    if (typeof document !== 'undefined') this.beater = window.setInterval(() => { if (document.hidden && this.last) this.away(this.last); }, 1000);
  }
  get diffName(): string { return DIFFICULTY_MAP[this.net.data.diff]?.name ?? ''; }
  online(i: number): boolean { const d = this.net.data, s = d.s?.[i], t = Math.max(s?.at ?? 0, this.pose[i]?.at ?? 0); return !d.q?.[i] && t > 0 && this.net.now() - t < COOP.stale; }
  // ── 收 ──
  private onState(i: number, d: ArrayBuffer | string): void {
    if (typeof d !== 'string') { this.snaps.push([i, d]); return; }
    try { const m = JSON.parse(d) as { p?: Pose; w?: string }; if (m.p && m.p.at > (this.pose[i]?.at ?? 0)) this.pose[i] = m.p; if (m.w) this.snaps.push([i, fromB64(m.w)]); } catch { /* 壞封包 */ }
  }
  private take(i: number, d: CoopEvent): void { if (d.k === 'many') for (const x of d.l as CoopEvent[]) this.inbox.push([i, x]); else this.inbox.push([i, d]); }
  // ── 送：直連的立即送，走雲端的先累積再一起送 ──
  private others(): number[] { const s = this.net.side; return seats(this.net.data).filter((i) => i !== s && !this.net.data.q?.[i]); }
  private post(d: CoopEvent, to = -1): void { for (const i of to < 0 ? this.others() : [to]) if (this.net.linked(i)) this.net.event(d, i); else if (this.online(i)) this.slow[i].push(d); }
  /** hold：本機正在暫停、選牌或開箱 */
  update(w: World, raw: number, hold: boolean): void {
    const c = w.coop; if (!c || this.ended) return; this.last = w; this.hidden = false; const N = this.net, d = N.data, now = N.now(), dt = raw * 1000; c.hold = hold;
    if (d.state === 'over') { this.finish(w); return; }
    N.tick(this.others()); const lv = this.syncMates(w, now); this.receive(w, now, lv); this.elect(w, now);
    if (c.down && c.active > 1 && w.mates.every((m) => m.down)) { this.finish(w); void N.over(); return; } if (c.down && !w.mates.length) { this.finish(w); void N.over(); return; }
    this.speed(w, now); this.send(w, dt, now); this.first = false;
  }
  /** 隊友的位置與狀態；回傳隊友平均等級 */
  private syncMates(w: World, now: number): number {
    const c = w.coop!, d = this.net.data; let n = 0, lv = 0, luck = w.player.stats.luck;
    for (const i of seats(d)) {
      if (i === c.side) continue; const q = d.q?.[i], u = d.u[i], s = d.s?.[i], p = this.pose[i];
      if (q && !this.gone.has(i)) { this.gone.add(i); this.back.delete(i); if (!this.first) this.h.say(`${u.name} 退出了遊戲｜存活 ${clock(q.t)}　Lv.${q.lv}　擊殺 ${q.k.toLocaleString()}　首領 ${q.bk}　DPS ${short(q.dps)}`, 'ex'); }
      else if (!q && this.gone.has(i)) { this.gone.delete(i); this.h.say(`${u.name} 回來了`, 'good'); this.gear = ''; }
      if (!this.online(i) || (!s && !p)) { w.mates = w.mates.filter((m) => m.side !== i); this.known.delete(i); if (s && !q && !this.back.has(i) && !this.first) { this.back.add(i); this.h.say(`${u.name} 暫時離線`, ''); } continue; }
      if (this.back.delete(i)) this.gear = ''; const m = mateOf(w, i) ?? addMate(w, i, u.name, p?.x ?? s!.x, p?.y ?? s!.y), at = Math.max(p?.at ?? 0, s?.at ?? 0); n++;
      if (at !== this.seen[i]) { this.seen[i] = at; if (p && p.at === at) this.apply(m, p, now); else if (s) { m.tx = s.x; m.ty = s.y; m.vx = m.vy = 0; m.hp = s.hp; m.lv = s.lv; m.hold = s.hold; m.down = s.down; m.dn = s.dn; } }
      if (p) m.luck = p.lk; lv += m.lv; luck = Math.max(luck, m.luck);
    }
    c.active = 1 + n; c.luck = luck; return n ? lv / n : w.level;
  }
  private apply(m: Mate, p: Pose, now: number): void {
    const lag = p.h ? 0 : Math.min(0.5, Math.max(0, (now - p.at) / 1000)); m.tx = p.x + p.vx * lag; m.ty = p.y + p.vy * lag; m.vx = p.vx; m.vy = p.vy; m.f = p.f; m.hp = p.hp; m.lv = p.lv; m.hold = p.h || p.bg; m.down = p.d; m.mh = p.mh; m.xg = p.xg ?? 0; m.res = p.rs ?? 0; m.dn = p.dn; m.vw = p.vw; m.vh = p.vh; m.cds = p.cd.map((v) => v - lag);
    if (m.body) { m.body.stats.moveSpeed = p.ms; m.body.stats.maxHp = p.mh; }
  }
  private receive(w: World, now: number, lv: number): void {
    const c = w.coop!;
    // 快照：任期較新的帶隊者為準
    for (const [i, b] of this.snaps.splice(0)) {
      let h: SnapHead; try { h = readSnap(b).h; } catch { continue; } if (h.n < c.term || (h.n === c.term && c.lead && c.side < i) || (h.n === c.term && !c.lead && c.leadSide !== i && c.leadSide < i)) continue;
      if (c.lead) { c.lead = false; this.known.clear(); } c.term = h.n; c.leadSide = i; this.leadAt = now; const lag = Math.min(0.6, Math.max(0, (now - h.at) / 1000)), t = h.t + (h.z ? 0 : lag * h.s), dT = t - w.time;
      if (Math.abs(dT) > COOP.lag) coopCatchUp(w, t, lv); else if (Math.abs(dT) > 0.2) w.time += dT * 0.25;
      applySnap(w, b, h.z ? 0 : Math.min(0.4, lag));
    }
    for (const [i, d] of this.inbox.splice(0)) try { this.on(w, i, d, now); } catch (e) { console.error('[coop]', d.k, e); }
  }
  private on(w: World, i: number, d: CoopEvent, now: number): void {
    const c = w.coop!, lead = c.lead, from = i === c.leadSide && !lead, nm = nameOf(w, i), x = Number(d.x), y = Number(d.y);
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
      case 'gift': chestIn(w, false); break;
      case 'gather': if (from) { if (d.s !== c.side) moveSelf(w, x, y, COOP.gatherR, (c.side / COOP.max) * TAU); if (!d.q) emit(w, 'coop', x, y, 3, 0, 0, 0, d.s === c.side ? '你' : nameOf(w, Number(d.s))); } break;
      case 'tp': { const p = w.player; emit(w, 'warp', p.x, p.y, x, y); p.x = p.px = x; p.y = p.py = y; p.pushX = p.pushY = 0; w.field.portT = 1.2; break; }
      case 'gate': if (lead) { const l = d.l as number[], m = mateOf(w, i); if (m) { m.x = m.px = m.tx = l[2]; m.y = m.py = m.ty = l[3]; } spendGates(w, { x: l[0], y: l[1] }, { x: l[2], y: l[3] }); } break;
      case 'pop': birdPop(w); break;
      case 'call': emit(w, 'coop', 0, 0, 4, 0, 0, 0, `${d.who === c.side ? '你' : nameOf(w, Number(d.who))}|${String(d.n)}`); break;
      case 'p+': case 'p-': onPickup(w, d); break;
      case 'crate': onCrate(w, d); break;
      case 'gear': { const m = mateOf(w, i); if (m) m.load = String(d.c); break; }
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
    for (const m of w.mates) { const p = this.pose[m.side]; if (m.side < c.side && p && !p.bg && now - p.at < COOP.leadStale) return; }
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
  private poseOf(w: World, bg: boolean): Pose {
    const c = w.coop!, p = w.player, r = Math.round, z = idle(w) || bg, k = z || !p.moving ? 0 : (p.slowT > 0 ? p.slowMul : 1) * p.stats.moveSpeed * c.speed;
    return { x: r(p.x * 10) / 10, y: r(p.y * 10) / 10, vx: r(w.input.mx * k), vy: r(w.input.my * k), f: r(Math.atan2(p.fy, p.fx) * 100) / 100, hp: r((1000 * p.hp) / p.stats.maxHp) / 1000, mh: r(p.stats.maxHp), lv: w.level, d: c.down, h: !c.down && z, bg, dn: c.downs, vw: r(w.view.hw), vh: r(w.view.hh), ms: r(p.stats.moveSpeed), lk: r(p.stats.luck), xg: r(w.stats.xpGained * 10) / 10, rs: r(c.res * 100) / 100, cd: w.weapons.filter((i) => !i.temp).map((i) => r(i.cdT * 100) / 100), at: this.net.now() };
  }
  private send(w: World, dt: number, now: number): void {
    const c = w.coop!, T = this.tm, N = this.net, on = w.mates.map((m) => m.side), far = on.filter((i) => !N.linked(i)), tick = (k: keyof typeof T, ms: number): boolean => { if ((T[k] -= dt) > 0) return false; T[k] = Math.max(-ms, T[k]) + ms; if (T[k] <= 0) T[k] = ms; return true; };
    const R = rtOf(w); for (const m of R.out.splice(0)) this.post(m.d, m.to);
    if (tick('pose', COOP.sendState)) { const s = JSON.stringify({ p: this.poseOf(w, false) }); for (const i of on) if (N.linked(i)) N.state(i, s); }
    if (tick('gear', 1000)) { const g = fullCode(w); if (g !== this.gear) { this.gear = g; this.post({ k: 'gear', c: g }); } }
    if (c.lead) {
      if (tick('fx', COOP.sendFx)) for (const [i, d] of flushFx(w, this.known)) if (d.n || d.f || d.e || d.x || d.d) this.post({ ...d, at: now }, i);
      if (tick('world', COOP.sendWorld)) for (const m of w.mates) if (N.linked(m.side)) N.state(m.side, this.snap(w, [m], now));
      if (tick('key', COOP.keyframe)) this.post(this.keyOut(w));
    } else { R.kills.length = R.wipe.length = 0; if (tick('hit', COOP.sendWorld)) { const d = flushHits(w); if (d) this.post(d, c.leadSide); askUnknown(w); } }
    if (far.length) {
      if (tick('slow', RTC.relayMs)) for (const i of far) { const l = this.slow[i].splice(0); if (l.length) N.event(l.length > 1 ? { k: 'many', l } : l[0], i); }
      N.relay(JSON.stringify({ p: this.poseOf(w, false), ...(c.lead ? { w: toB64(this.snap(w, w.mates.filter((m) => far.includes(m.side)), now)) } : {}) }));
    }
    if (tick('beat', far.length || !on.length ? COOP.beatSlow : COOP.beatFast)) this.beat(w);
  }
  private beat(w: World): void { const c = w.coop!, p = w.player, r = Math.round; this.net.send({ x: r(p.x), y: r(p.y), hp: r((100 * p.hp) / p.stats.maxHp) / 100, lv: w.level, k: w.stats.kills, t: r(w.time * 10) / 10, bk: w.stats.bossKills, dn: c.downs, down: c.down, hold: idle(w) && !c.down }); }
  private snap(w: World, ms: Mate[], now: number): ArrayBuffer {
    const f = w.field, v = w.wave, r = (x: number): number => Math.round(x * 100) / 100, l = inSight(w, ms), L = f.lock;
    // 還沒收過本體資料的先補送
    for (const m of ms) { let K = this.known.get(m.side); if (!K) this.known.set(m.side, (K = new Set())); const n = []; for (const e of l) if (!K.has(e.uid)) { K.add(e.uid); n.push(statOf(w, e)); } if (n.length) this.post({ k: 'stat', n }, m.side); if (K.size > 3000) K.clear(); }
    const b = l.filter((e) => e.bossRt && !e.phantom).map((e) => { const t = e.bossRt!, q = t.lg; return [e.uid, r(e.maxHp), t.phase, r(t.grey), r(t.guardT), r(t.enraging), q ? (q.lockT === undefined ? -1 : r(q.lockT)) : -1, q?.fight ? 1 : 0, q ? r(q.split) : 0, q?.gate ?? 0, q ? r(w.time - q.born) : 0, q ? r(q.a) : 0, r(t.gf)]; });
    return packSnap({ t: r(w.time), at: now, n: w.coop!.term, s: w.coop!.speed, z: w.coop!.frozen ? 1 : 0, a: ackOf(w).slice(), f: f.speed, l: L ? [L.x, L.y, L.hw, L.hh, f.portals.length, ...[...f.portals, ...f.spent].flatMap((q) => [q.x, q.y])].map(r) : 0, b, w: [v.nextBoss, v.bossOrder, v.vacT, v.lastBossAt, v.nextHeavy, v.nextSurge, v.nextExElite, v.nextChest].map(r), o: [Math.round(ms[0]?.x ?? 0), Math.round(ms[0]?.y ?? 0)], c: 0, tw: w.twins }, l);
  }
  private keyOut(w: World): CoopEvent { const m = w.map; return { k: 'key', s: m.sites.map((s) => [s.cx, s.cy, s.i, s.state, s.mask, Math.round(s.t * 10) / 10, s.half ? 1 : 0]), b: w.born, d: w.wave.defeated, h: m.runeHist, u: m.runeTurn, w: packWalls(w) }; }
  /** 空間禁制：內容沒變就不換，避免重畫 */
  private walls(w: World, l: number[][] | undefined): void { const m = w.map, v = l ?? []; if (v.length === m.seals.length && v.every((q, i) => q[0] === m.seals[i].x && q[1] === m.seals[i].y)) return; m.seals = v.map(([x, y, hw, hh, k]) => ({ x, y, hw, hh, kind: 'seal' as const, v: k })); }
  private keyIn(w: World, d: CoopEvent): void {
    const m = w.map; w.born = (d.b as number[]).slice(); w.wave.defeated = (d.d as number[]).slice(); m.syncRunes(d.h as number[], Number(d.u)); this.walls(w, d.w as number[][]);
    for (const [cx, cy, i, state, mask, t, half] of d.s as number[][]) { let s = m.sites.find((q) => q.cx === cx && q.cy === cy); if (!s) { m.scan(w.player.x, w.player.y); m.chunk(cx, cy); s = m.sites.find((q) => q.cx === cx && q.cy === cy); } if (!s) continue; const was = s.state; s.i = i; s.state = state as 0; s.mask = mask; s.t = t; s.half = half > 0; if (was !== state && (state === 2 || was === 2)) m.dropChunk(cx, cy); }
  }
  /** 切到背景：交出帶隊權，只維持存活訊號 */
  away(w: World): void {
    const c = w.coop; if (!c || this.ended) return; c.hold = true; if (!this.hidden) { this.hidden = true; if (c.lead && w.mates.length) { this.post({ k: 'yield' }); c.lead = false; } }
    this.leadAt = this.net.now(); const s = JSON.stringify({ p: this.poseOf(w, true) }); let far = false; for (const m of w.mates) if (this.net.linked(m.side)) this.net.state(m.side, s); else far = true; if (far) this.net.relay(s); this.beat(w);
  }
  private finish(w: World): void { if (this.ended) return; this.stop(); this.net.close(); w.coop!.down = false; w.player.hp = 0; w.phase = 'gameover'; this.h.over(); }
  private stop(): void { this.ended = true; if (this.beater) clearInterval(this.beater); }
  /** 退出：發送戰報，進度保留在本機的合作存檔 */
  quit(w: World): void { if (this.ended) return; if (w.coop!.lead) this.post({ k: 'yield' }); this.stop(); this.net.bye({ t: Math.round(w.time), lv: w.level, k: w.stats.kills, bk: w.stats.bossKills, dps: Math.round(dpsOf(w)) }); }
}
