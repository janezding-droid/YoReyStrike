/** 實體生成工廠：集中重設所有欄位，避免物件池殘留狀態。 */
import { BOSS_PRESS, BOSS_SHOT, HONOR, ENEMY, PLAYER, SCALING, TERRAIN } from '../config/balance';
import { COOP } from '../config/coop';
import { PVP } from '../config/pvp';
import { BOSS, bossDefAt, bossName, type BossDef, cycleOf, GREY, TAIL, TAIL_HP, tailOf, TIER1 } from '../config/bosses';
import { LEGEND, LEGEND_BASE, LEGEND_FX, LEGENDS } from '../config/legends';
import { ELITE, ENEMIES, EX_BOSS, type EnemyId } from '../config/enemies';
import type { BossRuntime, Enemy, EnemyRole, EnemyShot, Hazard, Motion, Projectile, Telegraph, TeleShape, WeaponInst, Zone, ZoneKind } from './contracts';
import { EState } from './contracts';
import { TAU } from './math';
import { bossScale, eliteScale, mobHpScale } from './coop';
import { eased, foeBossHp, foeDmg, foeHp, foeSpeed, kbResistBonus, tenacity } from './threat';
import { bossCount, type World } from './world';

/** 擊殺玩家者的顯示名稱：首領與地方傳奇用名字，其餘統稱 */
export const foeName = (e: Enemy): string => (e.tide && e.role !== 'boss' ? '黑潮燈塔' : e.role === 'boss' ? bossName(e.boss) : e.role === 'elite' || e.role === 'exElite' ? '精英' : '雜兵');
export function spawnProjectile(w: World, vis: string, motion: Motion, x: number, y: number, vx: number, vy: number, src: WeaponInst): Projectile | null {
  const p = w.projectiles.acquire();
  if (!p) return null;
  p.vis = vis; p.evolved = src.evolved; p.motion = motion;
  p.x = p.px = p.ox = x; p.y = p.py = p.oy = y; p.tx = x; p.ty = y; p.vx = vx; p.vy = vy;
  p.ang = Math.atan2(vy, vx); p.angV = 0; p.spin = 0; p.r = src.s.radius; p.z = 0;
  p.dmg = src.s.dmg; p.kb = src.s.kb; p.flags = 1; p.pierce = src.s.pierce; p.bounces = 0;
  p.life = 1; p.age = 0; p.rehit = 0; p.rehitT = 0; p.a = p.b = p.c = 0;
  p.targetUid = 0; p.targetIdx = -1; p.pin = 0; p.src = src; p.hitN = 0; p.inWall = w.map.hitsObstacle(x, y, Math.min(TERRAIN.shotR, p.r * 0.5)) !== null;
  return p;
}
export function spawnZone(w: World, kind: ZoneKind, x: number, y: number, r: number, life: number, dmg: number, src: WeaponInst): Zone | null {
  const z = w.zones.acquire();
  if (!z) return null;
  z.kind = kind; z.evolved = src.evolved; z.x = x; z.y = y; z.r = z.r0 = r; z.r1 = r; z.age = 0; z.life = life; z.delay = 0;
  z.tick = src.s.tick || 0.5; z.tickT = 0; z.dmg = dmg; z.kb = 0; z.src = src; z.a = z.b = z.c = 0; z.fired = false; z.nodeN = 0;
  return z;
}

export function resetEnemy(w: World, e: Enemy, x: number, y: number): void {
  e.uid = w.uid++; e.boss = -1; e.x = e.px = x; e.y = e.py = y; e.vx = e.vy = e.kbx = e.kby = 0;
  e.face = Math.atan2(w.player.y - y, w.player.x - x);
  e.state = EState.Chase; e.stateT = 0; e.atkCd = 0.6 + w.rng.next() * 1.4; e.dashX = e.dashY = e.dashSpd = 0; e.touchCd = 0;
  e.slowT = 0; e.slowMul = 1; e.stunT = 0; e.frozen = false; e.ten = 0; e.stunCd = e.kbFat = 0; e.vulnT = e.vuln = e.markT = e.mark = e.shredT = e.shred = e.silenceT = 0;
  e.burnT = e.burnDps = e.poisonT = e.poisonN = e.poisonDps = e.bleedT = e.bleedN = e.bleedDps = 0;
  e.burnSrc = e.poisonSrc = e.bleedSrc = null; e.statusT = w.rng.next() * ENEMY.statusTick;
  e.shoveT = 0; e.shoveDmg = 0; e.shoveSrc = null; e.flash = -1; e.dmgAcc = e.dmgTier = e.dmgT = 0; e.bossRt = null; e.bounty = 0; e.group = 0; e.phantom = e.tide = false; e.dieAt = 0; e.rival = -1; e.tgt = w.coop ? w.coop.cur : -1; e.tgtT = 0; e.net = null;
}
export function spawnEnemy(w: World, id: EnemyId, x: number, y: number, role: EnemyRole = 'normal', density = 0, boss = -1): Enemy | null {
  const e = w.enemies.acquire();
  if (!e) return null;
  resetEnemy(w, e, x, y);
  const d = ENEMIES[id], HP = foeHp(w), DM = foeDmg(w), SP = foeSpeed(w);
  e.def = d; e.role = role; e.density = density; e.boss = boss;
  e.hp = d.hp * HP * (1 + density); e.dmg = d.dmg * DM; e.r = d.r; e.mass = d.mass; e.kbResist = d.kbResist; e.armor = d.armor; e.xp = d.xp;
  e.speed = d.speed * SP * w.rng.range(0.92, 1.08);
  if (role === 'elite') {
    e.hp *= ELITE.hp; e.dmg *= ELITE.dmg; e.r *= ELITE.size; e.xp *= ELITE.xp; e.mass *= 2; e.speed *= ELITE.speed;
    e.kbResist = Math.max(e.kbResist, ELITE.kbResist);
  } else if (role === 'exElite' || role === 'exGrunt') {
    const X = role === 'exElite' ? EX_BOSS.elite : EX_BOSS.grunt, B = bossDefAt(boss);
    const baseHp = role === 'exElite' ? ENEMIES.heavy.hp * SCALING.exEliteHp : ENEMIES.serf.hp * SCALING.exGruntHp;
    e.hp = baseHp * HP * (1 + density); e.dmg = ENEMIES.serf.dmg * X.dmg * DM; e.r = Math.max(13, B.r * X.scale);
    e.mass = X.mass; e.kbResist = X.kbResist; e.armor = X.armor; e.xp = X.xp; e.speed = X.speed * SP;
    e.atkCd = 1.5 + w.rng.next() * 3;
  }
  if (role === 'exGrunt' || (role === 'normal' && d.ai !== 'heavy')) e.speed *= ENEMY.mobSpeed;
  if (w.pvp) e.speed *= PVP.mobSpeed; else if (w.coop) e.speed *= COOP.mobSpeed;
  if (w.coop) e.hp *= role === 'normal' || role === 'exGrunt' ? mobHpScale(w) : eliteScale(w);
  e.maxHp = e.hp;
  e.ten = tenacity(w); e.kbResist = Math.min(0.95, e.kbResist + kbResistBonus(w));
  w.grid.insert(e.idx, x, y, e.r);
  return e;
}
export const newBossRt = (w: World, B: BossDef, cycle: number, order: number): BossRuntime => ({ at: w.time, def: B, cycle, order, phase: 1, enraging: 0, skillIdx: 0, gapT: 1.2, skill: null, step: 0, stepT: 0, skillT: 0, ang: 0, guardT: 0, guardShotT: 0, offT: 0, volT: 2, memX: 0, memY: 0, grey: GREY.ids.includes(B.id) ? -1 : 0, gf: 0, foe: 0, lg: null, by: {} });
/** 輪替傳奇目前的生命倍率 */
export function tailHp(w: World): number {
  let m = TAIL_HP.base; for (const [f, h] of Object.values(w.stats.felled ?? {})) { const a = Math.min(TAIL_HP.cap, f); m -= a * TAIL_HP.full + Math.min(TAIL_HP.cap - a, h) * TAIL_HP.half; }
  return Math.max(1, m);
}
export function spawnBoss(w: World, order: number, x: number, y: number): Enemy | null {
  const e = w.enemies.acquire();
  if (!e) return null;
  resetEnemy(w, e, x, y);
  const B = bossDefAt(order), cycle = cycleOf(order), tail = tailOf(order);
  e.def = ENEMIES.heavy; e.role = 'boss'; e.boss = order; e.density = 0;
  e.hp = e.maxHp = foeBossHp(w, order) * (tail >= 0 ? tailHp(w) : B.hpMul) * (1 + cycle * BOSS.cyclePower) * (cycle === 0 ? TIER1.hp : 1) * bossScale(w);
  e.dmg = BOSS.touchDmg * B.dmg * foeDmg(w); e.r = B.r; e.mass = BOSS.mass; e.kbResist = Math.min(0.97, BOSS.kbResist + kbResistBonus(w) * 0.2); e.ten = tenacity(w); e.armor = BOSS.armor + cycle * 10;
  e.xp = 90 + order * 22; e.speed = B.speed * Math.min(1.35, foeSpeed(w));
  e.bossRt = newBossRt(w, B, cycle, order);
  // 鷹橡之後的輪替傳奇：保留全部機制，但身分是一般首領（沒有封印地）
  if (tail >= 0) { e.boss = LEGEND_BASE + tail; asLegend(w, e, tail, -1); if (TAIL.some((q) => q.id === B.id && q.grey)) e.bossRt.grey = -1; }
  if (e.bossRt.grey) e.hp = e.maxHp *= GREY.hp;
  w.grid.insert(e.idx, x, y, e.r);
  w.wave.bossesAlive++;
  w.stats.peakBosses = Math.max(w.stats.peakBosses, bossCount(w));
  return e;
}

/** 掛上傳奇的專屬狀態；site＝封印地索引，-1＝隨時間登場的輪替首領 */
function asLegend(w: World, e: Enemy, i: number, site: number): void {
  const D = LEGENDS[i], rt = e.bossRt!; if (D.still) e.mass = 1e6; rt.foe = foeDmg(w); rt.gapT = 1.5;
  rt.lg = { i, site, born: w.time, fight: true, seq: 0, blueT: 0, cd: 0, a: 0, b: 0, split: 0, hx: e.x, hy: e.y, gate: 0 };
}
/** 地方傳奇：以解封當下最近一位一般首領的強度為基準，之後不再隨時間成長 */
export function spawnLegend(w: World, i: number, site: number, x: number, y: number): Enemy | null {
  const D = LEGENDS[i]; let ref = Math.max(0, w.wave.bossOrder - 1); while (tailOf(ref) >= 0) ref--; const e = spawnBoss(w, ref, x, y); // 輪替傳奇的階段以最後一位具名首領為基準
  if (!e) return null;
  w.wave.bossesAlive--; w.wave.legendsAlive++;
  e.boss = LEGEND_BASE + i; e.hp = e.maxHp = foeBossHp(w, ref) * (w.pvp ? PVP.legendHp * bossScale(w) * (cycleOf(ref) ? 1 : TIER1.hp) : LEGEND.hp * bossScale(w)) * (1 + cycleOf(ref) * BOSS.cyclePower);
  e.r = D.r; e.speed = D.speed * Math.min(1.35, foeSpeed(w)); e.dmg = BOSS.touchDmg * D.dmg * foeDmg(w); e.xp *= LEGEND.xp;
  const rt = e.bossRt!; rt.def = D; rt.cycle = 0; rt.order = e.boss; rt.grey = 0; asLegend(w, e, i, site);
  w.stats.peakBosses = Math.max(w.stats.peakBosses, bossCount(w));
  w.grid.update(e.idx, x, y, e.r);
  return e;
}
/** 黑潮型態：首領倒下後的不死之身，不計入首領數 */
export function spawnTide(w: World, order: number, x: number, y: number): Enemy | null {
  let n = 0, old: Enemy | null = null; for (const q of w.enemies.live) if (q.alive && q.tide) { n++; if (!old || q.uid < old.uid) old = q; }
  if (n >= LEGEND_FX.tide.max && old) old.alive = false;
  const e = spawnBoss(w, order, x, y); if (!e) return null;
  w.wave.bossesAlive--; e.tide = true; e.dmg *= LEGEND_FX.tide.dmg; e.bossRt!.grey = 0; e.bossRt!.gapT = 2;
  return e;
}
/** 菁英與雜兵的黑潮型態：滿了先收掉最早的 */
export function spawnTideMob(w: World, src: Enemy): void {
  let n = 0, old: Enemy | null = null; for (const q of w.enemies.live) if (q.alive && q.tide && q.role !== 'boss') { n++; if (!old || q.uid < old.uid) old = q; }
  if (n >= LEGEND_FX.tide.mobs && old) old.alive = false;
  const e = spawnEnemy(w, src.def.id, src.x, src.y, src.role, 0, src.boss); if (e) { e.tide = true; e.dmg *= LEGEND_FX.tide.dmg; e.xp = 0; }
}
/** 錯位棱鏡的虛影：外觀與本體相同，沒有 AI */
export function spawnPhantom(w: World, src: Enemy, x: number, y: number): Enemy | null {
  const e = w.enemies.acquire(); if (!e) return null;
  resetEnemy(w, e, x, y);
  e.def = src.def; e.role = 'boss'; e.boss = src.boss; e.density = 0; e.phantom = true; e.hp = e.maxHp = src.maxHp; e.dmg = src.dmg; e.r = src.r; e.mass = 1e6; e.kbResist = 1; e.armor = src.armor; e.speed = 0; e.xp = 0; e.ten = 1;
  w.grid.insert(e.idx, x, y, e.r);
  return e;
}
/** 對戰模式：對手的分身。只當靶子，位置由網路決定 */
export function spawnRivalBody(w: World, side: number, x: number, y: number): Enemy | null {
  const e = w.enemies.acquire(); if (!e) return null;
  resetEnemy(w, e, x, y);
  e.def = ENEMIES.serf; e.role = 'boss'; e.rival = side; e.density = 0; e.hp = e.maxHp = 1e12; e.dmg = 0; e.r = 20; e.mass = 1e6; e.kbResist = 1; e.armor = BOSS.armor; /* 對戰對手的受擊判定與首領相同 */ e.speed = 0; e.xp = 0; e.ten = 1;
  w.grid.insert(e.idx, x, y, e.r);
  return e;
}
export function spawnTelegraph(w: World, shape: TeleShape, x: number, y: number, ang: number, r: number, width: number, dur: number, dmg: number, owner: Enemy | null): Telegraph | null {
  const t = w.telegraphs.acquire();
  if (!t) return null;
  t.shape = shape; t.x = x; t.y = y; t.ang = ang; t.r = r; t.w = width; t.t = 0; t.dur = Math.max(0.1, dur); t.dmg = dmg;
  t.owner = owner ? owner.idx : -1; t.ownerUid = owner ? owner.uid : 0; t.arrow = false; t.burstN = 0; t.burstSpd = 0; t.hazard = 0; t.pull = 0; t.stun = 0; t.slow = 0; t.slowT = 0; t.volley = 0; t.blast = 0; t.blue = t.inv = false; t.side = -1; t.sent = false;
  // 從攻擊者身上射出的直線會被石頭與樹擋下
  if (shape === 'line' && dmg > 0 && owner && (x - owner.x) ** 2 + (y - owner.y) ** 2 < (owner.r + 24) ** 2) t.r = w.map.rayLen(x, y, ang, r, owner.r * 0.6);
  return t;
}
/** 首領彈速倍率：玩家跑得越快，彈也跟著加快一部分，靴子無法單純甩開 */
export const bossShotSpeed = (w: World): number => BOSS_SHOT.speed * eased(w, BOSS_PRESS.easeSpeed) * (1 + (w.player.stats.moveSpeed / PLAYER.speed - 1) * BOSS_SHOT.mobility);
export function spawnShot(w: World, vis: EnemyShot['vis'], x: number, y: number, ang: number, speed: number, dmg: number, owner: Enemy | null, r = 7, life = 6): EnemyShot | null {
  const s = w.shots.acquire();
  if (!s) return null;
  const heavy = owner?.role === 'boss';
  if (w.stats.ai) speed *= HONOR.shotSpeed; // AI 模式：所有敵方飛行物更快
  if (w.field.dark) speed *= LEGEND_FX.night.shot; // 黑夜射手在場
  if (heavy) { speed *= bossShotSpeed(w); dmg *= BOSS_SHOT.dmg * eased(w, BOSS_PRESS.easeDmg); r *= BOSS_SHOT.size; }
  s.vis = vis; s.x = s.px = x; s.y = s.py = y; s.vx = Math.cos(ang) * speed; s.vy = Math.sin(ang) * speed; s.r = r; s.dmg = dmg; s.life = life; s.age = 0;
  s.turn = 0; s.homing = 0; s.owner = owner ? owner.idx : -1; s.ownerUid = owner ? owner.uid : 0; s.orbitR = 0; s.orbitA = 0; s.slow = 0; s.side = -1; s.sent = false; s.tgt = w.coop ? w.coop.cur : -1; s.fuse = false; s.lane = null; s.port = 0; s.hop = 0; s.heavy = heavy; s.by = owner ? foeName(owner) : ''; s.inWall = w.map.hitsObstacle(x, y, r * 0.5) !== null;
  w.shotGrid.insert(s.idx, x, y, r);
  return s;
}
export function shotRing(w: World, vis: EnemyShot['vis'], x: number, y: number, n: number, speed: number, dmg: number, owner: Enemy | null, a0 = 0, slow = 0): void {
  for (let i = 0; i < n; i++) { const s = spawnShot(w, vis, x, y, a0 + (i / n) * TAU, speed, dmg, owner); if (s) s.slow = slow; }
}
export function spawnHazard(w: World, kind: Hazard['kind'], x: number, y: number, r: number, dur: number, dmg: number, owner: Enemy | null): Hazard | null {
  const h = w.hazards.acquire();
  if (!h) return null;
  h.cut = Infinity; h.kind = kind; h.x = x; h.y = y; h.r = r; h.dur = dur; h.t = 0; h.dmg = dmg; h.ang = 0; h.spin = 0; h.len = 0;
  h.owner = owner ? owner.idx : -1; h.ownerUid = owner ? owner.uid : 0; h.slow = 0; h.blue = false; h.arm = 0; h.vx = h.vy = 0; h.touch = h.sent = false;
  return h;
}
