/** 對戰模式的模擬端：進出決鬥場、對手分身、真實傷害與流派彈幕、派兵與詛咒。網路收送在 ui/pvpGame.ts。 */
import { MAP, PLAYER } from '../config/balance';
import { DOC_SIDE, PVP, type PvpMode } from '../config/pvp';
import { WEAPON_MAP, WEAPON_MAX, type WeaponId } from '../config/weapons';
import { SCHOOLS, schoolOf, type SchoolId } from '../config/schools';
import type { Choice, Player } from './contracts';
import { arenaDrain, clearLegends, setupLegends, stepLegends, type ArenaLegend } from './pvpLegends';
import { mitigate, TAU } from './math';
import type { WorldMap } from './mapGen';
import { resolveMap, sep } from './movement';
import { clearWeapon } from './boons';
import { newMate, tickMates } from './mates';
import { SHELVED } from './legends';
import { closeChest, evolve, findPassive, findWeapon, grantPassive, grantWeapon, refreshStats } from './progression';
import { spawnHazard, spawnEnemy, spawnRivalBody, spawnShot, spawnTelegraph } from './spawn';
import { pickSpawnPos, spawnPos } from './waveDirector';
import type { CoopSim } from './coop';
import { emit, type LegendField, newField, type World } from './world';

export interface PvpRival { side: number; bot?: boolean; name: string; /** 網路送來的最新位置與速度，已外插 */ tx: number; ty: number; vx: number; vy: number; hp: number; pw: number; sc: string; bl: number; inv: boolean; down: boolean; uid: number; /** 裝備摘要、面向、螢幕大小、武器冷卻：在本機重現他的攻擊 */ load: string; f: number; vw: number; vh: number; cds: number[] | null; /** 累積尚未結算的傷害與計時 */ acc: number; accT: number }
export interface PvpSim {
  side: number; n: number; /** 正在決鬥 */ on: boolean; k: number; left: number; hp: number; t: number; cx: number; cy: number; bx: number; by: number;
  /** 還能承受的武器傷害額度（%） */ cap: number; out: number[]; rivals: PvpRival[]; will: number; blade: number; guard: number; deaths: number;
  /** 獵場火力量測；ratio：對單一對手的火力是獵場 DPS 的幾倍（每輪實測更新）；pw：估計的單體火力 */ dmg0: number; t0: number; hunt: number; ratio: number; pw: number; /** 本輪共同參考火力 */ ref: number; curseT: number; /** 中央瘟疫醫生已施法次數 */ doc: number; /** 已開寶箱數：獎數只看種子與順序，各端相同 */ chests: number; mode: PvpMode; /** 進場前的符文增益暫存 */ off: RuneOff | null; /** 對戰剔除池：這一局不會抽到的裝備 */ pool: string[]; /** 傳送時還沒選的升級牌 */ held: Choice[] | null;
  /** 最後一局的封印陣；lr：牠們專用的亂數狀態；alt：傳奇思考別人時暫存真正的自己 */ leg: ArenaLegend[]; lr: number; alt: Player | null;
  /** NvN：各座位的隊伍（其他模式為空）、決鬥期間收起來的合作狀態、這一輪各武器用掉的攔截額度 */ teams: number[]; coop: CoopSim | null; used: Record<string, number>;
}
interface RuneOff { at: number; wide: number; /** 自己解封的傳奇造成的場地影響：只屬於自己的獵場，不帶進決鬥場 */ field?: LegendField }
export const newPvp = (side: number, n: number, mode: PvpMode = n === 2 ? 'duel' : 'ffa'): PvpSim => ({ side, n, mode, doc: 0, chests: 0, off: null, held: null, leg: [], lr: 0, alt: null, teams: [], coop: null, used: {}, pool: [], on: false, k: -1, left: 0, hp: 100, t: 0, cx: 0, cy: 0, bx: 0, by: 0, cap: PVP.capBurst, out: new Array<number>(n).fill(0), rivals: [], will: PVP.will.start, blade: 0, guard: 0, deaths: 0, dmg0: 0, t0: 0, hunt: 16, ratio: PVP.duelRatio, pw: 40, ref: 40, curseT: 0 });

/** 對戰開局：起始武器直接進化並超限 1 級（含進化所需的被動或素材），時刻從第一位首領登場時起算 */
export function openPvp(w: World, pool: readonly string[] = []): void {
  openGear(w); w.player.hp = w.player.stats.maxHp;
  const P = w.pvp!; w.time = P.t0 = PVP.startTime; w.log.born = w.time; for (const x of w.weapons) x.gotAt = w.time; w.evN = 0; setPool(w, pool);
}
/** 起始武器直接進化並超限 1 級，含進化所需的被動或素材 */
export function openGear(w: World): void {
  const d = w.weapons[0].def, id = d.fusesInto ?? d.id, E = WEAPON_MAP[id].evo, full = (k: WeaponId): void => { while ((findWeapon(w, k)?.level ?? 0) < WEAPON_MAX) grantWeapon(w, k); };
  full(id); if (E.partner) full(E.partner); else if (E.passive && !findPassive(w, E.passive)) grantPassive(w, E.passive);
  const i = findWeapon(w, id)!; evolve(w, i); i.level = PVP.startLv; refreshStats(w);
}
/** 套用剔除池：已持有的不受影響；移出清單的恢復可抽 */
export function setPool(w: World, pool: readonly string[]): void {
  const P = w.pvp!; for (const id of P.pool) if (!pool.includes(id)) w.banished.delete(id);
  P.pool = pool.filter((id) => !findWeapon(w, id) && !findPassive(w, id)); for (const id of P.pool) w.banished.add(id);
}
const totalDmg = (w: World): number => { let s = 0; for (const i of w.weapons) if (!i.temp) s += i.dmgDone; for (const r of w.retired) if (!r.loan) s += r.dmg; return s; };
/** 估計的單體火力：本階段獵場平均 DPS × 上一輪實測倍率；剛開始時沿用上一階段 */
export function measurePower(w: World): number { const P = w.pvp!, t = w.time - P.t0; if (!P.on && t > 12) { P.hunt = Math.max(8, (totalDmg(w) - P.dmg0) / t); P.pw = P.hunt * P.ratio; } return P.pw; }
/** 件數最多的流派；沒有就是通用 */
export function mainSchool(w: World): SchoolId | 'free' { let b: SchoolId | 'free' = 'free', n = 0; for (const s of SCHOOLS) { const c = w.weapons.filter((i) => schoolOf(i.id) === s.id).length; if (c > n) { n = c; b = s.id; } } return b; }
/** 第 k 輪的決鬥場中心：遠離獵場、周圍沒有符文石與封印地；只看種子，雙方必定相同 */
export function arenaAt(m: WorldMap, k: number): { x: number; y: number } {
  const C = MAP.chunk;
  for (let i = 0; i < 40; i++) {
    const cx = i, cy = -PVP.far - k * 7; let ok = true;
    for (let dy = -1; dy < 2 && ok; dy++) for (let dx = -1; dx < 2 && ok; dx++) if (m.marked(cx + dx, cy + dy)) ok = false; /* 只看種子：清過場地之後再算也是同一座 */
    if (ok) return { x: (cx + 0.5) * C, y: (cy + 0.5) * C };
  }
  return { x: C / 2, y: (-PVP.far - k * 7 + 0.5) * C };
}
/** 進場站位：各自平均分佈；NvN 整隊站在同一點，兩隊隔著場中央相望 */
export function standAt(m: WorldMap, k: number, side: number, n: number, teams: readonly number[] = []): { x: number; y: number } {
  const T = teams.length ? teams[side] : -1, c = arenaAt(m, k), a = T >= 0 ? T * Math.PI - TAU / 4 : (side / n) * TAU - TAU / 4, j = T >= 0 ? teams.slice(0, side).filter((t) => t === T).length : 0, b = j * 2.4, r = j ? PVP.pack * Math.sqrt(j) : 0;
  resolveMap(m, c.x + Math.cos(a) * PVP.startR + Math.cos(b) * r, c.y + Math.sin(a) * PVP.startR + Math.sin(b) * r, PLAYER.radius + 2); return { x: sep.x, y: sep.y };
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
/** 符文石的效果不能帶進決鬥：範圍加成與借用的裝備先停用，離場後接續剩餘時間 */
function runesOff(w: World): void {
  const P = w.pvp!; P.off = { at: w.time, wide: w.wideT, field: w.field }; w.wideT = 0; w.field = { ...newField(), told: w.field.told, met: w.field.met, runes: w.field.runes };
  if (w.loan) { for (const i of w.weapons) if (i.temp) { i.offUntil = SHELVED; clearWeapon(w, i); } for (const i of w.passives) if (i.temp) i.offUntil = SHELVED; } refreshStats(w);
}
function runesOn(w: World): void {
  const o = w.pvp!.off; if (!o) return; const d = w.time - o.at; w.pvp!.off = null; if (o.field) { const F = w.field; w.field = o.field; w.field.told ||= F.told; } if (o.wide) w.wideT = o.wide + d;
  if (w.loan) { w.loan.until += d; for (const i of w.weapons) if (i.temp) i.offUntil = 0; for (const i of w.passives) if (i.temp) i.offUntil = 0; } refreshStats(w);
}
export function enterClash(w: World, k: number, left: number, rivals: { side: number; bot?: boolean; name: string; pw: number; sc: string; bl: number; load?: string }[], mates: { side: number; bot?: boolean; name: string; load?: string }[] = []): void {
  const P = w.pvp!, p = w.player; measurePower(w);
  if (w.phase === 'gameover') return; const fell = !!w.coop?.down; if (w.coop) { w.coop.down = false; w.coop.res = 0; if (w.log.born < 0) w.log.born = w.time; P.coop = w.coop; w.coop = null; }
  // 決鬥不等人：選到一半的牌原封不動留到離場再選（決鬥中 settlePhase 不處理升級與寶箱）
  P.on = true; if (w.phase === 'levelup') { P.held = w.choices; w.choices = []; w.phase = 'playing'; } else if (w.phase === 'chest') closeChest(w);
  P.doc = 0; clearArena(w.map, k); runesOff(w); P.k = k; P.cap = PVP.capBurst; P.left = left; P.t = 0; P.hp = fell ? PVP.halfHp : 100; P.used = {}; p.hp = p.stats.maxHp; P.out.fill(0); P.bx = p.x; P.by = p.y;
  const all = [P.pw, ...rivals.map((r) => Math.max(20, r.pw))]; P.ref = Math.exp(all.reduce((a, b) => a + Math.log(b), 0) / all.length);
  sweepField(w); const c = arenaAt(w.map, k), s = standAt(w.map, k, P.side, P.n, P.teams); P.cx = c.x; P.cy = c.y; setupLegends(w, k); moveTo(w, s.x, s.y); p.blinkT = 0.6;
  P.rivals = rivals.map((r) => { const q = standAt(w.map, k, r.side, P.n, P.teams), e = spawnRivalBody(w, r.side, q.x, q.y); return { ...r, load: r.load ?? '', f: Math.atan2(c.y - q.y, c.x - q.x), vw: 640, vh: 360, cds: null, acc: 0, accT: 0, tx: q.x, ty: q.y, vx: 0, vy: 0, hp: 100, inv: false, down: false, uid: e?.uid ?? 0 }; });
  w.mates = mates.map((m) => { const q = standAt(w.map, k, m.side, P.n, P.teams); const n = newMate(m.side, m.name, q.x, q.y); n.load = m.load ?? ''; n.bot = !!m.bot; return n; });
  w.ghosts = [];
  emit(w, 'pvp', c.x, c.y, 0, k);
}
/** 離開決鬥場，回到原本的獵場位置 */
export function leaveClash(w: World): void {
  const P = w.pvp!; if (!P.on) return; clearLegends(w); P.on = false; w.mates = []; w.ghosts = []; if (P.coop) { w.coop = P.coop; P.coop = null; } w.player.hp = w.player.stats.maxHp; runesOn(w);
  // 實測這一輪的單體火力，作為之後的依據
  if (P.t > 1.5) { let s = 0; for (const v of P.out) s += v; if (s > 0) P.ratio = Math.min(PVP.ratioMax, Math.max(PVP.ratioMin, s / P.t / P.hunt)); } P.blade = P.guard = 0; P.rivals = [];
  for (const e of w.enemies.live) if (e.rival >= 0) e.alive = false;
  if (P.held) { if (w.phase === 'playing') { w.choices = P.held; w.phase = 'levelup'; } P.held = null; }
  sweepField(w); moveTo(w, P.bx, P.by); w.player.iframe = w.player.shotT = 1.2; P.dmg0 = totalDmg(w); P.t0 = w.time; emit(w, 'pvp', P.bx, P.by, 1, P.k);
}
const ramp = (P: PvpSim): number => (P.left < PVP.rampAt ? 1 + (PVP.rampMul - 1) * (1 - Math.max(0, P.left) / PVP.rampAt) : 1);
/** 防禦換算：護甲、減傷、最大生命都有效，但幅度壓縮，避免打不動 */
function toughness(w: World): number { const s = w.player.stats; return Math.max(0.45, (mitigate(100, s.armor) / 100) * (1 - s.cut) * Math.pow(PLAYER.hp / s.maxHp, 0.35)); }
function lose(w: World, pct: number): void {
  const P = w.pvp!; if (!P.on || P.hp <= 0 || !(pct > 0)) return; P.hp = Math.max(0, P.hp - pct); w.player.hurtFlash = 0.2; emit(w, 'playerHurt', w.player.x, w.player.y, pct);
}
/** 對手的武器真正打中你的傷害（在本機重現他的武器算出的原始傷害） */
export function takeHits(w: World, raw: number, blade: number): void {
  const P = w.pvp!; const v = ((100 * raw) / Math.max(1, P.ref * PVP.ttk)) * (1 + PVP.blade * blade) * (1 - PVP.guard * P.guard) * toughness(w) * (1 - w.player.stats.dodge * 0.6);
  // 火力估計失準或數件武器同時命中時，額度上限避免一瞬間倒下
  const d = Math.min(v, P.cap); P.cap -= d; lose(w, d * ramp(P));
}
/** 決鬥中的失血機制：不會直接致死 */
export function pvpDrain(w: World, pct: number, dt: number): void { const P = w.pvp!; if (!P.alt && P.hp > 1) P.hp = Math.max(1, P.hp - arenaDrain(pct, dt)); }
/** 決鬥中被彈幕打到：raw 為百分比 */
export function pvpHurt(w: World, raw: number, blue = false): boolean {
  const P = w.pvp!, p = w.player; if (P.alt) return false; if ((blue ? p.blueT : p.iframe) > 0 || (p.blinkT > 0 && !blue)) return false;
  if (blue) { if (p.blinkT > 0) { p.blinkN = 0; p.blinkCd = 0; emit(w, 'blinkLost', p.x, p.y); } p.blueT = 0.45; lose(w, raw * (1 - PVP.guard * P.guard) * toughness(w) * ramp(P)); return true; }
  if (p.stats.dodge > 0 && w.rng.next() < p.stats.dodge) { p.iframe = 0.25; emit(w, 'dodge', p.x, p.y); return false; }
  p.iframe = 0.45; lose(w, raw * (1 - PVP.guard * P.guard) * toughness(w) * ramp(P)); return true;
}
/** 決鬥前倒下：扣分由控制器送出，原地滿血再起 */
export function pvpDown(w: World): void {
  const P = w.pvp!, p = w.player; P.deaths++; w.log.lives.push(w.time - w.log.born); w.log.born = w.time; p.hp = p.stats.maxHp; p.iframe = p.shotT = p.blueT = p.blinkT = PVP.reviveIframe; p.plagueT = 0; emit(w, 'pvp', p.x, p.y, 2);
}
export const rivalOf = (w: World, side: number): PvpRival | undefined => w.pvp?.rivals.find((r) => r.side === side);
/** 每 tick：決鬥場邊界、對手移動、流派彈幕 */
export function updatePvp(w: World, dt: number): void {
  const P = w.pvp!, p = w.player; if (P.curseT > 0) P.curseT -= dt;
  // 每秒自然回復 1 點；決鬥中換算成百分比
  if (P.on) { if (P.hp > 0) P.hp = Math.min(100, P.hp + (100 * PVP.regen * dt) / p.stats.maxHp); } else if (p.hp > 0) p.hp = Math.min(p.stats.maxHp, p.hp + PVP.regen * dt);
  if (!P.on) return;
  P.t += dt; P.left -= dt; P.cap = Math.min(PVP.capBurst, P.cap + PVP.capRate * dt); tickMates(w, dt); w.player.hp = Math.max(1, w.player.hp);
  { const dx = p.x - P.cx, dy = p.y - P.cy, d = Math.hypot(dx, dy); if (d > PVP.arenaR) { p.x = P.cx + (dx / d) * PVP.arenaR; p.y = P.cy + (dy / d) * PVP.arenaR; if (resolveMap(w.map, p.x, p.y, PLAYER.radius)) { p.x = sep.x; p.y = sep.y; } } }
  doctor(w); stepLegends(w, dt);
  for (const r of P.rivals) {
    const e = w.enemies.live.find((q) => q.alive && q.uid === r.uid); if (!e) continue;
    if (r.down) { e.alive = false; emit(w, 'pvp', e.x, e.y, 5, r.side, 0, 0, r.name); continue; }
    // 以速度外插補足延遲，再平滑靠近
    r.tx += r.vx * dt; r.ty += r.vy * dt; r.vx *= 0.985; r.vy *= 0.985;
    const k = Math.hypot(r.tx - e.x, r.ty - e.y) > 160 ? 1 : 1 - Math.exp(-14 * dt); e.px = e.x; e.py = e.y; e.x += (r.tx - e.x) * k; e.y += (r.ty - e.y) * k; e.vx = r.vx; e.vy = r.vy; e.kbx = e.kby = 0; e.hp = e.maxHp; e.face = Math.atan2(p.y - e.y, p.x - e.x); if (e.flash > -1) e.flash -= dt;
    w.grid.update(e.idx, e.x, e.y, e.r);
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
  for (const t of w.telegraphs.live) if (t.side < 0) t.side = DOC_SIDE; for (const s of w.shots.live) if (s.side < 0) s.side = DOC_SIDE;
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
