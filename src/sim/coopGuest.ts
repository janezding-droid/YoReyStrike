/** 合作模式的跟隨端：敵人是帶隊者送來的副本；自己的命中立即見效並回報，敵方攻擊由自己的裝置判定。 */
import { ENEMY, PLAYER } from '../config/balance';
import { bossDefAt } from '../config/bosses';
import { COOP } from '../config/coop';
import { ENEMIES, type EnemyId } from '../config/enemies';
import { LEGEND, LEGEND_BASE, LEGENDS } from '../config/legends';
import { hurtPlayer, tickStatus } from './combat';
import { EState, type Enemy, type EnemyRole, type SimEventType } from './contracts';
import { findUid, rtOf, say, type CoopEvent } from './coop';
import { readSnap, type SnapHead } from './coopWire';
import { foeMul } from './enemyAttacks';
import { aloft, dying } from './legendAI2';
import { legendPersonal } from './legendAI';
import { legendClear, noteFelled } from './legends';
import { bossPrize, dropPickup, onEnemyKilled } from './loot';
import { PVP } from '../config/pvp';
import { addXp } from './progression';
import { gainWill } from './pvp';
import { foeName, newBossRt, resetEnemy, spawnHazard, spawnShot, spawnTelegraph } from './spawn';
import { emit, type World } from './world';

type Row = (number | string)[];
const N = (v: number | string | undefined): number => Number(v) || 0;
/** 建立副本 */
export function addReplica(w: World, s: Row): void {
  const uid = N(s[0]); if (rtOf(w).dead.has(uid) || findUid(w, uid)) return; const e = w.enemies.acquire(); if (!e) return; const u0 = w.uid; resetEnemy(w, e, 0, 0); w.uid = Math.max(u0, uid + 1);
  e.uid = uid; e.def = ENEMIES[s[1] as EnemyId]; e.role = s[2] as EnemyRole; e.boss = N(s[3]); e.hp = e.maxHp = N(s[4]); e.r = N(s[5]); e.dmg = N(s[6]); e.armor = N(s[7]); e.speed = N(s[8]); e.xp = N(s[9]); e.density = N(s[10]); e.kbResist = N(s[11]); e.mass = N(s[12]); e.ten = N(s[13]); e.bounty = N(s[14]); e.group = N(s[15]); e.phantom = (N(s[16]) & 1) > 0; e.tide = (N(s[16]) & 2) > 0; e.dieAt = N(s[24]);
  const order = N(s[17]); if (order >= 0 && e.role === 'boss' && !e.phantom) {
    const lg = e.boss >= LEGEND_BASE ? e.boss - LEGEND_BASE : -1, rt = (e.bossRt = newBossRt(w, lg >= 0 ? LEGENDS[lg] : bossDefAt(order), N(s[18]), order)); rt.foe = N(s[19]); rt.grey = 0;
    if (lg >= 0) { const site = w.map.sites.findIndex((q) => q.cx === N(s[20]) && q.cy === N(s[21])); rt.lg = { i: lg, site: order >= LEGEND_BASE ? site : -1, born: w.time, fight: true, seq: 0, blueT: 0, cd: 0, a: 0, b: 0, split: 0, hx: N(s[22]), hy: N(s[23]), gate: 0 }; }
  }
  e.net = { x: 0, y: 0, vx: 0, vy: 0, hp: 1, seen: -1, st: 0, sl: 0 }; e.x = e.px = 1e7; e.y = e.py = 1e7; w.grid.insert(e.idx, e.x, e.y, e.r);
}
/** 套用快照；lag＝這份資料晚了幾秒。回傳標頭供控制器使用 */
export function applySnap(w: World, b: ArrayBuffer, lag: number): SnapHead {
  const { h, l } = readSnap(b), R = rtOf(w), c = w.coop!, ack = h.a[c.side] ?? 0, by = new Map<number, Enemy>(); for (const e of w.enemies.live) if (e.alive) by.set(e.uid, e);
  while (R.pend.length && R.pend[0].q <= ack) R.pend.shift();
  for (const s of l) {
    if (R.dead.has(s.uid)) continue; const e = by.get(s.uid); if (!e) { R.want.add(s.uid); continue; } e.net ??= { x: e.x, y: e.y, vx: 0, vy: 0, hp: 1, seen: -1, st: 0, sl: 0 }; const n = e.net, x = s.x + s.vx * lag, y = s.y + s.vy * lag;
    // 剛出現或被瞬移：直接到位
    if (n.seen < 0 || Math.hypot(e.x - x, e.y - y) > 260) { e.x = e.px = x; e.y = e.py = y; } n.x = x; n.y = y; n.vx = s.vx; n.vy = s.vy; n.seen = w.time;
    let hp = s.hp * e.maxHp; for (const p of R.pend) hp -= p.m.get(s.uid) ?? 0; hp -= R.dmg.get(s.uid) ?? 0; e.hp = Math.max(1, Math.min(e.maxHp, hp)); e.state = s.state; e.face = s.face; e.vx = s.vx; e.vy = s.vy; if (s.stun) { e.stunT = Math.max(e.stunT, 0.2); n.st = Math.max(n.st, e.stunT); } if (s.frozen) e.frozen = true;
  }
  for (const r of h.b) { const e = by.get(r[0]), rt = e?.bossRt; if (!e || !rt) continue; e.maxHp = r[1]; rt.phase = r[2] === 2 ? 2 : 1; rt.grey = r[3]; rt.guardT = r[4]; rt.gf = r[12] ?? 0; rt.enraging = r[5]; const L = rt.lg; if (L) { L.lockT = r[6] < 0 ? undefined : r[6]; L.fight = r[7] > 0; L.split = r[8]; L.born = w.time - r[10]; if (rt.def.id === 'bird' || rt.def.id === 'walker' || rt.def.id === 'thor') { L.gate = r[9]; L.a = r[11]; } } }
  const f = w.field; f.speed = h.f; c.speed = h.s; c.frozen = h.z > 0; if (h.l) { const q = h.l, n = !f.lock; f.lock = { x: q[0], y: q[1], hw: q[2], hh: q[3] }; const g = (a: number, b: number): { x: number; y: number }[] => { const o = []; for (let i = a; i + 1 < b; i += 2) o.push({ x: q[i], y: q[i + 1] }); return o; }; f.portals = g(5, 5 + q[4] * 2); f.spent = g(5 + q[4] * 2, q.length); if (n) w.map.clearBox({ ...f.lock }); } else if (f.lock) { w.map.seals = []; f.lock = null; f.portals = []; f.spent = []; f.portT = 0; }
  const v = w.wave, q = h.w; v.nextBoss = q[0]; v.bossOrder = q[1]; v.vacT = q[2]; v.lastBossAt = q[3]; v.nextHeavy = q[4]; v.nextSurge = q[5]; v.nextExElite = q[6]; v.nextChest = Math.max(v.nextChest, q[7]); w.twins = h.tw; return h;
}
/** 每 tick：副本平滑移動、自己造成的異常狀態、貼身傷害，並把要回報的控場與擊退收集起來 */
export function guestEnemies(w: World, dt: number): void {
  const p = w.player, R = rtOf(w), k = 1 - Math.exp(-14 * dt); let boss = 0, lg = 0;
  for (const [u, t] of R.dead) if (t < w.time) R.dead.delete(u);
  for (const e of w.enemies.live) {
    if (!e.alive) continue; const n = e.net; e.px = e.x; e.py = e.y; if (!n || n.seen < 0) continue; if (w.time - n.seen > COOP.vanish) { e.alive = false; if (e.bossRt?.lg) legendClear(w, e); continue; }
    n.x += n.vx * dt; n.y += n.vy * dt; n.vx *= 0.96; n.vy *= 0.96; e.x += (n.x - e.x) * k; e.y += (n.y - e.y) * k; w.grid.update(e.idx, e.x, e.y, e.r);
    tickStatus(w, e, dt); if (!e.alive) continue; const rt = e.bossRt;
    if (e.role === 'boss' && !e.phantom && !e.tide && rt) { if (rt.lg) { if (rt.lg.fight) lg++; if (rt.guardT > 0) rt.guardT -= dt; if (rt.lg.lockT) rt.lg.lockT = Math.max(0, rt.lg.lockT - dt); legendPersonal(w, e, rt, rt.lg, dt); } else boss++; if (rt.grey > 0) rt.grey = Math.max(0, rt.grey - dt); }
    if (e.touchCd <= 0 && e.stunT <= 0 && !dying(e) && !aloft(e)) { const rr = e.r + PLAYER.radius - 3; if ((p.x - e.x) ** 2 + (p.y - e.y) ** 2 < rr * rr) { e.touchCd = ENEMY.hitIframeTouch; hurtPlayer(w, e.dmg * (e.state === EState.Dash ? 1.5 * foeMul(e) : 1) * (e.burnT > 0 || e.poisonT > 0 || e.bleedT > 0 ? 1 - p.stats.ex.weaken : 1), e.x, e.y, false, foeName(e)); } }
  }
  w.wave.bossesAlive = boss; w.wave.legendsAlive = lg;
  { const f = w.field, has = (id: string): boolean => w.enemies.live.some((e) => e.alive && e.bossRt?.lg && e.bossRt.def.id === id); if (f.dark && !has('archer')) f.dark = null; if (f.stop && !has('hourglass')) f.stop = 0; }
}
/** 武器結算後：控場變強或被推動的敵人回報給帶隊者 */
export function guestCollect(w: World): void {
  const R = rtOf(w); for (const e of w.enemies.live) {
    const n = e.net; if (!e.alive || !n) { e.kbx = e.kby = 0; continue; }
    if (e.stunT > n.st + 0.05 || e.slowT > n.sl + 0.05) R.cc.push(e.uid, Math.round(e.stunT * 100) / 100, e.frozen ? 1 : 0, Math.round(e.slowMul * 100) / 100, Math.round(Math.max(0, e.slowT) * 100) / 100); n.st = Math.max(0, e.stunT); n.sl = Math.max(0, e.slowT);
    if (e.kbx * e.kbx + e.kby * e.kby > 25 && !e.phantom) { const q = R.kb.get(e.uid); if (q) { q[0] += e.kbx; q[1] += e.kby; } else R.kb.set(e.uid, [e.kbx, e.kby]); } e.kbx = e.kby = 0;
  }
}
/** 取出要回報的傷害；沒有內容回傳 null */
export function flushHits(w: World): CoopEvent | null {
  const R = rtOf(w); if (!R.dmg.size && !R.claim.length && !R.cc.length && !R.kb.size) return null; const l: number[] = [], b: number[] = []; for (const [u, v] of R.dmg) l.push(u, Math.round(v * 10) / 10); for (const [u, v] of R.kb) b.push(u, Math.round(v[0]), Math.round(v[1]));
  const d = { k: 'hit', q: ++R.q, l, c: R.claim.slice(), s: R.cc.slice(), b }; if (R.dmg.size) R.pend.push({ q: R.q, m: new Map(R.dmg) }); if (R.pend.length > 60) R.pend.shift(); R.dmg.clear(); R.kb.clear(); R.claim.length = R.cc.length = 0; return d;
}
/** 自己打倒雜兵：立刻結算並宣告，之後忽略快照裡的牠 */
export function claimKill(w: World, e: Enemy): void { const R = rtOf(w); R.claim.push(e.uid); R.dead.set(e.uid, w.time + 4); }
/** 帶隊者送來的敵方攻擊與演出；lag＝晚了幾秒 */
export function applyFx(w: World, d: CoopEvent, lag: number): void {
  const R = rtOf(w); for (const s of (d.n as Row[] | undefined) ?? []) addReplica(w, s);
  const x = (d.x as number[] | undefined) ?? []; for (let i = 0; i + 1 < x.length; i += 2) wipe(w, x[i], x[i + 1]);
  for (const s of (d.f as Row[] | undefined) ?? []) {
    if (s[0] === 0) { const o = N(s[9]) ? findUid(w, N(s[9])) : null, t = spawnTelegraph(w, s[1] as 'circle', N(s[2]), N(s[3]), N(s[4]), N(s[5]), N(s[6]), N(s[7]), N(s[8]), null); if (!t) continue; if (o) { t.owner = o.idx; t.ownerUid = o.uid; } t.pull = N(s[10]); t.stun = N(s[11]); t.slow = N(s[12]); t.slowT = N(s[13]); const g = N(s[14]); t.arrow = (g & 1) > 0; t.blue = (g & 2) > 0; t.inv = (g & 4) > 0; t.t = Math.min(N(s[15]) + lag, Math.max(N(s[15]), t.dur - 0.35)); t.blast = N(s[16]); t.sent = true; }
    else if (s[0] === 1) { const o = N(s[12]) ? findUid(w, N(s[12])) : null, q = spawnShot(w, s[1] as 'orb', N(s[2]) + N(s[4]) * lag, N(s[3]) + N(s[5]) * lag, 0, 0, N(s[7]), null, N(s[6]), N(s[8])); if (!q) continue; q.vx = N(s[4]); q.vy = N(s[5]); q.age = N(s[9]) + lag; q.turn = N(s[10]); q.homing = N(s[11]); if (o) { q.owner = o.idx; q.ownerUid = o.uid; } q.orbitR = N(s[13]); q.orbitA = N(s[14]); q.slow = N(s[15]); const g = N(s[16]); q.heavy = (g & 1) > 0; q.fuse = (g & 2) > 0; q.by = String(s[17]); q.tgt = N(s[18]); q.sent = true; if (q.orbitR > 0 && !o) q.alive = false; }
    else { const o = N(s[10]) ? findUid(w, N(s[10])) : null, h = spawnHazard(w, s[1] as 'pool', N(s[2]), N(s[3]), N(s[4]), N(s[9]), N(s[8]), null); if (!h) continue; if (o) { h.owner = o.idx; h.ownerUid = o.uid; } h.ang = N(s[5]); h.spin = N(s[6]); h.len = N(s[7]); h.slow = N(s[11]); h.blue = N(s[12]) > 0; h.arm = N(s[13]); h.vx = N(s[14]); h.vy = N(s[15]); h.t = N(s[16]); h.sent = true; }
  }
  for (const e of (d.e as Row[] | undefined) ?? []) { if (e[0] === 'blueHint') { if (w.field.told) continue; w.field.told = true; } emit(w, e[0] as SimEventType, N(e[1]), N(e[2]), N(e[3]), N(e[4]), N(e[5]), N(e[6]), String(e[7])); }
  const k = (d.d as number[] | undefined) ?? []; for (let i = 0; i + 1 < k.length; i += 2) {
    const e = findUid(w, k[i]), mine = k[i + 1] === w.coop!.side; if (!e || R.dead.has(k[i])) continue; R.dead.set(k[i], w.time + 4); e.alive = false; e.hp = 0;
    if (mine) onEnemyKilled(w, e, null); else emit(w, 'kill', e.x, e.y, e.role === 'normal' ? 0 : 1, e.r, e.boss, 0, e.def.id);
  }
}
function wipe(w: World, uid: number, kind: number): void { if (kind === 0) { for (const t of w.telegraphs.live) if (t.ownerUid === uid) t.alive = false; return; } for (const s of w.shots.live) if (s.ownerUid === uid) s.alive = false; for (const h of w.hazards.live) if (h.ownerUid === uid && (kind === 2 || !h.blue)) h.alive = false; }
/** 首領倒下的獎勵：經驗直接入帳，寶箱直接到手 */
export function coopGrant(w: World, d: CoopEvent): void {
  const c = w.coop!, st = w.stats, name = String(d.n), order = N(d.o as number), lg = N(d.g as number) >= 0; const e = c.lead ? null : findUid(w, N(d.u as number));
  if (e) { rtOf(w).dead.set(e.uid, w.time + 6); if (e.bossRt?.lg) { legendClear(w, e); const s = w.map.sites[e.bossRt.lg.site]; if (s && s.state !== 2) { s.state = 2; w.map.dropChunk(s.cx, s.cy); } } e.alive = false; for (const k of [0, 2]) wipe(w, e.uid, k); if (e.bossRt) { let top = 0; for (const id in e.bossRt.by) if (e.bossRt.by[id] > top) { top = e.bossRt.by[id]; w.lastTop = id; } w.lastBoss = { name, sec: Math.max(1, w.time - (e.bossRt.at ?? w.time)), by: { ...e.bossRt.by } }; } st.kills++; }
  if (!c.lead) { gainWill(w, PVP.will.boss); if (lg) noteFelled(w, N(d.g as number), (d.c as unknown[]).length === LEGEND.half.chests); if (!lg && !w.wave.defeated.includes(order)) w.wave.defeated.push(order); st.bossKills++; st.defeated.push(name); }
  bossPrize(w); w.log.all += (d.c as unknown[]).length; if (d.s === c.side) w.log.boss++; if (!c.down) addXp(w, N(d.v as number) * w.player.stats.xpMult); /* 倒下期間的經驗在復活時一次補上 */ const t = d.c as (1 | 3 | 5)[]; c.tiers.push(...t); w.chestQueue += t.length; emit(w, 'bossKill', N(d.x as number), N(d.y as number), lg ? LEGEND_BASE + N(d.g as number) : order, lg ? 1 : 0, d.s === c.side ? 1 : 2, 0, name);
}
/** 全隊共用的掉落物：別人掉的、別人撿走的 */
export function onPickup(w: World, d: CoopEvent): void { const id = N(d.i as number); if (d.k === 'p-') { for (const p of w.pickups.live) if (p.nid === id) p.alive = false; return; } if (w.pickups.live.some((p) => p.alive && p.nid === id)) return; dropPickup(w, d.t as 'meat', N(d.x as number), N(d.y as number), 0, id); }
export function onCrate(w: World, d: CoopEvent): void {
  const ch = w.map.chunk(N(d.x as number), N(d.y as number)), k = ch.crates.find((q) => q.bit === N(d.b as number) && (q.kind === 'shrine') === (N(d.s as number) >= 0)); if (!k || k.broken) return; w.map.breakCrate(ch, k); if (k.kind === 'shrine') w.map.useRune(k.x, k.y, N(d.s as number)); else emit(w, 'crate', k.x, k.y, k.kind === 'jar' ? 1 : 0);
}
/** 沒收過本體資料的敵人：向帶隊者要 */
export function askUnknown(w: World): void { const R = rtOf(w); if (!R.want.size) return; say(w, { k: 'want', l: [...R.want].slice(0, 200) }, w.coop!.leadSide); R.want.clear(); }
