/** 單位層：障礙、木箱、掉落物、敵人、玩家、召喚物依 y 排序繪製；我方投射物另層。 */
import { SealRenderer } from './sealRenderer';
import { COOP } from '../config/coop';
import { PINNED } from '../config/legends';
import { PVP, SIDE_COLORS } from '../config/pvp';
import { isLegend } from '../config/legends';
import { drawLegend, drawTideBack, drawTideFront } from './legendRenderer';
import { RUNES, runeKindOf } from '../config/biomes';
import { BOSS_SIGS } from '../config/bossSigs';
import { BOSSES, ROSTER } from '../config/bosses';
import { CYCLE_COLORS, PAL } from '../config/palette';
import { EX_BOSS } from '../config/enemies';
import { MAP } from '../config/balance';
import type { Companion, Crate, Enemy, Gem, Obstacle, Pickup, Projectile } from '../sim/contracts';
import { EState, Motion } from '../sim/contracts';
import type { World } from '../sim/world';
import type { Camera } from './camera';
import { arcLine, INK, line, rgba, TAU, type Ctx, circ, poly, rod, shade } from './draw';
import type { MapRenderer } from './mapRenderer';
import { blit, blitRot, type Sprite, type SpriteCache } from './spriteCache';

const enum K { Obstacle, Crate, Enemy, Player, Companion }
interface Item { y: number; k: K; ref: unknown }
const FRAME_RATE = 7;

export class EntityRenderer {
  private items: Item[] = []; private n = 0; private order: Item[] = [];
  drawn = 0; /** 觀看別人時不畫地上的經驗 */ noGems = false;
  private seal = new SealRenderer();
  constructor(private sp: SpriteCache, private map: MapRenderer) {}
  private push(y: number, k: K, ref: unknown): void { const it = this.items[this.n] ?? (this.items[this.n] = { y: 0, k, ref }); it.y = y; it.k = k; it.ref = ref; this.n++; }

  /** 寶箱畫在單位與特效之上並附光柱：怪海再密也看得到 */
  drawChests(c: Ctx, w: World, cam: Camera, t: number): void {
    for (const p of w.pickups.live) {
      if (p.kind !== 'chest' || !cam.visible(p.x, p.y, 60)) continue;
      const H = cam.hh * 1.1, g = c.createLinearGradient(0, p.y - H, 0, p.y);
      g.addColorStop(0, 'rgba(255,214,110,0)'); g.addColorStop(1, 'rgba(255,214,110,0.5)');
      c.globalAlpha = 0.75 + 0.2 * Math.sin(t * 4); c.fillStyle = g; c.fillRect(p.x - 9, p.y - H, 18, H); c.globalAlpha = 1;
      this.pickup(c, p, t);
    }
  }
  drawLoot(c: Ctx, w: World, cam: Camera, a: number, t: number): void {
    if (!this.noGems) for (const g of w.gems.live) if (cam.visible(g.x, g.y, 20)) this.gem(c, g, a, t);
    for (const p of w.pickups.live) if (p.kind !== 'chest' && cam.visible(p.x, p.y, 40)) this.pickup(c, p, t);
  }
  private gem(c: Ctx, g: Gem, a: number, t: number): void { blit(c, this.sp.gem(g.tier), g.px + (g.x - g.px) * a, g.py + (g.y - g.py) * a + (g.state ? 0 : Math.sin(t * 3 + g.idx) * 1.8)); }
  private pickup(c: Ctx, p: Pickup, t: number): void {
    const col = p.kind === 'chest' ? PAL.gold : p.kind === 'meat' ? '#ff9a6a' : p.kind === 'bomb' ? PAL.holy : PAL.gold;
    c.globalAlpha = 0.5 + 0.2 * Math.sin(t * 5); blit(c, this.sp.disc('pk' + p.kind, col, 0.55, 0), p.x, p.y, p.kind === 'chest' ? 0.75 : 0.45); c.globalAlpha = 1;
    if (p.kind === 'chest') { c.globalAlpha = 0.6; blitRot(c, this.sp.runeRing(PAL.gold), p.x, p.y + 4, 0.5, t * 0.6); c.globalAlpha = 1; }
    blit(c, this.sp.glyph(p.kind, '#fff'), p.x, p.y + Math.sin(t * 3.5 + p.idx) * 3 - 3, p.kind === 'chest' ? 0.72 : 0.55);
  }
  private world: World | null = null; private calm = false;
  drawUnits(c: Ctx, w: World, cam: Camera, a: number, t: number): void {
    this.world = w; this.calm = !!w.coop && (w.level >= COOP.calmLv || w.mates.some((m) => m.lv >= COOP.calmLv));
    this.n = 0; const A = w.pvp?.on ? w.pvp : null; // 決鬥場外全黑：外面的樹石不畫
    const C = MAP.chunk, x0 = Math.floor((cam.x - cam.hw - 90) / C), x1 = Math.floor((cam.x + cam.hw + 90) / C), y0 = Math.floor((cam.y - cam.hh - 60) / C), y1 = Math.floor((cam.y + cam.hh + 100) / C);
    for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) {
      const ch = w.map.chunk(cx, cy);
      for (const o of ch.obstacles) if (cam.visible(o.x, o.y, 90) && (!A || (o.x - A.cx) ** 2 + (o.y - A.cy) ** 2 < PVP.arenaR ** 2)) this.push(o.y + o.hh, K.Obstacle, o);
      for (const k of ch.crates) if (!k.broken && cam.visible(k.x, k.y, 40)) this.push(k.y + 8, K.Crate, k);
    }
    for (const o of w.map.seals) if (cam.visible(o.x, o.y, 120)) this.push(o.y + o.hh, K.Obstacle, o);
    for (const e of w.enemies.live) if (cam.visible(e.x, e.y, 100)) this.push(e.y + e.r * 0.5, K.Enemy, e);
    for (const m of w.companions) this.push(m.kind === 'falcon' ? m.y + 60 : m.y + 8, K.Companion, m);
    for (const G of w.ghosts) if (G.on) for (const m of G.w.companions) if (cam.visible(m.x, m.y, 60)) this.push(m.kind === 'falcon' ? m.y + 60 : m.y + 8, K.Companion, m);
    this.push(w.player.y + 8, K.Player, null);
    const L = this.order; L.length = this.n;
    for (let i = 0; i < this.n; i++) L[i] = this.items[i];
    L.sort((p, q) => p.y - q.y);
    this.drawn = this.n;
    for (let i = 0; i < L.length; i++) {
      const it = L[i];
      if (it.k === K.Enemy) this.enemy(c, it.ref as Enemy, a, t);
      else if (it.k === K.Obstacle) { const o = it.ref as Obstacle; if (o.kind === 'seal') this.seal.draw(c, o, w.map.seals, w.time); else this.map.obstacle(c, o, w.map); }
      else if (it.k === K.Crate) { const k = it.ref as Crate, s = this.sp.crate(k.kind, k.v); if (k.kind === 'shrine') { const col = RUNES[runeKindOf(k.v ?? 0)].color; c.globalAlpha = 0.6; blitRot(c, this.sp.runeRing(col), k.x, k.y, 0.95 + Math.sin(t * 2) * 0.04, t * 0.5); c.globalAlpha = 1; } blit(c, k.flash > 0 ? this.sp.white('crate:' + k.kind + (k.v ?? ''), s) : s, k.x, k.y); k.flash = Math.max(0, k.flash - 1 / 60); }
      else if (it.k === K.Companion) this.companion(c, it.ref as Companion, a, t);
      else this.player(c, w, a, t);
    }
  }
  private enemy(c: Ctx, e: Enemy, a: number, t: number): void {
    const x = e.px + (e.x - e.px) * a, y = e.py + (e.y - e.py) * a, mirror = Math.cos(e.face) < 0, ex = e.role === 'exElite' || e.role === 'exGrunt', boss = e.role === 'boss';
    // 多人後期：遠處的農民與哥布林固定同一張圖，不轉身也不踏步
    if (this.calm && e.role === 'normal' && !e.tide && (e.def.id === 'serf' || e.def.id === 'goblin')) { const p = this.world!.player; if ((x - p.x) ** 2 + (y - p.y) ** 2 > COOP.calmFar ** 2) { const s = this.sp.enemy(e.def.id, 1, false); blit(c, e.flash > 0 ? this.sp.white(`enemy:${e.def.id}:1`, s) : s, x, y + e.r * 0.75, (e.r / e.def.r) * 0.74); return; } }
    const moving = e.stunT <= 0 && e.state !== EState.Cast, f = moving ? Math.floor(t * FRAME_RATE * (0.7 + e.speed / 160) + e.idx) & 3 : 1;
    if (e.rival >= 0) { this.rival(c, e, x, y, t); return; }
    if (isLegend(e.boss)) { drawLegend(c, this.sp, e, x, y, t); return; }
    const feet = y + e.r * 0.75;
    let s: Sprite, key: string, k: number;
    if (e.boss >= 0) { const bi = e.boss % ROSTER; s = this.sp.boss(bi, f, mirror); key = `boss:${bi}:${f}${mirror ? 'm' : ''}`; k = boss ? (e.r / BOSSES[bi].look.bulk / 38) * 1.75 : e.role === 'exElite' ? 1.75 * EX_BOSS.elite.scale : 1.75 * EX_BOSS.grunt.scale * 1.08; }
    else { s = this.sp.enemy(e.def.id, f, mirror); key = `enemy:${e.def.id}:${f}${mirror ? 'm' : ''}`; k = (e.r / e.def.r) * (e.def.id === 'heavy' ? 1.12 : e.def.id === 'cavalry' ? 0.8 : e.def.id === 'shield' ? 0.82 : 0.74); }
    if (e.tide) { drawTideBack(c, this.sp, e, x, y, t); blit(c, this.sp.white(key, s, true), x, feet, k); drawTideFront(c, e, x, y, t); return; }
    if (boss) {
      const rt = e.bossRt, col = CYCLE_COLORS[Math.min(CYCLE_COLORS.length - 1, rt?.cycle ?? 0)];
      c.globalAlpha = 0.75; blitRot(c, this.sp.runeRing(rt?.phase === 2 ? PAL.danger : col), x, feet - 4, (e.r * 3.1) / 128, t * (rt?.phase === 2 ? 1.6 : 0.6));
      const th = BOSS_SIGS[BOSSES[e.boss % ROSTER].id].color, hot = rt?.phase === 2; c.globalAlpha = hot ? 0.55 : 0.32; blit(c, this.sp.disc('aura' + th, th, 0.75, 0), x, y - e.r * 0.4, (e.r * (hot ? 5 : 3.8)) / 128); if (hot) { c.globalAlpha = 0.7; blitRot(c, this.sp.runeRing(th), x, feet - 4, (e.r * 4.3) / 128, -t * 1.1); } if (rt?.skill?.type === 'sig') { c.globalAlpha = 0.85; for (let q = 0; q < 6; q++) { const a = t * 3 + (q / 6) * TAU, R = e.r * 1.9; c.save(); c.translate(x + Math.cos(a) * R, y - e.r * 0.5 + Math.sin(a) * R * 0.55); c.rotate(a + 1.57); poly(c, [0, -11, 4, 0, 0, 11, -4, 0], th, '#0c0a0c', 2); c.restore(); } }
      c.globalAlpha = 1;
    } else if (e.role === 'elite') { c.globalAlpha = 0.55; arcLine(c, x, feet - 2, e.r * 1.25, 0, TAU, PAL.gold, 2.5); c.globalAlpha = 1; }
    else if (e.role === 'exElite') { c.globalAlpha = 0.6; arcLine(c, x, feet - 2, e.r * 1.2, 0, TAU, '#a07a4a', 3); c.globalAlpha = 1; }
    if (e.bounty === 2) { c.globalAlpha = 0.8; blitRot(c, this.sp.runeRing('#ff7a4a'), x, feet - 2, (e.r * 3.4) / 128, t * 1.2); c.globalAlpha = 1; }
    else if (e.bounty === 1) { c.globalAlpha = 0.55; arcLine(c, x, feet - 1, e.r * 1.15, 0, TAU, '#ff7a4a', 2); c.globalAlpha = 1; }
    if (e.state === EState.Dash) { for (let g = 1; g <= 3; g++) { c.globalAlpha = 0.24 / g; blit(c, s, x - e.dashX * g * 22, feet - e.dashY * g * 22, k); } c.globalAlpha = 1; }
    blit(c, e.flash > 0 ? this.sp.white(key, s) : s, x, feet, k);
    const top = feet - 58 * k;
    if (e.frozen && e.stunT > 0) { c.globalAlpha = 0.5; c.fillStyle = PAL.ice; c.beginPath(); c.moveTo(x - e.r, feet); c.lineTo(x - e.r * 1.1, feet - e.r * 2); c.lineTo(x, feet - e.r * 2.9); c.lineTo(x + e.r * 1.1, feet - e.r * 2.1); c.lineTo(x + e.r, feet); c.closePath(); c.fill(); c.globalAlpha = 0.9; c.strokeStyle = '#e8f8ff'; c.lineWidth = 1.5; c.stroke(); c.globalAlpha = 1; }
    if (e.def.ai === 'shield' && !boss && !ex) { const q = e.r + 5; arcLine(c, x, y, q, e.face - 0.85, e.face + 0.85, INK, 8); arcLine(c, x, y, q, e.face - 0.85, e.face + 0.85, e.shredT > 0 ? '#9aa84a' : '#aab6cc', 4.5); }
    // 狀態點
    let o = 0; const dot = (col: string): void => { c.fillStyle = col; c.fillRect(x - 8 + o * 6, feet + 3, 4, 4); o++; };
    if (e.burnT > 0) dot(PAL.fire); if (e.poisonT > 0) dot(PAL.venom); if (e.bleedT > 0) dot(PAL.blood); if (e.markT > 0 || e.vulnT > 0) dot(PAL.soul);
    if (boss) { const col = CYCLE_COLORS[Math.min(CYCLE_COLORS.length - 1, e.bossRt?.cycle ?? 0)]; blit(c, this.sp.crown(col), x, top - 6 + Math.sin(t * 2.5) * 2, 1.05); if ((e.bossRt?.guardT ?? 0) > 0) { c.globalAlpha = 0.55; arcLine(c, x, y - e.r * 0.5, e.r * 1.6, 0, TAU, '#bcd0ff', 4); c.globalAlpha = 1; } }
    if (e.role === 'exElite' || e.role === 'elite' || (e.def.ai === 'heavy' && !boss && !ex)) this.bar(c, x, top - 2, Math.max(30, e.r * 2), e.hp / e.maxHp);
    if (ex) this.tag(c, e.boss % ROSTER, x, top - (e.role === 'exElite' ? 9 : 1), e.role === 'exElite');
  }
  /** 對戰模式的對手：與主角同款造型，以座位顏色區分 */
  private rival(c: Ctx, e: Enemy, x: number, y: number, t: number): void {
    const P = this.world?.pvp, r = P?.rivals.find((q) => q.side === e.rival), col = SIDE_COLORS[e.rival] ?? '#fff', mirror = Math.cos(e.face) < 0, f = Math.hypot(e.vx, e.vy) > 20 ? Math.floor(t * 9) & 3 : 1, s = this.sp.player(f, mirror);
    c.globalAlpha = 0.7; blitRot(c, this.sp.runeRing(col), x, y + 10, 0.62, t * 0.8); c.globalAlpha = 0.9; arcLine(c, x, y + 9, 19, 0, TAU, col, 3); c.globalAlpha = r?.inv ? 0.45 : 1;
    blit(c, e.flash > 0 ? this.sp.white(`player:${f}${mirror ? 'm' : ''}`, s) : s, x, y + 11, 0.95); c.globalAlpha = 1;
    { const k = Math.max(0, Math.min(1, (r?.hp ?? 100) / 100)); c.fillStyle = '#0c0a0c'; c.fillRect(x - 22, y + 19, 44, 7); c.fillStyle = k > 0.35 ? '#5fce6a' : '#ff4b3c'; c.fillRect(x - 20.5, y + 20.5, 41 * k, 4); }
    c.font = '700 14px "Noto Sans TC", "PingFang TC", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'alphabetic'; c.lineJoin = 'round'; c.strokeStyle = '#0c0a0c'; c.lineWidth = 4; const nm = r?.name ?? ''; c.strokeText(nm, x, y - 42); c.fillStyle = col; c.fillText(nm, x, y - 42);
  }
  private bar(c: Ctx, x: number, y: number, w: number, k: number): void { c.fillStyle = '#0c0a0c'; c.fillRect(x - w / 2 - 1.5, y - 1.5, w + 3, 6); c.fillStyle = '#c8323c'; c.fillRect(x - w / 2, y, w * Math.max(0, k), 3); }
  private tag(c: Ctx, bi: number, x: number, y: number, elite: boolean): void {
    const s = this.sp.get(`tag:${bi}:${elite ? 1 : 0}`, 64, 22, 0.5, 1, (g) => { g.font = '700 15px "Noto Serif TC", "Songti TC", "PMingLiU", serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.strokeStyle = '#0c0a0c'; g.lineWidth = 4; g.strokeText(BOSSES[bi].name, 0, -11); g.fillStyle = elite ? '#d8b888' : '#a89c8a'; g.fillText(BOSSES[bi].name, 0, -11); });
    c.globalAlpha = elite ? 1 : 0.72; blit(c, s, x, y, elite ? 0.95 : 0.72); c.globalAlpha = 1;
  }
  /** 最上層的主角輪廓：再多特效也找得到自己 */
  playerMarker(c: Ctx, w: World, a: number, t: number): void {
    const p = w.player, x = p.px + (p.x - p.px) * a, y = p.py + (p.y - p.py) * a, mirror = p.fx < 0, f = p.moving ? Math.floor(t * 9) & 3 : 1;
    c.globalAlpha = 0.42; blit(c, this.sp.player(f, mirror), x, y + 11, 0.86);
    c.globalAlpha = 0.9; arcLine(c, x, y + 9, 18, 0, TAU, '#0c0a0c', 5); arcLine(c, x, y + 9, 18, 0, TAU, '#8fd8ff', 2.5);
    if (p.slowT > 0) { c.globalAlpha = 0.85; arcLine(c, x, y + 9, 23, t * 2, t * 2 + TAU * 0.8, '#7ab8ff', 3); }
    if (p.stunT > 0) {
      c.globalAlpha = 1; c.fillStyle = '#ffe36a';
      for (let i = 0; i < 3; i++) { const q = t * 7 + (i / 3) * TAU, sx = x + Math.cos(q) * 14, sy = y - 26 + Math.sin(q) * 5; c.fillRect(sx - 3, sy - 1, 6, 2); c.fillRect(sx - 1, sy - 3, 2, 6); }
    }
    if (w.field.guideT > w.time) this.guide(c, w, x, y, t);
    c.globalAlpha = 1; const k = w.pvp?.on ? w.pvp.hp / 100 : p.hp / p.stats.maxHp; c.fillStyle = '#0c0a0c'; c.fillRect(x - 19, y + 18, 38, 6); c.fillStyle = p.plagueT > 0 ? '#2c2a24' : k > 0.35 ? '#5fce6a' : '#ff4b3c'; c.fillRect(x - 17.5, y + 19.5, 35 * Math.max(0, k), 3);
  }
  /** 頭頂的藍色小箭頭：指向最近一位還沒被擊敗的地方傳奇 */
  private guide(c: Ctx, w: World, x: number, y: number, t: number): void {
    let q: { x: number; y: number } | null = null, bd = Infinity; for (const s of w.map.sites) if (s.state !== 2) { const d = (s.x - w.player.x) ** 2 + (s.y - w.player.y) ** 2; if (d < bd) { bd = d; q = s; } }
    if (!q) return; const an = Math.atan2(q.y - w.player.y, q.x - w.player.x), u = Math.cos(an), v = Math.sin(an), b = Math.sin(t * 8) * 2, cx = x + u * b, cy = y - 42 + v * b;
    c.globalAlpha = Math.min(1, (w.field.guideT - w.time) * 3); poly(c, [cx + u * 15, cy + v * 15, cx - u * 9 - v * 10, cy - v * 9 + u * 10, cx - u * 4, cy - v * 4, cx - u * 9 + v * 10, cy - v * 9 - u * 10], '#4aa8ff', '#0b1420', 3); c.globalAlpha = 1;
  }
  private player(c: Ctx, w: World, a: number, t: number): void {
    const p = w.player, x = p.px + (p.x - p.px) * a, y = p.py + (p.y - p.py) * a, mirror = p.fx < 0, f = p.moving ? Math.floor(t * 9) & 3 : 1;
    // 空間行者固定視角後鏡頭不再跟著人：腳下亮起不閃爍的黃光，隨時找得到自己
    if (w.field.lock) { c.globalAlpha = 0.9; blit(c, this.sp.disc('here', '#ffd23a', 0.85, 0), x, y - 2, 1.25); c.globalAlpha = 1; arcLine(c, x, y + 9, 20, 0, TAU, '#ffe27a', 3); }
    c.globalAlpha = 0.5; arcLine(c, x, y + 9, 17, 0, TAU, '#8fd8ff', 2); c.globalAlpha = 1;
    { const q = Math.atan2(p.fy, p.fx), cx = x + Math.cos(q) * 25, cy = y + 9 + Math.sin(q) * 25; c.fillStyle = '#8fd8ff'; c.beginPath(); c.moveTo(cx + Math.cos(q) * 6, cy + Math.sin(q) * 6); c.lineTo(cx + Math.cos(q + 2.3) * 6, cy + Math.sin(q + 2.3) * 6); c.lineTo(cx + Math.cos(q - 2.3) * 6, cy + Math.sin(q - 2.3) * 6); c.fill(); }
    if (p.iframe > 0 && Math.floor(t * 22) % 2 === 0) c.globalAlpha = 0.35;
    const s = this.sp.player(f, mirror);
    blit(c, p.hurtFlash > 0.16 ? this.sp.white(`player:${f}${mirror ? 'm' : ''}`, s) : s, x, y + 11, 0.86);
    c.globalAlpha = 1;
    const k = w.pvp?.on ? w.pvp.hp / 100 : p.hp / p.stats.maxHp; c.fillStyle = '#0c0a0c'; c.fillRect(x - 19, y + 18, 38, 6); c.fillStyle = p.plagueT > 0 ? '#2c2a24' : k > 0.35 ? '#5fce6a' : '#ff4b3c'; c.fillRect(x - 17.5, y + 19.5, 35 * Math.max(0, k), 3);
  }
  private companion(c: Ctx, m: Companion, a: number, t: number): void {
    const x = m.px + (m.x - m.px) * a, y = m.py + (m.y - m.py) * a, gold = m.src.evolved, col = gold ? m.src.def.evoColor : m.src.def.color;
    if (m.kind === 'falcon') { c.fillStyle = 'rgba(0,0,0,0.3)'; c.beginPath(); c.ellipse(x, y + 26, 9, 4, 0, 0, TAU); c.fill(); const flap = 0.62 + Math.sin(t * 16 + m.slot) * 0.1; c.save(); c.translate(x, y); c.rotate(m.ang); c.scale(0.72, flap * 1.05); blit(c, this.sp.glyph('scout_falcon', col), 0, 0); c.restore(); }
    else if (m.kind === 'knight') { c.globalAlpha = 0.82; blit(c, this.sp.ghost(Math.cos(m.ang) < 0, gold), x, y + 12 + Math.sin(t * 3 + m.slot) * 2, 0.84); c.globalAlpha = 1; }
    else if (m.kind === 'wolf' || m.kind === 'bone') this.beast(c, m, x, y, t, col, gold);
    else { blit(c, this.sp.disc('lan' + gold, col, 0.5, 0), x, y, 0.7 + Math.sin(t * 6) * 0.05); blitRot(c, this.sp.glyph('soul_lantern', col), x, y + Math.sin(t * 3 + m.slot) * 4, 0.62, Math.sin(t * 2.2) * 0.14); }
  }
  /** 地面召喚物：霜狼、骸骨兵 */
  private beast(c: Ctx, m: Companion, x: number, y: number, t: number, col: string, gold: boolean): void {
    const run = Math.hypot(m.x - m.px, m.y - m.py) > 0.3, hop = run ? Math.abs(Math.sin(t * 11 + m.slot)) * 4 : 0, left = Math.cos(m.ang) < 0, wolf = m.kind === 'wolf', k = wolf ? (gold && m.slot === 0 ? 1.25 : 0.82) : 0.8;
    c.fillStyle = 'rgba(0,0,0,0.35)'; c.beginPath(); c.ellipse(x, y + 9, 13 * k, 4.5 * k, 0, 0, TAU); c.fill();
    const s = this.sp.get(`beast:${m.kind}:${col}`, 64, 56, 0.5, 0.9, (g) => (wolf ? wolfBody(g, col) : boneBody(g, col)));
    c.globalAlpha = wolf ? 0.94 : Math.min(1, m.t * 3, Math.max(0.1, (m.src.s.dur - m.t) * 2));
    c.save(); c.translate(x, y + 9 - hop); c.scale(left ? -1 : 1, 1); c.rotate(run ? Math.sin(t * 11 + m.slot) * 0.09 : 0); blit(c, s, 0, 0, k); c.restore(); c.globalAlpha = 1;
  }
  /** 我方投射物 */
  drawProjectiles(c: Ctx, w: World, cam: Camera, a: number, dense: number, /** 隊友的武器在時停中不畫離手的投擲物 */ halt = false): void {
    const P = w.player, plx = P.px + (P.x - P.px) * a, ply = P.py + (P.y - P.py) * a;
    for (const p of w.projectiles.live) {
      if (p.motion === Motion.SpikeLine || (halt && PINNED.has(p.vis))) continue;
      const x = p.px + (p.x - p.px) * a, y = p.py + (p.y - p.py) * a;
      if (!cam.visible(x, y, 90)) continue;
      this.projectile(c, p, x, y, plx, ply, dense);
    }
    c.globalAlpha = 1;
  }
  private projectile(c: Ctx, p: Projectile, x: number, y: number, plx: number, ply: number, dense: number): void {
    const col = p.evolved ? p.src.def.evoColor : p.src.def.color;
    if (p.motion === Motion.Wall) {
      const f = Math.min(1, (p.life - p.age) * 5), n = 9; c.save(); c.translate(x, y); c.rotate(p.ang); c.globalAlpha = 0.3 * f; c.fillStyle = col; c.beginPath(); c.moveTo(-30, -p.r); c.quadraticCurveTo(22, 0, -30, p.r); c.lineTo(-52, p.r * 0.8); c.quadraticCurveTo(-18, 0, -52, -p.r * 0.8); c.closePath(); c.fill();
      c.globalAlpha = 0.95 * f; c.beginPath(); c.moveTo(-30, -p.r); c.quadraticCurveTo(22, 0, -30, p.r); c.strokeStyle = col; c.lineWidth = 6; c.stroke(); c.strokeStyle = '#fff'; c.lineWidth = 2; c.stroke();
      for (let i = 1; i < n; i++) { const v = (i / n) * 2 - 1, xx = -4 - 26 * v * v; line(c, [xx, v * p.r, xx - 14, v * p.r], rgba(col, 0.8), 2); } c.restore(); return;
    }
    const s = this.sp.shot(p.vis, p.evolved, p.src.id);
    if (p.motion === Motion.Flail) { const dx = x - plx, dy = y - ply, n = Math.max(2, Math.floor(Math.hypot(dx, dy) / 11)); for (let i = 1; i < n; i++) { c.fillStyle = i & 1 ? '#8d929c' : '#4c505a'; c.fillRect(plx + (dx * i) / n - 3, ply + (dy * i) / n - 3, 6, 6); } }
    if (p.motion === Motion.Lob) { const k = 1 - p.z / 400; c.globalAlpha = 0.35; c.fillStyle = '#000'; c.beginPath(); c.ellipse(x, y, 12 * k, 5 * k, 0, 0, TAU); c.fill(); c.globalAlpha = 1; blitRot(c, s, x, y - p.z, p.vis === 'trebuchet_rock' ? 1 : 0.55, p.spin); return; }
    const spinny = p.motion === Motion.Arc || p.motion === Motion.Boomerang || p.motion === Motion.Bounce || p.motion === Motion.Roll || p.motion === Motion.Spiral || p.motion === Motion.Return || p.motion === Motion.Hammer || p.vis === 'rock_bit' || p.vis === 'flail_chain';
    if (p.vis.startsWith('splinter')) p.spin = p.age * 9;
    // 依碰撞半徑決定視覺尺寸；細長彈體給最小可見尺寸
    const slim = p.vis === 'throwing_dagger' || p.vis === 'holy_nails' || p.vis === 'hunter_bolt' || p.vis === 'ice_shard' || p.vis === 'ghost_bolt' || p.vis === 'holy_sword' || p.vis === 'turret_bolt' || p.vis === 'splinter_bit' || p.vis === 'needle_fan' || p.vis === 'spiral_kunai' || p.vis === 'mirror_shard' || p.vis === 'blood_page' || p.vis === 'war_note';
    const k0 = p.vis === 'cavalry_lance' ? p.r / 10 : p.vis === 'ballista_bolt' ? p.r / 13 : slim ? Math.max(0.46, p.r / 17) : p.r / 23;
    // 視覺尺寸上限：範圍加成再大，貼圖也不會蓋滿畫面（判定範圍不受影響）
    const k = Math.min(k0, 1.5);
    let ang = p.ang;
    if (p.motion === Motion.Orbit) ang = p.vis === 'holy_sword' ? p.ang + Math.PI / 2 * Math.sign(p.angV) : 0;
    else if (spinny || p.vis.startsWith('splinter')) ang = p.spin; else if (p.vis === 'war_note') ang = Math.sin(p.age * 8) * 0.3; else if (p.vis === 'venom_serpent') ang += Math.sin(p.spin) * 0.35; else if (p.motion === Motion.Sine && p.c === 2) ang += Math.PI;
    if (p.vis === 'star_orb') { c.globalAlpha = 0.3 * dense; blit(c, this.sp.disc('orb' + p.evolved, col, 0.9, 0.05), x, y, (p.r * 2.2) / 128); c.globalAlpha = 0.6 * dense; arcLine(c, x, y, p.r, p.age * 2, p.age * 2 + 4.4, col, 2.5); arcLine(c, x, y, p.r * 0.7, -p.age * 3, -p.age * 3 + 3.6, '#fff', 1.5); c.globalAlpha = 1; blitRot(c, s, x, y, 0.75, p.age); return; }
    if (p.vis === 'raven_swarm' && Math.cos(ang) < 0) { c.save(); c.translate(x, y); c.rotate(ang); c.scale(k, -k); blit(c, s, 0, 0); c.restore(); return; }
    c.globalAlpha = dense;
    if ((p.motion === Motion.Linear || p.motion === Motion.Homing) && !p.vis.endsWith('wave') && p.vis !== 'rock_bit') { const L = 16 + p.r * 2.4, u = Math.cos(ang), v = Math.sin(ang); c.strokeStyle = rgba(col, 0.35); c.lineWidth = Math.max(3, p.r * 0.7); c.beginPath(); c.moveTo(x - u * L, y - v * L); c.lineTo(x, y); c.stroke(); }
    blitRot(c, s, x, y, k, ang);
  }
}
function wolfBody(c: Ctx, k: string): void {
  for (const x of [-15, -8, 7, 13]) rod(c, [x, -14, x + 1, -1], shade(k, -0.25), 4, 2);
  poly(c, [-20, -22, -30, -32, -26, -17], k); poly(c, [-20, -24, 8, -26, 16, -18, 12, -11, -18, -11], k);
  poly(c, [6, -26, 10, -40, 15, -33, 18, -40, 22, -31, 30, -24, 27, -18, 14, -16], k); circ(c, 20, -28, 1.8, '#fff', null); poly(c, [22, -19, 24, -15, 26, -19], '#fff', null); line(c, [-14, -22, 6, -23], '#fff', 1.6);
}
function boneBody(c: Ctx, k: string): void {
  rod(c, [-4, -14, -7, -1], k, 3, 2); rod(c, [4, -14, 7, -1], k, 3, 2); rod(c, [0, -30, 0, -14], k, 3.5, 2);
  for (const y of [-27, -22, -17]) line(c, [-7, y, 7, y], INK, 4); for (const y of [-27, -22, -17]) line(c, [-6, y, 6, y], k, 2);
  rod(c, [6, -27, 15, -20], k, 3, 2); poly(c, [13, -23, 29, -38, 31, -34, 17, -18], PAL.steel, INK, 2);
  circ(c, 0, -39, 8.5, k); circ(c, -1, -40, 2.4, INK, null); circ(c, 5, -40, 2.4, INK, null); line(c, [-1, -33, 6, -33], INK, 1.6);
}
