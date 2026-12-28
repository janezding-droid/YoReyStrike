import { describe, expect, it } from 'vitest';
import { AGGRO, CAPS, ENEMY, PLAYER_CC } from '../src/config/balance';
import { aggro, react, tenacity } from '../src/sim/threat';
import { BOSS, BOSSES, bossName } from '../src/config/bosses';
import { WEAPONS } from '../src/config/weapons';
import { Bot } from '../src/sim/bot';
import { F_PIERCE_SHIELD, F_PROJ, hurtEnemy } from '../src/sim/combat';
import { createWorld, step } from '../src/sim/engine';
import { dropGem } from '../src/sim/loot';
import { holyBomb, mergeOverflow } from '../src/sim/pickupsSystem';
import { closeChest, grantWeapon } from '../src/sim/progression';
import { spawnBoss, spawnEnemy, spawnShot, spawnTelegraph } from '../src/sim/spawn';
import { jumpToMinute } from '../src/sim/waveDirector';
import type { World } from '../src/sim/world';

const still = { mx: 0, my: 0, aim: false, ax: 1, ay: 0 };
const quiet = (seed = 1): World => { const w = createWorld(seed); w.cheats.noSpawn = true; w.weapons.length = 0; return w; };
const play = (w: World): void => { if (w.phase === 'chest') closeChest(w); if (w.phase !== 'gameover') w.phase = 'playing'; w.pendingLevels = 0; w.evN = 0; };

describe('首領資料', () => {
  it('30 位、前 9 位字形逐字正確（鋭＝U+92ED）；哨虞、哨騎接在鑫鎧之後；鷹橡之後輪到傳奇', () => {
    expect(BOSSES.length).toBe(30);
    const names = BOSSES.map((b) => b.name);
    expect(names.slice(14, 20)).toEqual(['衛亭', '茈菘', '鴻罡', '緻璞', '裳婷', '官儀']);
    expect(Array.from({ length: 9 }, (_, k) => bossName(30 + k))).toEqual(['枯竭沙漏', '黑夜射手', '枯藤老樹', '廚餘飛鳥', '黑潮燈塔', '錯位棱鏡', '逆編輯者', '空間行者', '右鋭・貳階']);
    expect(names).not.toContain('鎮劫'); expect(new Set(BOSSES.map((b) => b.id)).size).toBe(30);
    expect(BOSSES.slice(0, 11).map((b) => b.name)).toEqual(['右鋭', '炳漢', '鑫鎧', '哨虞', '哨騎', '城礫', '釋弘', '勇志', '雨槐', '硯帛', '貫成']);
    expect(BOSSES[0].name.codePointAt(1)).toBe(0x92ed);
    expect(bossName(76)).toBe('右鋭・參階');
  });
  it('30 位首領皆能跑完雙階段招式；凡帶傷害的預警都有足夠讀條', () => {
    for (let k = 0; k < BOSSES.length; k++) {
      const w = quiet(k + 1); w.cheats.god = true; w.wave.defeated = [0, 1];
      const b = spawnBoss(w, k, 260, 0)!;
      const used = new Set<string>(); let minDur = 9;
      const run = (t: number): void => { for (let i = 0; i < t * 60; i++) { play(w); step(w, { ...still, mx: Math.cos(i / 80), my: Math.sin(i / 80) }); if (b.bossRt?.skill) used.add(b.bossRt.phase + b.bossRt.skill.type); for (const x of w.telegraphs.live) if (x.ownerUid === b.uid && (x.dmg > 0 || x.arrow)) minDur = Math.min(minDur, x.dur); } };
      run(26); expect(b.bossRt!.phase).toBe(1);
      b.hp = b.maxHp * 0.5; for (let i = 0; i < 12 && b.bossRt!.phase === 1; i++) run(1); expect(b.bossRt!.phase).toBe(2); run(40);
      for (const s of BOSSES[k].p1) expect(used.has('1' + s.type)).toBe(true);
      for (const s of BOSSES[k].p2) expect(used.has('2' + s.type)).toBe(true);
      expect(minDur).toBeGreaterThanOrEqual(BOSS.minTele - 1e-9);
      expect(Number.isFinite(b.x + b.y + b.hp)).toBe(true);
    }
  });
});
describe('玩家受控', () => {
  it('暈眩期間無法移動，結束後有免疫期；緩速有下限', () => {
    const w = quiet(); const p = w.player;
    const t = spawnTelegraph(w, 'circle', 0, 0, 0, 80, 0, 0.5, 5, null)!; t.stun = 5; t.slow = 0.1; t.slowT = 9;
    for (let i = 0; i < 32; i++) step(w, still);
    expect(p.stunT).toBeGreaterThan(0); expect(p.stunT).toBeLessThanOrEqual(PLAYER_CC.stunMax);
    expect(p.slowMul).toBeGreaterThanOrEqual(PLAYER_CC.slowMin); expect(p.slowT).toBeLessThanOrEqual(PLAYER_CC.slowTMax);
    const x0 = p.x; step(w, { ...still, mx: 1 }); expect(p.x).toBe(x0);
    for (let i = 0; i < 60; i++) step(w, { ...still, mx: 1 });
    expect(p.x).toBeGreaterThan(x0);
    p.iframe = 0; const t2 = spawnTelegraph(w, 'circle', p.x, p.y, 0, 80, 0, 0.2, 1, null)!; t2.stun = 1;
    for (let i = 0; i < 14; i++) step(w, still);
    expect(p.stunT).toBe(0);
  });
  it('後期敵人出手更頻繁、預警更短、更難控；移速越快預警越短但不低於下限', () => {
    const a = createWorld(1), b = createWorld(1); b.time = 30 * 60;
    expect(aggro(b)).toBeGreaterThan(aggro(a)); expect(react(b)).toBeLessThan(react(a)); expect(tenacity(b)).toBeGreaterThan(tenacity(a));
    const r0 = react(b); b.player.stats.moveSpeed *= 3; expect(react(b)).toBeLessThan(r0);
    expect(react(b)).toBeGreaterThanOrEqual(AGGRO.reactMin * AGGRO.bootsMin - 1e-9);
  });
});
describe('傷害規則', () => {
  it('紅圈讀條期間零傷害，完成當下才結算；離開範圍則不受傷', () => {
    for (const inside of [true, false]) {
      const w = quiet(); spawnTelegraph(w, 'circle', inside ? 0 : 300, 0, 0, 80, 0, 1, 20, null);
      for (let i = 0; i < 58; i++) { step(w, still); expect(w.player.hp).toBe(100); }
      for (let i = 0; i < 4; i++) step(w, still);
      expect(w.player.hp).toBe(inside ? 80 : 100);
    }
  });
  it('騎兵先亮紅線、再衝鋒', () => {
    const w = quiet(); const e = spawnEnemy(w, 'cavalry', 250, 0)!; e.atkCd = 0; let warned = 0;
    for (let i = 0; i < 300 && e.state !== 2; i++) { step(w, still); warned = Math.max(warned, ...w.telegraphs.live.map((t) => t.t)); }
    expect(e.state).toBe(2); expect(warned).toBeGreaterThan(0.6);
  });
  it('盾兵正面 120° 減免投射物，背面與穿盾無效', () => {
    const hit = (dx: number, flags: number): number => { const w = quiet(); w.player.stats.critRate = 0; const e = spawnEnemy(w, 'shield', 200, 0)!; e.hp = e.maxHp = 1e6; e.armor = 0; e.face = Math.PI; hurtEnemy(w, e, 100, null, 0, dx, 0, flags); return 1e6 - e.hp; };
    expect(hit(1, F_PROJ)).toBeCloseTo(100 * (1 - ENEMY.shieldReduce)); expect(hit(-1, F_PROJ)).toBeCloseTo(100);
    expect(hit(1, F_PROJ | F_PIERCE_SHIELD)).toBeCloseTo(100); expect(hit(1, 0)).toBeCloseTo(100);
  });
  it('頓幀不因普通擊殺觸發；聖炎炸彈才觸發且首領不會被秒殺', () => {
    const w = quiet(); for (let i = 0; i < 50; i++) { const e = spawnEnemy(w, 'serf', 100 + i, 0)!; hurtEnemy(w, e, 1e6, null, 0, 1, 0, 0); }
    expect(w.stats.kills).toBe(50); expect(w.hitStop).toBe(0);
    const b = spawnBoss(w, 0, 200, 0)!; holyBomb(w);
    expect(w.hitStop).toBeGreaterThan(0); expect(w.hitStop).toBeLessThanOrEqual(0.06); expect(b.hp / b.maxHp).toBeGreaterThan(0.85);
  });
  it('環繞聖盾摧毀敵彈；永恆護衛劍陣反彈', () => {
    for (const evo of [false, true]) {
      const w = quiet(); const i = grantWeapon(w, 'holy_shield'); if (evo) { i.evolved = true; i.level = 4; grantWeapon(w, 'holy_shield'); }
      spawnEnemy(w, 'heavy', 400, 0); for (let k = 0; k < 40; k++) step(w, still);
      for (let k = 0; k < 60; k++) spawnShot(w, 'orb', Math.cos(k) * 160, Math.sin(k) * 160, k + Math.PI, 110, 1, null);
      let reflected = 0; for (let k = 0; k < 60; k++) { step(w, still); reflected = Math.max(reflected, w.projectiles.live.filter((p) => p.motion === 1).length); }
      expect(w.shots.count).toBeLessThan(58); if (evo) expect(reflected).toBeGreaterThan(0); else expect(reflected).toBe(0);
    }
  });
});
describe('寶石與降格', () => {
  it('合併後總 XP 100% 守恆，且收斂至軟上限', () => {
    const w = quiet(); let sum = 0;
    for (let i = 0; i < 3000; i++) { const v = 1 + (i % 7); sum += v; dropGem(w, w.rng.range(-900, 900), w.rng.range(-900, 900), v); if (i % 50 === 0) { mergeOverflow(w); w.gems.sweep((g) => w.gemGrid.remove(g.idx)); } }
    mergeOverflow(w); w.gems.sweep((g) => w.gemGrid.remove(g.idx));
    expect(w.gems.count).toBeLessThanOrEqual(CAPS.gemsSoft);
    expect(w.gems.live.reduce((a, g) => a + g.value, 0) + w.stats.xpGained).toBeCloseTo(sum, 6);
  });
  it('跳至第 12 分鐘：舊王菁英與常規兵回歸，橫幅只出現一次', () => {
    const w = createWorld(5), bot = new Bot(); w.cheats.god = true; jumpToMinute(w, 12);
    const seen: string[] = []; let grunt = 0, elite = 0;
    for (let i = 0; i < 60 * 60; i++) { w.evN = 0; while (w.phase === 'levelup' || w.phase === 'chest') bot.resolve(w); step(w, bot.think(w)); for (let k = 0; k < w.evN; k++) if (w.events[k].type === 'exBoss') seen.push(w.events[k].s); for (const e of w.enemies.live) { if (e.role === 'exGrunt') grunt++; if (e.role === 'exElite') elite++; } }
    expect(grunt).toBeGreaterThan(0); expect(elite).toBeGreaterThan(0); expect(new Set(seen).size).toBe(seen.length); expect(seen.some((s) => s.includes('刀下雜兵'))).toBe(true);
  });
  it('軟上限：敵數封頂並轉為密度', () => {
    const w = createWorld(8); w.cheats.god = true; w.weapons.length = 0; jumpToMinute(w, 18);
    for (let i = 0; i < 60 * 50; i++) { play(w); step(w, still); }
    expect(w.enemies.count).toBeLessThanOrEqual(CAPS.maxActiveEnemies + 24); expect(w.wave.overflow).toBeGreaterThan(0);
    for (const e of w.enemies.live.slice(0, 200)) e.alive = false;
    for (let i = 0; i < 120; i++) { play(w); step(w, still); }
    expect(w.enemies.live.some((e) => e.density > 0.5)).toBe(true);
  }, 30000);
  it('全部武器逐一實戰 12 秒皆能造成傷害', () => {
    for (const d of WEAPONS) { const w = createWorld(21, d.id), bot = new Bot(); w.cheats.god = true; jumpToMinute(w, 3); for (let i = 0; i < 720; i++) { play(w); step(w, bot.think(w)); } expect(w.weapons[0].dmgDone, d.name).toBeGreaterThan(0); }
  });
});
