/** 合作模式的帶隊端：替每位隊友思考敵人的目標、產怪、集合、傳奇，並把戰場整理成快照與事件。 */
import { MAP } from '../config/balance';
import { COOP } from '../config/coop';
import { LEGENDS } from '../config/legends';
import { killEnemy, saved } from './combat';
import type { Enemy, Hazard, Player, SimEventType, Telegraph, EnemyShot } from './contracts';
import { canAct, findUid, idle, mateOf, moveSelf, nameOf, rtOf, say, type CoopEvent } from './coop';
import { coopGrant } from './coopGuest';
import { greyFill, inGrey } from './grey';
import { dying } from './legendAI2';
import { revealSites, wakeSites } from './legends';
import { localPlates } from './plates';
import { tideTurn } from './loot';
import type { Mate } from './mates';
import { TAU } from './math';
import { rollChestTier } from './progression';
import { bounty } from './runes';
import { botEvent, moveBot } from './bots';
import { baseStats, emit, type World } from './world';

// ── 替身：把 w.player 暫時換成某位隊友，既有的首領與產怪程式不必改 ──
const views = new WeakMap<World, World['view']>();
export function unact(w: World): void { const c = w.coop!; if (c.me) { w.player = c.me; c.me = null; } const v = views.get(w); if (v) { w.view = v; views.delete(w); } c.cur = c.side; }
export function actAs(w: World, side: number): void {
  const c = w.coop!; if (side === c.cur) return; unact(w); if (side === c.side) return; const m = mateOf(w, side); if (!m?.body) return;
  c.me = w.player; views.set(w, w.view); w.player = m.body; w.view = { hw: m.vw, hh: m.vh }; c.cur = side;
}
/** 某一點是否在任何一位隊員的畫面內（外加 pad） */
export function onScreen(w: World, x: number, y: number, pad: number): boolean {
  const c = w.coop!, p = c.me ?? w.player, v = views.get(w) ?? w.view; if (Math.abs(x - p.x) < v.hw + pad && Math.abs(y - p.y) < v.hh + pad) return true;
  for (const m of w.mates) if (Math.abs(x - m.x) < m.vw + pad && Math.abs(y - m.y) < m.vh + pad) return true; return false;
}
const newBody = (p: Player): Player => ({ ...p, pushX: 0, pushY: 0, slowT: 0, stunT: 0, plagueT: 0, stats: baseStats() });
export function syncBodies(w: World): void {
  for (const m of w.mates) { const b = (m.body ??= newBody(w.player)); b.px = m.px; b.py = m.py; b.x = m.x; b.y = m.y; b.fx = Math.cos(m.f); b.fy = Math.sin(m.f); b.moving = Math.hypot(m.vx, m.vy) > 20; b.hp = Math.max(1, m.hp * b.stats.maxHp); }
}
/** 可以被當成目標的座位 */
const seats: number[] = [];
export function eligible(w: World): readonly number[] { seats.length = 0; if (!idle(w)) seats.push(w.coop!.side); for (const m of w.mates) if (canAct(m)) seats.push(m.side); return seats; }
/** 這隻敵人現在該追誰；沒有任何人能當目標時回傳 -1 */
export function pickTarget(w: World, e: Enemy, dt: number): number {
  const c = w.coop!, ok = (s: number): boolean => (s === c.side ? !idle(w) : ((): boolean => { const m = mateOf(w, s); return !!m && canAct(m); })());
  if ((e.tgtT -= dt) > 0 && ok(e.tgt)) return e.tgt;
  e.tgtT = (e.role === 'boss' ? COOP.aimBoss : COOP.aim) * (0.8 + ((e.uid * 7919) % 100) / 250); const me = c.me ?? w.player; let best = -1, bd = Infinity;
  if (!idle(w)) { best = c.side; bd = (e.x - me.x) ** 2 + (e.y - me.y) ** 2; }
  for (const m of w.mates) if (canAct(m)) { const d = (e.x - m.x) ** 2 + (e.y - m.y) ** 2; if (d < bd) { bd = d; best = m.side; } }
  return (e.tgt = best);
}
/** 產怪以輪流一位隊員為中心，走散了每個人身邊也都有敵人 */
export function hostWaves(w: World, dt: number, run: (w: World, dt: number) => void): void { const l = eligible(w); if (l.length) actAs(w, l[w.tick % l.length]); run(w, dt); unact(w); }
/** 首領登場：把全隊傳送到一位真人身邊（不會是人機）。優先去螢幕裡有符文石與地方傳奇的人身邊；已經夠近的人留在原地 */
export function gather(w: World): void {
  const c = w.coop!; unact(w); if (w.field.lock || !w.mates.length) return; const C = MAP.chunk; let best: number[] = [], top = -1;
  for (const s of [...eligible(w)]) {
    if (mateOf(w, s)?.bot) continue; actAs(w, s); const p = w.player, v = w.view; let n = 0; for (let cy = Math.floor((p.y - v.hh) / C); cy <= Math.floor((p.y + v.hh) / C); cy++) for (let cx = Math.floor((p.x - v.hw) / C); cx <= Math.floor((p.x + v.hw) / C); cx++) for (const k of w.map.chunk(cx, cy).crates) if (k.kind === 'shrine' && !k.broken && Math.abs(k.x - p.x) < v.hw && Math.abs(k.y - p.y) < v.hh) n += COOP.gatherRune;
    for (const q of w.map.sites) if (q.state !== 2 && Math.abs(q.x - p.x) < v.hw && Math.abs(q.y - p.y) < v.hh) n += COOP.gatherLegend;
    if (n > top) { top = n; best = [s]; } else if (n === top) best.push(s);
  }
  if (!best.length) { unact(w); return; } const s = best[w.rng.int(best.length)]; actAs(w, s); const x = w.player.x, y = w.player.y; unact(w);
  say(w, { k: 'gather', x: Math.round(x), y: Math.round(y), s }); const far = s === c.side || tooFar(w.player, x, y); if (s !== c.side && far) moveSelf(w, x, y, COOP.gatherR, (c.side / COOP.max) * TAU); placeMates(w, x, y, s, true); if (far) emit(w, 'coop', x, y, 3, 0, 0, 0, s === c.side ? '你' : nameOf(w, s)); actAs(w, s);
}
/** 離集合點夠遠才需要傳送 */
export const tooFar = (p: { x: number; y: number }, x: number, y: number): boolean => (p.x - x) ** 2 + (p.y - y) ** 2 >= COOP.gatherNear ** 2;
/** 先把隊友的分身放到集合點，之後以本人回報為準；lazy：夠近的人不動 */
export function placeMates(w: World, x: number, y: number, skip = -1, lazy = false): void { for (const m of w.mates) if (m.side !== skip && (!lazy || tooFar(m, x, y))) { const a = (m.side / COOP.max) * TAU; m.x = m.px = m.tx = x + Math.cos(a) * COOP.gatherR; m.y = m.py = m.ty = y + Math.sin(a) * COOP.gatherR; m.vx = m.vy = 0; if (m.bot) { moveBot(w, m.side, m.x, m.y); } if (m.body) { m.body.x = m.x; m.body.y = m.y; } } }
/** 人機不會去踩壓力板 */
export function hostLegends(w: World, dt: number): void {
  w.map.scan(w.player.x, w.player.y, w.mates); for (const s of [...eligible(w)]) if (!mateOf(w, s)?.bot) { actAs(w, s); revealSites(w, true); } unact(w); localPlates(w); wakeSites(w, dt);
}
/** 有人踩滿壓力板：全體戰報 */
export function announceLegend(w: World, i: number, who: number): void { const c = w.coop!, n = LEGENDS[i].name; if (who === c.side) w.log.seals++; for (const s of [c.side, ...w.mates.map((m) => m.side)]) { const t = `${who === c.side ? (s === c.side ? '你' : '') : nameOf(w, who)}|${n}`; if (s === c.side) emit(w, 'coop', 0, 0, 4, 0, 0, 0, t); else say(w, { k: 'call', who, n }, s); } }
/** 首領或傳奇倒下：全隊拿到完整且等量的經驗與寶箱，獎數相同 */
export function coopReward(w: World, e: { uid: number; x: number; y: number }, order: number, legend: number, value: number, chests: number, name: string, by = 0): void {
  const tiers = Array.from({ length: chests }, () => rollChestTier(w)), d = { k: 'boss', u: e.uid, x: Math.round(e.x), y: Math.round(e.y), o: order, g: legend, v: value, c: tiers, n: name, s: by }; say(w, d); coopGrant(w, d); botEvent(w, -1, d, -1);
}

// ── 隊友送來的傷害與控場 ──
function hit(w: World, e: Enemy, dmg: number, side: number): void {
  if (!e.alive || e.tide || e.phantom || dying(e) || (e.bossRt?.lg?.lockT ?? 0) > 0 || !(dmg > 0)) return;
  if (e.bossRt) e.bossRt.ls = side; if (inGrey(e)) greyFill(e, dmg); else e.hp -= dmg; if (e.hp > 0) return; if (saved(w, e)) return; fall(w, e, side);
}
/** 由隊友擊倒：雜兵的經驗與掉落由那位隊友自己處理 */
function fall(w: World, e: Enemy, side: number): void { if (e.role === 'boss') { killEnemy(w, e, null); return; } e.hp = 0; e.alive = false; rtOf(w).kills.push(e.uid, side); tideTurn(w, e); emit(w, 'kill', e.x, e.y, 0, e.r, e.boss, 0, e.def.id); }
/** 各跟隨者已處理到第幾批傷害 */
const acks = new WeakMap<World, number[]>();
export const ackOf = (w: World): number[] => { let a = acks.get(w); if (!a) acks.set(w, (a = new Array<number>(COOP.max).fill(0))); return a; };
export function onGuestHits(w: World, side: number, d: CoopEvent): void {
  const by = new Map<number, Enemy>(); for (const e of w.enemies.live) if (e.alive) by.set(e.uid, e);
  const l = d.l as number[] | undefined, c = d.c as number[] | undefined, s = d.s as number[] | undefined, b = d.b as number[] | undefined; ackOf(w)[side] = Math.max(ackOf(w)[side], Number(d.q) || 0);
  if (l) for (let i = 0; i + 1 < l.length; i += 2) { const e = by.get(l[i]); if (e) hit(w, e, l[i + 1], side); }
  if (c) for (const u of c) { const e = by.get(u); if (e?.alive && e.role !== 'boss') fall(w, e, side); }
  if (s) for (let i = 0; i + 4 < s.length; i += 5) { const e = by.get(s[i]); if (!e?.alive) continue; if (s[i + 1] > e.stunT) { e.stunT = s[i + 1]; if (s[i + 2]) e.frozen = true; } if (s[i + 4] > 0) { e.slowMul = e.slowT > 0 ? Math.min(e.slowMul, s[i + 3]) : s[i + 3]; e.slowT = Math.max(e.slowT, s[i + 4]); } }
  if (b) for (let i = 0; i + 2 < b.length; i += 3) { const e = by.get(b[i]); if (e?.alive && !e.phantom) { e.kbx += b[i + 1]; e.kby += b[i + 2]; } }
}
export function onGuestBounty(w: World, d: CoopEvent): void { bounty(w, { x: Number(d.x), y: Number(d.y) }); }

// ── 打包：敵人本體資料、敵方攻擊、場面演出 ──
const r1 = (v: number): number => Math.round(v * 10) / 10, r2 = (v: number): number => Math.round(v * 100) / 100;
export type Stat = (number | string)[];
export const statOf = (w: World, e: Enemy): Stat => { const rt = e.bossRt, L = rt?.lg, s = L ? w.map.sites[L.site] : null; return [e.uid, e.def.id, e.role, e.boss, r1(e.maxHp), r1(e.r), r2(e.dmg), r1(e.armor), r1(e.speed), r2(e.xp), r2(e.density), r2(e.kbResist), r1(e.mass), r2(e.ten), e.bounty, e.group, (e.phantom ? 1 : 0) | (e.tide ? 2 : 0), rt ? rt.order : -1, rt ? rt.cycle : 0, rt ? r2(rt.foe) : 0, s ? s.cx : 0, s ? s.cy : 0, L ? r1(L.hx) : 0, L ? r1(L.hy) : 0, r1(e.dieAt)]; };
const teleOf = (t: Telegraph): (number | string)[] => [0, t.shape, r1(t.x), r1(t.y), r2(t.ang), r1(t.r), r1(t.w), r2(t.dur), r2(t.dmg), t.ownerUid, r1(t.pull), r2(t.stun), r2(t.slow), r2(t.slowT), (t.arrow ? 1 : 0) | (t.blue ? 2 : 0) | (t.inv ? 4 : 0) | (t.volley ? 8 : 0), r2(t.t)];
const shotOf = (s: EnemyShot): (number | string)[] => [1, s.vis, r1(s.x), r1(s.y), r1(s.vx), r1(s.vy), r1(s.r), r2(s.dmg), r2(s.life), r2(s.age), r2(s.turn), r2(s.homing), s.ownerUid, r1(s.orbitR), r2(s.orbitA), r2(s.slow), (s.heavy ? 1 : 0) | (s.fuse ? 2 : 0) | (s.timed ? 4 : 0), s.by, s.tgt];
const hazOf = (h: Hazard): (number | string)[] => [2, h.kind, r1(h.x), r1(h.y), r1(h.r), r2(h.ang), r2(h.spin), r1(h.len), r2(h.dmg), r2(h.dur), h.ownerUid, r2(h.slow), (h.blue ? 1 : 0), r2(h.arm), r1(h.vx), r1(h.vy), r2(h.t)];
/** 全隊都要看到的演出 */
const SHOW = new Set<SimEventType>(['bossSpawn', 'bossRage', 'exBoss', 'sig', 'prismSplit', 'tideRise', 'tideEnd', 'greyBlood', 'greyEnd', 'twinFall', 'twinRise', 'rift', 'deathLock', 'legendWake', 'vacuum', 'dash', 'blueHint']);
interface Pack { fx: { x: number; y: number; far: boolean; u: number; d: (number | string)[] }[]; ev: (number | string)[][] }
const packs = new WeakMap<World, Pack>();
const packOf = (w: World): Pack => { let p = packs.get(w); if (!p) packs.set(w, (p = { fx: [], ev: [] })); return p; };
/** 每 tick 結尾：收集新出現的敵方攻擊與演出。walk＝敵人行動期間產生的事件範圍（空間行者的傳送只取這一段） */
export function collect(w: World, n0: number, a0: number, a1: number): void {
  const P = packOf(w); if (!w.mates.length) { for (const l of [w.telegraphs.live, w.shots.live, w.hazards.live]) for (const o of l) o.sent = true; P.fx.length = P.ev.length = 0; rtOf(w).wipe.length = rtOf(w).kills.length = 0; return; }
  for (const t of w.telegraphs.live) if (!t.sent) { t.sent = true; if (t.alive) P.fx.push({ x: t.x, y: t.y, far: t.r > 600, u: t.ownerUid, d: teleOf(t) }); }
  for (const s of w.shots.live) if (!s.sent) { s.sent = true; if (s.alive) P.fx.push({ x: s.x, y: s.y, far: false, u: s.ownerUid, d: shotOf(s) }); }
  for (const h of w.hazards.live) if (!h.sent) { h.sent = true; if (h.alive) P.fx.push({ x: h.x, y: h.y, far: h.kind !== 'pool' && h.kind !== 'gas', u: h.ownerUid, d: hazOf(h) }); }
  for (let i = n0; i < w.evN; i++) { const e = w.events[i]; if (SHOW.has(e.type) || (i >= a0 && i < a1 && e.type === 'warp')) P.ev.push([e.type, r1(e.x), r1(e.y), r2(e.a), r2(e.b), r2(e.c), r2(e.d), e.s]); }
}
/** 隊友已經收過本體資料的敵人 */
export type Known = Set<number>;
/** 取出這段時間累積的事件，依對象各給一份；取完清空 */
export function flushFx(w: World, known: Map<number, Known>): Map<number, CoopEvent> {
  const P = packOf(w), R = rtOf(w), out = new Map<number, CoopEvent>();
  if (P.fx.length || P.ev.length || R.wipe.length || R.kills.length) for (const m of w.mates) {
    const n: Stat[] = [], K = known.get(m.side); const f = P.fx.filter((q) => q.far || Math.hypot(q.x - m.x, q.y - m.y) < COOP.sight + 300); if (K) for (const q of f) if (q.u && !K.has(q.u)) { const e = findUid(w, q.u); if (e) { K.add(q.u); n.push(statOf(w, e)); } }
    out.set(m.side, { k: 'fx', ...(n.length ? { n } : {}), ...(f.length ? { f: f.map((q) => q.d) } : {}), ...(P.ev.length ? { e: P.ev.slice() } : {}), ...(R.wipe.length ? { x: R.wipe.flat() } : {}), ...(R.kills.length ? { d: R.kills.slice() } : {}) });
  }
  P.fx.length = P.ev.length = R.wipe.length = R.kills.length = 0; return out;
}
/** 某位隊友看得到的敵人（首領一律包含） */
export function inSight(w: World, ms: readonly Mate[]): Enemy[] { const o: Enemy[] = []; for (const e of w.enemies.live) if (e.alive && (e.role === 'boss' || ms.some((m) => Math.abs(e.x - m.x) < COOP.sight && Math.abs(e.y - m.y) < COOP.sight))) o.push(e); return o; }
