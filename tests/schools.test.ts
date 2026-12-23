import { describe, expect, it } from 'vitest';
import { PASSIVES } from '../src/config/passives';
import { AMP_FIT, PASSIVE_AFFINITY, SCHOOLS, SET, schoolOf, type SchoolId } from '../src/config/schools';
import { WEAPONS, WEAPON_MAP, type WeaponId } from '../src/config/weapons';
import { hurtPlayer } from '../src/sim/combat';
import { createWorld, step } from '../src/sim/engine';
import { damageRows, findWeapon, grantWeapon, refreshStats, weaponStatsFor } from '../src/sim/progression';
import { loadWorld, saveWorld } from '../src/sim/saveState';
import { absorb, activeFx, fxOn, auraMods, modsFor, pickFx, setScale } from '../src/sim/schools';
import { spawnEnemy } from '../src/sim/spawn';
import { weaponFx } from '../src/sim/weaponFx';
import { baseStats, type World } from '../src/sim/world';

const still = { mx: 0, my: 0, aim: false, ax: 1, ay: 0 };
const kit = (ids: readonly WeaponId[], lv = 5): World => { const w = createWorld(7, ids[0], 'normal'); w.cheats.noSpawn = true; w.cheats.god = true; for (const id of ids.slice(1)) grantWeapon(w, id); for (const i of w.weapons) i.level = lv; refreshStats(w); return w; };
const full = (id: SchoolId): readonly WeaponId[] => SCHOOLS.find((s) => s.id === id)!.weapons;
/** 恰好五件 */
const school = (id: SchoolId): readonly WeaponId[] => full(id).slice(0, 5);

describe('流派設定', () => {
  it('六流派各八把核心武器，物品不重複；其餘 8 把為通用', () => {
    expect(SCHOOLS.length).toBe(6); const all = SCHOOLS.flatMap((s) => [...s.weapons, ...s.passives]); expect(new Set(all).size).toBe(all.length);
    for (const s of SCHOOLS) { expect(s.weapons.length).toBe(8); expect(s.passives.length).toBeGreaterThanOrEqual(5); for (const id of s.weapons) expect(WEAPON_MAP[id]).toBeTruthy(); }
    expect(WEAPONS.filter((d) => schoolOf(d.id) === null).length).toBe(8); expect(PASSIVES.every((p) => schoolOf(p.id) && PASSIVE_AFFINITY[p.id])).toBe(true);
  });
  it('增幅類能力都有替代品，不會只有一件武器提供', () => {
    const has = (...k: string[]): string[] => WEAPONS.filter((d) => k.some((x) => d.p[x] || d.evo.p?.[x])).map((d) => d.id);
    expect(has('haste', 'auraHaste').length).toBeGreaterThan(1); expect(has('crit', 'auraCrit').length).toBeGreaterThan(1);
    expect(has('vuln', 'mark', 'brittle', 'shockVuln').length).toBeGreaterThan(4); expect(has('shred').length).toBeGreaterThan(1); expect(has('stun').length + 2).toBeGreaterThan(1); expect(has('leech').length).toBeGreaterThan(1);
  });
});
describe('湊件效果', () => {
  it('三件、五件依序啟動，強度取決於湊件中最低等級', () => {
    const ids = school('heavy'), two = kit(ids.slice(0, 2)), three = kit(ids.slice(0, 3)), five = kit(ids);
    expect(two.sets.heavy.tier).toBe(0); expect(three.sets.heavy.tier).toBe(1); expect(five.sets.heavy.tier).toBe(2);
    const m = (w: World): number => modsFor(w.weapons, w.passives, 'knight_sword').dmg; expect(m(two)).toBe(0); expect(m(three)).toBeGreaterThan(0); expect(m(five)).toBeGreaterThan(m(three));
    five.weapons[0].level = 80; refreshStats(five); expect(five.sets.heavy.lv5).toBe(5); const low = m(five);
    for (const i of five.weapons) i.level = 80; refreshStats(five); expect(five.sets.heavy.lv5).toBe(80); expect(m(five)).toBeGreaterThan(low);
  });
  it('七件：額外效果常駐不佔選擇、奧義會發動，舊的五件流派仍可另選一個額外效果', () => {
    for (const s of SCHOOLS) {
      const w = kit([...s.weapons.slice(0, 7)], 12); expect(w.sets[s.id].tier, s.id).toBe(3); expect(fxOn(w, s.id)).toBe(true); let ult = 0;
      for (let k = 0; k < 60 * 16; k++) { if (k % 20 === 0) for (let q = 0; q < 5; q++) { const e = spawnEnemy(w, 'serf', w.player.x + 80 + q * 20, w.player.y); if (e) e.hp = e.maxHp = 5000; } w.evN = 0; step(w, still); w.phase = 'playing'; w.pendingLevels = 0; for (let n = 0; n < w.evN; n++) if (w.events[n].type === 'ult') ult++; }
      expect(ult, s.name).toBeGreaterThanOrEqual(1); expect(ult).toBeLessThanOrEqual(3);
    }
    const m = kit([...full('heavy').slice(0, 7), ...school('throw')], 9); expect(activeFx(m)).toBe('throw'); expect(fxOn(m, 'heavy')).toBe(true); expect(fxOn(m, 'throw')).toBe(true);
  }, 60000);
  it('多拿一把低等武器不會拉低已啟動的三件效果', () => {
    const w = kit(school('blight').slice(0, 3), 20); expect(w.sets.blight.lv3).toBe(20); grantWeapon(w, 'powder_mine'); expect(w.sets.blight.n).toBe(4); expect(w.sets.blight.lv3).toBe(20);
  });
  it('等級係數單調遞增且有上限；通用武器分到部分增益、其他流派沒有', () => {
    for (let l = 1; l < 300; l++) expect(setScale(l + 1)).toBeGreaterThanOrEqual(setScale(l)); expect(setScale(5)).toBe(1); expect(setScale(1e6)).toBeLessThanOrEqual(2);
    const ws = [...school('throw')].map((id) => ({ id, level: 5 })), own = modsFor(ws, [], 'war_axe'), free = modsFor(ws, [], 'judgment_thunder'), other = modsFor(ws, [], 'knight_sword');
    expect(free.dmg).toBeCloseTo(own.dmg * 0.6, 6); expect(other.dmg).toBe(0);
  });
  it('五件效果都會觸發並記入傷害帳本', () => {
    for (const s of SCHOOLS) {
      const w = kit(s.weapons, 12); let fired = false;
      for (let k = 0; k < 60 * 12; k++) {
        if (k % 20 === 0) for (let q = 0; q < 6; q++) { const e = spawnEnemy(w, 'serf', w.player.x + 60 + q * 15, w.player.y + (q - 3) * 25); if (e) { e.hp = e.maxHp = 60; } }
        if (k % 120 === 0) { w.cheats.god = false; w.player.iframe = 0; w.player.hp = w.player.stats.maxHp; hurtPlayer(w, 5, 0, 0); w.cheats.god = true; }
        w.evN = 0; step(w, still); w.phase = 'playing'; w.pendingLevels = 0; if (w.setCd[s.id] > 0) fired = true;
      }
      expect(fired, s.name).toBe(true); expect(damageRows(w).every((r) => Number.isFinite(r.dmg))).toBe(true);
    }
  }, 60000);
  it('守護流派減傷有總上限；讀檔後流派狀態一致，舊存檔可補齊', () => {
    const w = kit(school('guard'), 300); expect(w.player.stats.cut).toBeLessThanOrEqual(SET.cutMax);
    const txt = saveWorld(w), a = loadWorld(txt); expect(a.sets.guard).toEqual(w.sets.guard);
    const o = JSON.parse(txt); delete o.w.sets; delete o.w.setCd; const b = loadWorld(JSON.stringify(o)); expect(b.sets.guard.n).toBe(5); expect(b.setCd.guard).toBe(0); step(b, still);
  });
});
describe('額外增幅與額外效果', () => {
  const both = (): World => kit([...school('throw'), ...school('guard')], 10);
  it('湊齊的流派增幅可疊加並作用於全部武器', () => {
    const a = kit(school('heavy'), 10), b = kit([...school('heavy'), ...school('amp')], 10), x = auraMods(a.sets), y = auraMods(b.sets);
    expect(x.boss).toBeGreaterThan(0); expect(y.boss).toBeCloseTo(x.boss, 6); expect(y.dmg).toBeGreaterThan(0.2);
    expect(modsFor([...a.weapons, { id: 'soul_lantern', level: 1 }], [], 'soul_lantern').boss).toBeGreaterThan(0);
  });
  it('額外效果同時只有一個，可切換且切換後要準備', () => {
    const w = both(); expect(w.sets.throw.tier).toBe(2); expect(w.sets.guard.tier).toBe(2); const a = activeFx(w)!; const b = pickFx(w)!; expect(b).not.toBe(a); expect(activeFx(w)).toBe(b);
    expect(w.setCd[b]).toBeGreaterThan(w.time); expect(pickFx(w, 'amp')).toBe(b); expect(loadWorld(saveWorld(w)).fxPick).toBe(b);
  });
  it('護壁先承受傷害，切走後消失；不會累加', () => {
    const w = both(); pickFx(w, 'guard'); for (let k = 0; k < 60 * 30; k++) { w.evN = 0; step(w, still); w.phase = 'playing'; } const cap = w.ward; expect(cap).toBeGreaterThan(5); expect(cap).toBeLessThan(w.player.stats.maxHp * 0.45);
    expect(absorb(w, 3)).toBe(0); expect(w.ward).toBeCloseTo(cap - 3, 6); expect(absorb(w, cap)).toBeCloseTo(3, 6); pickFx(w, 'throw'); expect(w.ward).toBe(0);
  });
  it('增幅武器替其他流派補位一件，但不會憑空啟動沒碰過的流派', () => {
    const w = kit([...school('heavy').slice(0, 4), 'cursed_banner', 'frost_rune'], 8); expect(w.sets.heavy.n).toBe(5); expect(w.sets.heavy.tier).toBe(2); expect(w.sets.throw.n).toBe(0); expect(w.sets.amp.n).toBe(2);
  });
});
describe('裝備契合', () => {
  it('被動對配方武器加成最高、同流派次之、其他流派沒有', () => {
    const own = [{ id: 'knight_sword', level: 5 }], p = [{ id: 'might_crest', level: 5 }];
    const a = modsFor(own, p, 'knight_sword').dmg, b = modsFor(own, p, 'ballista_bolt').dmg, c = modsFor(own, p, 'fire_pot').dmg; expect(a).toBeGreaterThan(b); expect(b).toBeGreaterThan(0); expect(c).toBe(0);
  });
  it('增幅武器各自輔助不同流派', () => {
    const to = Object.values(AMP_FIT).map((f) => f!.to); expect(new Set(to).size).toBe(6);
    const w = kit(['cursed_banner', 'war_axe'], 5), before = kit(['war_axe'], 5); expect(findWeapon(w, 'war_axe')!.s.cd).toBeLessThan(findWeapon(before, 'war_axe')!.s.cd);
  });
});
describe('數值顯示', () => {
  it('王旗每次超限都看得到增幅變化；所有進化武器的特殊參數都有數值', () => {
    const d = WEAPON_MAP.cursed_banner, st = baseStats(), at = (lv: number): Map<string, string> => { const r = weaponStatsFor(d, lv, true, st); return new Map(weaponFx(d, lv, r.s, r.p).map((x) => [x.label, x.text])); };
    const a = at(6), b = at(7); for (const k of ['自身攻速', '自身暴擊率', '敵人易傷', '領域半徑']) { expect(a.get(k), k).toBeTruthy(); expect(b.get(k)).not.toBe(a.get(k)); }
    for (const x of WEAPONS) for (const evo of [false, true]) { const r = weaponStatsFor(x, 9, evo, st); for (const l of weaponFx(x, 9, r.s, r.p)) { expect(Number.isFinite(l.v), x.id + l.label).toBe(true); expect(l.text).not.toContain('NaN'); } }
  });
});
