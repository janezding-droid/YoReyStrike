/** 實體生成工廠：集中重設所有欄位，避免物件池殘留狀態。 */
import { BOSS_PRESS, BOSS_SHOT, ENEMY, PLAYER, SCALING } from '../config/balance';
import { BOSS, BOSSES } from '../config/bosses';
import { ELITE, ENEMIES, EX_BOSS, type EnemyId } from '../config/enemies';
import type { Enemy, EnemyRole, EnemyShot, Hazard, Motion, Projectile, Telegraph, TeleShape, WeaponInst, Zone, ZoneKind } from './contracts';
import { EState } from './contracts';
import { TAU } from './math';
import { eased, foeBossHp, foeDmg, foeHp, foeSpeed, kbResistBonus, tenacity } from './threat';
import type { World } from './world';

export function spawnProjectile(w: World, vis: string, motion: Motion, x: number, y: number, vx: number, vy: number, src: WeaponInst): Projectile | null {
  const p = w.projectiles.acquire();
  if (!p) return null;
  p.vis = vis; p.evolved = src.evolved; p.motion = motion;
  p.x = p.px = p.ox = x; p.y = p.py = p.oy = y; p.tx = x; p.ty = y; p.vx = vx; p.vy = vy;
  p.ang = Math.atan2(vy, vx); p.angV = 0; p.spin = 0; p.r = src.s.radius; p.z = 0;
  p.dmg = src.s.dmg; p.kb = src.s.kb; p.flags = 1; p.pierce = src.s.pierce; p.bounces = 0;
  p.life = 1; p.age = 0; p.rehit = 0; p.rehitT = 0; p.a = p.b = p.c = 0;
  p.targetUid = 0; p.targetIdx = -1; p.src = src; p.hitN = 0;
  return p;
}
export function spawnZone(w: World, kind: ZoneKind, x: number, y: number, r: number, life: number, dmg: number, src: WeaponInst): Zone | null {
  const z = w.zones.acquire();
  if (!z) return null;
  z.kind = kind; z.evolved = src.evolved; z.x = x; z.y = y; z.r = z.r0 = r; z.r1 = r; z.age = 0; z.life = life; z.delay = 0;
  z.tick = src.s.tick || 0.5; z.tickT = 0; z.dmg = dmg; z.kb = 0; z.src = src; z.a = z.b = z.c = 0; z.fired = false; z.nodeN = 0;
  return z;
}

function resetEnemy(w: World, e: Enemy, x: number, y: number): void {
  e.uid = w.uid++; e.boss = -1; e.x = e.px = x; e.y = e.py = y; e.vx = e.vy = e.kbx = e.kby = 0;
  e.face = Math.atan2(w.player.y - y, w.player.x - x);
  e.state = EState.Chase; e.stateT = 0; e.atkCd = 0.6 + w.rng.next() * 1.4; e.dashX = e.dashY = e.dashSpd = 0; e.touchCd = 0;
  e.slowT = 0; e.slowMul = 1; e.stunT = 0; e.frozen = false; e.ten = 0; e.stunCd = e.kbFat = 0; e.vulnT = e.vuln = e.markT = e.mark = e.shredT = e.shred = e.silenceT = 0;
  e.burnT = e.burnDps = e.poisonT = e.poisonN = e.poisonDps = e.bleedT = e.bleedN = e.bleedDps = 0;
  e.burnSrc = e.poisonSrc = e.bleedSrc = null; e.statusT = w.rng.next() * ENEMY.statusTick;
  e.shoveT = 0; e.shoveDmg = 0; e.shoveSrc = null; e.flash = -1; e.dmgAcc = e.dmgTier = e.dmgT = 0; e.bossRt = null; e.bounty = 0;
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
    const X = role === 'exElite' ? EX_BOSS.elite : EX_BOSS.grunt, B = BOSSES[boss % BOSSES.length];
    const baseHp = role === 'exElite' ? ENEMIES.heavy.hp * SCALING.exEliteHp : ENEMIES.serf.hp * SCALING.exGruntHp;
    e.hp = baseHp * HP * (1 + density); e.dmg = ENEMIES.serf.dmg * X.dmg * DM; e.r = Math.max(13, B.r * X.scale);
    e.mass = X.mass; e.kbResist = X.kbResist; e.armor = X.armor; e.xp = X.xp; e.speed = X.speed * SP;
    e.atkCd = 1.5 + w.rng.next() * 3;
  }
  e.maxHp = e.hp;
  e.ten = tenacity(w); e.kbResist = Math.min(0.95, e.kbResist + kbResistBonus(w));
  w.grid.insert(e.idx, x, y, e.r);
  return e;
}
export function spawnBoss(w: World, order: number, x: number, y: number): Enemy | null {
  const e = w.enemies.acquire();
  if (!e) return null;
  resetEnemy(w, e, x, y);
  const n = BOSSES.length, B = BOSSES[order % n], cycle = Math.floor(order / n);
  e.def = ENEMIES.heavy; e.role = 'boss'; e.boss = order; e.density = 0;
  e.hp = e.maxHp = foeBossHp(w, order) * B.hpMul * (1 + cycle * BOSS.cyclePower);
  e.dmg = BOSS.touchDmg * B.dmg * foeDmg(w); e.r = B.r; e.mass = BOSS.mass; e.kbResist = Math.min(0.97, BOSS.kbResist + kbResistBonus(w) * 0.2); e.ten = tenacity(w); e.armor = BOSS.armor + cycle * 10;
  e.xp = 90 + order * 22; e.speed = B.speed * Math.min(1.35, foeSpeed(w));
  e.bossRt = { def: B, cycle, order, phase: 1, enraging: 0, skillIdx: 0, gapT: 1.2, skill: null, step: 0, stepT: 0, skillT: 0, ang: 0, guardT: 0, guardShotT: 0, offT: 0, volT: 2, memX: 0, memY: 0 };
  w.grid.insert(e.idx, x, y, e.r);
  w.wave.bossesAlive++;
  if (w.wave.bossesAlive > w.stats.peakBosses) w.stats.peakBosses = w.wave.bossesAlive;
  return e;
}

export function spawnTelegraph(w: World, shape: TeleShape, x: number, y: number, ang: number, r: number, width: number, dur: number, dmg: number, owner: Enemy | null): Telegraph | null {
  const t = w.telegraphs.acquire();
  if (!t) return null;
  t.shape = shape; t.x = x; t.y = y; t.ang = ang; t.r = r; t.w = width; t.t = 0; t.dur = Math.max(0.1, dur); t.dmg = dmg;
  t.owner = owner ? owner.idx : -1; t.ownerUid = owner ? owner.uid : 0; t.arrow = false; t.burstN = 0; t.burstSpd = 0; t.hazard = 0; t.pull = 0; t.stun = 0; t.slow = 0; t.slowT = 0; t.volley = 0;
  return t;
}
/** 首領彈速倍率：玩家跑得越快，彈也跟著加快一部分，靴子無法單純甩開 */
export const bossShotSpeed = (w: World): number => BOSS_SHOT.speed * eased(w, BOSS_PRESS.easeSpeed) * (1 + (w.player.stats.moveSpeed / PLAYER.speed - 1) * BOSS_SHOT.mobility);
export function spawnShot(w: World, vis: EnemyShot['vis'], x: number, y: number, ang: number, speed: number, dmg: number, owner: Enemy | null, r = 7, life = 6): EnemyShot | null {
  const s = w.shots.acquire();
  if (!s) return null;
  const heavy = owner?.role === 'boss';
  if (heavy) { speed *= bossShotSpeed(w); dmg *= BOSS_SHOT.dmg * eased(w, BOSS_PRESS.easeDmg); r *= BOSS_SHOT.size; }
  s.vis = vis; s.x = s.px = x; s.y = s.py = y; s.vx = Math.cos(ang) * speed; s.vy = Math.sin(ang) * speed; s.r = r; s.dmg = dmg; s.life = life; s.age = 0;
  s.turn = 0; s.homing = 0; s.owner = owner ? owner.idx : -1; s.ownerUid = owner ? owner.uid : 0; s.orbitR = 0; s.orbitA = 0; s.slow = 0; s.heavy = heavy;
  w.shotGrid.insert(s.idx, x, y, r);
  return s;
}
export function shotRing(w: World, vis: EnemyShot['vis'], x: number, y: number, n: number, speed: number, dmg: number, owner: Enemy | null, a0 = 0, slow = 0): void {
  for (let i = 0; i < n; i++) { const s = spawnShot(w, vis, x, y, a0 + (i / n) * TAU, speed, dmg, owner); if (s) s.slow = slow; }
}
export function spawnHazard(w: World, kind: Hazard['kind'], x: number, y: number, r: number, dur: number, dmg: number, owner: Enemy | null): Hazard | null {
  const h = w.hazards.acquire();
  if (!h) return null;
  h.kind = kind; h.x = x; h.y = y; h.r = r; h.dur = dur; h.t = 0; h.dmg = dmg; h.ang = 0; h.spin = 0; h.len = 0;
  h.owner = owner ? owner.idx : -1; h.ownerUid = owner ? owner.uid : 0; h.slow = 0;
  return h;
}
