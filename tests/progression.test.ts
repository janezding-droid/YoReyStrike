import { describe, expect, it } from 'vitest';
import { PASSIVES } from '../src/config/passives';
import { WEAPONS, type WeaponId } from '../src/config/weapons';
import { createWorld } from '../src/sim/engine';
import * as P from '../src/sim/progression';
import type { World } from '../src/sim/world';

const lvl = (w: World, id: WeaponId, n: number): void => { for (let i = P.findWeapon(w, id)?.level ?? 0; i < n; i++) P.grantWeapon(w, id); };

describe('進化與超限', () => {
  it('56 把武器、38 種被動、55 種超武，且每個被動都有配對', () => {
    expect(WEAPONS.length).toBe(56); expect(PASSIVES.length).toBe(38);
    expect(WEAPONS.filter((w) => !w.fusesInto).length).toBe(55);
    for (const p of PASSIVES) if (p.id !== 'undying_oath') expect(WEAPONS.filter((w) => w.evo.passive === p.id).length).toBeGreaterThanOrEqual(1);
    for (const w of WEAPONS) expect(w.levels.length).toBe(4);
  });
  it('34 把配對武器：Lv.5＋被動才可進化，缺一不可', () => {
    for (const d of WEAPONS) {
      if (!d.evo.passive) continue;
      const w = createWorld(1, d.id), i = P.findWeapon(w, d.id)!;
      P.grantPassive(w, d.evo.passive); lvl(w, d.id, 4);
      expect(P.evolve(w, i)).toBe(false);
      lvl(w, d.id, 5);
      const before = i.s.dmg;
      expect(P.evolve(w, i)).toBe(true);
      expect(i.evolved).toBe(true); expect(i.s.dmg).toBeGreaterThan(before); expect(P.canEvolve(w, i)).toBe(false);
      const w2 = createWorld(1, d.id); lvl(w2, d.id, 5);
      expect(P.canEvolve(w2, P.findWeapon(w2, d.id)!)).toBe(false);
    }
  });
  it('戰鷹＋英靈合體：騰出 1 個主動槽、素材不再出現、傷害帳本保留', () => {
    const w = createWorld(3, 'scout_falcon');
    lvl(w, 'scout_falcon', 5); lvl(w, 'phantom_knight', 4);
    expect(P.canEvolve(w, P.findWeapon(w, 'scout_falcon')!)).toBe(false);
    lvl(w, 'phantom_knight', 5); P.findWeapon(w, 'phantom_knight')!.dmgDone = 1234;
    const n = w.weapons.length;
    expect(P.evolve(w, P.findWeapon(w, 'scout_falcon')!)).toBe(true);
    expect(w.weapons.length).toBe(n - 1); expect(P.findWeapon(w, 'phantom_knight')).toBeUndefined();
    expect(P.candidates(w).some((c) => c.c.id === 'phantom_knight')).toBe(false);
    expect(P.damageRows(w).find((r) => r.id === 'phantom_knight')?.dmg).toBe(1234);
  });
  it('無限超限：戰力持續上升、數值有限，且不污染原始 config', () => {
    const snap = JSON.stringify([WEAPONS, PASSIVES]);
    for (const d of WEAPONS) {
      const w = createWorld(5, d.id);
      let last = 0;
      for (let l = 1; l <= 200; l++) {
        const s = P.findWeapon(w, d.id)!.s;
        for (const v of Object.values(s)) expect(Number.isFinite(v)).toBe(true);
        expect(s.count).toBeLessThanOrEqual(d.maxCount); expect(s.cd).toBeGreaterThan(0);
        if (l > 6) expect(s.dmg * s.count / s.cd).toBeGreaterThan(last);
        last = (s.dmg * s.count) / s.cd;
        P.grantWeapon(w, d.id);
      }
    }
    const w = createWorld(6);
    for (let k = 0; k < 300; k++) P.grantPassive(w, PASSIVES[k % 14].id);
    for (const v of Object.values({ ...w.player.stats, ...w.player.stats.ex, ex: 0 })) expect(Number.isFinite(v)).toBe(true);
    expect(JSON.stringify([WEAPONS, PASSIVES])).toBe(snap);
    const f = createWorld(6);
    expect(f.player.stats.dmgMult).toBe(1); expect(f.weapons[0].level).toBe(1);
  });
});
describe('選牌', () => {
  it('沒有欄位上限：持有再多仍會出現新裝備，且恆有 3 個不重複選項；祝福到 50 級才出現', () => {
    const w = createWorld(9);
    for (const id of ['war_axe', 'fire_pot', 'frost_rune', 'blood_whip', 'bone_spikes'] as WeaponId[]) P.grantWeapon(w, id);
    for (const p of PASSIVES.slice(0, 12)) P.grantPassive(w, p.id);
    let fresh = 0, bless = 0; w.level = 49; for (let k = 0; k < 200; k++) expect(P.rollChoices(w).some((c) => c.kind === 'blessing')).toBe(false); w.level = 50;
    for (let k = 0; k < 200; k++) { const c = P.rollChoices(w); expect(c.length).toBe(3); fresh += c.filter((x) => x.isNew).length; bless += c.filter((x) => x.kind === 'blessing').length; expect(new Set(c.map((x) => x.id)).size).toBe(3); }
    expect(fresh).toBeGreaterThan(60); expect(bless).toBeGreaterThan(5);
  });
  it('重抽／排除／跳過', () => {
    const w = createWorld(11);
    P.addXp(w, 14); P.settlePhase(w);
    expect(w.phase).toBe('levelup');
    const r = w.rerolls; expect(P.rerollChoices(w)).toBe(true); expect(w.rerolls).toBe(r - 1);
    let idx = w.choices.findIndex((c) => c.isNew);
    while (idx < 0) { w.rerolls = 5; P.rerollChoices(w); idx = w.choices.findIndex((c) => c.isNew); }
    const id = w.choices[idx].id;
    expect(P.banishChoice(w, idx)).toBe(true); expect(w.choices.some((c) => c.id === id)).toBe(false);
    for (let k = 0; k < 300; k++) expect(P.rollChoices(w).some((c) => c.id === id)).toBe(false);
    w.player.hp = 10; expect(P.skipLevelUp(w)).toBe(true); expect(w.player.hp).toBeGreaterThan(10); expect(w.phase).toBe('playing');
  });
  it('加權有效：已持有 Lv.4 配對被動缺失時，缺失被動出現率遠高於均等隨機', () => {
    const w = createWorld(13); lvl(w, 'knight_sword', 5);
    let hit = 0;
    for (let k = 0; k < 1000; k++) if (P.rollChoices(w).some((c) => c.id === 'might_crest')) hit++;
    expect(hit / 1000).toBeGreaterThan(0.6);
  });
  it('寶箱優先進化，並可依層級給 1/3/5 獎', () => {
    const w = createWorld(17); lvl(w, 'knight_sword', 5); P.grantPassive(w, 'might_crest');
    P.openChest(w, 3);
    expect(w.chest!.prizes.length).toBe(3); expect(w.chest!.prizes[0].choice.kind).toBe('evolve'); expect(w.weapons[0].evolved).toBe(true);
    P.closeChest(w); expect(w.phase).toBe('playing');
    P.openChest(w, 5); expect(w.chest!.prizes.length).toBe(5);
  });
  it('跳過回血連續使用會越回越少，過一段時間恢復', () => {
    const w = createWorld(19); const skip = (): number => { w.player.hp = 1; w.phase = 'levelup'; P.skipLevelUp(w); return w.player.hp - 1; };
    const a = skip(), b = skip(), c = skip(); expect(a).toBeCloseTo(50, 5); expect(b).toBeCloseTo(30, 5); expect(c).toBeCloseTo(18, 5); w.time += 200; expect(skip()).toBeCloseTo(50, 5);
  });
});
