/**
 * 在本機重現其他玩家的武器：每位玩家一個小世界，用同一套武器程式碼與他真正的裝備、等級、位置、面向。
 * 對戰時小世界裡的敵人就是本機玩家與其他人的身體，劍氣砍到就是砍到；合作時共用本機的敵人，只有畫面。
 */
import { PASSIVE_MAP, type PassiveId } from '../config/passives';
import { PVP } from '../config/pvp';
import type { SchoolId } from '../config/schools';
import { WEAPON_MAP, type WeaponId } from '../config/weapons';
import { clearWeapon } from './boons';
import { setMute, tickStatus } from './combat';
import type { Enemy } from './contracts';
import { updateProjectiles } from './projectileSystem';
import { newWeapon, refreshStats } from './progression';
import { newPvp } from './pvp';
import { loadParse } from './pvpRules';
import { updateSchools } from './schools';
import { spawnRivalBody } from './spawn';
import { updateWeapons } from './weaponsSystem';
import { createWorldState, type World } from './world';
import { updateZones } from './zoneSystem';

export interface Ghost { side: number; w: World; load: string; /** 正在重現（在場且站著） */ on: boolean }
export function newGhost(w: World, side: number, mode: 1 | 2, load: string): Ghost {
  const g = createWorldState((w.seed ^ Math.imul(side + 1, 0x9e3779b1)) >>> 0, w.diff, true); g.map = w.map; g.fx = w.fx; g.ghost = mode;
  if (mode === 1) { g.pvp = newPvp(side, w.pvp?.n ?? 2, w.pvp?.mode); g.pvp.on = true; } else { g.enemies = w.enemies; g.grid = w.grid; g.team = w.team; }
  const G: Ghost = { side, w: g, load: '-', on: true }; loadGhost(G, load); return G;
}
/** 換上他目前的裝備；沒變就不動 */
export function loadGhost(G: Ghost, load: string): void {
  if (G.load === load) return; G.load = load; const g = G.w, L = loadParse(load), ws = L.w.filter((x) => x.id in WEAPON_MAP);
  for (let k = g.weapons.length - 1; k >= 0; k--) if (!ws.some((x) => x.id === g.weapons[k].id)) { clearWeapon(g, g.weapons[k]); g.weapons.splice(k, 1); }
  g.weapons = ws.map((x) => { const i = g.weapons.find((q) => q.id === x.id) ?? newWeapon(g, x.id as WeaponId); if (i.evolved !== x.evo) clearWeapon(g, i); i.level = x.lv; i.evolved = x.evo; return i; });
  g.passives = L.p.filter((x) => x.id in PASSIVE_MAP).map((x) => ({ id: x.id as PassiveId, level: x.lv })); g.blessings = new Map(L.b.map((x) => [x.id, x.lv])); g.level = L.lv; g.fxPick = (L.fx || null) as SchoolId | null; refreshStats(g); g.player.hp = g.player.stats.maxHp;
}
export function poseGhost(G: Ghost, x: number, y: number, f: number, moving: boolean, hw: number, hh: number, dt: number): void {
  const g = G.w, p = g.player, far = Math.hypot(x - p.x, y - p.y) > 260; p.px = far ? x : p.x; p.py = far ? y : p.y; p.x = x; p.y = y; p.fx = Math.cos(f); p.fy = Math.sin(f); p.moving = moving; g.view.hw = hw; g.view.hh = hh; g.dt = dt;
  if (far) for (const c of g.companions) { c.x = c.px = x; c.y = c.py = y; c.targetIdx = -1; c.state = 0; }
}
/** 冷卻回報超過這個值＝那把武器正被封印或吞噬 */
const SEALED = 90;
/** 出手節奏跟著本人：差太多才校正，避免抖動 */
export function syncCd(G: Ghost, cds: readonly number[]): void { G.w.weapons.forEach((i, k) => { const v = cds[k]; if (v === undefined) return; if (v > SEALED) { if ((i.offUntil ?? 0) <= G.w.time) clearWeapon(G.w, i); i.offUntil = G.w.time + 1; return; } i.offUntil = 0; if (Math.abs(i.cdT - v) > PVP.cdSync) i.cdT = v; }); }
/** 小世界裡某座位的身體：沒有就生成 */
export function ghostBody(G: Ghost, side: number, x: number, y: number, vx: number, vy: number, dt: number): Enemy | null {
  const g = G.w; let e: Enemy | null = null; for (const q of g.enemies.live) if (q.alive && q.rival === side) e = q;
  e ??= spawnRivalBody(g, side, x, y); if (!e) return null; e.px = e.x; e.py = e.y; e.x = x; e.y = y; e.vx = vx; e.vy = vy; e.kbx = e.kby = 0; e.hp = e.maxHp; g.grid.update(e.idx, x, y, e.r); tickStatus(g, e, dt); return e;
}
export function dropBody(G: Ghost, side: number): void { for (const q of G.w.enemies.live) if (q.rival === side) q.alive = false; }
export function stepGhost(G: Ghost, dt: number): void {
  const g = G.w; g.dt = dt; g.tick++; g.time += dt; g.depth = 0; const vis = g.ghost === 2; if (vis) setMute(true);
  try { updateWeapons(g, dt); updateProjectiles(g, dt); updateZones(g, dt); updateSchools(g); } finally { if (vis) setMute(false); }
  if (!vis) g.enemies.sweep((e) => g.grid.remove(e.idx)); g.projectiles.sweep(); g.zones.sweep(); g.shots.sweep(); g.telegraphs.sweep(); g.hazards.sweep(); g.pickups.sweep(); g.gems.sweep();
}
