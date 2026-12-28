import { describe, expect, it } from 'vitest';
import { BLINK, LEVELUP, MAP } from '../src/config/balance';
import { RUNE_KINDS } from '../src/config/biomes';
import { BOSS, BOSSES } from '../src/config/bosses';
import { LEGEND, LEGEND_FX } from '../src/config/legends';
import { Motion } from '../src/sim/contracts';
import { hurtPlayer } from '../src/sim/combat';
import { createWorld, step } from '../src/sim/engine';
import { segHitsBox, WorldMap } from '../src/sim/mapGen';
import { blink } from '../src/sim/movement';
import { addXp, candidates, grantPassive, grantWeapon, itemLevel, ratioGoal, ratioItems, settlePhase } from '../src/sim/progression';
import { breakRune, circleHit, circleTick } from '../src/sim/runes';
import { spawnBoss, spawnEnemy, spawnHazard, spawnProjectile, spawnShot, spawnTelegraph } from '../src/sim/spawn';
import { dropPickup } from '../src/sim/loot';
import type { World } from '../src/sim/world';

const still = { mx: 0, my: 0, aim: false, ax: 1, ay: 0 }, walk = { ...still, mx: 1 };
const quiet = (seed = 7): World => { const w = createWorld(seed, 'knight_sword', 'normal'); w.cheats.noSpawn = true; w.cheats.god = true; w.weapons.length = 0; return w; };
const run = (w: World, s: number, inp = still, each?: () => void): void => { for (let i = 0; i < s * 60; i++) { w.evN = 0; step(w, inp); each?.(); w.phase = 'playing'; w.pendingLevels = 0; w.chestQueue = 0; } };
const clear = (w: World): void => { for (let cy = -4; cy < 5; cy++) for (let cx = -4; cx < 5; cx++) w.map.chunk(cx, cy).obstacles.length = 0; };
const wall = (w: World, x: number, y: number): void => { w.map.chunk(Math.floor(x / 512), Math.floor(y / 512)).obstacles.push({ x, y, hw: 18, hh: 18, kind: 'pillar', v: 0 }); };

describe('地圖', () => {
  it('出生點旁必有一顆符文石與兩座封印地，連線穿過出生畫面；連線上沒有石頭與樹', () => {
    let cut = 0;
    for (let seed = 1; seed < 80; seed++) {
      const m = new WorldMap(seed), R = 2.2 * MAP.chunk, runes: number[] = [];
      for (let cy = -3; cy < 4; cy++) for (let cx = -3; cx < 4; cx++) for (const k of m.chunk(cx, cy).crates) if (k.kind === 'shrine') runes.push(Math.hypot(k.x, k.y));
      expect(Math.min(...runes)).toBeLessThan(R); expect(Math.min(...m.sites.map((s) => Math.hypot(s.x, s.y)))).toBeLessThan(R);
      expect(m.links.some((l) => segHitsBox(l, { x: 0, y: 0, hw: 60, hh: 60 }, 0))).toBe(true);
      for (const l of m.links.filter((q) => segHitsBox(q, { x: 0, y: 0, hw: 3000, hh: 3000 }, 0))) {
        const n = Math.ceil(Math.hypot(l.bx - l.ax, l.by - l.ay) / 200);
        for (let i = 0; i <= n; i++) { const x = l.ax + ((l.bx - l.ax) * i) / n, y = l.ay + ((l.by - l.ay) * i) / n; if (Math.hypot(x, y) > 4000) continue; for (const o of m.chunk(Math.floor(x / 512), Math.floor(y / 512)).obstacles) expect(segHitsBox(l, o, LEGEND.linkClear - 1)).toBe(false); cut++; }
      }
    }
    expect(cut).toBeGreaterThan(300);
  }, 60000);
  it('換條路走到同一個區塊，地形仍然相同', () => {
    const a = new WorldMap(11), b = new WorldMap(11); b.scan(20 * 512, 6 * 512); b.scan(6 * 512, 9 * 512); a.scan(8 * 512, 8 * 512);
    for (let cy = 5; cy < 12; cy++) for (let cx = 5; cx < 12; cx++) expect(b.chunk(cx, cy).obstacles).toEqual(a.chunk(cx, cy).obstacles);
  });
});
describe('藍色攻擊', () => {
  it('只看命中瞬間是否移動，閃避與其他無敵時間都躲不掉', () => {
    const w = quiet(); w.cheats.god = false; clear(w); w.player.stats.dodge = 1; w.player.iframe = 5;
    expect(hurtPlayer(w, 5, 0, 0)).toBe(false); expect(hurtPlayer(w, 5, 0, 0, false, '', true)).toBe(true); expect(hurtPlayer(w, 5, 0, 0, false, '', true)).toBe(false);
    // 讀條期間一直走、命中前站定：不受傷；反過來就受傷
    const go = (move: (t: number) => boolean): number => { const v = quiet(); v.cheats.god = false; clear(v); const t = spawnTelegraph(v, 'circle', 0, 0, 0, 900, 0, 0.5, 20, null)!; t.blue = true; for (let i = 0; i < 40; i++) step(v, move(i / 60) ? walk : still); return v.player.stats.maxHp - v.player.hp; };
    expect(go((t) => t < 0.4)).toBe(0); expect(go((t) => t >= 0.4)).toBeGreaterThan(5);
  });
  it('掃過型：碰到的瞬間站定，整段就安全；移動中被碰到才受傷', () => {
    const go = (from: number): number => { const w = quiet(); w.cheats.god = false; clear(w); const h = spawnHazard(w, 'bar', -200, 0, 40, 3, 20, null)!; h.blue = true; h.arm = 0; h.ang = Math.PI / 2; h.len = 900; h.vx = 400; let hit = -1; for (let i = 0; i < 90; i++) { step(w, i >= from ? walk : still); if (h.touch && hit < 0) hit = i; } return hit < from ? w.player.stats.maxHp - w.player.hp : -1; };
    expect(go(30)).toBe(0); expect(go(0)).not.toBe(0);
  });
});
describe('瘟疫、符文、寶箱', () => {
  it('夜鴉連續命中會疊加，最多 50 秒', () => {
    const w = quiet(); w.cheats.god = false; clear(w); const b = spawnBoss(w, 0, 900, 0)!; b.speed = 0; b.bossRt!.gapT = b.bossRt!.volT = 1e9; let top = 0;
    for (let k = 0; k < 9; k++) { w.player.hp = w.player.stats.maxHp; w.player.shotT = 0; spawnShot(w, 'crow', w.player.x, w.player.y, 0, 1, 1, b); run(w, 0.05); top = Math.max(top, w.player.plagueT); if (k === 1) expect(w.player.plagueT).toBeGreaterThan(19); }
    expect(top).toBeGreaterThan(48); expect(top).toBeLessThanOrEqual(LEGEND_FX.plague.max);
  });
  it('同種符文石只有第一次出現戰報', () => {
    const w = quiet(), c = { x: 0, y: 0, r: 20, hp: 1, broken: false, kind: 'shrine' as const, bit: 0, flash: 0, v: RUNE_KINDS.indexOf('circle') }, got: string[] = [];
    for (let k = 0; k < 2; k++) { w.evN = 0; breakRune(w, c); got.push(w.events.slice(0, w.evN).find((e) => e.type === 'shrine')!.s); }
    expect(got[0]).toContain('30 秒'); expect(got[1]).toBe('');
  });
  it('法陣每次跳動打掉雜兵 200% 生命，攻擊速度越快跳得越快', () => {
    const w = quiet(), e = spawnEnemy(w, 'serf', w.player.x + 60, w.player.y)!; e.armor = 0; expect(circleHit(w) / e.maxHp).toBeCloseTo(2, 1);
    const a = circleTick(w); w.player.stats.haste += 1; expect(circleTick(w)).toBeLessThan(a * 0.75);
  });
  it('首領登場當下吸取全圖寶箱，早 3 秒的吸經驗不會動到', () => {
    const w = quiet(); w.cheats.noSpawn = false; w.time = 40; w.wave.nextBoss = 45; dropPickup(w, 'chest', 2500, 1800); const c = w.pickups.live[0]; let at = -1; w.cheats.god = true;
    for (let i = 0; i < 60 * 12 && c.alive; i++) { w.evN = 0; const x = c.x; step(w, still); if (at < 0 && c.x !== x) at = w.time; w.phase = 'playing'; w.pendingLevels = 0; w.chestQueue = 0; }
    expect(w.wave.bossOrder).toBe(1); expect(at).toBeGreaterThanOrEqual(45); expect(at).toBeLessThan(45.2); expect(c.alive).toBe(false);
  });
});
describe('閃現', () => {
  it('最多存三次、每 10 秒回一次；期間無敵並震開敵人；落點不會卡牆', () => {
    const w = quiet(); w.cheats.god = false; clear(w); wall(w, 285, 0); const e = spawnEnemy(w, 'serf', 40, 30)!; e.speed = 0; const d0 = Math.hypot(e.x, e.y);
    const inp = { ...still, blink: true }; step(w, inp); expect(inp.blink).toBe(false); expect(w.player.blinkN).toBe(2); expect(w.player.x).toBeGreaterThan(100); expect(w.map.hitsObstacle(w.player.x, w.player.y, 12)).toBeNull(); expect(hurtPlayer(w, 50, 0, 0)).toBe(false); expect(w.player.x).toBeLessThan(285);
    for (let i = 0; i < 20; i++) step(w, still); expect(Math.hypot(e.x, e.y)).toBeGreaterThan(d0 + 20);
    for (const ok of [true, true, false]) expect(blink(w, 0, 1)).toBe(ok); run(w, BLINK.cd - 1); expect(w.player.blinkN).toBe(0); run(w, 1.2); expect(w.player.blinkN).toBe(1); run(w, 30); expect(w.player.blinkN).toBe(3);
  });
});
describe('地形攔截', () => {
  it('直線、追蹤、拋投、螺旋都會被石頭擋下；環身與地刺不受影響', () => {
    const w = quiet(); clear(w); wall(w, 200, 0); const i = grantWeapon(w, 'throwing_dagger'); i.offUntil = 1e9;
    const fly = (m: Motion, vis = 'throwing_dagger'): number => { const p = spawnProjectile(w, vis, m, 0, 0, 400, 0, i)!; p.life = 1.2; p.a = m === Motion.Lob ? 60 : m === Motion.Orbit ? 200 : 0; p.tx = 480; p.ty = 0; p.pierce = 99; p.r = 30; let x = 0; for (let k = 0; k < 90 && p.alive; k++) { step(w, still); x = Math.max(x, p.x); } p.alive = false; run(w, 0.02); return x; };
    for (const m of [Motion.Linear, Motion.Homing, Motion.Wall, Motion.Roll, Motion.Lob]) expect(fly(m), String(m)).toBeLessThan(200);
    w.map.chunk(0, 0).obstacles.length = 0; expect(fly(Motion.Linear)).toBeGreaterThan(400);
  });
  it('機關弩塔場上最多 15 座', () => { const w = quiet(); clear(w); const i = grantWeapon(w, 'siege_turret'); i.level = 5; for (let k = 0; k < 40; k++) grantPassive(w, 'quiver_haste'); let top = 0; run(w, 40, still, () => { top = Math.max(top, w.zones.live.filter((z) => z.alive && z.kind === 'turret').length); }); expect(top).toBeGreaterThan(4); expect(top).toBeLessThanOrEqual(15); expect(i.def.maxCount).toBe(15); });
});
describe('首領傷害', () => {
  it('勁樺 −10%，其他首領 +10%', () => {
    const w = quiet(), f = (id: string): number => { const k = BOSSES.findIndex((b) => b.id === id); return BOSS.slamDmg * BOSSES[k].dmg; }; void w;
    expect(f('yourui')).toBeCloseTo(25 * 1.1, 6); expect(f('jinhua') / 25).toBeCloseTo((BOSSES.find((b) => b.id === 'jinhua')!.dmg / (0.9 / 1.1)) * 0.9, 6);
  });
});
describe('依比例自動升級', () => {
  it('抽七個選項；等級分配落在比例的 20%＋5 級以內', () => {
    for (const seed of [3, 9, 21]) {
      const w = quiet(seed), list = ['fire_pot', 'moon_glaive', 'needle_fan', 'might_crest', 'eagle_eye'], ratio: Record<string, number> = { fire_pot: 3, moon_glaive: 2, needle_fan: 1, might_crest: 2, eagle_eye: 1 };
      for (const id of list.slice(0, 3)) grantWeapon(w, id as 'fire_pot'); w.level = LEVELUP.autoLevel; w.auto = { on: true, list, healAt: 0, takeNew: true, others: true, reroll: true, banish: false, byRatio: true, ratio };
      let n = 0; for (let k = 0; k < 90; k++) { addXp(w, w.xpNext - w.xp); w.phase = 'playing'; settlePhase(w); n++; }
      expect(n).toBe(90); expect(ratioItems(w, w.auto).length).toBe(5);
      for (const id of list) { const g = ratioGoal(w, w.auto, id), lv = itemLevel(w, id); expect(Math.abs(lv - g), `${seed} ${id} ${lv}/${g.toFixed(1)}`).toBeLessThanOrEqual(g * LEVELUP.ratioErr + LEVELUP.ratioPad); }
    }
    expect(LEVELUP.autoChoices).toBe(7); expect(candidates(quiet()).length).toBeGreaterThan(7);
  });
});
