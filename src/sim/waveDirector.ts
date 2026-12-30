/** 無盡波次導演：預算產怪、軟上限密度轉換、首領節奏、舊王降格生成。 */
import { CAPS, ENEMY } from '../config/balance';
import { bossName, tailOf, TWIN } from '../config/bosses';
import { ENEMIES, type EnemyId } from '../config/enemies';
import { COOP } from '../config/coop';
import { WAVES } from '../config/waves';
import type { EnemyRole } from './contracts';
import { clamp, TAU } from './math';
import { attractAll, attractChests } from './pickupsSystem';
import { capOf, spawnScale } from './coop';
import { gather, onScreen } from './coopHost';
import { spawnTwins, twinPartner } from './twins';
import { foeSpawnRate } from './threat';
import { spawnBoss, spawnEnemy } from './spawn';
import { emit, minutes, type World } from './world';

export const spawnPos = { x: 0, y: 0, ok: false };
/** 視野矩形外擴緩衝帶上取點；重試 N 次避開牆，最後回退至安全環。合作時沿著同一方向再往外推，直到離開每位隊員的畫面 */
export function pickSpawnPos(w: World, r: number, forcedAng = -1): void {
  const p = w.player, hw = w.view.hw + ENEMY.spawnPad + r, hh = w.view.hh + ENEMY.spawnPad + r, seen = (x: number, y: number): boolean => w.coop !== null && onScreen(w, x, y, COOP.spawnPad + r);
  const put = (c: number, s: number, t: number): boolean => { for (let n = 0; n < 40 && seen(p.x + c * t, p.y + s * t); n++) t += 90; spawnPos.x = p.x + c * t; spawnPos.y = p.y + s * t; return !w.map.hitsObstacle(spawnPos.x, spawnPos.y, r + 2) && !seen(spawnPos.x, spawnPos.y); };
  for (let k = 0; k <= ENEMY.spawnRetries; k++) {
    const a = forcedAng >= 0 && k === 0 ? forcedAng : w.rng.angle(), c = Math.cos(a), s = Math.sin(a);
    if (put(c, s, Math.min(hw / Math.max(1e-4, Math.abs(c)), hh / Math.max(1e-4, Math.abs(s))))) { spawnPos.ok = true; return; }
  }
  const R = Math.hypot(hw, hh);
  for (let ring = 0; ring < 6; ring++) for (let i = 0; i < 24; i++) {
    const a = (i / 24) * TAU; if (put(Math.cos(a), Math.sin(a), R + ring * 40)) { spawnPos.ok = true; return; }
  }
  spawnPos.ok = false;
}
/** 結界內的裂隙位置：離玩家遠一點 */
function riftPos(w: World): void {
  const L = w.field.lock!, p = w.player; let far = -1;
  for (let i = 0; i < 6; i++) { const x = L.x + w.rng.range(-0.75, 0.75) * L.hw, y = L.y + w.rng.range(-0.7, 0.7) * L.hh, d = (x - p.x) ** 2 + (y - p.y) ** 2; if (d > far) { far = d; spawnPos.x = x; spawnPos.y = y; } }
  spawnPos.ok = true;
}
export function initWaves(w: World): void {
  const v = w.wave;
  v.nextBoss = WAVES.firstBoss; v.nextHeavy = WAVES.heavyFirst; v.nextSurge = WAVES.surge.first; v.nextExElite = 0; v.budget = WAVES.startBurst;
}
export function rollKind(w: World, m: number): EnemyId {
  let sum = 0;
  const wt = (x: (typeof WAVES.mix)[number]): number => {
    if (m < x.from) return 0;
    if (x.id === 'archer' && w.wave.archers >= WAVES.maxArchers) return 0;
    if (x.id === 'cavalry' && w.wave.cavalry >= WAVES.maxCavalry) return 0;
    return clamp(x.base + x.perMin * (m - x.from), x.min, x.max);
  };
  for (const x of WAVES.mix) sum += wt(x);
  let r = w.rng.next() * sum;
  for (const x of WAVES.mix) if ((r -= wt(x)) < 0) return x.id;
  return 'serf';
}
/** 目前已登場之最新首領序號 k_now 與已擊敗首領 k_old 的落差 */
function exPool(w: World, lagMin: number, lagMax: number, out: number[]): number[] {
  const now = w.wave.bossOrder - 1;
  out.length = 0;
  for (const k of w.wave.defeated) if (now - k >= lagMin && now - k <= lagMax && tailOf(k) < 0) out.push(k); // 輪替傳奇不會降格
  return out;
}
const poolBuf: number[] = [];
function announce(w: World, k: number, grunt: boolean): void {
  const key = k * 2 + (grunt ? 1 : 0), nm = bossName(k);
  if (w.wave.announced.has(key)) return;
  w.wave.announced.add(key);
  emit(w, 'exBoss', 0, 0, k, grunt ? 1 : 0, 0, 0, grunt ? `曾經的強敵『${nm}』，如今已淪為你的刀下雜兵！` : `『${nm}』失去王座，以舊王菁英之姿重返戰場`);
}
/** 溢出預算轉為新怪的額外份量（守恆：攜帶多少就扣多少） */
function takeDensity(w: World, cost: number): number {
  const v = w.wave, carry = Math.min(CAPS.densityCarryMax, v.overflow / CAPS.densitySpread);
  v.overflow = Math.max(0, v.overflow - carry * cost);
  v.density += (carry - v.density) * 0.05;
  return carry;
}
function spawnOne(w: World, id: EnemyId, role: EnemyRole, boss = -1, ang = -1): boolean {
  const d = ENEMIES[id];
  pickSpawnPos(w, role === 'normal' ? d.r : 30, ang);
  if (!spawnPos.ok) return false;
  return !!spawnEnemy(w, id, spawnPos.x, spawnPos.y, role, takeDensity(w, d.cost), boss);
}
export function updateWaves(w: World, dt: number): void {
  if (w.cheats.noSpawn) return;
  const v = w.wave, m = minutes(w), t = w.time, rate = foeSpawnRate(w) * spawnScale(w);
  const cap = capOf(w), room = (): number => cap - w.enemies.count;
  // ── 首領
  // 停用：倒數暫停，重新開啟後接著算
  if (w.cheats.noBoss) { v.nextBoss += dt; v.vacT = 0; v.lastBossAt += dt; }
  const twin = twinPartner(v.bossOrder), need = twin >= 0 ? 2 : 1;
  if (!v.vacT && t >= v.nextBoss - WAVES.vacuum && (v.bossesAlive + need <= WAVES.maxBosses || t + WAVES.vacuum - v.lastBossAt >= WAVES.bossMax)) { v.vacT = t; if (!w.field.lock) attractAll(w); emit(w, 'vacuum', w.player.x, w.player.y); }
  if (v.vacT > 0 && t >= v.nextBoss && t >= v.vacT + WAVES.vacuum) {
    if (w.coop) gather(w);
    pickSpawnPos(w, 50);
    if (w.field.lock) riftPos(w);
    const k = v.bossOrder, x = spawnPos.x, y = spawnPos.y;
    let ok: boolean;
    if (twin >= 0) { if (w.field.lock) riftPos(w); else pickSpawnPos(w, 50, (Math.atan2(w.player.y - y, w.player.x - x) + TAU) % TAU); ok = spawnTwins(w, k, x, y, spawnPos.x, spawnPos.y); } else ok = !!spawnBoss(w, k, x, y);
    if (ok) {
      if (w.field.lock) { emit(w, 'rift', x, y); if (twin >= 0) emit(w, 'rift', spawnPos.x, spawnPos.y); } else if (!w.coop) attractChests(w);
      v.bossOrder += need; v.lastBossAt = t; v.vacT = 0; for (let i = 0; i < need; i++) w.stats.bossTimes.push(t);
      v.nextBoss = t + clamp((w.diff.bossEvery + w.rng.range(-WAVES.bossJitter, WAVES.bossJitter)) * (twin >= 0 ? TWIN.gapMul : 1), 60, WAVES.bossMax);
      emit(w, 'bossSpawn', x, y, k, twin >= 0 ? 1 : 0, 0, 0, twin >= 0 ? `${bossName(k)}＆${bossName(twin)}` : bossName(k));
    }
  }
  // 空間行者的結界：外面不再產怪，只有首領會從裂隙進來
  if (w.field.lock) return;
  // ── 常規預算
  if (room() > 0) v.budget += rate * dt; else v.overflow += rate * dt;
  v.budget = Math.min(v.budget, 60);
  let n = 0;
  while (v.budget >= 1 && n < WAVES.spawnBatchMax && room() > 0) {
    n++;
    const X = WAVES.exGrunt, cyc = Math.max(0, v.bossOrder - X.lag);
    const ex = exPool(w, X.lag, 1e9, poolBuf);
    if (ex.length && w.rng.chance(Math.min(X.max, X.chance + X.chancePerCycle * cyc * 0.2) / X.clusterMin)) {
      const k = ex[w.rng.int(ex.length)], c = X.clusterMin + w.rng.int(X.clusterMax - X.clusterMin + 1), a = w.rng.angle();
      for (let i = 0; i < c && room() > 0; i++) if (spawnOne(w, 'serf', 'exGrunt', k, (a + (i - c / 2) * 0.08 + TAU) % TAU)) w.stats.exGruntSpawned++;
      v.budget -= c * 1.6; announce(w, k, true);
      continue;
    }
    const id = rollKind(w, m), cost = ENEMIES[id].cost;
    const elite = id !== 'heavy' && w.rng.chance(Math.min(WAVES.eliteChanceMax, WAVES.eliteChance + WAVES.eliteChancePerMin * m + v.density * 0.004));
    spawnOne(w, id, elite ? 'elite' : 'normal');
    v.budget -= cost * (elite ? 3 : 1);
  }
  // ── 重甲菁英（保底寶箱來源）
  if (t >= v.nextHeavy) { v.nextHeavy = t + WAVES.heavyEvery; if (room() > 0) spawnOne(w, 'heavy', 'normal'); }
  // ── 潮湧包圍
  if (t >= v.nextSurge) {
    const S = WAVES.surge, c = Math.min(S.max, Math.round(S.base + S.perMin * m)), a0 = w.rng.angle();
    v.nextSurge = t + S.every;
    for (let i = 0; i < c && room() > 0; i++) spawnOne(w, m > 1 && i % 3 === 0 ? 'goblin' : 'serf', 'normal', -1, (a0 + (i / c) * TAU) % TAU);
  }
  // ── 舊王菁英編隊
  const E = WAVES.exElite;
  if (v.bossOrder > E.lag && t >= v.nextExElite) {
    let pool = exPool(w, E.lag, WAVES.exGrunt.lag - 1, poolBuf);
    if (!pool.length) pool = exPool(w, E.lag, 1e9, poolBuf);
    v.nextExElite = t + E.every;
    if (pool.length) {
      const k = pool[w.rng.int(pool.length)], c = E.min + w.rng.int(E.max - E.min + 1), a = w.rng.angle();
      for (let i = 0; i < c && w.enemies.count < cap + CAPS.eventSlack; i++) if (spawnOne(w, 'heavy', 'exElite', k, (a + i * 0.12) % TAU)) w.stats.exEliteSpawned++;
      announce(w, k, false);
    }
  }
}
/** 除錯：跳轉分鐘。跳過的首領視為已擊敗，以便驗證降格梯隊 */
export function jumpToMinute(w: World, min: number): void {
  const t = Math.max(0, min) * 60, v = w.wave;
  if (t > w.time) {
    let due = Math.max(v.bossOrder, t < WAVES.firstBoss ? 0 : Math.floor((t - WAVES.firstBoss) / w.diff.bossEvery) + 1);
    if (due > 0 && due > v.bossOrder && twinPartner(due - 1) >= 0) due--; // 不從雙生組中間切開
    for (let k = v.bossOrder; k < due; k++) v.defeated.push(k);
    v.bossOrder = due;
  }
  w.time = t; v.nextBoss = t + 8; v.nextSurge = t + 6; v.nextHeavy = t + 10; v.nextExElite = t + 4; v.lastBossAt = t; v.nextChest = 0; v.vacT = 0;
}
export const exUnlocked = (w: World): number => w.wave.defeated.filter((k) => w.wave.bossOrder - 1 - k >= WAVES.exGrunt.lag).length;
