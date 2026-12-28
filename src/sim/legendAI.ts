/** 地方傳奇的戰鬥：紅技能沿用一般首領招式，藍技能與紅技能輪流施放；各自的專屬機制在 SPECIAL。 */
import { BOSS, type SkillSpec } from '../config/bosses';
import { BOSS_PRESS } from '../config/balance';
import { LEGEND, LEGEND_FX, LEGENDS, type BlueSpec, type LegendId } from '../config/legends';
import { isSurvival, PASSIVE_MAP } from '../config/passives';
import { clearWeapon } from './boons';
import { hunt } from './bossAI';
import { schoolOf } from '../config/schools';
import type { BossRuntime, Enemy, Hazard, LegendRt, PassiveInst, WeaponInst } from './contracts';
import { EState } from './contracts';
import { cancelTelegraphs } from './enemyAttacks';
import { isGuest, rtOf } from './coop';
import { drain } from './combat';
import { birdAct, walkerAct } from './legendAI2';
import { portals } from './voidGates';
import { clearPhantoms, dropAttacks, EATEN, eaten, reseal } from './legends';
import { pickSpawnPos, spawnPos } from './waveDirector';
import { TAU } from './math';
import { spawnHazard, spawnPhantom, spawnShot, spawnTelegraph } from './spawn';
import { eased, press, react } from './threat';
import { refreshStats, weaponName } from './progression';
import { emit, type World } from './world';

interface Vec { x: number; y: number }
type Cast = (w: World, e: Enemy, rt: BossRuntime, nx: number, ny: number, d: number, dt: number, want: Vec) => boolean;
/** 單次重擊傷害：與一般首領的砸擊相同 */
const slamOf = (w: World, rt: BossRuntime): number => BOSS.slamDmg * rt.def.dmg * rt.foe * (1 + press(w) * BOSS_PRESS.dmg) * eased(w, 0.86);

export function updateLegend(w: World, e: Enemy, rt: BossRuntime, nx: number, ny: number, d: number, dt: number, want: Vec, cast: Cast): void {
  const L = rt.lg!, D = LEGENDS[L.i], rage = rt.phase === 2;
  if (D.still || L.split > 0) { e.x = L.hx; e.y = L.hy; e.vx = e.vy = e.kbx = e.kby = 0; }
  if (D.still && !engaged(w, e, rt, L)) return;
  e.face = Math.atan2(ny, nx);
  if (D.id === 'walker') { walkerAct(w, e, rt, L, nx, ny, d, dt, want, slamOf(w, rt)); return; }
  if (D.id === 'bird' && birdAct(w, e, rt, L, nx, ny, d, dt, want, BOSS.shotDmg * rt.foe * 1.6)) return;
  if (!PERSONAL.has(D.id)) SPECIAL[D.id]?.(w, e, rt, L, dt);
  if (L.blueT > 0) { L.blueT -= dt; e.state = EState.Cast; if (L.blueT <= 0) { e.state = EState.Chase; rt.gapT = LEGEND.gapRage; } return; }
  if (rt.skill) {
    rt.skillT += dt; rt.stepT += dt;
    if (cast(w, e, rt, nx, ny, d, dt, want)) { rt.skill = null; rt.gapT = rage ? LEGEND.gapRage : LEGEND.gap; e.state = EState.Chase; }
    return;
  }
  e.state = EState.Chase;
  if (!D.still && L.split <= 0) {
    if (hunt(w, e, rt, nx, ny, dt, want)) return;
    const q = D.id === 'archer' ? shelter(w, e) : null;
    if (q) { const x = q.x - e.x, y = q.y - e.y, far = Math.hypot(x, y); if (far > e.r) { want.x = (x / far) * e.speed * LEGEND_FX.night.seek; want.y = (y / far) * e.speed * LEGEND_FX.night.seek; } }
    else { const k = d > 210 ? 1 : d < 120 ? -0.5 : 0, sp = e.speed * (rage ? BOSS.rageSpeed : 1); want.x = nx * sp * k; want.y = ny * sp * k; }
  }
  if ((rt.gapT -= dt) > 0) return;
  const every = rage ? LEGEND.blueEveryRage : LEGEND.blueEvery;
  // 藍技能前先等自己的紅色預警結算完，否則「站定」與「閃避」會互相矛盾
  if (D.blue.length && L.seq % every === every - 1) for (const t of w.telegraphs.live) if (t.alive && !t.blue && t.ownerUid === e.uid) return;
  const k = L.seq++;
  if (D.blue.length && k % every === every - 1) { L.blueT = L.split > 0 ? prismBlue(w, e, rt) : castBlue(w, e, rt, D.blue[Math.floor(k / every) % D.blue.length]); return; }
  if (L.split > 0) { rt.gapT = LEGEND_FX.prism.every; mirrorShot(w, e, rt, k); return; }
  const red: readonly SkillSpec[] = rage ? rt.def.p2 : rt.def.p1;
  rt.skill = red[rt.skillIdx++ % red.length]; rt.step = 0; rt.stepT = 0; rt.skillT = 0; rt.ang = e.face; e.state = EState.Cast; e.vx = e.vy = 0;
}
/** 不會移動的傳奇：玩家離開兩個畫面就脫戰並重新封印；隨時間登場的輪替首領則移到玩家附近繼續打 */
function engaged(w: World, e: Enemy, rt: BossRuntime, L: LegendRt): boolean {
  const v = w.view, k = 2 * LEGEND.leave;
  if (Math.abs(w.player.x - e.x) <= v.hw * k && Math.abs(w.player.y - e.y) <= v.hh * k) return true;
  if (L.site >= 0) { reseal(w, e); return false; }
  pickSpawnPos(w, e.r); if (!spawnPos.ok) return true;
  const x0 = e.x, y0 = e.y; L.hx = e.x = e.px = w.player.x + (spawnPos.x - w.player.x) * 0.55; L.hy = e.y = e.py = w.player.y + (spawnPos.y - w.player.y) * 0.55; w.grid.update(e.idx, e.x, e.y, e.r);
  rt.skill = null; L.blueT = 0; rt.gapT = 1; cancelTelegraphs(w, e.uid); dropAttacks(w, e); emit(w, 'warp', x0, y0, e.x, e.y); return true;
}
/** 黑夜射手的掩護對象：場上不會衝刺的其他首領 */
function shelter(w: World, e: Enemy): Enemy | null {
  let q: Enemy | null = null, bd = Infinity;
  for (const o of w.enemies.live) {
    if (o === e || !o.alive || o.role !== 'boss' || o.phantom || o.tide || o.rival >= 0 || !o.bossRt || o.bossRt.def.p1.some(dashes) || o.bossRt.def.p2.some(dashes)) continue;
    const d = (o.x - e.x) ** 2 + (o.y - e.y) ** 2; if (d < bd) { bd = d; q = o; }
  }
  return q;
}
const dashes = (s: SkillSpec): boolean => s.type === 'charge';
/** 藍技能開始前：殘留的紅色飛彈與地面傷害一併散去，站定才安全 */
function blueStart(w: World, e: Enemy): void {
  for (const h of w.hazards.live) if (h.ownerUid === e.uid && !h.blue) h.alive = false;
  for (const s of w.shots.live) if (s.ownerUid === e.uid) s.alive = false;
  if (w.coop) rtOf(w).wipe.push([e.uid, 1]);
  if (!w.field.told) { w.field.told = true; emit(w, 'blueHint', e.x, e.y); }
}
/** 錯位棱鏡分裂期間的藍技能：本體是旋轉十字，虛影是向兩邊延伸的旋轉直線 */
function prismBlue(w: World, e: Enemy, rt: BossRuntime): number {
  const B = LEGEND_FX.prism.beam, dmg = slamOf(w, rt), life = LEGEND.blueArm + B.dur; blueStart(w, e);
  const cast = (q: Enemy, n: number): void => { const a = w.rng.angle(), s = w.rng.next() < 0.5 ? -B.spin : B.spin; for (let i = 0; i < n; i++) { const h = spawnHazard(w, 'beam', q.x, q.y, B.w / 2, life, dmg, q); if (h) { h.blue = true; h.arm = LEGEND.blueArm; h.len = B.len; h.ang = a + (i / n) * TAU; h.spin = s; } } };
  cast(e, 4); for (const q of w.enemies.live) if (q.alive && q.phantom && q.boss === e.boss) cast(q, 2);
  emit(w, 'sig', e.x, e.y, rt.order, 1, 0x4aa8ff, 0, ''); return life + 0.15;
}
/** 施放藍技能，回傳持續秒數；期間不會施放紅技能 */
function castBlue(w: World, e: Enemy, rt: BossRuntime, s: BlueSpec): number {
  const p = w.player, dmg = slamOf(w, rt), arm = LEGEND.blueArm;
  blueStart(w, e); let dur = 0;
  const haz = (kind: Hazard['kind'], x: number, y: number, r: number, t: number, delay = 0): Hazard | null => { const h = spawnHazard(w, kind, x, y, r, t, dmg, e); if (h) { h.blue = true; h.arm = arm + delay; } dur = Math.max(dur, t); return h; };
  const a0 = w.rng.angle();
  if (s.kind === 'bars') for (let i = 0; i < s.n; i++) {
    const a = a0 + (s.cross && i % 2 ? Math.PI / 2 : 0), back = LEGEND.barFrom + (s.cross ? Math.floor(i / 2) : i) * s.gap, h = haz('bar', p.x - Math.cos(a) * back, p.y - Math.sin(a) * back, s.w / 2, arm + (back + LEGEND.barFrom) / s.speed);
    if (h) { h.ang = a + Math.PI / 2; h.len = LEGEND.barLen; h.vx = Math.cos(a) * s.speed; h.vy = Math.sin(a) * s.speed; }
  } else if (s.kind === 'wave') for (let i = 0; i < s.n; i++) { const h = haz('wave', e.x, e.y, s.w / 2, arm + i * s.gap + 900 / s.speed, i * s.gap); if (h) { h.len = e.r; h.spin = s.speed; } }
  else if (s.kind === 'spin') for (let i = 0; i < s.n; i++) { const h = haz('beam', e.x, e.y, s.w / 2, arm + s.gap); if (h) { h.len = 950; h.ang = a0 + (i / s.n) * TAU; h.spin = s.speed; } }
  else for (let i = 0; i < s.n; i++) { const t = spawnTelegraph(w, 'circle', p.x, p.y, 0, s.w, 0, Math.max(0.8, 1.15 * react(w)) + i * s.gap, dmg, e); if (t) { t.blue = true; dur = Math.max(dur, t.dur); } }
  emit(w, 'sig', e.x, e.y, rt.order, 1, 0x4aa8ff, 0, '');
  return dur + 0.15;
}
// ── 錯位棱鏡：本體與虛影輪流出手 ──
const imgs: Enemy[] = [];
function mirrorShot(w: World, e: Enemy, rt: BossRuntime, k: number): void {
  imgs.length = 0; imgs.push(e); for (const q of w.enemies.live) if (q.alive && q.phantom && q.boss === e.boss) imgs.push(q);
  // 依位置排序輪流，順序不會透露本體
  imgs.sort((a, b) => a.x - b.x || a.y - b.y);
  const p = w.player, dmg = slamOf(w, rt);
  for (let i = 0; i < Math.min(3, imgs.length); i++) {
    const q = imgs[(k + i) % imgs.length], a = Math.atan2(p.y - q.y, p.x - q.x);
    spawnTelegraph(w, 'line', q.x, q.y, a, 900, 34, 0.85 * react(w) + 0.15 + i * 0.22, dmg, e);
    for (let j = -1; j <= 1; j += 2) spawnShot(w, 'orb', q.x, q.y, a + j * 0.35, 170, BOSS.shotDmg * rt.foe * rt.def.dmg, e, 8);
  }
}
function split(w: World, e: Enemy, rt: BossRuntime, L: LegendRt): void {
  const F = LEGEND_FX.prism, p = w.player, n = F.images + 1, a0 = w.rng.angle(), mine = w.rng.int(n);
  for (let i = 0; i < n; i++) {
    const a = a0 + (i / n) * TAU, x = p.x + Math.cos(a) * F.r, y = p.y + Math.sin(a) * F.r;
    if (i === mine) { L.hx = e.x = e.px = x; L.hy = e.y = e.py = y; w.grid.update(e.idx, x, y, e.r); } else spawnPhantom(w, e, x, y);
  }
  L.split = F.time; L.a = e.hp - e.maxHp * F.dmgOut; rt.skill = null; rt.gapT = 1;
  const bit = 1 << (16 + L.i), first = w.field.met & bit ? 0 : 1; w.field.met |= bit; emit(w, 'prismSplit', p.x, p.y, first);
}
/** 逆編輯者的一次封印：針對一把武器，另外每擁有 per 種武器或被動就隨機多封一個；生存與回復類被動除外 */
export function sealGear(w: World, best: WeaponInst | null): void {
  const F = LEGEND_FX.editor, until = w.time + F.dur, names: string[] = [], ok = (i: WeaponInst): boolean => (i.offUntil ?? 0) <= w.time;
  // 上一輪的封印先全部解除，再決定這一輪
  for (const i of w.weapons) if (!eaten(i)) i.offUntil = 0;
  const had = w.offT > 0; for (const p of w.passives) p.offUntil = 0; w.offT = 0;
  const seal = (i: WeaponInst): void => { i.offUntil = until; clearWeapon(w, i); names.push(weaponName(i)); };
  if (best) { best.offCd = w.time + F.again - 0.1; seal(best); }
  const pool: (WeaponInst | PassiveInst)[] = [...w.weapons.filter(ok), ...w.passives.filter((p) => !isSurvival(p.id))];
  for (let n = Math.floor((w.weapons.length + w.passives.length) / F.per); n > 0 && pool.length;) {
    const q = pool.splice(w.rng.int(pool.length), 1)[0];
    if ('def' in q) { if (w.weapons.filter(ok).length <= 1) continue; seal(q); } // 至少留一把武器能用
    else { q.offUntil = until; w.offT = until; names.push(PASSIVE_MAP[q.id].name); }
    n--;
  }
  if (had || w.offT) refreshStats(w);
  if (names.length) emit(w, 'ban', w.player.x, w.player.y, F.dur, names.length, 0, 0, names[0]);
}
/** 專屬機制，每 tick 執行 */
const SPECIAL: Partial<Record<LegendId, (w: World, e: Enemy, rt: BossRuntime, L: LegendRt, dt: number) => void>> = {
  prism(w, e, rt, L, dt) {
    if (rt.phase === 2 && L.gate === 0 && L.blueT <= 0 && !rt.skill) { L.gate = 1; split(w, e, rt, L); }
    if (L.split > 0 && ((L.split -= dt) <= 0 || e.hp < L.a)) { L.split = 0; clearPhantoms(w, e.boss); emit(w, 'prismHit', e.x, e.y - e.r, 40); }
  },
  /** 出場立刻封印對上一位首領輸出最高的武器；之後每 10 秒封印這段時間對它傷害最高的一把 */
  editor(w, _e, _rt, L, dt) {
    const F = LEGEND_FX.editor, top = (v: (i: WeaponInst) => number): WeaponInst | null => { let b = null as WeaponInst | null; for (const i of w.weapons) if (!eaten(i) && v(i) > (b ? v(b) : 0)) b = i; return b; };
    if (L.gate === 0) { L.gate = 1; L.cd = 0; sealGear(w, w.weapons.find((i) => i.id === w.lastTop && !eaten(i)) ?? top((i) => i.bossDmg) ?? top((i) => i.dmgDone)); return; }
    if ((L.cd += dt) < F.every) return;
    L.cd -= F.every;
    const best = top((i) => (w.time >= (i.offCd ?? 0) ? i.lgDmg ?? 0 : 0));
    for (const i of w.weapons) i.lgDmg = 0;
    sealGear(w, best);
  },
  tree(w, e, _rt, _L, dt) {
    const R = LEGEND_FX.root, p = w.player; if ((p.x - e.x) ** 2 + (p.y - e.y) ** 2 > R.r * R.r) return;
    w.field.root = w.time + 0.12; if (p.blinkT <= 0) drain(w, R.pct, dt);
  },
  archer(w, e, _rt, _L, dt) {
    // 面積＝畫面的一成，戰鬥期間不散去：裡面的敵人只會被沒有瞄準的攻擊碰巧打到
    const r = Math.sqrt((LEGEND_FX.night.area * 4 * w.view.hw * w.view.hh) / Math.PI), p = w.player; w.field.dark = { x: e.x, y: e.y, r };
    if (p.blinkT <= 0 && (p.x - e.x) ** 2 + (p.y - e.y) ** 2 < r * r) drain(w, LEGEND_FX.night.pct, dt);
  },
  /** 倍速照正弦平滑變化（週期以現實秒計，以目前倍速換算）；存在期間離手的投擲物一律釘在原地（見 projectileSystem） */
  hourglass(w, e, _rt, L, dt) {
    const F = LEGEND_FX.sand, f = w.field;
    if (!isGuest(w)) { L.a = (L.a + dt / (f.speed || 1)) % F.period; f.speed = (F.min + F.max) / 2 + ((F.max - F.min) / 2) * Math.sin((L.a / F.period) * TAU); }
    if (f.stop < EATEN) { f.stop = EATEN; emit(w, 'timeStop', e.x, e.y); }
  },
  /** 存在期間倒下的首領化為黑潮型態（見 loot.ts）；逐一吞噬召喚武器 */
  lighthouse(w, e, _rt, L, dt) {
    const F = LEGEND_FX.tide; w.field.tide = true;
    if ((L.cd += dt) < (L.gate ? F.eat : F.first)) return;
    L.cd = 0; L.gate = 1;
    // 沒有其他能用的武器時，留下等級最高的一把召喚武器，避免完全無法還手
    let best = null as WeaponInst | null, other = false, pick = null as WeaponInst | null;
    for (const i of w.weapons) if (!eaten(i)) { if (schoolOf(i.id) !== 'summon') { if (!i.temp) other = true; } else if (!best || i.level > best.level) best = i; }
    for (const i of w.weapons) if (!pick && !eaten(i) && schoolOf(i.id) === 'summon' && (other || i !== best)) pick = i;
    if (!pick) return;
    pick.offUntil = EATEN; clearWeapon(w, pick); emit(w, 'devour', e.x, e.y, w.player.x, w.player.y, 0, 0, weaponName(pick));
  },
};
/** 會影響玩家本人裝備與畫面的機制：與敵人目標是誰無關，暈眩與狂暴演出期間也照常 */
export function legendAura(w: World, e: Enemy, L: LegendRt, dt: number): void { const id = LEGENDS[L.i].id; if (L.fight && PERSONAL.has(id)) SPECIAL[id]?.(w, e, e.bossRt!, L, dt); }
/** 合作跟隨端：會影響自己裝備與畫面的專屬機制由自己的裝置處理 */
const PERSONAL = new Set<LegendId>(['tree', 'editor', 'archer', 'hourglass', 'lighthouse']);
export function legendPersonal(w: World, e: Enemy, rt: BossRuntime, L: LegendRt, dt: number): void { const id = LEGENDS[L.i].id; if (id === 'walker') { L.a -= dt; portals(w, dt); return; } if (L.fight && PERSONAL.has(id)) SPECIAL[id]?.(w, e, rt, L, dt); }
/** 瘟疫：每秒流失最大生命的比例，但不會直接致死 */
export function tickPlague(w: World, dt: number): void {
  const p = w.player; if (p.plagueT <= 0 || w.cheats.god) return;
  const v = Math.min(p.hp - 1, p.stats.maxHp * LEGEND_FX.plague.pct * dt); if (v > 0) { p.hp -= v; w.stats.damageTaken += v; }
}
