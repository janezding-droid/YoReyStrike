/** 固定步長引擎：組裝各系統、凍結規則、頓幀、快照。 */
import { FIXED_DT, MAX_FRAME_DT } from '../config/balance';
import { DIFFICULTY_MAP, type DifficultyId } from '../config/difficulty';
import type { WeaponId } from '../config/weapons';
import { COOP } from '../config/coop';
import type { SimInput, WorldSnapshot } from './contracts';
import { updateEnemies } from './enemyAI';
import { updateHazards, updateShots, updateTelegraphs } from './enemyAttacks';
import { heal, tickStatus } from './combat';
import { updatePvp } from './pvp';
import { updateDuel } from './pvpDuel';
import { xpToNextLevel } from './math';
import { updatePlayer } from './movement';
import { updatePickups } from './pickupsSystem';
import { updateProjectiles } from './projectileSystem';
import { grantWeapon, refreshStats, settlePhase } from './progression';
import { initWaves, updateWaves } from './waveDirector';
import { updateRunes } from './runes';
import { tickPlague } from './legendAI';
import { coolPlague, updateLegends } from './legends';
import { updateTwins } from './twins';
import { idle, updateCoop } from './coop';
import { guestCollect, guestEnemies } from './coopGuest';
import { collect, eligible, hostLegends, hostWaves, syncBodies } from './coopHost';
import { mateGhosts } from './coopGhost';
import { updateLaws } from './laws';
import { localPlates } from './plates';
import { updateSchools } from './schools';
import { updateWeapons } from './weaponsSystem';
import { bossCount, createWorldState, DEFAULT_START, type World } from './world';
import { updateZones } from './zoneSystem';

export function createWorld(seed: number, start: WeaponId = DEFAULT_START, diff: DifficultyId = 'ultra'): World {
  const w = createWorldState(seed, DIFFICULTY_MAP[diff]);
  w.xpNext = xpToNextLevel(1);
  refreshStats(w);
  grantWeapon(w, start);
  initWaves(w);
  return w;
}
/** 真人都在暫停或選牌（只剩人機能動）：一樣凍結；有真人倒下時照常進行，讓人機去救 */
const allHold = (w: World): boolean => { const C = w.coop!; return !C.down && C.hold && w.mates.every((m) => m.bot || (m.hold && !m.down)); };
/** 推進一個固定 tick；非 playing 狀態一律凍結 */
export function step(w: World, input: SimInput): void {
  if (w.phase === 'gameover' || (w.phase !== 'playing' && !w.coop)) return;
  const dt = FIXED_DT, C = w.coop, n0 = w.evN;
  // 合作：沒有任何人能行動時整個戰場凍結
  if (w.pvp) w.hitStop = 0; // 多人模式沒有頓幀
  if (C) { if (C.lead) C.frozen = !eligible(w).length || allHold(w); w.hitStop = 0; if (C.frozen) { w.dt = dt; updateCoop(w, dt); input.blink = false; return; } }
  w.dt = dt; w.tick++; w.time = w.time + dt; w.depth = 0;
  w.input.mx = input.mx; w.input.my = input.my; w.input.aim = input.aim; w.input.ax = input.ax; w.input.ay = input.ay;
  if (input.blink) { input.blink = false; w.input.blink = true; }
  // 合作：倒下、暫停、選牌時不移動也不出手，但戰場照常進行
  const rest = idle(w) || (!!w.pvp?.on && w.pvp.hp <= 0); if (rest) { w.player.px = w.player.x; w.player.py = w.player.y; w.player.moving = false; w.input.blink = false; } else updatePlayer(w, w.input, dt);
  if (C) updateCoop(w, dt); let a0 = 0, a1 = 0;
  if (w.pvp) { updatePvp(w, dt); updateDuel(w, dt); }
  // 決鬥場內：獵場整個凍結，等人回來再繼續
  if (C) {
    updateRunes(w, dt); if (!rest) tickPlague(w, dt); coolPlague(w, dt);
    updateLaws(w, dt);
    if (C.lead) { syncBodies(w); hostWaves(w, dt, updateWaves); updateTwins(w, dt); hostLegends(w, dt); a0 = w.evN; updateEnemies(w, dt); a1 = w.evN; } else { w.map.scan(w.player.x, w.player.y, w.mates); localPlates(w); guestEnemies(w, dt); }
  } else if (!w.pvp?.on) { updateWaves(w, dt); updateTwins(w, dt); updateRunes(w, dt); updateLegends(w, dt); tickPlague(w, dt); updateEnemies(w, dt); } else for (const e of w.enemies.live) if (e.alive && e.rival >= 0) tickStatus(w, e, dt);
  updateTelegraphs(w, dt);
  updateShots(w, dt);
  updateHazards(w, dt);
  const p = w.player, s = w.stats;
  if (!rest) {
    updateWeapons(w, dt);
    updateProjectiles(w, dt);
    updateZones(w, dt);
    updateSchools(w);
    updatePickups(w, dt);
    heal(w, (p.stats.regenFlat + p.stats.regenPct * p.stats.maxHp + (C && !w.pvp ? COOP.regen : 0)) * dt, true);
  }
  if (C) { mateGhosts(w, dt); if (C.lead) collect(w, n0, a0, a1); else guestCollect(w); }
  if (w.executeStopT > 0) w.executeStopT -= dt;
  if (bossCount(w) > 0) s.bossTime += dt;
  sweep(w);
  if (!C?.down && !C?.hold) settlePhase(w);
}
function sweep(w: World): void {
  w.enemies.sweep((e) => { w.grid.remove(e.idx); e.bossRt = null; e.burnSrc = e.poisonSrc = e.bleedSrc = e.shoveSrc = null; });
  w.projectiles.sweep(); w.zones.sweep(); w.telegraphs.sweep(); w.hazards.sweep(); w.pickups.sweep();
  w.shots.sweep((x) => w.shotGrid.remove(x.idx));
  w.gems.sweep((g) => w.gemGrid.remove(g.idx));
}

/** 即時驅動器：把 rAF 的 frameDt 轉成整數個固定 tick */
export class Engine {
  acc = 0;
  simMs = 0;
  ticks = 0;
  /** 每個 tick 執行前呼叫（觀看功能記錄操作用） */
  onStep: ((i: SimInput) => void) | null = null;
  constructor(public world: World) {}
  /** 渲染內插係數 0..1 */
  get alpha(): number { return Math.min(1, this.acc / FIXED_DT); }
  reset(w: World): void { this.world = w; this.acc = 0; }
  advance(frameDt: number, input: SimInput, scale = 1): void {
    const w = this.world;
    this.ticks = 0;
    const run = (): boolean => w.phase === 'playing' || (w.coop !== null && w.phase !== 'gameover');
    if (!run()) { this.acc = 0; this.simMs = 0; return; }
    let dt = Math.min(MAX_FRAME_DT, Math.max(0, Number.isFinite(frameDt) ? frameDt : 0));
    if (w.hitStop > 0) { const u = Math.min(w.hitStop, dt); w.hitStop -= u; dt -= u; }
    this.acc += dt * scale;
    while (this.acc >= FIXED_DT && run()) { this.onStep?.(input); step(w, input); this.acc -= FIXED_DT; this.ticks++; if (w.hitStop > 0 && scale <= 1) break; }
    if (!run()) this.acc = 0;
  }
}
/** 狀態雜湊：determinism 測試與除錯用 */
export function snapshot(w: World): WorldSnapshot {
  let h = 17;
  const mix = (v: number): void => { h = (Math.imul(h, 31) + Math.round(v * 1000)) | 0; };
  for (const e of w.enemies.live) { mix(e.x); mix(e.y); mix(e.hp); }
  for (const p of w.projectiles.live) { mix(p.x); mix(p.y); }
  for (const g of w.gems.live) mix(g.value);
  return { tick: w.tick, time: w.time, x: w.player.x, y: w.player.y, hp: w.player.hp, level: w.level, xp: w.xp, kills: w.stats.kills, enemies: w.enemies.count, rng: w.rng.state, hash: h };
}
