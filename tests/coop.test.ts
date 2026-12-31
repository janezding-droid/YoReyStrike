import { describe, expect, it } from 'vitest';
import { COOP } from '../src/config/coop';
import { LEGEND, LEGENDS } from '../src/config/legends';
import { Bot } from '../src/sim/bot';
import { hurtEnemy, hurtPlayer, slow } from '../src/sim/combat';
import { bossScale, coopWarp, newCoop } from '../src/sim/coop';
import type { Enemy } from '../src/sim/contracts';
import { actAs, gather, unact } from '../src/sim/coopHost';
import { createWorld } from '../src/sim/engine';
import { plate, platePos } from '../src/sim/legends';
import { dropGem, dropPickup } from '../src/sim/loot';
import { addXp, grantWeapon } from '../src/sim/progression';
import { loadWorld, saveWorld } from '../src/sim/saveState';
import { spawnBoss, spawnEnemy, spawnLegend } from '../src/sim/spawn';
import { party, type P } from './coopHarness';
import { applyGm } from '../src/ui/gm';
import { newSlot } from '../src/ui/runSave';
import { moveSpeed } from '../src/sim/movement';

const foe = (p: P, dx: number, dy = 0, id: 'serf' | 'heavy' = 'serf'): Enemy => { const e = spawnEnemy(p.w, id, p.w.player.x + dx, p.w.player.y + dy)!; e.armor = 0; e.speed = 0; return e; };
const twin = (p: P, uid: number): Enemy | undefined => p.w.enemies.live.find((e) => e.alive && e.uid === uid);
describe('合作模式：共用戰場', () => {
  it('隊友看到同一群敵人；擊殺者拿經驗、另一人拿不到；場上沒有經驗球', () => {
    const { ps: [a, b], run } = party(2); run(1); for (const p of [a, b]) p.w.weapons.length = 0; const e = foe(a, 200), f = foe(a, 260); run(0.6); expect(twin(b, e.uid)!.x).toBeCloseTo(e.x, -1); expect(b.w.coop!.lead).toBe(false);
    const x0 = [a.w.stats.xpGained, b.w.stats.xpGained]; hurtEnemy(b.w, twin(b, e.uid)!, 1e6, null, 0, 0, 0, 4); expect(b.w.stats.xpGained).toBeGreaterThan(x0[1]); run(0.5); expect(e.alive).toBe(false); expect(a.w.stats.xpGained).toBe(x0[0]); expect(a.w.stats.kills).toBe(0); expect(b.w.stats.kills).toBe(1);
    hurtEnemy(a.w, f, 1e6, null, 0, 0, 0, 4); run(0.5); expect(twin(b, f.uid)).toBeUndefined(); expect(b.w.stats.kills).toBe(1); expect(a.w.gems.live.length + b.w.gems.live.length).toBe(0);
  });
  it('兩人的傷害加在同一隻身上；控場與擊退會傳給帶隊者', () => {
    const { ps: [a, b], run } = party(2); run(1); for (const p of [a, b]) p.w.weapons.length = 0; const e = foe(a, 300, 0, 'heavy'); e.hp = e.maxHp = 1000; run(0.6); hurtEnemy(a.w, e, 300, null, 0, 0, 0, 4); hurtEnemy(b.w, twin(b, e.uid)!, 300, null, 0, 0, 0, 4); run(0.5); expect(e.hp).toBeCloseTo(400, -1); expect(twin(b, e.uid)!.hp).toBeCloseTo(400, -1);
    slow(twin(b, e.uid)!, 0.5, 3); run(0.4); expect(e.slowT).toBeGreaterThan(1);
  });
  it('首領由全隊一起打：倒下後每人拿到等量經驗與相同獎數的寶箱；人越多越硬', () => {
    const { ps: [a, b, c], run } = party(3); run(1); for (const p of [a, b, c]) { p.w.weapons.length = 0; p.w.cheats.god = true; } expect(bossScale(a.w)).toBe(3); const e = spawnBoss(a.w, 0, 500, 0)!; e.bossRt!.grey = 0; a.w.wave.bossOrder = 1; run(0.6); const q = twin(c, e.uid)!; expect(q.bossRt!.def.id).toBe(e.bossRt!.def.id);
    const tiers: number[][] = [[], [], []], x0 = [a, b, c].map((p) => p.w.stats.xpGained); hurtEnemy(c.w, q, e.maxHp * 3, null, 0, 0, 0, 4); expect(q.alive).toBe(true); run(0.6, () => [a, b, c].forEach((p, i) => { if (p.w.chest) tiers[i].push(p.w.chest.tier); })); expect([a, b, c].map((p) => p.w.stats.bossKills)).toEqual([1, 1, 1]); expect(e.alive).toBe(false); expect(twin(b, e.uid)).toBeUndefined();
    const g = [a, b, c].map((p, i) => p.w.stats.xpGained - x0[i]); expect(g[0]).toBeGreaterThan(50); expect(g[1]).toBeCloseTo(g[0], 5); expect(g[2]).toBeCloseTo(g[0], 5); expect(tiers[0].length).toBeGreaterThan(0); expect(tiers[1][0]).toBe(tiers[0][0]); expect(tiers[2][0]).toBe(tiers[0][0]);
  });
  it('掉落物只有一份：一人撿走，另一人的畫面也消失', () => {
    const { ps: [a, b], run } = party(2); run(1); dropPickup(a.w, 'meat', a.w.player.x + 400, 0); run(0.3); expect(b.w.pickups.live.filter((p) => p.alive).length).toBe(1); b.w.player.x = a.w.player.x + 400; b.w.player.y = 0; run(0.5); expect(a.w.pickups.live.filter((p) => p.alive).length).toBe(0);
  });
  it('倒下不結束、不掉裝備；靠近 5 秒救起，施救者分出一半生命', () => {
    const { ps: [a, b], run } = party(2); run(1); grantWeapon(b.w, 'war_axe'); const n = b.w.weapons.length; b.w.player.iframe = 0; hurtPlayer(b.w, 1e6, 0, 0); expect(b.w.coop!.down).toBe(true); expect(b.w.phase).toBe('playing'); a.w.player.x = b.w.player.x + 400; run(3); expect(a.w.mates[0].down).toBe(true); expect(coopWarp(a.w, 1)).toContain('倒下'); expect(b.w.weapons.length).toBe(n);
    a.w.player.x = b.w.player.x + 20; a.w.player.y = b.w.player.y; a.w.player.stats.regenFlat = a.w.player.stats.regenPct = 0; a.w.player.hp = 80; run(COOP.reviveSec - 0.6); expect(b.w.coop!.down).toBe(true); run(0.8); expect(b.w.coop!.down).toBe(false); expect(a.w.player.hp).toBeCloseTo(40, -1); expect(b.w.player.hp).toBeCloseTo(40, -1);
  });
  it('暫停或選牌：敵人不追、不受傷、仍可傳送過去，戰場照常；全員暫停才凍結', () => {
    const { ps: [a, b], run } = party(2); run(1); for (const p of [a, b]) p.w.weapons.length = 0; b.w.player.x = 600; run(0.3); b.hold = true; run(0.5); const e = foe(a, 560); e.speed = 200; e.tgtT = 0; const hp = b.w.player.hp; run(2); expect(e.tgt).toBe(0); expect(b.w.player.hp).toBe(hp); expect(b.w.time).toBeCloseTo(a.w.time, 0); expect(coopWarp(a.w, 1)).toBe('');
    a.hold = true; run(0.5); const t = a.w.time; run(2); expect(a.w.time).toBeCloseTo(t, 1); expect(b.w.coop!.frozen).toBe(true); a.hold = b.hold = false; run(1); expect(a.w.time).toBeGreaterThan(t + 0.5);
  });
  it('共識倍速：兩人 5 秒內都按才切換；有人生命低於一半立即回到 1 倍', () => {
    const { ps: [a, b], run } = party(2); run(1); a.g.vote(a.w); run(6); expect(a.w.coop!.speed).toBe(1); a.g.vote(a.w); run(1); b.g.vote(b.w); run(0.5); expect([a.w.coop!.speed, b.w.coop!.speed]).toEqual([2, 2]); b.g.vote(b.w); run(0.2); a.g.vote(a.w); run(0.5); expect(b.w.coop!.speed).toBe(3); b.w.player.stats.regenFlat = 0; b.w.player.hp = 30; run(0.5); expect([a.w.coop!.speed, b.w.coop!.speed]).toEqual([1, 1]);
  });
  it('首領登場前全隊集合；螢幕裡有符文石或傳奇的人優先', () => {
    const { ps: [a, b], run } = party(2); run(1); for (const p of [a, b]) { p.w.cheats.god = true; p.w.weapons.length = 0; } const s = a.w.map.sites[0]; b.w.player.x = s.x + 150; b.w.player.y = s.y + 330; a.w.player.x = -6000; a.w.player.y = 5000; run(0.5); actAs(a.w, 0); gather(a.w); unact(a.w); run(0.4); expect(Math.hypot(a.w.player.x - b.w.player.x, a.w.player.y - b.w.player.y)).toBeLessThan(200); expect(Math.hypot(b.w.player.x - s.x, b.w.player.y - s.y)).toBeLessThan(420);
  });
  it('地方傳奇：任何人踩滿即登場並全體戰報；出場 5 秒後不能傳送；倒下後專屬效果全部解除', () => {
    const { ps: [a, b], run } = party(2); run(1); for (const p of [a, b]) p.w.cheats.god = true; const s = a.w.map.sites[0]; s.i = 0; b.w.player.x = s.x; b.w.player.y = s.y; run(2.5); b.w.weapons[0].dmgDone = 100; s.mask = (1 << LEGEND.plates) - 2; s.i = LEGENDS.findIndex((l) => l.id === 'editor'); const ev: string[] = []; platePos(s, 0); b.w.player.x = plate.x; b.w.player.y = plate.y;
    run(LEGEND.wake + 1, () => { for (const p of [a, b]) for (let i = 0; i < p.w.evN; i++) if (p.w.events[i].type === 'coop' && p.w.events[i].a === 4) ev.push(p.w.events[i].s); }); expect(ev.some((x) => x.startsWith('你|'))).toBe(true); expect(ev.some((x) => x.startsWith('玩家1|'))).toBe(true); const e = a.w.enemies.live.find((x) => x.bossRt?.lg)!, q = b.w.enemies.live.find((x) => x.bossRt?.lg)!; expect(q.bossRt!.def.id).toBe('editor');
    expect(coopWarp(a.w, 1)).toBe(''); run(6); expect(coopWarp(a.w, 1)).toContain('不能傳送'); expect(b.w.weapons.some((i) => (i.offUntil ?? 0) > b.w.time)).toBe(true); e.bossRt!.lg!.lockT = 0; hurtEnemy(a.w, e, 1e12, null, 0, 0, 0, 4); run(0.5); expect(b.w.weapons.some((i) => (i.offUntil ?? 0) > b.w.time)).toBe(false); expect([a, b].map((p) => p.w.stats.bossKills)).toEqual([1, 1]); expect(b.w.map.sites.find((x) => x.cx === s.cx && x.cy === s.cy)!.state).toBe(2);
  });
  it('輪替傳奇：兩邊的倍速、黑潮一致，結束後都解除；封印傳奇離再遠也不會重新封印', () => {
    const { ps: [a, b], run } = party(2); run(1); for (const p of [a, b]) p.w.cheats.god = true; const end = (id: string): void => { const e = a.w.enemies.live.find((q) => q.alive && !q.phantom && q.bossRt?.def.id === id)!; e.bossRt!.grey = 0; e.armor = 0; hurtEnemy(a.w, e, 1e12, null, 0, 0, 0, 4); e.bossRt!.lg!.lockT = 0.2; };
    spawnBoss(a.w, 30, a.w.player.x + 160, a.w.player.y); run(1.5); expect(a.w.field.speed).toBeGreaterThan(0.4); expect(b.w.field.speed).toBeGreaterThan(0.4); const q = b.w.enemies.live.find((x) => x.alive && x.bossRt?.lg)!; expect([q.bossRt!.order, q.bossRt!.lg!.site]).toEqual([30, -1]); end('hourglass'); run(2.5); expect([a.w.field.speed, b.w.field.speed]).toEqual([0, 0]); expect(b.w.wave.defeated).toContain(30); expect(b.w.stats.bossKills).toBe(1);
    spawnBoss(a.w, 34, a.w.player.x + 160, a.w.player.y); run(1); const n = foe(a, 200), m = foe(b, 220); for (const x of [n, m]) x.role = 'elite'; for (const x of [n, m]) hurtEnemy(a.w, x, 1e12, null, 0, 0, 0, 4); run(1); expect(b.w.enemies.live.filter((x) => x.alive && x.tide).length).toBeGreaterThanOrEqual(1); end('lighthouse'); run(3); expect(b.w.enemies.live.some((x) => x.alive && x.tide)).toBe(true); run(10.5); for (const p of [a, b]) { expect(p.w.field.tide).toBe(false); expect(p.w.enemies.live.some((x) => x.alive && x.tide)).toBe(false); }
    const s = a.w.map.sites[0]; s.i = 0; s.state = 1; spawnLegend(a.w, 0, 0, s.x, s.y); for (const p of [a, b]) { p.w.player.x = p.w.player.px = s.x + 100; p.w.player.y = p.w.player.py = s.y + 60; } run(1.5); expect(b.w.enemies.live.some((x) => x.alive && x.bossRt?.def.id === 'tree')).toBe(true); for (const p of [a, b]) p.w.player.x = p.w.player.px = s.x + 9000; run(4); const t = b.w.map.sites.find((x) => x.cx === s.cx && x.cy === s.cy)!; expect([s.state, t.state]).toEqual([1, 1]); expect(a.w.enemies.live.some((x) => x.alive && x.bossRt?.def.id === 'tree')).toBe(true); for (const p of [a, b]) { p.w.player.x = p.w.player.px = s.x + 100; p.w.player.y = p.w.player.py = s.y + 60; } run(1.5); expect(b.w.enemies.live.some((x) => x.alive && x.bossRt?.def.id === 'tree')).toBe(true);
  });
  it('空間行者：全隊關進同一個結界，敵方攻擊兩邊都看得到', () => {
    const { ps: [a, b], run } = party(2); run(1); for (const p of [a, b]) p.w.cheats.god = true; b.w.player.x = 900; run(0.4); a.w.wave.bossOrder = 1; const s = a.w.map.sites[0]; s.state = 1; s.i = 8; spawnLegend(a.w, LEGENDS.findIndex((l) => l.id === 'walker'), 0, 300, 0); let tele = 0; run(5, () => { tele = Math.max(tele, b.w.telegraphs.live.filter((t) => t.alive).length); }); expect(a.w.field.lock).not.toBeNull(); expect(b.w.field.lock).not.toBeNull(); const K = b.w.field.lock!; for (const p of [a, b]) expect(Math.abs(p.w.player.x - K.x)).toBeLessThanOrEqual(K.hw); expect(tele).toBeGreaterThan(0); expect(b.w.map.seals.length).toBeGreaterThanOrEqual(10); expect(b.w.map.seals.length).toBe(a.w.map.seals.length);
  });
  it('空間行者的傳送門：隊友踏進去只有他被傳走，用過的門變成禁制，兩邊的門與禁制一致', () => {
    const { ps: [a, b], run } = party(2); run(1); for (const p of [a, b]) p.w.cheats.god = true; run(0.4); a.w.wave.bossOrder = 1; const s = a.w.map.sites[0]; s.state = 1; s.i = 8; spawnLegend(a.w, LEGENDS.findIndex((l) => l.id === 'walker'), 0, 300, 0); run(1.2); const L = a.w.enemies.live.find((x) => x.bossRt?.lg)!.bossRt!.lg!; L.a = L.cd = 1e9; run(1.5);
    expect(b.w.field.portals.length).toBe(3); const g = b.w.field.portals.map((q) => ({ ...q })), n = a.w.map.seals.length, ax = a.w.player.x; b.w.player.x = b.w.player.px = g[0].x; b.w.player.y = b.w.player.py = g[0].y; run(0.8); expect(g.slice(1).some((q) => Math.hypot(q.x - b.w.player.x, q.y - b.w.player.y) < 5)).toBe(true); expect(Math.abs(a.w.player.x - ax)).toBeLessThan(5);
    expect(a.w.map.seals.length).toBe(Math.min(24, n + 1)); const K = b.w.field.lock!; b.w.player.x = b.w.player.px = K.x; b.w.player.y = b.w.player.py = K.y; run(1.2); expect(a.w.field.spent.length).toBe(0); expect(a.w.map.seals.length).toBeLessThanOrEqual(Math.min(24, n + 2));
    const f = (w: typeof a.w): number[][] => [...w.field.portals, ...w.map.seals].map((q) => [Math.round(q.x), Math.round(q.y)]); expect(a.w.field.portals.length).toBe(3); expect(f(b.w).length).toBe(f(a.w).length); for (const [i, q] of f(a.w).entries()) { expect(Math.abs(q[0] - f(b.w)[i][0])).toBeLessThan(2); expect(Math.abs(q[1] - f(b.w)[i][1])).toBeLessThan(2); }
  });
  it('帶隊者離開：由下一位接手，敵人繼續行動；回來後不會有兩個帶隊者', () => {
    const { ps: [a, b, c], run } = party(3, { quiet: false }); for (const p of [a, b, c]) p.w.cheats.god = true; run(12); a.off = true; run(4); expect(b.w.coop!.lead).toBe(true); expect(c.w.coop!.leadSide).toBe(1); const n = b.w.enemies.count; expect(n).toBeGreaterThan(3); run(5); expect(b.w.time).toBeGreaterThan(18); a.off = false; run(2); expect([a, b, c].map((p) => p.w.coop!.lead)).toEqual([false, true, false]); expect(Math.abs(a.w.time - b.w.time)).toBeLessThan(1);
  });
  it('退出送戰報；全倒才結束；存檔可讀回', () => {
    const { ps: [a, b], run, d } = party(2); run(1); const r = loadWorld(saveWorld(b.w)); expect(r.coop!.side).toBe(1); for (const p of [a, b]) { p.w.player.iframe = p.w.player.shotT = 0; hurtPlayer(p.w, 1e6, 0, 0); } run(2); expect(a.w.phase).toBe('gameover'); expect(b.w.phase).toBe('gameover'); expect(d.state).toBe('over');
    const q = party(2); q.run(1); q.ps[1].g.quit(q.ps[1].w); q.ps[1].off = true; q.run(0.5); expect(q.ps[0].say.some((x) => x.includes('退出了遊戲'))).toBe(true); expect(q.ps[0].w.mates.map((m) => [m.bot, m.name])).toEqual([[true, '人機玩家1']]); expect(bossScale(q.ps[0].w)).toBe(2);
  });
  it('兩個機器人同玩 4 分鐘：時間、首領進度與敵人一致，流量合理；雲端備援也能玩', () => {
    for (const p2p of [true, false]) { const { ps: [a, b], run } = party(2, { quiet: false, p2p }); for (const p of [a, b]) p.w.cheats.god = true; const bot = new Bot(4); run(240, undefined, bot); expect(a.w.wave.bossOrder).toBe(b.w.wave.bossOrder); expect(a.w.wave.bossOrder).toBeGreaterThan(1); expect(Math.abs(a.w.stats.bossKills - b.w.stats.bossKills)).toBeLessThanOrEqual(1); expect(Math.abs(a.w.time - b.w.time)).toBeLessThan(1); expect(b.w.level).toBeGreaterThan(4); expect(a.bytes / 240).toBeLessThan(120_000); }
  }, 120000);
});
describe('存檔格與管理員', () => {
  const m = (slot: 'a' | 'b', time: number): { slot: 'a' | 'b'; m: { time: number } } => ({ slot, m: { time } });
  it('玩滿一小時的存檔保留，新局用另一格', () => { expect(newSlot([])).toEqual({ slot: 'a', over: false }); expect(newSlot([m('a', 900)])).toEqual({ slot: 'a', over: true }); expect(newSlot([m('a', 3700)])).toEqual({ slot: 'b', over: false }); expect(newSlot([m('a', 3700), m('b', 60)])).toEqual({ slot: 'b', over: true }); expect(newSlot([m('b', 60)])).toEqual({ slot: 'b', over: true }); expect(newSlot([m('a', 9000), m('b', 4000)])).toEqual({ slot: 'b', over: true }); });
  it('管理員不掉經驗但可手動升級；互動指令生效且不發戰報、不上榜，對戰與合作不受影響', () => {
    const w = createWorld(3); w.cheats.noXp = true; dropGem(w, 10, 0, 50); expect(w.gems.live.length).toBe(0); addXp(w, w.xpNext); expect(w.level).toBe(2); w.phase = 'playing'; let sp = 0; const go = (a: string, v: number | string): void => { w.evN = 0; applyGm(w, { a: a as never, v, at: 1 }, (x) => { sp = x; }); };
    go('mob', 100); expect(w.enemies.count).toBeGreaterThan(60); go('boss', 'binghan'); go('legend', 'bird'); for (let i = 0; i < w.evN; i++) expect(w.events[i].type).not.toBe('bossSpawn'); expect(w.enemies.live.filter((e) => e.role === 'boss').length).toBe(2); go('speed', 1.3); expect(sp).toBe(1.25);
    go('seal', 'knight_sword'); expect(w.weapons[0].offUntil).toBeGreaterThan(1e8); go('seal', 'knight_sword'); expect(w.weapons[0].offUntil).toBe(0); go('last', 1); w.player.iframe = 0; hurtPlayer(w, 1e6, 0, 0); expect(w.player.hp).toBe(1); expect(w.phase).toBe('playing'); go('heal', 1); expect(w.player.hp).toBeGreaterThan(5); go('plague', 1); expect(w.player.plagueT).toBe(10); const x = w.player.x, y = w.player.y; go('blink', 1); expect(Math.hypot(w.player.x - x, w.player.y - y)).toBeGreaterThan(50); expect(w.stats.tainted).toBe(true); expect(moveSpeed(w)).toBeGreaterThan(0);
    const c = createWorld(3); c.coop = newCoop(0); applyGm(c, { a: 'mob', v: 100, at: 1 }, () => undefined); expect(c.enemies.count).toBe(0);
  });
});
