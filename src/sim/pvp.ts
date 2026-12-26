/** 對戰模式的模擬端：進出決鬥場、對手分身、真實傷害與流派彈幕、派兵與詛咒。網路收送在 ui/pvpGame.ts。 */
import { MAP, PLAYER } from '../config/balance';
import { PVP, SCHOOL_PATTERN, type PvpMode } from '../config/pvp';
import { SCHOOLS, schoolOf, type SchoolId } from '../config/schools';
import type { Enemy } from './contracts';
import { mitigate, TAU } from './math';
import type { WorldMap } from './mapGen';
import { resolveMap, sep } from './movement';
import { clearWeapon } from './boons';
import { newMate, tickMates } from './mates';
import { closeChest, chooseLevelUp, refreshStats } from './progression';
import { shotRing, spawnHazard, spawnEnemy, spawnRivalBody, spawnShot, spawnTelegraph } from './spawn';
import { pickSpawnPos, spawnPos } from './waveDirector';
import { emit, type World } from './world';

export interface PvpRival { side: number; name: string; /** 網路送來的最新位置與速度，已外插 */ tx: number; ty: number; vx: number; vy: number; hp: number; pw: number; sc: string; bl: number; /** 對手的武器：輪流以真實外觀朝你出手 */ gear: string[]; gi: number; inv: boolean; down: boolean; cd: number; uid: number }
export interface PvpSim {
  side: number; n: number; /** 正在決鬥 */ on: boolean; k: number; left: number; hp: number; t: number; cx: number; cy: number; bx: number; by: number;
  out: number[]; rivals: PvpRival[]; will: number; blade: number; guard: number; deaths: number;
  /** 獵場火力量測；ratio：對單一對手的火力是獵場 DPS 的幾倍（每輪實測更新）；pw：估計的單體火力 */ dmg0: number; t0: number; hunt: number; ratio: number; pw: number; /** 本輪共同參考火力 */ ref: number; curseT: number; /** 中央瘟疫醫生已施法次數 */ doc: number; /** 已開寶箱數：獎數只看種子與順序，各端相同 */ chests: number; mode: PvpMode; /** 進場前的符文增益暫存 */ off: RuneOff | null;
}
interface RuneOff { circles: World['circles']; at: number; wide: number }
export const newPvp = (side: number, n: number, mode: PvpMode = n === 2 ? 'duel' : 'ffa'): PvpSim => ({ side, n, mode, doc: 0, chests: 0, off: null, on: false, k: -1, left: 0, hp: 100, t: 0, cx: 0, cy: 0, bx: 0, by: 0, out: new Array<number>(n).fill(0), rivals: [], will: PVP.will.start, blade: 0, guard: 0, deaths: 0, dmg0: 0, t0: 0, hunt: 16, ratio: PVP.duelRatio, pw: 40, ref: 40, curseT: 0 });

const totalDmg = (w: World): number => { let s = 0; for (const i of w.weapons) s += i.dmgDone; for (const r of w.retired) s += r.dmg; return s; };
/** 估計的單體火力：本階段獵場平均 DPS × 上一輪實測倍率；剛開始時沿用上一階段 */
export function measurePower(w: World): number { const P = w.pvp!, t = w.time - P.t0; if (!P.on && t > 12) { P.hunt = Math.max(8, (totalDmg(w) - P.dmg0) / t); P.pw = P.hunt * P.ratio; } return P.pw; }
/** 件數最多的流派；沒有就是通用 */
export function mainSchool(w: World): SchoolId | 'free' { let b: SchoolId | 'free' = 'free', n = 0; for (const s of SCHOOLS) { const c = w.weapons.filter((i) => schoolOf(i.id) === s.id).length; if (c > n) { n = c; b = s.id; } } return b; }
/** 第 k 輪的決鬥場中心：遠離獵場、周圍沒有符文石與封印地；只看種子，雙方必定相同 */
export function arenaAt(m: WorldMap, k: number): { x: number; y: number } {
  const C = MAP.chunk;
  for (let i = 0; i < 40; i++) {
    const cx = i, cy = -PVP.far - k * 7; let ok = true;
    for (let dy = -1; dy < 2 && ok; dy++) for (let dx = -1; dx < 2 && ok; dx++) { const c = m.chunk(cx + dx, cy + dy); if (c.crates.some((q) => q.kind === 'shrine') || m.sites.some((s) => s.cx === cx + dx && s.cy === cy + dy)) ok = false; }
    if (ok) return { x: (cx + 0.5) * C, y: (cy + 0.5) * C };
  }
  return { x: C / 2, y: (-PVP.far - k * 7 + 0.5) * C };
}
export function standAt(m: WorldMap, k: number, side: number, n: number): { x: number; y: number } {
  const c = arenaAt(m, k), a = (side / n) * TAU - TAU / 4; resolveMap(m, c.x + Math.cos(a) * PVP.startR, c.y + Math.sin(a) * PVP.startR, PLAYER.radius + 2); return { x: sep.x, y: sep.y };
}
/** 決鬥場內沒有符文石與可破壞物，正中央留給瘟疫醫生；各端以相同規則清空 */
export function clearArena(m: WorldMap, k: number): void {
  const c = arenaAt(m, k), R = PVP.arenaR + 60; if (m.voids.some((v) => v.x === c.x && v.y === c.y)) return;
  m.clearBox({ ...c, hw: R, hh: R, keep: true }); m.clearBox({ ...c, hw: PVP.doc.clear, hh: PVP.doc.clear });
}
function sweepField(w: World): void {
  for (const s of w.shots.live) s.alive = false; for (const t of w.telegraphs.live) t.alive = false; for (const h of w.hazards.live) h.alive = false; for (const p of w.projectiles.live) p.alive = false; for (const z of w.zones.live) z.alive = false;
}
function moveTo(w: World, x: number, y: number): void { const p = w.player; p.x = p.px = x; p.y = p.py = y; p.pushX = p.pushY = 0; p.stunT = p.slowT = p.plagueT = 0; for (const c of w.companions) { c.x = c.px = x; c.y = c.py = y; c.targetIdx = -1; c.state = 0; } }
/** 符文石的效果不能帶進決鬥：隨身法陣、範圍加成與借用的裝備先停用，離場後接續剩餘時間 */
function runesOff(w: World): void {
  const P = w.pvp!; P.off = { circles: w.circles, at: w.time, wide: w.wideT }; w.circles = []; w.wideT = 0;
  if (w.loan) { for (const i of w.weapons) if (i.temp) { i.offUntil = 1e8; clearWeapon(w, i); } for (const i of w.passives) if (i.temp) i.offUntil = 1e8; } refreshStats(w);
}
function runesOn(w: World): void {
  const o = w.pvp!.off; if (!o) return; const d = w.time - o.at; w.pvp!.off = null; w.circles = o.circles; if (o.wide) w.wideT = o.wide + d;
  if (w.loan) { w.loan.until += d; for (const i of w.weapons) if (i.temp) i.offUntil = 0; for (const i of w.passives) if (i.temp) i.offUntil = 0; } refreshStats(w);
}
export function enterClash(w: World, k: number, left: number, rivals: { side: number; name: string; pw: number; sc: string; bl: number; gear?: string[] }[], mates: { side: number; name: string }[] = []): void {
  const P = w.pvp!, p = w.player; measurePower(w);
  // 正在選牌或開箱：自動處理，決鬥不等人
  for (let i = 0; i < 200 && w.phase !== 'playing'; i++) { if (w.phase === 'levelup') chooseLevelUp(w, 0); else if (w.phase === 'chest') closeChest(w); else return; }
  P.on = true; P.doc = 0; clearArena(w.map, k); runesOff(w); P.k = k; P.left = left; P.t = 0; P.hp = Math.max(PVP.minHp, (100 * p.hp) / p.stats.maxHp); P.out.fill(0); P.bx = p.x; P.by = p.y;
  const all = [P.pw, ...rivals.map((r) => Math.max(20, r.pw))]; P.ref = Math.exp(all.reduce((a, b) => a + Math.log(b), 0) / all.length);
  sweepField(w); const c = arenaAt(w.map, k), s = standAt(w.map, k, P.side, P.n); P.cx = c.x; P.cy = c.y; moveTo(w, s.x, s.y); p.blinkT = 0.6;
  P.rivals = rivals.map((r) => { const q = standAt(w.map, k, r.side, P.n), e = spawnRivalBody(w, r.side, q.x, q.y); return { ...r, gear: r.gear?.length ? r.gear : [w.weapons[0]?.id ?? 'knight_sword'], gi: 0, tx: q.x, ty: q.y, vx: 0, vy: 0, hp: 100, inv: false, down: false, cd: 1.6 + r.side * 0.35, uid: e?.uid ?? 0 }; });
  w.mates = mates.map((m) => { const q = standAt(w.map, k, m.side, P.n); return newMate(m.side, m.name, q.x, q.y); });
  emit(w, 'pvp', c.x, c.y, 0, k);
}
/** 離開決鬥場，回到原本的獵場位置 */
export function leaveClash(w: World): void {
  const P = w.pvp!; if (!P.on) return; P.on = false; w.mates = []; runesOn(w);
  // 實測這一輪的單體火力，作為之後的依據
  if (P.t > 1.5) { let s = 0; for (const v of P.out) s += v; if (s > 0) P.ratio = Math.min(PVP.ratioMax, Math.max(PVP.ratioMin, s / P.t / P.hunt)); } P.blade = P.guard = 0; P.rivals = [];
  for (const e of w.enemies.live) if (e.rival >= 0) e.alive = false;
  sweepField(w); moveTo(w, P.bx, P.by); w.player.iframe = w.player.shotT = 1.2; P.dmg0 = totalDmg(w); P.t0 = w.time; emit(w, 'pvp', P.bx, P.by, 1, P.k);
}
const ramp = (P: PvpSim): number => (P.left < PVP.rampAt ? 1 + (PVP.rampMul - 1) * (1 - Math.max(0, P.left) / PVP.rampAt) : 1);
/** 防禦換算：護甲、減傷、最大生命都有效，但幅度壓縮，避免打不動 */
function toughness(w: World): number { const s = w.player.stats; return Math.max(0.45, (mitigate(100, s.armor) / 100) * (1 - s.cut) * Math.pow(PLAYER.hp / s.maxHp, 0.35)); }
function lose(w: World, pct: number): void {
  const P = w.pvp!; if (!P.on || P.hp <= 0 || !(pct > 0)) return; P.hp = Math.max(0, P.hp - pct); w.player.hurtFlash = 0.2; emit(w, 'playerHurt', w.player.x, w.player.y, pct);
}
/** 對手武器真正打中你的傷害（網路送來的原始傷害） */
export function takeHits(w: World, raw: number, blade: number): void {
  const P = w.pvp!; if (w.player.blinkT > 0) return;
  lose(w, ((100 * raw) / Math.max(1, P.ref * PVP.ttk)) * (1 + PVP.blade * blade) * (1 - PVP.guard * P.guard) * toughness(w) * (1 - w.player.stats.dodge * 0.6) * ramp(P));
}
/** 決鬥中被彈幕打到：raw 為百分比 */
export function pvpHurt(w: World, raw: number, blue = false): boolean {
  const P = w.pvp!, p = w.player; if ((blue ? p.blueT : p.iframe) > 0 || (p.blinkT > 0 && !blue)) return false;
  if (blue) { if (p.blinkT > 0) { p.blinkN = 0; p.blinkCd = 0; emit(w, 'blinkLost', p.x, p.y); } p.blueT = 0.45; lose(w, raw * (1 - PVP.guard * P.guard) * toughness(w) * ramp(P)); return true; }
  if (p.stats.dodge > 0 && w.rng.next() < p.stats.dodge) { p.iframe = 0.25; emit(w, 'dodge', p.x, p.y); return false; }
  p.iframe = 0.45; lose(w, raw * (1 - PVP.guard * P.guard) * toughness(w) * ramp(P)); return true;
}
/** 獵場倒下：失去一半戰意並重生 */
export function pvpDown(w: World): void {
  const P = w.pvp!, p = w.player; P.deaths++; P.will = Math.floor(P.will * (1 - PVP.downWill)); p.hp = p.stats.maxHp * PVP.reviveHp; p.iframe = p.shotT = p.blueT = p.blinkT = PVP.reviveIframe; p.plagueT = 0; emit(w, 'pvp', p.x, p.y, 2);
}
export const rivalOf = (w: World, side: number): PvpRival | undefined => w.pvp?.rivals.find((r) => r.side === side);
/** 每 tick：決鬥場邊界、對手移動、流派彈幕 */
export function updatePvp(w: World, dt: number): void {
  const P = w.pvp!, p = w.player; if (P.curseT > 0) P.curseT -= dt; if (!P.on) return;
  P.t += dt; P.left -= dt; tickMates(w, dt); w.player.hp = Math.max(1, w.player.hp);
  { const dx = p.x - P.cx, dy = p.y - P.cy, d = Math.hypot(dx, dy); if (d > PVP.arenaR) { p.x = P.cx + (dx / d) * PVP.arenaR; p.y = P.cy + (dy / d) * PVP.arenaR; if (resolveMap(w.map, p.x, p.y, PLAYER.radius)) { p.x = sep.x; p.y = sep.y; } } }
  doctor(w); let foes = 0; for (const r of P.rivals) if (!r.down) foes++;
  for (const r of P.rivals) {
    const e = w.enemies.live.find((q) => q.alive && q.uid === r.uid); if (!e) continue;
    if (r.down) { e.alive = false; emit(w, 'pvp', e.x, e.y, 5, r.side, 0, 0, r.name); continue; }
    // 以速度外插補足延遲，再平滑靠近
    r.tx += r.vx * dt; r.ty += r.vy * dt; r.vx *= 0.985; r.vy *= 0.985;
    const k = Math.hypot(r.tx - e.x, r.ty - e.y) > 160 ? 1 : 1 - Math.exp(-14 * dt); e.px = e.x; e.py = e.y; e.x += (r.tx - e.x) * k; e.y += (r.ty - e.y) * k; e.vx = r.vx; e.vy = r.vy; e.kbx = e.kby = 0; e.hp = e.maxHp; e.face = Math.atan2(p.y - e.y, p.x - e.x); if (e.flash > -1) e.flash -= dt;
    w.grid.update(e.idx, e.x, e.y, e.r);
    if ((r.cd -= dt) <= 0) { r.cd = PVP.shotEvery * Math.sqrt(foes) * w.rng.range(0.85, 1.15); pattern(w, r, e); }
  }
}
/** 中央瘟疫醫生：施法只看種子、輪次與次數，而且對場上每個人施放相同的招式 */
function doctor(w: World): void {
  const P = w.pvp!, D = PVP.doc, el = PVP.clash / 1000 - P.left; if (el < D.first + P.doc * D.every || P.left < 1) return;
  const i = P.doc++, h = Math.abs(Math.imul((w.seed ^ (P.k * 7919 + i * 104729)) | 0, 0x9e3779b1)) % 1000, a0 = (h / 1000) * TAU, n = P.n, kind = i % 4, cx = P.cx, cy = P.cy;
  if (kind === 0) { for (const q of [w.player, ...w.mates.filter((m) => !m.down), ...P.rivals.filter((r) => !r.down).map((r) => ({ x: r.tx, y: r.ty }))]) spawnTelegraph(w, 'circle', q.x, q.y, 0, D.r, 0, D.tele, D.pct * 1.3, null); }
  else if (kind === 1) for (let k = 0; k < n * 2; k++) spawnTelegraph(w, 'line', cx, cy, a0 + (k / (n * 2)) * TAU, PVP.arenaR, D.line, D.tele + 0.2, D.pct * 1.2, null);
  else if (kind === 2) for (let k = 0; k < n * D.orbs; k++) spawnShot(w, 'crow', cx, cy, a0 + (k / (n * D.orbs)) * TAU, D.orbSpd, D.pct, null, 10, PVP.arenaR / D.orbSpd);
  else { const q = spawnHazard(w, 'wave', cx, cy, 20, 0.9 + PVP.arenaR / D.wave, D.pct * 1.2, null); if (q) { q.arm = 0.9; q.len = 40; q.spin = D.wave; q.blue = true; } }
}
/** 對手朝你出手：輪流用他真正持有的武器，以座位顏色與武器外觀呈現（不是首領的紅圈），都可以走位或閃現躲開 */
function pattern(w: World, r: PvpRival, e: Enemy): void {
  const p = w.player, a = Math.atan2(p.y - e.y, p.x - e.x), pow = Math.min(PVP.powMax, Math.max(PVP.powMin, Math.sqrt(r.pw / Math.max(1, w.pvp!.ref)))), D = PVP.shotPct * pow * (1 + PVP.blade * r.bl);
  const gid = r.gear[r.gi++ % r.gear.length], kind = SCHOOL_PATTERN[(schoolOf(gid) ?? 'free') as SchoolId] ?? 'fan', own = null, s0 = w.shots.live.length, t0 = w.telegraphs.live.length;
  if (kind === 'fan') for (let i = -2; i <= 2; i++) spawnShot(w, 'bolt', e.x, e.y, a + i * 0.17, 330, D * 0.8, own, 8, 3);
  else if (kind === 'slam') { spawnTelegraph(w, 'circle', p.x, p.y, 0, 105, 0, 0.75, D * 1.7, own); }
  else if (kind === 'ring') shotRing(w, 'orb', e.x, e.y, 14, 215, D * 0.9, own, w.rng.angle());
  else if (kind === 'pool') for (let i = 0; i < 3; i++) { const t = spawnTelegraph(w, 'circle', p.x + (i ? w.rng.range(-150, 150) : 0), p.y + (i ? w.rng.range(-150, 150) : 0), 0, 70, 0, 0.8, D, own); if (t) t.slow = 0.7, t.slowT = 1; }
  else if (kind === 'line') { const L = w.map.rayLen(e.x, e.y, a, 900, 10); spawnTelegraph(w, 'line', e.x, e.y, a, L, 46, 0.65, D * 1.4, own); }
  else for (let i = 0; i < 4; i++) { const s = spawnShot(w, 'fire', e.x, e.y, a + (i - 1.5) * 0.7, 190, D * 0.9, own, 9, 4); if (s) s.homing = 1.5; }
  for (let i = s0; i < w.shots.live.length; i++) { const s = w.shots.live[i]; s.side = r.side; s.gid = gid; }
  for (let i = t0; i < w.telegraphs.live.length; i++) { const t = w.telegraphs.live[i]; t.side = r.side; t.gid = gid; }
  emit(w, 'shot', e.x, e.y, 1, 0, 0, 0, 'bolt');
}
/** 收到派兵：精兵從畫面外包抄，擊敗只有少量經驗 */
export function receiveRaid(w: World, times: number): void {
  const n = Math.min(24, times * (PVP.raid.n + PVP.raid.perRound * Math.max(0, w.pvp!.k + 1))), a0 = w.rng.angle();
  for (let i = 0; i < n; i++) { pickSpawnPos(w, 24, (a0 + i * 0.16) % TAU); const e = spawnEnemy(w, i % 3 === 0 ? 'heavy' : i % 3 === 1 ? 'cavalry' : 'goblin', spawnPos.x, spawnPos.y, 'elite'); if (e) e.xp *= PVP.raid.xp; }
  emit(w, 'pvp', w.player.x, w.player.y, 3, n);
}
export function receiveCurse(w: World, times: number): void { w.pvp!.curseT = Math.max(0, w.pvp!.curseT) + PVP.curse.dur * times; emit(w, 'pvp', w.player.x, w.player.y, 4); }
export const curseSpeed = (w: World): number => (w.pvp && w.pvp.curseT > 0 ? PVP.curse.speed : 1);
export function gainWill(w: World, v: number): void { if (w.pvp) w.pvp.will += v; }
