/** 地方傳奇的戰鬥：紅技能沿用一般首領招式，藍技能與紅技能輪流施放；各自的專屬機制在 SPECIAL。 */
import { BOSS, type SkillSpec } from '../config/bosses';
import { BOSS_PRESS } from '../config/balance';
import { LEGEND, LEGEND_FX, LEGENDS, type BlueSpec, type LegendId } from '../config/legends';
import { isVital, PASSIVE_MAP } from '../config/passives';
import { clearWeapon } from './boons';
import { hunt } from './bossAI';
import { schoolOf } from '../config/schools';
import type { BossRuntime, Enemy, Hazard, LegendRt, PassiveInst, WeaponInst } from './contracts';
import { EState } from './contracts';
import { cancelTelegraphs } from './enemyAttacks';
import { isGuest } from './coop';
import { mire } from './combat';
import { aloft, birdAct, dying, thorAct, walkerAct } from './legendAI2';
import { portals } from './voidGates';
import { arenaSpots } from './pvpLegends';
import { clearPhantoms, dropAttacks, EATEN, eaten, rootR } from './legends';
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
  if (D.id === 'thor' && thorAct(w, e, rt, L, nx, ny, d, dt, want)) return;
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
/** 不會移動的傳奇：玩家離開兩個畫面就停手等他回來；隨時間登場的輪替首領則移到玩家附近繼續打 */
function engaged(w: World, e: Enemy, rt: BossRuntime, L: LegendRt): boolean {
  if (w.pvp?.on) return true; // 決鬥場上永遠都在打
  const v = w.view, k = 2 * LEGEND.leave;
  if (Math.abs(w.player.x - e.x) <= v.hw * k && Math.abs(w.player.y - e.y) <= v.hh * k) return true;
  if (L.site >= 0) return false; // 離太遠就先停手，生命與狀態都保留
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
/** 藍技能開始：已經放出的紅色攻擊照常進行，不會被取消 */
function blueStart(w: World, e: Enemy): void {
  if (!w.field.told) { w.field.told = true; emit(w, 'blueHint', e.x, e.y); }
}
/** 錯位棱鏡分裂期間的藍技能：本體是旋轉十字，虛影也是 */
function prismBlue(w: World, e: Enemy, rt: BossRuntime): number {
  const B = LEGEND_FX.prism.beam, dmg = slamOf(w, rt), life = LEGEND.blueArm + B.dur; blueStart(w, e);
  const cast = (q: Enemy, n: number): void => { const a = w.rng.angle(), s = w.rng.next() < 0.5 ? -B.spin : B.spin; for (let i = 0; i < n; i++) { const h = spawnHazard(w, 'beam', q.x, q.y, B.w / 2, life, dmg, q); if (h) { h.blue = true; h.arm = LEGEND.blueArm; h.len = B.len; h.ang = a + (i / n) * TAU; h.spin = s; } } };
  cast(e, 4); for (const q of w.enemies.live) if (q.alive && q.phantom && q.boss === e.boss) cast(q, 4);
  emit(w, 'sig', e.x, e.y, rt.order, 1, 0x4aa8ff, 0, ''); return life + 0.15;
}
/** 場上每一位還站著的玩家（含人機）的位置 */
export function everyone(w: World): { x: number; y: number }[] {
  if (w.pvp?.on) return arenaSpots(w); const c = w.coop; if (!c) return [w.player];
  return [...(c.down ? [] : [{ s: c.side, x: (c.me ?? w.player).x, y: (c.me ?? w.player).y }]), ...w.mates.filter((m) => !m.down).map((m) => ({ s: m.side, x: m.x, y: m.y }))].sort((a, b) => a.s - b.s);
}
/** 去掉站在一起的人 */
const spread = (l: readonly { x: number; y: number }[]): { x: number; y: number }[] => { const o: { x: number; y: number }[] = []; for (const q of l) if (!o.some((k) => (k.x - q.x) ** 2 + (k.y - q.y) ** 2 < LEGEND.barNear ** 2)) o.push(q); return o; };
/** 靠近傳奇就失血：錯位棱鏡分裂時本體與虛影都有，不會洩漏哪個是真的 */
export const nearHurts = (e: Enemy): boolean => { const id = e.bossRt?.def.id; return id !== 'walker' && id !== 'tree' && id !== 'archer' && !e.tide && e.bossRt?.lg?.fight !== false; };
export function legendNear(w: World, src: World, e: Enemy, dt: number): void {
  if (!nearHurts(e) || dying(e) || aloft(e)) return; const p = w.player, N = LEGEND.near, hit = (q: Enemy): boolean => (p.x - q.x) ** 2 + (p.y - q.y) ** 2 < N.r * N.r; if (p.blinkT > 0) return;
  let on = hit(e); if (!on && (e.bossRt?.lg?.split ?? 0) > 0) for (const q of src.enemies.live) if (q.alive && q.phantom && q.boss === e.boss && hit(q)) { on = true; break; } if (on) mire(w, N.pct, dt);
}
/** 施放藍技能，回傳持續秒數；期間不會施放紅技能 */
function castBlue(w: World, e: Enemy, rt: BossRuntime, s: BlueSpec): number {
  const p = w.player, dmg = slamOf(w, rt), arm = LEGEND.blueArm;
  blueStart(w, e); let dur = 0;
  const haz = (kind: Hazard['kind'], x: number, y: number, r: number, t: number, delay = 0): Hazard | null => { const h = spawnHazard(w, kind, x, y, r, t, dmg, e); if (h) { h.blue = true; h.arm = arm + delay; } dur = Math.max(dur, t); return h; };
  const a0 = w.rng.angle();
  // 移動長條：同一時間對每一位玩家各放一組（角度相同，站在一起的只放一次）
  if (s.kind === 'bars') for (const q of spread(everyone(w))) for (let i = 0; i < s.n; i++) {
    const a = a0 + (s.cross && i % 2 ? Math.PI / 2 : 0), back = LEGEND.barFrom + (s.cross ? Math.floor(i / 2) : i) * s.gap, h = haz('bar', q.x - Math.cos(a) * back, q.y - Math.sin(a) * back, s.w / 2, arm + (back + LEGEND.barFrom) / s.speed);
    if (h) { h.ang = a + Math.PI / 2; h.len = LEGEND.barLen; h.vx = Math.cos(a) * s.speed; h.vy = Math.sin(a) * s.speed; }
  } else if (s.kind === 'wave') for (let i = 0; i < s.n; i++) { const h = haz('wave', e.x, e.y, s.w / 2, arm + i * s.gap + 900 / s.speed, i * s.gap); if (h) { h.dur = arm + i * s.gap + LEGEND.waveFar / s.speed; h.len = e.r; h.spin = s.speed; } }
  else if (s.kind === 'spin') for (let i = 0; i < s.n; i++) { const h = haz('beam', e.x, e.y, s.w / 2, arm + s.gap); if (h) { h.len = LEGEND.beamLen; h.ang = a0 + (i / s.n) * TAU; h.spin = s.speed; } }
  else for (let i = 0; i < s.n; i++) { const t = spawnTelegraph(w, 'circle', p.x, p.y, 0, s.w, 0, LEGEND.fill, dmg, e); if (t) { t.blue = true; t.t = -i * s.gap; dur = Math.max(dur, t.dur + i * s.gap); } } // 由小圓往外灌滿，滿的那一刻才判定有沒有在移動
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
/** 封印的共同步驟：回傳封了哪些 */
function lockGear(w: World, list: readonly (WeaponInst | PassiveInst)[], dur: number, law = 0): string[] {
  const until = w.time + dur, names: string[] = [];
  for (const q of list) { q.offUntil = Math.max(q.offUntil ?? 0, until); if ('def' in q) { clearWeapon(w, q); names.push(weaponName(q)); } else { w.offT = Math.max(w.offT, until); names.push(PASSIVE_MAP[q.id].name); } }
  if (names.length) { refreshStats(w); emit(w, 'ban', w.player.x, w.player.y, dur, names.length, law, 0, names[0]); } return names;
}
const draw = <T>(w: World, pool: T[], n: number, out: T[]): void => { for (; n > 0 && pool.length; n--) out.push(pool.splice(w.rng.int(pool.length), 1)[0]); };
/** 逆編輯者的一次封印：對王輸出最高的一把必封（沒有輸出就取第一把），另外再封 1／per 的武器與 1／per 的被動，各自向上取整。復活與提升生命上限的被動除外 */
export function sealGear(w: World, best: WeaponInst | null): void {
  const F = LEGEND_FX.editor, all = w.weapons.filter((i) => !eaten(i)), own = w.passives.filter((p) => !eaten(p)), out: (WeaponInst | PassiveInst)[] = [];
  // 上一輪的封印先全部解除，再決定這一輪（五大法則的封印時間較長，不受影響）
  for (const q of [...all, ...own]) if ((q.offUntil ?? 0) <= w.time + F.dur) q.offUntil = 0; const had = w.offT > 0; w.offT = Math.max(0, ...own.map((p) => p.offUntil ?? 0));
  best ??= all[0] ?? null; if (best) { out.push(best); draw(w, all.filter((i) => i !== best), Math.ceil(all.length / F.per), out); }
  draw(w, own.filter((p) => !isVital(p.id)), Math.ceil(own.length / F.per), out);
  if (!lockGear(w, out, F.dur).length && had) refreshStats(w);
}
/** 五大法則：隨機禁用 1／per 的武器與 1／per 的被動（守護類被動除外） */
export function lawSeal(w: World, per: number, dur: number): void {
  const ws = w.weapons.filter((i) => !eaten(i)), ps = w.passives.filter((p) => !eaten(p) && schoolOf(p.id) !== 'guard'), out: (WeaponInst | PassiveInst)[] = [], a = Math.ceil(ws.length / per), b = Math.ceil(ps.length / per);
  draw(w, ws, a, out); draw(w, ps, b, out); lockGear(w, out, dur, 1);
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
    if (L.gate === 0) { L.gate = 1; L.cd = 0; sealGear(w, w.weapons.find((i) => i.id === w.lastTop && !eaten(i)) ?? top((i) => i.bossDmg)); return; }
    if ((L.cd += dt) < F.every) return;
    L.cd -= F.every;
    const best = top((i) => i.lgDmg ?? 0);
    for (const i of w.weapons) i.lgDmg = 0;
    sealGear(w, best);
  },
  tree(w, e, _rt, _L, dt) {
    const p = w.player; if (p.blinkT <= 0 && (p.x - e.x) ** 2 + (p.y - e.y) ** 2 < rootR(w, e) ** 2) mire(w, LEGEND_FX.root.pct, dt);
  },
  archer(w, e, _rt, _L, dt) {
    // 面積＝畫面的一成，戰鬥期間不散去：裡面的敵人只會被沒有瞄準的攻擊碰巧打到
    const r = Math.max(LEGEND.near.r, Math.sqrt((LEGEND_FX.night.area * 4 * w.view.hw * w.view.hh) / Math.PI)), p = w.player; w.field.dark = { x: e.x, y: e.y, r };
    if (p.blinkT <= 0 && (p.x - e.x) ** 2 + (p.y - e.y) ** 2 < r * r) mire(w, LEGEND_FX.night.pct, dt);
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
export function legendAura(w: World, e: Enemy, L: LegendRt, dt: number): void { const id = LEGENDS[L.i].id; if (!L.fight) return; legendNear(w, w, e, dt); if (PERSONAL.has(id)) SPECIAL[id]?.(w, e, e.bossRt!, L, dt); }
/** 合作跟隨端：會影響自己裝備與畫面的專屬機制由自己的裝置處理 */
const PERSONAL = new Set<LegendId>(['tree', 'editor', 'archer', 'hourglass', 'lighthouse']);
export function legendPersonal(w: World, e: Enemy, rt: BossRuntime, L: LegendRt, dt: number): void { const id = LEGENDS[L.i].id; if (id === 'walker') { L.a -= dt; portals(w, dt); return; } if (aloft(e)) L.a -= dt; if (L.fight) legendNear(w, w, e, dt); if (L.fight && PERSONAL.has(id)) SPECIAL[id]?.(w, e, rt, L, dt); }
/** 瘟疫：每秒流失最大生命的比例，但不會直接致死 */
export function tickPlague(w: World, dt: number): void {
  const p = w.player; if (p.plagueT <= 0 || w.cheats.god) return;
  const v = Math.min(p.hp - 1, p.stats.maxHp * LEGEND_FX.plague.pct * dt); if (v > 0) { p.hp -= v; w.stats.damageTaken += v; }
}
