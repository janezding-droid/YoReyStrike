/**
 * 合作的人機：由帶隊者的裝置操作，有自己的武器、等級與生命，用的是和真人同一套武器程式。
 * 每位人機是一個小世界，直接打帶隊端的敵人；其他人的畫面照一般隊友重現。
 */
import { COOP } from '../config/coop';
import { PLAYER } from '../config/balance';
import { WEAPON_MAP, type WeaponId } from '../config/weapons';
import { Bot } from './bot';
import { heal, hurtPlayer, refillParry } from './combat';
import { EState, type Hazard, type Telegraph } from './contracts';
import { mateOf, reviveGain, reviveR, reviveSec, say, type CoopEvent } from './coop';
import { lifeEnd, lifeStart, newLog, readSum, type RunLog } from './runLog';
import { breathe, foeMul, inTelegraph, shove } from './enemyAttacks';
import type { Mate } from './mates';
import { xpToNextLevel } from './math';
import { resolveMap, sep, updatePlayer } from './movement';
import { holyBomb } from './pickupsSystem';
import { applyChoice, findWeapon, grantWeapon, openChest, refreshStats, rollChoices, addXp } from './progression';
import { openGear } from './pvp';
import { updateProjectiles } from './projectileSystem';
import { fullCode, loadParse, type GearLine } from './pvpRules';
import { loadGhost } from './ghost';
import { legendNear, tickPlague } from './legendAI';
import { updateSchools } from './schools';
import { foeName } from './spawn';
import { newTeam, sharedIn, syncTeam, yieldWeapon } from './team';
import { updateWeapons } from './weaponsSystem';
import { createWorldState, popBuf, pushBuf, type World } from './world';
import { updateZones } from './zoneSystem';

/** 可以交接的完整狀態：換人帶隊、真人頂替、存檔都靠它 */
export interface BotRec { side: number; load: string; xp: number; pend: number; own: Record<string, number>; hp: number; down: boolean; st: number[]; log: RunLog }
interface BotRt { side: number; g: World; brain: Bot; res: number; xp0: number[]; warpT: number; goalT: number; blinkT: number; act: { mx: number; my: number; aim: boolean; ax: number; ay: number; blink?: boolean } }
const RT = new WeakMap<World, Map<number, BotRt>>();
const all = (w: World): Map<number, BotRt> => { let m = RT.get(w); if (!m) RT.set(w, (m = new Map())); return m; };
export const botWorld = (w: World, side: number): World | null => all(w).get(side)?.g ?? null;
export const botSides = (w: World): number[] => [...all(w).keys()];
/** 目前全部人機的狀態 */
export function botRecs(w: World): BotRec[] {
  return [...all(w).values()].map(({ side, g }) => recOf(g, side, w.team?.by[side] ?? {}, mateOf(w, side)?.down ?? false));
}
/** 某個世界的完整進度：人機交接，或玩家退出時交給人機代打 */
export const recOf = (g: World, side: number, own: Record<string, number>, down: boolean): BotRec => ({ side, load: fullCode(g), xp: Math.round(g.xp), pend: g.pendingLevels, own: { ...own }, hp: Math.round(g.player.hp), down, st: statNums(g), log: { ...g.log, lives: g.log.lives.slice() } });
/** 玩家突然斷線：用最後看到的裝備與統計拼出進度 */
export function recOfMate(w: World, m: Mate, sum: readonly number[] | undefined): BotRec {
  const s = sum ? readSum(sum) : null, log = newLog(); log.born = w.time; log.all = w.log.all; if (s) { log.saves = s.saves; log.seals = s.seals; log.boss = s.bosses; log.old = [s.dmg, s.bdmg]; if (s.deaths > 0) log.lives = new Array<number>(Math.min(99, s.deaths)).fill(s.best); }
  return { side: m.side, load: m.load || `|||${Math.max(1, m.lv)}:`, xp: 0, pend: 0, own: { ...(w.team?.by[m.side] ?? {}) }, hp: Math.max(1, Math.round(m.hp * m.mh)), down: m.down, st: [s?.kills ?? 0, s?.chests ?? 0, s?.dmg ?? 0, s?.bdmg ?? 0, s?.lost ?? 0, m.xg, w.stats.bossKills], log };
}
const statNums = (g: World): number[] => { const s = g.stats; let [d, b] = g.log.old; for (const i of [...g.weapons, ...g.retired.map((r) => ({ dmgDone: r.dmg, bossDmg: r.bossDmg }))]) { d += i.dmgDone; b += i.bossDmg; } return [s.kills, s.chests, Math.round(d), Math.round(b), Math.round(s.damageTaken), Math.round(s.xpGained), s.bossKills]; };
/** 依交接資料還原等級、裝備與統計（人機小世界與真人頂替共用） */
export function restoreRec(g: World, r: BotRec): void {
  const L = loadParse(r.load); g.weapons.length = 0; g.passives.length = 0; loadGhost({ side: r.side, w: g, load: '-', on: true }, r.load); g.level = L.lv; g.xp = r.xp; g.xpNext = xpToNextLevel(L.lv); g.pendingLevels = r.pend; g.player.hp = Math.max(1, Math.min(g.player.stats.maxHp, r.hp)); g.log = { ...r.log, lives: r.log.lives.slice() };
  const s = g.stats; [s.kills, s.chests, , , s.damageTaken, s.xpGained, s.bossKills] = r.st; g.log.old = [r.st[2], r.st[3]];
}
/** 讓某個座位的人機開始行動 */
export function ensureBot(w: World, m: Mate, starter: string): void {
  if (all(w).has(m.side)) return; const g = createWorldState((w.seed ^ Math.imul(m.side + 11, 0x9e3779b1)) >>> 0, w.diff, true), rec = w.coop?.bots.find((b) => b.side === m.side), p = g.player;
  g.map = w.map; g.fx = w.fx; g.ghost = 3; g.host = w; g.side = m.side; g.enemies = w.enemies; g.grid = w.grid; g.shots = w.shots; g.shotGrid = w.shotGrid; g.telegraphs = w.telegraphs; g.hazards = w.hazards; g.scratch = w.scratch; g.field = w.field; g.wave = w.wave; g.time = w.time; g.xpNext = xpToNextLevel(1); g.log.born = w.time;
  if (w.team) { g.team = newTeam(m.side, w.team.lite); g.team.by = w.team.by; w.team.by[m.side] ??= {}; } refreshStats(g);
  if (rec) { if (w.team) w.team.by[m.side] = { ...rec.own }; restoreRec(g, rec); m.down = rec.down; } else { grantWeapon(g, (starter in WEAPON_MAP ? starter : 'war_axe') as WeaponId); if (w.pvp) openGear(g); p.hp = p.stats.maxHp; }
  resolveMap(w.map, m.x, m.y, PLAYER.radius + 2); p.x = p.px = m.x = sep.x; p.y = p.py = m.y = sep.y; syncTeam(g);
  all(w).set(m.side, { side: m.side, g, brain: new Bot(7 + (m.side % 3)), res: 0, xp0: [], warpT: 0, goalT: 0, blinkT: 0, act: { mx: 0, my: 0, aim: false, ax: 1, ay: 0 } });
}
export function dropBot(w: World, side: number): void { all(w).delete(side); const k = w.ghosts.findIndex((G) => G.side === side); if (k >= 0) w.ghosts.splice(k, 1); }
export function clearBots(w: World): void { for (const s of botSides(w)) dropBot(w, s); }
/** 決鬥結束回到獵場：全部滿血站起來 */
export function wakeBots(w: World): void { for (const { g } of all(w).values()) { g.player.hp = g.player.stats.maxHp; g.phase = 'playing'; if (g.log.born < 0) lifeStart(g); } }
// ── 每 tick ──
/** 想去的地方：先救人，再跟著一位真人 */
function aimAt(w: World, r: BotRt): void {
  const p = r.g.player, C = w.coop!, me = C.me ?? w.player, near = (x: number, y: number): number => Math.hypot(x - p.x, y - p.y); let best: { x: number; y: number } | null = null, bd = Infinity;
  const fallen = [...(C.down ? [{ x: me.x, y: me.y }] : []), ...w.mates.filter((m) => m.down && m.side !== r.side)];
  for (const q of fallen) { const d = near(q.x, q.y), closer = [...all(w).values()].filter((o) => o !== r && !mateOf(w, o.side)?.down && Math.hypot(o.g.player.x - q.x, o.g.player.y - q.y) < d).length; if (closer < COOP.reviveMax && d < bd) { bd = d; best = q; } }
  if (best) { r.brain.goal = { x: best.x, y: best.y, r: reviveR(w) * 0.45, k: 3 }; return; }
  const men = [...(C.down || C.side === r.side ? [] : [{ x: me.x, y: me.y }]), ...w.mates.filter((m) => !m.bot && !m.down)]; if (!men.length) { r.brain.goal = null; return; } const h = men[r.side % men.length];
  if (near(h.x, h.y) > COOP.botFar && r.warpT <= 0 && !w.field.lock) { r.warpT = COOP.warpCd; const a = r.side * 2.4; resolveMap(w.map, h.x + Math.cos(a) * 130, h.y + Math.sin(a) * 130, PLAYER.radius + 2); p.x = p.px = sep.x; p.y = p.py = sep.y; for (const c of r.g.companions) { c.x = c.px = p.x; c.y = c.py = p.y; } }
  r.brain.goal = { x: h.x, y: h.y, r: 210, k: 1.5 };
}
/** 被碰到、被飛行物打到、踩在地面危險區 */
function bodyHits(w: World, g: World): void {
  const p = g.player; if (p.blinkT > 0) return;
  if (p.iframe <= 0) {
    const buf = pushBuf(g), n = g.grid.query(p.x, p.y, PLAYER.radius - 3, buf);
    for (let i = 0; i < n; i++) { const e = w.enemies.items[buf[i]]; if (!e.alive || e.stunT > 0 || e.rival >= 0) continue; if (hurtPlayer(g, e.dmg * (e.state === EState.Dash ? 1.5 * foeMul(e) : 1), e.x, e.y, false, foeName(e))) break; } popBuf(g);
    for (const h of w.hazards.live) if (h.alive && h.kind === 'pool' && inPool(h, p.x, p.y) && hurtPlayer(g, h.dmg, h.x, h.y)) break;
  }
  if (p.shotT > 0) return; const sb = pushBuf(g), m = g.shotGrid.query(p.x, p.y, PLAYER.radius, sb);
  for (let i = 0; i < m; i++) { const s = w.shots.items[sb[i]]; if (s.alive && hurtPlayer(g, s.dmg, s.x, s.y, s.heavy)) { s.alive = false; break; } } popBuf(g);
}
const inPool = (h: Hazard, x: number, y: number): boolean => (h.x - x) ** 2 + (h.y - y) ** 2 < (h.r + PLAYER.radius) ** 2;
/** 預警讀條結束的那一刻 */
export function botsTelegraph(w: World, t: Telegraph): void { for (const r of all(w).values()) { const p = r.g.player; if (mateOf(w, r.side)?.down || p.blinkT > 0 || (t.blue && !p.moving) || !inTelegraph(t, p.x, p.y, PLAYER.radius)) continue; hurtPlayer(r.g, t.dmg, t.x, t.y, t.blast > 0, '', t.blue); } if (t.blast > 0) for (const r of all(w).values()) if (!mateOf(w, r.side)?.down && !inTelegraph(t, r.g.player.x, r.g.player.y, PLAYER.radius)) shove(r.g, t); }
/** 傳奇身邊的持續失血：人機也一樣 */
function auras(w: World, g: World, dt: number): void { if (w.pvp?.on || w.wave.legendsAlive + w.wave.bossesAlive <= 0) return; for (const e of w.enemies.live) if (e.alive && e.bossRt?.lg && !e.phantom) legendNear(g, w, e, dt); breathe(g, w, dt); }
/** 選牌與開箱立即處理完 */
function settle(w: World, g: World, brain: Bot): void {
  for (let k = 0; k < 40 && (g.chestQueue > 0 || g.pendingLevels > 0); k++) {
    if (g.chestQueue > 0) { g.chestQueue--; openChest(g); g.chest = null; g.phase = 'playing'; continue; }
    g.pendingLevels--; const l = rollChoices(g); let b = l[0], s = -1; for (const c of l) { const v = brain.score(g, c); if (v > s) { s = v; b = c; } } if (!b) continue; applyChoice(g, b);
    if (b.isNew && b.kind === 'weapon' && !sharedIn(w.team, b.id)) for (const o of all(w).values()) if (o.g !== g) o.g.team?.taken.add(b.id);
  }
}
function fall(w: World, m: Mate, r: BotRt): void { const p = r.g.player; r.g.phase = 'playing'; p.hp = 0; m.down = true; m.dn++; r.res = 0; r.xp0 = []; r.xp0[w.coop!.side] = w.stats.xpGained; for (const o of w.mates) if (!o.down) r.xp0[o.side] = o.xg; lifeEnd(r.g); w.log.kb = r.g.stats.killer; say(w, { k: 'fell', by: r.g.stats.killer }); for (const z of r.g.projectiles.live) z.alive = false; for (const z of r.g.zones.live) z.alive = false; r.g.companions.length = 0; }
export function botRevive(w: World, side: number, hp: number): void {
  const r = all(w).get(side), m = mateOf(w, side); if (!r || !m?.down) return; const p = r.g.player; m.down = false; r.res = m.res = 0; p.hp = Math.max(1, Math.min(p.stats.maxHp, hp)); p.iframe = p.shotT = p.blueT = COOP.reviveIframe; lifeStart(r.g);
  const v = reviveGain(w, r.xp0, side); if (v > 0) addXp(r.g, v);
}
/** 倒下的人機：由帶隊端替他計算救援進度 */
function rescued(w: World, m: Mate, r: BotRt, dt: number): void {
  const p = r.g.player, C = w.coop!, me = C.me ?? w.player, near: { d: number; hold: boolean; side: number; hp: number }[] = []; const push = (x: number, y: number, hold: boolean, side: number, hp: number): void => { const d = Math.hypot(x - p.x, y - p.y); if (d <= reviveR(w)) near.push({ d, hold, side, hp }); };
  if (!C.down) push(me.x, me.y, C.hold, C.side, me.hp); for (const o of w.mates) if (!o.down && o.side !== m.side) push(o.x, o.y, o.hold, o.side, o.hp * o.mh);
  const act = near.filter((q) => !q.hold).sort((a, b) => a.d - b.d); if (!near.length) r.res = Math.max(0, r.res - dt * COOP.reviveBack); else if (act.length) r.res += dt * Math.min(COOP.reviveMax, act.length); m.res = r.res;
  if (r.res < reviveSec(w) || !act.length) return; say(w, { k: 'gave', n: m.name }, act[0].side); botRevive(w, m.side, act[0].hp * COOP.share);
}
/** 推進一位人機；on＝沒有凍結 */
export function stepBot(w: World, m: Mate, dt: number): void {
  const r = all(w).get(m.side); if (!r) return; const g = r.g, p = g.player; g.time = w.time; g.tick++; g.dt = dt; g.depth = w.depth; g.field = w.field; g.wave = w.wave; p.px = p.x; p.py = p.y; if (r.warpT > 0) r.warpT -= dt; if (r.blinkT > 0) r.blinkT -= dt;
  if (w.coop!.won) p.iframe = p.shotT = p.blueT = 1;
  if (m.down) { p.moving = false; rescued(w, m, r, dt); } else {
    if ((r.goalT -= dt) <= 0) { r.goalT = 0.4; aimAt(w, r); } const a = r.brain.think(g); r.act.mx = a.mx; r.act.my = a.my; r.act.blink = p.hp < p.stats.maxHp * 0.4 && p.hurtFlash > 0 && r.blinkT <= 0 && p.blinkN > 0; if (r.act.blink) r.blinkT = 3;
    g.input.mx = a.mx; g.input.my = a.my; g.input.blink = !!r.act.blink; updatePlayer(g, g.input, dt); bodyHits(w, g); auras(w, g, dt); tickPlague(g, dt); if (p.plagueT > 0) p.plagueT -= dt;
    if (g.phase === 'gameover') fall(w, m, r); else { refillParry(g, dt); updateWeapons(g, dt); updateProjectiles(g, dt); updateZones(g, dt); updateSchools(g); heal(g, (p.stats.regenFlat + p.stats.regenPct * p.stats.maxHp + COOP.regen) * dt, true); settle(w, g, r.brain); }
  }
  g.projectiles.sweep(); g.zones.sweep(); m.px = p.px; m.py = p.py; m.x = m.tx = p.x; m.y = m.ty = p.y; m.vx = p.moving ? (p.x - p.px) / dt : 0; m.vy = p.moving ? (p.y - p.py) / dt : 0; m.f = Math.atan2(p.fy, p.fx); m.hp = p.hp / p.stats.maxHp; m.mh = p.stats.maxHp; m.lv = g.level; m.hold = false; m.inv = p.blinkT > 0; m.xg = g.stats.xpGained; m.luck = p.stats.luck; m.vw = g.view.hw; m.vh = g.view.hh;
  let G = w.ghosts.find((q) => q.side === m.side); if (G && G.w !== g) { G.w = g; } if (!G) w.ghosts.push((G = { side: m.side, w: g, load: '', on: true })); G.on = !m.down;
}
/** 傳送到集合點 */
export function moveBot(w: World, side: number, x: number, y: number): void { const r = all(w).get(side); if (!r) return; const p = r.g.player; resolveMap(w.map, x, y, PLAYER.radius + 2); p.x = p.px = sep.x; p.y = p.py = sep.y; p.iframe = p.shotT = 1; for (const c of r.g.companions) { c.x = c.px = p.x; c.y = c.py = p.y; } }
/** 給人機的事件（帶隊端）；side＜0 代表全部 */
export function botEvent(w: World, side: number, d: CoopEvent, from: number): void {
  for (const r of all(w).values()) {
    if ((side >= 0 && r.side !== side) || r.side === from) continue; const g = r.g, p = g.player, m = mateOf(w, r.side), down = !!m?.down;
    if (d.k === 'gave') { p.hp = Math.max(1, p.hp * (1 - COOP.share)); p.iframe = p.shotT = p.blueT = 1; g.log.saves++; }
    else if (d.k === 'bless') { if (down) botRevive(w, r.side, p.stats.maxHp); else p.hp = p.stats.maxHp; }
    else if (d.k === 'heal') { if (!down) heal(g, p.stats.maxHp * Number(d.v)); }
    else if (d.k === 'bomb') { if (!down) holyBomb(g); }
    else if (d.k === 'boss') { const t = d.c as (1 | 3 | 5)[]; g.stats.bossKills++; if (d.s === r.side) g.log.boss++; if (down) r.xp0 = r.xp0.map((v) => v - Number(d.v)); else addXp(g, Number(d.v) * p.stats.xpMult); for (const q of t) { openChest(g, q); g.chest = null; g.phase = 'playing'; } }
  }
}
/** 真人拿了某些武器：持有同一把的人機交出來，等級全數返還去升別的 */
export function botsYield(w: World, real: readonly GearLine[], /** 替退出玩家代打的座位：保留原本的裝備 */ keep: readonly number[] = []): boolean {
  let n = false; for (const r of all(w).values()) if (!keep.includes(r.side)) for (const q of real) { if (sharedIn(w.team, q.id) || !findWeapon(r.g, q.id)) continue; const back = yieldWeapon(r.g, q.id); r.g.pendingLevels += back; n = true; if (!r.g.weapons.some((i) => !i.temp)) { const l = rollChoices(r.g).filter((c) => c.kind === 'weapon'); if (l[0]) { applyChoice(r.g, l[0]); r.g.pendingLevels = Math.max(0, r.g.pendingLevels - 1); } } } return n;
}
