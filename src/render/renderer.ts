/** 渲染協調器：固定圖層順序，確保敵方預警永遠在我方特效之上。 */
import { MAP } from '../config/balance';
import { BIOMES } from '../config/biomes';
import { bossColorAt } from '../config/bossSigs';
import { PAL } from '../config/palette';
import { SIDE_COLORS } from '../config/pvp';
import type { World } from '../sim/world';
import { drawBossCompass, drawChestCompass, drawPrismRing } from './bossCompass';
import { Camera } from './camera';
import { arcLine, makeCanvas, rgba, type Ctx } from './draw';
import { EntityRenderer } from './entityRenderer';
import { FxRenderer } from './fxRenderer';
import { LodManager } from './lodManager';
import { MapRenderer } from './mapRenderer';
import { drawArena, drawArenaDark, drawMates, drawSouls } from './eventRenderer';
import { drawDark, drawSealed, drawSites } from './legendRenderer';
import { blit, SpriteCache, type SpriteProvider } from './spriteCache';
import { TelegraphRenderer } from './telegraphRenderer';
import { ZoneRenderer } from './zoneRenderer';

export class Renderer {
  readonly cam = new Camera(); readonly lod = new LodManager(); readonly sprites: SpriteCache; readonly fx: FxRenderer;
  private c: Ctx; private map = new MapRenderer(); private ent: EntityRenderer; private tele = new TelegraphRenderer(); private zones: ZoneRenderer;
  private vig = makeCanvas(2, 2).cv; private red = makeCanvas(2, 2).cv; private time = 0;
  renderMs = 0;
  /** 顯示卡重置次數、繪製錯誤次數（顯示於 F3 面板） */
  restores = 0; drawErrors = 0;
  private probe = newProbe(); private probeT = 0; private lost = false; private sizeArgs: [number, number, number] = [1, 1, 1];
  /** clear：我方特效整體淡化，戰況優先 */
  constructor(private canvas: HTMLCanvasElement, provider: SpriteProvider | null = null) {
    this.c = canvas.getContext('2d', { alpha: false }) as Ctx;
    this.sprites = new SpriteCache(provider); this.fx = new FxRenderer(this.lod);
    this.ent = new EntityRenderer(this.sprites, this.map); this.zones = new ZoneRenderer(this.c, this.sprites);
    // 顯示卡重置（筆電切換顯示卡、驅動更新、記憶體不足）會清空所有離屏畫布；恢復後必須全部重建
    for (const cv of [canvas, this.probe.canvas]) { cv.addEventListener('contextlost', () => (this.lost = true)); cv.addEventListener('contextrestored', () => this.rebuild()); }
  }
  /** 丟棄並重建所有快取畫布 */
  rebuild(): void {
    this.lost = false; this.restores++;
    this.sprites.clear(); this.map.purge(); this.fx.purge(); this.zones.purge();
    this.probe = newProbe(); this.probe.canvas.addEventListener('contextlost', () => (this.lost = true)); this.probe.canvas.addEventListener('contextrestored', () => this.rebuild());
    this.resize(...this.sizeArgs, this.box.x, this.box.y);
  }
  private checkLost(): boolean {
    const isLost = (x: Ctx): boolean => (x as Ctx & { isContextLost?: () => boolean }).isContextLost?.() ?? false;
    if (isLost(this.c) || isLost(this.probe)) { this.lost = true; return true; }
    if (this.lost) { this.rebuild(); return false; } // 事件沒送到也能自行恢復
    // 每約 2 秒讀一次探針像素：顯示卡重置會把它清成透明，即使瀏覽器沒發通知也能發現
    if (++this.probeT >= 120) {
      this.probeT = 0;
      let ok = true; try { ok = this.probe.getImageData(0, 0, 1, 1).data[3] === 255; } catch { ok = true; }
      if (!ok) this.rebuild();
    }
    return false;
  }
  /** 畫布在視窗中的位置與大小（觀看別人時會照對方的比例留邊） */
  box = { x: 0, y: 0, w: 1, h: 1 };
  resize(w: number, h: number, dpr: number, x = 0, y = 0): void {
    this.box = { x, y, w, h };
    this.sizeArgs = [w, h, dpr];
    this.cam.resize(w, h, dpr);
    this.canvas.width = Math.round(w * this.cam.dpr); this.canvas.height = Math.round(h * this.cam.dpr);
    this.vig = radial(w, h, 'rgba(6,4,8,0)', 'rgba(6,4,8,0.72)', 0.42); this.red = radial(w, h, 'rgba(150,10,20,0)', 'rgba(190,16,28,0.6)', 0.5);
  }
  /** 觀看模式：地上的經驗不畫 */
  set gems(on: boolean) { this.ent.noGems = !on; }
  reset(): void { this.map.reset(); this.fx.reset(); }
  consume(w: World): void { for (let i = 0; i < w.evN; i++) this.fx.handle(w.events[i], this.cam); for (const G of w.ghosts) { const g = G.w; const foe = !!w.pvp?.on && !w.mates.some((m) => m.side === G.side); if (G.on) for (let i = 0; i < g.evN; i++) this.fx.ghost(g.events[i], this.cam, SIDE_COLORS[G.side] ?? '#fff', foe ? 1 : 0.22); g.evN = 0; } }
  draw(w: World, alpha: number, dt: number): void {
    const t0 = performance.now(), c = this.c, cam = this.cam, p = w.player;
    this.time += dt; this.fx.update(dt); this.fx.totem(w.player.x, w.player.y, dt);
    const L = w.field.lock; if (L) cam.follow(L.x, L.y, dt); else cam.follow(p.px + (p.x - p.px) * alpha, p.py + (p.y - p.py) * alpha, dt);
    if (this.checkLost()) { this.renderMs = 0; return; }
    c.globalAlpha = 1; c.globalCompositeOperation = 'source-over'; c.setLineDash([]);
    cam.apply(c);
    // 先鋪一層地面色：即使地圖暫存失效也只會看到素色地面，不會留下前幾幀的殘影
    c.fillStyle = '#1f1d22'; c.fillRect(cam.x - cam.hw - 20, cam.y - cam.hh - 20, cam.hw * 2 + 40, cam.hh * 2 + 40);
    try { this.layers(w, alpha); } catch (err) {
      // 單幀繪製失敗不影響下一幀；連續失敗則視為快取損毀並重建
      this.drawErrors++; if (this.drawErrors % 30 === 1) console.error('[render]', err);
      if (this.drawErrors % 30 === 0) this.rebuild();
      c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
    }
    this.renderMs = performance.now() - t0;
  }
  private layers(w: World, alpha: number): void {
    const c = this.c, cam = this.cam, p = w.player;
    const t = this.time, load = Math.min(1, (w.projectiles.count + w.zones.count * 1.5) / 260), dense = Math.max(0.38, 1 - load * 0.6);
    this.map.draw(c, w, cam);
    if (this.lod.glow) { c.globalCompositeOperation = 'lighter'; blit(c, this.sprites.disc('torch', '#6a5236', 0.34, 0), cam.x, cam.y, 4.6); c.globalCompositeOperation = 'source-over'; }
    this.zones.draw(w, cam, t, (x, y, col) => this.fx.particle(x, y, 0, -40 - Math.random() * 40, 0.6, 4, col, -30, 1), this.lod.particleRate, dense);
    drawArena(c, w, cam, this.sprites, t);
    drawSites(c, w, cam, this.sprites, t);
    this.tele.drawFill(c, w, cam, this.sprites);
    this.ent.drawLoot(c, w, cam, alpha, t);
    // 我方武器與刀光畫在敵人底下並依密度淡化：敵人、首領與敵方攻擊永遠清楚
    this.ent.drawProjectiles(c, w, cam, alpha, dense);
    this.fx.drawShapes(c, cam, dense);
    this.ghosts(w, alpha, t);
    drawMates(c, w, cam, this.sprites, t, alpha);
    this.ent.drawUnits(c, w, cam, alpha, t);
    drawArenaDark(c, w);
    drawSealed(c, w, cam, this.sprites, t); drawDark(c, w, cam, t);
    drawSouls(c, w, cam, this.sprites, t);
    this.ent.drawChests(c, w, cam, t);
    this.fx.drawParticles(c, cam);
    this.ambient(w);
    this.tele.drawEdge(c, w, cam, this.sprites, alpha);
    this.ent.playerMarker(c, w, alpha, t);
    drawChestCompass(c, w, cam, this.sprites, 92 / cam.scale);
    drawPrismRing(c, w, p.px + (p.x - p.px) * alpha, p.py + (p.y - p.py) * alpha);
    drawBossCompass(c, w, cam, this.sprites, 92 / cam.scale);
    this.fx.drawTexts(c, cam); this.fx.drawWords(c);
    c.setTransform(1, 0, 0, 1, 0, 0);
    const W = this.canvas.width, H = this.canvas.height;
    c.drawImage(this.vig, 0, 0, W, H);
    const low = (w.pvp?.on ? w.pvp.hp / 100 : p.hp / p.stats.maxHp) < 0.3 ? 0.25 + 0.12 * Math.sin(t * 5) : 0, hurt = Math.max(low, p.hurtFlash * 2.4);
    if (hurt > 0.01) { c.globalAlpha = Math.min(0.8, hurt); c.drawImage(this.red, 0, 0, W, H); c.globalAlpha = 1; }
    if (this.fx.bombFlash > 0) { c.fillStyle = rgba(PAL.holy, this.fx.bombFlash * 1.6); c.fillRect(0, 0, W, H); }
  }
  /** 其他玩家真正的武器：對手的不淡化並墊上座位顏色，隊友的淡一點 */
  private ghosts(w: World, alpha: number, t: number): void {
    const c = this.c, cam = this.cam, P = w.pvp;
    for (const G of w.ghosts) {
      if (!G.on) continue; const g = G.w, col = SIDE_COLORS[G.side] ?? '#fff', foe = !!P && !w.mates.some((m) => m.side === G.side), k = foe ? 1 : w.mates.length > 4 ? 0.16 : 0.24;
      this.zones.draw(g, cam, t, () => undefined, 0, k);
      if (foe) { for (const z of g.zones.live) if (cam.visible(z.x, z.y, z.r)) { c.globalAlpha = 0.55; arcLine(c, z.x, z.y, z.r, 0, Math.PI * 2, col, 2.5); } for (const p of g.projectiles.live) if (cam.visible(p.x, p.y, 60)) { c.globalAlpha = 0.5; blit(c, this.sprites.disc('gh' + G.side, col, 0.9, 0), p.px + (p.x - p.px) * alpha, p.py + (p.y - p.py) * alpha - p.z, Math.min(1.6, Math.max(0.3, (p.r * 3.4) / 128))); } c.globalAlpha = 1; }
      this.ent.drawProjectiles(c, g, cam, alpha, k, !foe && w.field.stop > w.time);
    }
  }
  /** 環境粒子（依生態區）與狂暴首領的火星 */
  private ambT = 0;
  private ambient(w: World): void {
    const now = this.time, dt = Math.min(0.1, now - this.ambT); this.ambT = now; if (w.phase !== 'playing') return;
    const cam = this.cam, B = BIOMES[w.map.chunk(Math.floor(cam.x / MAP.chunk), Math.floor(cam.y / MAP.chunk)).biome % BIOMES.length], k = B.ambient, R = Math.random;
    let n = (k === 'snow' ? 26 : k === 'ember' || k === 'petal' ? 12 : 8) * dt * this.lod.particleRate; n = Math.floor(n) + (R() < n % 1 ? 1 : 0);
    for (let i = 0; i < n; i++) {
      const x = cam.x + (R() * 2 - 1) * cam.hw * 1.1, y = cam.y + (R() * 2 - 1) * cam.hh * 1.1;
      if (k === 'snow') this.fx.particle(x, y - 60, -30 + R() * 20, 60 + R() * 40, 2.4, 2 + R() * 2.6, B.mote, 0, 0); else if (k === 'ember') this.fx.particle(x, y, R() * 30 - 5, -35 - R() * 40, 1.8, 2 + R() * 2, B.mote, -10, 0.2); else if (k === 'petal') this.fx.particle(x, y - 40, 40 + R() * 30, 30 + R() * 25, 2.4, 3 + R() * 2, B.mote, 0, 0); else this.fx.particle(x, y, R() * 24 - 12, -6 - R() * 14, 2.2, 1.6 + R() * 2, B.mote, 0, 0.1);
    }
    for (const e of w.enemies.live) if (e.role === 'boss' && e.bossRt?.phase === 2 && cam.visible(e.x, e.y, 60) && R() < 24 * dt) this.fx.particle(e.x + (R() * 2 - 1) * e.r, e.y + R() * e.r, R() * 30 - 15, -80 - R() * 70, 0.7, 5, bossColorAt(e.boss), -40, 0.6);
  }
  get drawn(): number { return this.ent.drawn; }
}
/** 1×1 不透明探針畫布 */
function newProbe(): Ctx { const c = makeCanvas(1, 1).c; c.fillStyle = '#fff'; c.fillRect(0, 0, 1, 1); return c; }
function radial(w: number, h: number, a: string, b: string, inner: number): HTMLCanvasElement {
  const k = 256 / Math.max(w, h), { cv, c } = makeCanvas(w * k, h * k), R = Math.hypot(cv.width, cv.height) / 2;
  c.translate(cv.width / 2, cv.height / 2);
  const g = c.createRadialGradient(0, 0, R * inner, 0, 0, R); g.addColorStop(0, a); g.addColorStop(1, b); c.fillStyle = g; c.fillRect(-cv.width, -cv.height, cv.width * 2, cv.height * 2);
  return cv;
}
