/** 傷害結算：命中、爆擊、盾弧、破甲、吸血、異常狀態、範圍打擊、玩家受傷。 */
import { fxMul } from '../config/multiFx';
import { BOSS_SHOT, CAPS, ENEMY, EX_RULE, FATIGUE, HITSTOP, KNOCKBACK, MAP, PARRY, PLAYER_CC, SUSTAIN, TRAITS } from '../config/balance';
import { refreshStats } from './progression';
import { coopBless, coopDown, idle, isGuest, mateOf, rtOf, say } from './coop';
import { claimKill } from './coopGuest';
import { greyFill, greyStart, inGrey } from './grey';
import { actAs, unact } from './coopHost';
import { dying, startDive } from './legendAI2';
import { burst } from './enemyAttacks';
import { pvpDown, pvpDrain, pvpHurt } from './pvp';
import { noteLegendHit } from './pvpLegends';
import { COOP } from '../config/coop';
import { botEvent } from './bots';
import { lifeEnd, lifeStart } from './runLog';
import { OATH_COST, OATH_FULL } from '../config/passives';
import { BOSS, GREY } from '../config/bosses';
import { LEGEND, LEGEND_FX } from '../config/legends';
import type { Enemy, WeaponInst } from './contracts';
import { EState } from './contracts';
import { parryable } from './projectileSystem';
import { crateBroken, onEnemyKilled } from './loot';
import { angDiff, critMultOf, critRateOf, critTierOf, knockbackImpulse, mitigate, capCurve } from './math';
import { absorb, onPlayerHurt, onKillEx, onWeaponHit, onWeaponKill } from './schools';
import { emit, popBuf, pushBuf, type World } from './world';

export const F_PROJ = 1, F_PIERCE_SHIELD = 2, F_NOCRIT = 4, F_DOT = 8, F_PARTIAL_SHIELD = 16, F_CLEARSHOT = 64, F_CRATE = 128, F_NOFLASH = 256, F_PROC = 512;

export const isBig = (e: Enemy): boolean => e.role === 'boss' || e.role === 'exElite' || e.role === 'elite';

/**
 * 對敵人造成傷害。(dx,dy) 為受力方向單位向量（攻擊來源 → 敵人）。
 * 回傳是否擊殺。
 */
/** 不經傷害計算直接擊倒 */
export function killEnemy(w: World, e: Enemy, src: WeaponInst | null): void { const cur = w.coop?.me ? w.coop.cur : -1; if (cur >= 0) unact(w); e.hp = 0; e.alive = false; flushDamageText(w, e); onEnemyKilled(w, e, src); if (cur >= 0) actAs(w, cur); }
export function hurtEnemy(w: World, e: Enemy, raw: number, src: WeaponInst | null, kb: number, dx: number, dy: number, flags: number): boolean {
  if (w.ghost === 2) return false; // 只有畫面：傷害由那位玩家自己結算
  if (e.tide || dying(e)) return false; // 黑潮型態不死；廚餘飛鳥自爆前也打不到
  if (!e.alive || !(raw > 0)) return false;
  // 除錯用一擊必殺：略過灰血與死前鎖血，也不跳數字
  if (w.cheats.oneHit && !e.phantom && e.rival < 0) { e.dmgAcc = 0; if (src) src.kills++; killEnemy(w, e, src); return true; }
  // 地方傳奇死前鎖血：期間完全打不動
  if ((e.bossRt?.lg?.lockT ?? 0) > 0) { if (!(flags & F_DOT) && w.rng.next() < 0.06) emit(w, 'block', e.x, e.y - e.r * 0.6); return false; }
  const st = w.player.stats;
  let dmg = raw, tier = 0, critHit = false;
  if (!(flags & F_NOCRIT)) {
    const cr = st.critRate + w.buffCrit + (src?.mCrit ?? 0);
    if (w.rng.next() < critRateOf(cr)) { dmg *= critMultOf(cr, st.critMult); tier = critTierOf(cr); critHit = true; }
  }
  const X = st.ex;
  if (X.far > 0) { const d = Math.hypot(e.x - w.player.x, e.y - w.player.y); if (d > EX_RULE.farFrom) dmg *= 1 + X.far * Math.min(1, (d - EX_RULE.farFrom) / EX_RULE.farSpan); }
  if (X.fresh > 0 && e.hp > e.maxHp * EX_RULE.freshGate) dmg *= 1 + X.fresh;
  if (X.dot > 0 && flags & F_DOT) dmg *= 1 + X.dot;
  if (X.vulnAmp > 0 && (e.vulnT > 0 || e.markT > 0 || e.slowT > 0 || e.frozen)) dmg *= 1 + X.vulnAmp;
  const bd = st.bossDmg + (src?.mBoss ?? 0);
  if (bd > 0 && isBig(e)) dmg *= 1 + bd;
  if (st.execDmg > 0 && e.hp < e.maxHp * TRAITS.execGate) dmg *= 1 + st.execDmg;
  if (st.rage > 0) dmg *= 1 + st.rage * Math.max(0, 1 - w.player.hp / st.maxHp);
  if (e.vulnT > 0) dmg *= 1 + e.vuln;
  if (e.markT > 0) dmg *= 1 + e.mark;
  if (e.def.ai === 'shield' && e.role !== 'boss' && e.stunT <= 0 && (flags & F_PROJ) && !(flags & F_PIERCE_SHIELD)) {
    const incoming = Math.atan2(-dy, -dx);
    if (Math.abs(angDiff(incoming, e.face)) < ENEMY.shieldArc / 2) {
      dmg *= 1 - ENEMY.shieldReduce * (flags & F_PARTIAL_SHIELD ? 0.4 : 1);
      kb *= 0.4;
      if (w.rng.next() < 0.25) emit(w, 'block', e.x, e.y);
    }
  }
  // 被逆編輯者禁用的武器完全失效
  if (src?.offUntil && w.time < src.offUntil) return false;
  if (inGrey(e)) dmg *= GREY.mul;
  if (e.bossRt && e.bossRt.guardT > 0) dmg *= 1 - BOSS.guardReduce;
  let ar = e.armor - (e.shredT > 0 ? e.shred : 0); if (ar > 0 && X.pen > 0) ar *= 1 - X.pen;
  dmg = mitigate(dmg, ar);
  // 錯位棱鏡的虛影：會被鎖定、會跳傷害，但打不死，也不計入輸出
  if (e.phantom) { e.dmgAcc += dmg; if (tier > e.dmgTier) e.dmgTier = tier; if (e.dmgT <= 0) e.dmgT = ENEMY.dmgTextWindow; if (e.flash <= -ENEMY.flashGap && !(flags & (F_NOFLASH | F_DOT))) e.flash = ENEMY.flash; return false; }
  // 對戰模式的對手：只累計傷害，由對方那端結算
  if (e.rival >= 0 && w.pvp) { if (!w.pvp.rivals.some((r) => r.side === e.rival && r.inv)) { w.pvp.out[e.rival] += dmg; e.dmgAcc += dmg; if (tier > e.dmgTier) e.dmgTier = tier; if (e.dmgT <= 0) e.dmgT = ENEMY.dmgTextWindow; if (e.flash <= -ENEMY.flashGap && !(flags & F_DOT)) e.flash = ENEMY.flash; } return false; }
  const ash = inGrey(e), dealt = ash ? Math.min(dmg, e.maxHp * (1 - e.bossRt!.gf)) : Math.min(dmg, e.hp), guest = isGuest(w);
  if (!ash) e.hp -= dmg; else if (!guest) greyFill(e, dmg); if (guest) { const D = rtOf(w).dmg; D.set(e.uid, (D.get(e.uid) ?? 0) + dmg); }
  if (w.pvp?.on && e.bossRt?.lg) noteLegendHit(w, e, dealt);
  if (e.bossRt) e.bossRt.ls = w.host ? w.side : w.coop?.side ?? 0;
  if (src) { src.dmgDone += dealt; if (e.role === 'boss') { addBossDmg(w, src, dealt); const B = e.bossRt?.by; if (B && !src.temp && !w.host) B[src.id] = (B[src.id] ?? 0) + dealt; if (e.bossRt?.lg) src.lgDmg = (src.lgDmg ?? 0) + dealt; } }
  if (!w.host) { e.dmgAcc += dmg; if (tier > e.dmgTier) e.dmgTier = tier; if (e.dmgT <= 0) e.dmgT = ENEMY.dmgTextWindow; } // 人機的傷害不跳數字
  if (!(flags & F_DOT)) {
    // 同一敵人的閃白有最短間隔，避免多武器連擊時整片敵群持續全白
    if (e.flash <= -ENEMY.flashGap && !(flags & F_NOFLASH)) e.flash = ENEMY.flash;
    if (kb > 0 && (dx !== 0 || dy !== 0)) {
      // 連續擊退會疲勞：多件擊退武器疊加也無法把整圈敵人永遠擋在外面
      const k = knockbackImpulse(kb * st.kbMult * w.kbScale, e.kbResist, e.mass) / (1 + e.kbFat);
      e.kbFat = Math.min(FATIGUE.kbMax, e.kbFat + k / FATIGUE.kbUnit);
      e.kbx += dx * k; e.kby += dy * k;
      const s = Math.hypot(e.kbx, e.kby);
      if (s > KNOCKBACK.maxSpeed) { e.kbx *= KNOCKBACK.maxSpeed / s; e.kby *= KNOCKBACK.maxSpeed / s; }
    }
    leech(w, st.leech + (src?.p.leech ?? 0));
  }
  // 合作跟隨端：首領的生死由帶隊者決定
  if (guest && e.role === 'boss') { if (e.hp < 1) e.hp = 1; if (src && !(flags & (F_DOT | F_PROC))) onWeaponHit(w, e, src, dmg, critHit); return false; }
  if (e.hp <= 0 && saved(w.host ?? w, e)) return false;
  if (e.hp <= 0) {
    e.hp = 0; e.alive = false; if (w.host) { if (e.role !== 'boss') rtOf(w.host).kills.push(e.uid, w.side); } else if (w.coop && e.role !== 'boss') { if (guest) claimKill(w, e); else rtOf(w).kills.push(e.uid, w.coop.side); }
    flushDamageText(w, e);
    if (src) src.kills++;
    onEnemyKilled(w, e, src);
    if (src) { onWeaponKill(w, e.x, e.y, src); if (!(flags & F_PROC)) onKillEx(w, e.x, e.y, src); }
    if (src && !(flags & (F_DOT | F_PROC))) onWeaponHit(w, e, src, dmg, critHit);
    return true;
  }
  if (src && !(flags & (F_DOT | F_PROC))) onWeaponHit(w, e, src, dmg, critHit);
  return false;
}
/** 生命歸零時是否還有後手（灰血、死前鎖血、撲擊自爆）；true＝還沒倒下 */
export function saved(w: World, e: Enemy): boolean {
  if (greyStart(w, e)) return true;
  if (e.role === 'boss' && w.cheats.bossLock) { e.hp = 1; return true; }
  if (e.bossRt?.lg && e.bossRt.lg.lockT === undefined && !w.pvp) { // 對戰沒有死前鎖血
    e.bossRt.lg.lockT = LEGEND.deathLock; e.hp = 1; flushDamageText(w, e); emit(w, 'deathLock', e.x, e.y, e.boss, LEGEND.deathLock, 0, 0, e.bossRt.def.name); return true; }
  // 廚餘飛鳥：倒下前先撲向玩家自爆，之後才結算
  if (e.bossRt?.lg && e.bossRt.def.id === 'bird' && startDive(w, e)) return true;
  return false;
}
/** 持續失血（毒霧、樹根、黑暗）：每秒扣最大生命的比例，不會直接致死 */
export function drain(w: World, pct: number, dt: number): void {
  if (w.pvp?.on) { if (!w.cheats.god) pvpDrain(w, pct, dt); return; }
  const p = w.player; if (w.cheats.god || w.phase !== 'playing' || (w.coop && idle(w))) return;
  const v = Math.min(p.hp - 1, p.stats.maxHp * pct * dt); if (v > 0) { p.hp -= v; w.stats.damageTaken += v; }
}
/** 站在傳奇的領域或毒霧裡：持續失血並變慢 */
export function mire(w: World, pct: number, dt: number): void { drain(w, pct, dt); w.player.mireT = 0.12; }
/** 死前鎖血結束：直接倒下（廚餘飛鳥先撲擊自爆）。回傳是否已經倒下 */
export function lockOver(w: World, e: Enemy): boolean {
  if (w.cheats.bossLock) return false;
  if (e.bossRt!.def.id === 'bird' && startDive(w, e)) return false;
  killEnemy(w, e, null); return true;
}
/** 記錄對首領傷害（含最近 60 秒分格） */
export function addBossDmg(w: World, src: WeaponInst, v: number): void {
  src.bossDmg += v;
  const sec = Math.floor(w.time), k = sec % 60;
  if (src.bossStamp[k] !== sec) { src.bossStamp[k] = sec; src.bossRing[k] = 0; }
  src.bossRing[k] += v;
}
/** 最近 60 秒（含當前這一秒）對首領的傷害 */
export function boss60(w: World, src: { bossRing: number[]; bossStamp: number[] }): number {
  const now = Math.floor(w.time); let s = 0;
  for (let k = 0; k < 60; k++) if (now - src.bossStamp[k] < 60 && src.bossStamp[k] >= 0) s += src.bossRing[k];
  return s;
}
export function flushDamageText(w: World, e: Enemy): void {
  if (e.dmgAcc >= 0.5) emit(w, 'dmg', e.x, e.y - e.r, e.dmgAcc, e.dmgTier, e.uid, e.shredT > 0 ? 1 : 0);
  // 錯位棱鏡：本體受擊的光屑遠多於虛影
  if (e.dmgAcc >= 0.5 && (e.phantom || (e.bossRt?.lg?.split ?? 0) > 0)) emit(w, 'prismHit', e.x, e.y - e.r, e.phantom ? 3 : 16);
  e.dmgAcc = 0; e.dmgTier = 0; e.dmgT = 0;
}
function leech(w: World, amount: number): void {
  const p = w.player;
  if (amount <= 0 || p.leechCd > 0 || p.hp >= p.stats.maxHp) return;
  p.leechCd = CAPS.leechIcd;
  heal(w, capCurve(amount, SUSTAIN.leech) * w.diff.heal, true);
}
export function heal(w: World, v: number, quiet = false): void {
  const p = w.player, h = Math.min(v, p.stats.maxHp - p.hp);
  if (h <= 0) return;
  p.hp += h; w.stats.healed += h;
  if (!quiet) emit(w, 'heal', p.x, p.y, h);
}

// ── 異常狀態 ──────────────────────────────────────────────
/** 重現隊友的武器時不碰敵人的狀態 */
let mute = false;
export const setMute = (v: boolean): void => { mute = v; };
export const muted = (): boolean => mute;
export function stun(e: Enemy, t: number, freeze = false): void {
  if (mute) return;
  const m = e.role === 'boss' ? ENEMY.bossStunMul : isBig(e) ? ENEMY.eliteStunMul : 1;
  // 首領施放中不可被打斷，保證預警與實際傷害一致
  if (e.role === 'boss' && e.state !== EState.Chase) return;
  if (e.stunCd > 0) return;
  const k = t * m * (1 - e.ten);
  if (k <= e.stunT) return;
  e.stunT = k; e.stunCd = k + FATIGUE.stunImmune + FATIGUE.stunImmuneTen * e.ten;
  if (freeze) e.frozen = true;
}
export function slow(e: Enemy, mul: number, t: number): void {
  if (mute) return;
  const m = 1 - (1 - mul) * (e.role === 'boss' ? ENEMY.bossSlowMul : 1) * (1 - e.ten);
  if (e.slowT <= 0 || m <= e.slowMul) { e.slowMul = m; e.slowT = Math.max(e.slowT, t); }
}
/** 定身：雜兵與精英不看韌性直接停住，仍受暈眩免疫間隔限制；首領與傳奇只變慢，不打斷出手 */
export function pinDown(e: Enemy, t: number, mul: number, slowT: number): void {
  if (mute) return;
  if (e.role === 'boss') { if (e.slowT <= 0 || mul <= e.slowMul) e.slowMul = mul; e.slowT = Math.max(e.slowT, slowT); return; }
  if (e.stunCd > 0 || t <= e.stunT) return; e.stunT = t; e.stunCd = t + FATIGUE.stunImmune;
}
/** 固定倍率的緩速，不受韌性削弱 */
export function slowTo(e: Enemy, mul: number, t: number): void { if (mute) return; if (e.slowT <= 0 || mul <= e.slowMul) { e.slowMul = mul; e.slowT = Math.max(e.slowT, t); } }
export function vulnerable(e: Enemy, v: number, t: number): void { if (mute) return; if (e.vulnT <= 0 || v >= e.vuln) { e.vuln = v; e.vulnT = t; } }
export function mark(e: Enemy, v: number, t: number): void { if (mute) return; if (e.markT <= 0 || v >= e.mark) { e.mark = v; e.markT = t; } }
export function shred(w: World, e: Enemy, v: number, max: number, t: number): void {
  if (mute) return;
  e.shred = e.shredT > 0 ? Math.max(e.shred, Math.min(max, e.shred + v)) : Math.min(max, v);
  e.shredT = t * w.player.stats.durMult;
}
export function burn(w: World, e: Enemy, dps: number, t: number, src: WeaponInst): void {
  if (mute) return;
  if (e.burnT <= 0 || dps >= e.burnDps) { e.burnDps = dps; e.burnSrc = src; }
  e.burnT = Math.max(e.burnT, t * w.player.stats.durMult);
}
export function poison(w: World, e: Enemy, dps: number, max: number, t: number, src: WeaponInst): void {
  if (mute) return;
  if (e.poisonT <= 0) e.poisonN = 0;
  e.poisonN = Math.min(max, e.poisonN + 1);
  e.poisonDps = dps; e.poisonSrc = src; e.poisonT = t * w.player.stats.durMult;
}
export function bleed(w: World, e: Enemy, dps: number, t: number, src: WeaponInst): void {
  if (mute) return;
  if (e.bleedT <= 0) e.bleedN = 0;
  e.bleedN = Math.min(6, e.bleedN + 1);
  e.bleedDps = dps; e.bleedSrc = src; e.bleedT = t * w.player.stats.durMult;
}
/** 逐敵狀態更新（由 enemyAI 的單一迴圈呼叫） */
export function tickStatus(w: World, e: Enemy, dt: number): void {
  if (e.slowT > 0 && (e.slowT -= dt) <= 0) e.slowMul = 1;
  if (e.stunT > 0 && (e.stunT -= dt) <= 0) e.frozen = false;
  if (e.stunCd > 0) e.stunCd -= dt;
  if (e.kbFat > 0) e.kbFat = Math.max(0, e.kbFat - FATIGUE.kbDecay * dt);
  if (e.vulnT > 0) e.vulnT -= dt;
  if (e.markT > 0) e.markT -= dt;
  if (e.shredT > 0) e.shredT -= dt;
  if (e.silenceT > 0) e.silenceT -= dt;
  if (e.flash > -1) e.flash -= dt;
  if (e.touchCd > 0) e.touchCd -= dt;
  if (e.burnT > 0 || e.poisonT > 0 || e.bleedT > 0) {
    e.statusT -= dt;
    if (e.statusT <= 0) {
      const T = ENEMY.statusTick;
      e.statusT += T;
      if (e.burnT > 0) hurtEnemy(w, e, e.burnDps * T, e.burnSrc, 0, 0, 0, F_DOT | F_NOCRIT);
      if (e.alive && e.poisonT > 0) hurtEnemy(w, e, e.poisonDps * e.poisonN * T, e.poisonSrc, 0, 0, 0, F_DOT | F_NOCRIT);
      if (e.alive && e.bleedT > 0) hurtEnemy(w, e, e.bleedDps * e.bleedN * T, e.bleedSrc, 0, 0, 0, F_DOT | F_NOCRIT);
      if (!e.alive) return;
    }
    e.burnT -= dt; e.poisonT -= dt; e.bleedT -= dt;
  }
  if (e.dmgT > 0 && (e.dmgT -= dt) <= 0) flushDamageText(w, e);
}

// ── 範圍打擊 ──────────────────────────────────────────────
export type HitFn = (w: World, e: Enemy, src: WeaponInst) => void;
/** 圓形打擊；ox/oy 為擊退原點（預設圓心） */
export function strikeCircle(w: World, x: number, y: number, r: number, dmg: number, src: WeaponInst, kb: number, flags = 0, fn?: HitFn, ox = x, oy = y): number {
  const buf = pushBuf(w);
  const n = w.grid.query(x, y, r, buf);
  let hits = 0;
  for (let i = 0; i < n; i++) {
    const e = w.enemies.items[buf[i]];
    if (!e.alive) continue;
    const dx = e.x - ox, dy = e.y - oy, d = Math.hypot(dx, dy) || 1;
    hits++;
    fn?.(w, e, src);
    hurtEnemy(w, e, dmg, src, kb, dx / d, dy / d, flags);
  }
  popBuf(w);
  hitCrates(w, x, y, r, dmg);
  return hits;
}
export function strikeArc(w: World, x: number, y: number, r: number, ang: number, arc: number, dmg: number, src: WeaponInst, kb: number, fn?: HitFn): number {
  const buf = pushBuf(w);
  const n = w.grid.query(x, y, r, buf);
  let hits = 0;
  for (let i = 0; i < n; i++) {
    const e = w.enemies.items[buf[i]];
    if (!e.alive) continue;
    const dx = e.x - x, dy = e.y - y, d = Math.hypot(dx, dy) || 1;
    // 近身敵人放寬角度（以敵人半徑換算視角）
    const pad = Math.min(1.2, e.r / d);
    if (Math.abs(angDiff(Math.atan2(dy, dx), ang)) > arc / 2 + pad) continue;
    hits++;
    fn?.(w, e, src);
    hurtEnemy(w, e, dmg, src, kb, dx / d, dy / d, 0);
  }
  popBuf(w);
  hitCrates(w, x + Math.cos(ang) * r * 0.5, y + Math.sin(ang) * r * 0.5, r * 0.55, dmg);
  return hits;
}
/** 線段打擊：自 (x,y) 沿 ang 長 len、半寬 hw；kbSide 為 true 時往兩側推 */
export function strikeLine(w: World, x: number, y: number, ang: number, len: number, hw: number, dmg: number, src: WeaponInst, kb: number, fn?: HitFn, flags = 0): number {
  const c = Math.cos(ang), s = Math.sin(ang);
  const buf = pushBuf(w);
  const n = w.grid.query(x + c * len / 2, y + s * len / 2, len / 2 + hw, buf);
  let hits = 0;
  for (let i = 0; i < n; i++) {
    const e = w.enemies.items[buf[i]];
    if (!e.alive) continue;
    const dx = e.x - x, dy = e.y - y, along = dx * c + dy * s, side = Math.abs(-dx * s + dy * c);
    if (along < -e.r || along > len + e.r || side > hw + e.r) continue;
    hits++;
    fn?.(w, e, src);
    hurtEnemy(w, e, dmg, src, kb, c, s, flags);
  }
  popBuf(w);
  const steps = Math.ceil(len / 60);
  for (let k = 1; k <= steps; k++) hitCrates(w, x + c * (len * k) / steps, y + s * (len * k) / steps, hw + 10, dmg);
  return hits;
}
export function hitCrates(w: World, x: number, y: number, r: number, dmg: number): void {
  if (w.ghost) return;
  const C = MAP.chunk;
  const x0 = Math.floor((x - r - 16) / C), x1 = Math.floor((x + r + 16) / C), y0 = Math.floor((y - r - 16) / C), y1 = Math.floor((y + r + 16) / C);
  for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) {
    const ch = w.map.chunk(cx, cy);
    for (let i = 0; i < ch.crates.length; i++) {
      const k = ch.crates[i];
      // 符文石改為碰觸觸發，武器打不破
      if (k.broken || k.kind === 'shrine' || (k.x - x) ** 2 + (k.y - y) ** 2 > (r + k.r) ** 2) continue;
      k.hp -= dmg; k.flash = 0.08;
      if (k.hp <= 0) { w.map.breakCrate(ch, k); if (w.coop) say(w, { k: 'crate', x: ch.cx, y: ch.cy, b: k.bit, s: -1 }); crateBroken(w, k); }
    }
  }
}
type ShotFn = (sx: number, sy: number, vx: number, vy: number, dmg: number) => void;
/** 這把武器的攔截額度上限 */
export const parryCap = (w: World, i: WeaponInst): number => PARRY.cap * (1 + w.player.stats.ex.parry) * (i.id === 'sanctum_pillar' ? PARRY.wall : 1);
/** 每 tick 回補：每把武器各算各的 */
export function refillParry(w: World, dt: number): void { const v = PARRY.regen * (1 + w.player.stats.ex.parry) * dt; for (const i of w.weapons) { const m = parryCap(w, i); i.parry = Math.min(m, (i.parry ?? m) + v * (i.id === 'sanctum_pillar' ? PARRY.wall : 1)); } }
const quota = (w: World, i: WeaponInst): number => (i.parry ??= parryCap(w, i));
/** NvN 決鬥：全隊共用同一種武器的額度，記下用量告訴隊友 */
function spend(w: World, i: WeaponInst, n: number): void { const P = w.pvp; if (P?.on && P.teams.length) P.used[i.id] = (P.used[i.id] ?? 0) + n; }
/** 隊友用掉的額度從我同一種武器上扣 */
export function teamSpent(w: World, id: string, n: number): void { for (const i of w.weapons) if (i.id === id) i.parry = Math.max(0, quota(w, i) - n); }
/** 攔截圓內敵彈，回傳數量；消耗這把武器自己的額度，額度不足就穿過去。首領、傳奇與對戰對手的攻擊耗 PARRY.boss */
export const clearShots = (w: World, src: WeaponInst, x: number, y: number, r: number, fn?: ShotFn): number => sweepShots(w, src, x, y, r, null, fn);
/** 攔截碰到線段的敵彈 */
export function clearLine(w: World, src: WeaponInst, x0: number, y0: number, x1: number, y1: number, hw: number): number {
  const dx = x1 - x0, dy = y1 - y0, L2 = dx * dx + dy * dy || 1;
  return sweepShots(w, src, (x0 + x1) / 2, (y0 + y1) / 2, Math.sqrt(L2) / 2 + hw, (x, y, r) => { const k = Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / L2)); return (x - x0 - dx * k) ** 2 + (y - y0 - dy * k) ** 2 < (hw + r) ** 2; });
}
function sweepShots(w: World, src: WeaponInst, x: number, y: number, r: number, test: ((x: number, y: number, r: number) => boolean) | null, fn?: ShotFn): number {
  if (quota(w, src) < 1) return 0;
  const got = w.pvp?.on ? clearRivalShots(w, src, x, y, r, test, fn) : 0;
  const buf = pushBuf(w);
  const n = w.shotGrid.query(x, y, r, buf);
  let c = 0;
  for (let i = 0; i < n; i++) {
    const s = w.shots.items[buf[i]];
    const cost = s.heavy ? PARRY.boss : 1;
    if (!s.alive || src.parry! < cost || (test && !test(s.x, s.y, s.r))) continue;
    s.alive = false; c++; src.parry! -= cost; spend(w, src, cost); w.stats.parried++; if (s.fuse) burst(w, s);
    fn?.(s.x, s.y, s.vx, s.vy, s.dmg);
    emit(w, 'block', s.x, s.y, 1);
  }
  popBuf(w);
  return c + got;
}
/** 對戰：對手射來的飛行物比照首領重彈，消耗也相同。命中由被打的一方結算，所以在這裡攔下就不會受傷 */
function clearRivalShots(w: World, src: WeaponInst, x: number, y: number, r: number, test: ((x: number, y: number, r: number) => boolean) | null, fn?: ShotFn): number {
  let c = 0;
  for (const G of w.ghosts) {
    if (!G.on || !w.pvp!.rivals.some((q) => q.side === G.side)) continue;
    for (const s of G.w.projectiles.live) {
      if (src.parry! < PARRY.boss) return c; if (!s.alive || !parryable(s) || (test ? !test(s.x, s.y, s.r) : (s.x - x) ** 2 + (s.y - y) ** 2 > (r + s.r) ** 2)) continue;
      s.alive = false; c++; src.parry! -= PARRY.boss; spend(w, src, PARRY.boss); w.stats.parried++; fn?.(s.x, s.y, s.vx, s.vy, s.dmg); emit(w, 'block', s.x, s.y, 1);
    }
  }
  return c;
}

// ── 玩家受傷 ──────────────────────────────────────────────
/** foeName 裡不算首領的名稱 */
const MOBS = new Set(['雜兵', '精英', '黑潮燈塔']);
/** heavy：首領飛行物走獨立命中間隔，不會被雜兵接觸的無敵時間吃掉 */
/** blue：地方傳奇的藍色攻擊，閃避被動無效，也不吃其他攻擊（含閃避）留下的無敵時間 */
export function hurtPlayer(w: World, raw: number, fromX: number, fromY: number, heavy = false, by = '', blue = false, own: Enemy | null = null): boolean {
  const p = w.player;
  if (w.coop && (w.coop.me || w.coop.won || idle(w))) return false; // 隊友的命中由他自己的裝置判定；暫停、選牌、倒下時無敵
  if (w.pvp?.on) return pvpHurt(w, raw, blue);
  if ((blue ? p.blueT : heavy ? p.shotT : p.iframe) > 0 || (p.blinkT > 0 && !blue) || w.cheats.god || w.phase !== 'playing' || !(raw > 0)) return false;
  // 閃現時碰上藍色攻擊：無敵無效，所有閃現次數一起進入冷卻
  if (blue && p.blinkT > 0) { p.blinkN = 0; p.blinkCd = 0; emit(w, 'blinkLost', p.x, p.y); }
  if (!blue && raw < LEGEND_FX.thor.kill && p.stats.dodge > 0 && w.rng.next() < p.stats.dodge) { if (heavy) p.shotT = TRAITS.dodgeIframe; else p.iframe = TRAITS.dodgeIframe; emit(w, 'dodge', p.x, p.y); return false; }
  if (w.fx?.boss && (heavy || blue || own?.role === 'boss' || (by && !MOBS.has(by)))) raw *= fxMul(w.fx, 'boss'); // 多人增益：首領與傳奇的傷害
  let d = absorb(w, mitigate(raw, p.stats.armor) * (1 - p.stats.cut));
  // 空間行者的藍色攻擊：同一位只會手下留情一次，留下 1 滴
  if (blue && own?.bossRt?.def.id === 'walker' && d >= p.hp && p.hp > LEGEND_FX.walker.mercy && w.field.mercy !== own.uid) { w.field.mercy = own.uid; d = p.hp - 1; }
  w.stats.damageTaken += Math.min(d, Math.max(0, p.hp)); p.hp -= d; if (heavy) p.shotT = BOSS_SHOT.icd; else p.iframe = p.stats.iframe; if (blue) p.blueT = p.stats.iframe; p.hurtFlash = 0.25;
  if (d > 0) emit(w, 'playerHurt', p.x, p.y, d, fromX, fromY); else emit(w, 'block', p.x, p.y, 1);
  if (p.hp <= 1 && w.cheats.last) p.hp = 1;
  const duo = w.coop !== null || w.host !== null, oath = p.hp <= 0 ? w.passives.find((x) => x.id === 'undying_oath' && x.level >= (duo ? COOP.oathMin : OATH_FULL)) : undefined;
  if (oath) {
    // 不滅誓約：圓滿才會觸發；再起後扣 5 級，須重新升滿。合作時 4 級起就能復活自己，每次扣 3 級
    const all = duo && oath.level >= OATH_FULL; lifeEnd(w); lifeStart(w); oath.level = Math.max(1, oath.level - (duo ? COOP.oathCost : OATH_COST)); p.hp = 1; refreshStats(w);
    p.hp = p.stats.maxHp * EX_RULE.reviveHp; p.plagueT = p.gasT = p.stunT = p.slowT = 0; p.iframe = p.shotT = p.blueT = EX_RULE.reviveIframe;
    emit(w, 'revive', p.x, p.y); if (all) { if (w.host) { say(w.host, { k: 'bless', _f: w.side }); coopBless(w.host, mateOf(w.host, w.side)?.name ?? ''); botEvent(w.host, -1, { k: 'bless' }, w.side); } else say(w, { k: 'bless' }); } // 合作圓滿：全隊復活並回滿血
    return true;
  }
  if (p.hp <= 0 && w.coop) { w.stats.killer = by || '雜兵'; coopDown(w); }
  else if (p.hp <= 0 && w.pvp) pvpDown(w);
  else if (p.hp <= 0) { p.hp = 0; w.stats.killer = by || '雜兵'; w.phase = 'gameover'; emit(w, 'gameover', p.x, p.y); }
  else {
    onPlayerHurt(w);
    // 殉道血印：受傷立即反擊
    for (const i of w.weapons) if (i.p.vengeCd && i.t >= i.p.vengeCd) { i.t = 0; i.seq = i.s.count; i.n = 0; i.venge = true; }
  }
  return true;
}
/** 敵方控場命中玩家：暈眩後有免疫期，緩速取較強者；皆有上限，避免被控到死 */
export function ccPlayer(w: World, stunT: number, slowMul: number, slowT: number): void {
  const p = w.player;
  if (w.cheats.god || p.blinkT > 0 || w.phase !== 'playing' || w.pvp?.alt || (w.coop && (w.coop.me || idle(w)))) return;
  stunT *= 1 - p.stats.ccRes; slowT *= 1 - p.stats.ccRes;
  if (stunT > 0 && p.ccImmuneT <= 0 && p.stunT <= 0) {
    p.stunT = Math.min(PLAYER_CC.stunMax, stunT); p.ccImmuneT = p.stunT + PLAYER_CC.immune;
    emit(w, 'playerCC', p.x, p.y, 1, p.stunT);
  }
  if (slowMul > 0 && slowMul < 1) {
    const m = Math.max(PLAYER_CC.slowMin, slowMul);
    if (p.slowT <= 0 || m <= p.slowMul) p.slowMul = m;
    const was = p.slowT;
    p.slowT = Math.min(PLAYER_CC.slowTMax, Math.max(p.slowT, slowT));
    if (was <= 0) emit(w, 'playerCC', p.x, p.y, 0, p.slowT);
  }
}
export function requestHitStop(w: World, t: number): void { w.hitStop = Math.min(HITSTOP.max, Math.max(w.hitStop, t)); }
