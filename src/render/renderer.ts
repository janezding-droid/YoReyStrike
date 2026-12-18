/** 渲染協調器：固定圖層順序，確保敵方預警永遠在我方特效之上。 */
import { PAL } from '../config/palette';
import type { World } from '../sim/world';
import { drawBossCompass } from './bossCompass';
import { Camera } from './camera';
import { makeCanvas, rgba, type Ctx } from './draw';
import { EntityRenderer } from './entityRenderer';
import { FxRenderer } from './fxRenderer';
import { LodManager } from './lodManager';
import { MapRenderer } from './mapRenderer';
import { blit, SpriteCache, type SpriteProvider } from './spriteCache';
import { TelegraphRenderer } from './telegraphRenderer';
import { ZoneRenderer } from './zoneRenderer';

export class Renderer {
  readonly cam = new Camera(); readonly lod = new LodManager(); readonly sprites: SpriteCache; readonly fx: FxRenderer;
  private c: Ctx; private map = new MapRenderer(); private ent: EntityRenderer; private tele = new TelegraphRenderer(); private zones: ZoneRenderer;
  private vig = makeCanvas(2, 2).cv; private red = makeCanvas(2, 2).cv; private time = 0;
  renderMs = 0;
  /** clear：我方特效整體淡化，戰況優先 */
  fxMode: 'full' | 'clear' = 'clear';
  constructor(private canvas: HTMLCanvasElement, provider: SpriteProvider | null = null) {
    this.c = canvas.getContext('2d', { alpha: false }) as Ctx;
    this.sprites = new SpriteCache(provider); this.fx = new FxRenderer(this.lod);
    this.ent = new EntityRenderer(this.sprites, this.map); this.zones = new ZoneRenderer(this.c, this.sprites);
  }
  resize(w: number, h: number, dpr: number): void {
    this.cam.resize(w, h, dpr);
    this.canvas.width = Math.round(w * this.cam.dpr); this.canvas.height = Math.round(h * this.cam.dpr);
    this.vig = radial(w, h, 'rgba(6,4,8,0)', 'rgba(6,4,8,0.72)', 0.42); this.red = radial(w, h, 'rgba(150,10,20,0)', 'rgba(190,16,28,0.6)', 0.5);
  }
  reset(): void { this.map.reset(); this.fx.reset(); }
  consume(w: World): void { for (let i = 0; i < w.evN; i++) this.fx.handle(w.events[i], this.cam); }
  draw(w: World, alpha: number, dt: number): void {
    const t0 = performance.now(), c = this.c, cam = this.cam, p = w.player;
    this.time += dt; this.fx.update(dt);
    cam.follow(p.px + (p.x - p.px) * alpha, p.py + (p.y - p.py) * alpha, dt);
    cam.apply(c);
    const t = this.time, load = Math.min(1, (w.projectiles.count + w.zones.count * 1.5) / 260), dense = Math.max(0.38, 1 - load * 0.6) * (this.fxMode === 'clear' ? 0.62 : 1);
    this.map.draw(c, w, cam);
    if (this.lod.glow) { c.globalCompositeOperation = 'lighter'; blit(c, this.sprites.disc('torch', '#6a5236', 0.34, 0), cam.x, cam.y, 4.6); c.globalCompositeOperation = 'source-over'; }
    this.zones.draw(w, cam, t, (x, y, col) => this.fx.particle(x, y, 0, -40 - Math.random() * 40, 0.6, 4, col, -30, 1), this.lod.particleRate, dense);
    this.tele.drawFill(c, w, cam);
    this.ent.drawLoot(c, w, cam, alpha, t);
    // 我方武器與刀光畫在敵人底下並依密度淡化：敵人、首領與敵方攻擊永遠清楚
    this.ent.drawProjectiles(c, w, cam, alpha, dense);
    this.fx.drawShapes(c, cam, dense);
    this.ent.drawUnits(c, w, cam, alpha, t);
    this.fx.drawParticles(c, cam);
    this.tele.drawEdge(c, w, cam, this.sprites, alpha);
    this.ent.playerMarker(c, w, alpha, t);
    drawBossCompass(c, w, cam, this.sprites, 92 / cam.scale);
    this.fx.drawTexts(c, cam);
    c.setTransform(1, 0, 0, 1, 0, 0);
    const W = this.canvas.width, H = this.canvas.height;
    c.drawImage(this.vig, 0, 0, W, H);
    const low = p.hp / p.stats.maxHp < 0.3 ? 0.25 + 0.12 * Math.sin(t * 5) : 0, hurt = Math.max(low, p.hurtFlash * 2.4);
    if (hurt > 0.01) { c.globalAlpha = Math.min(0.8, hurt); c.drawImage(this.red, 0, 0, W, H); c.globalAlpha = 1; }
    if (this.fx.bombFlash > 0) { c.fillStyle = rgba(PAL.holy, this.fx.bombFlash * 1.6); c.fillRect(0, 0, W, H); }
    this.renderMs = performance.now() - t0;
  }
  get drawn(): number { return this.ent.drawn; }
}
function radial(w: number, h: number, a: string, b: string, inner: number): HTMLCanvasElement {
  const k = 256 / Math.max(w, h), { cv, c } = makeCanvas(w * k, h * k), R = Math.hypot(cv.width, cv.height) / 2;
  c.translate(cv.width / 2, cv.height / 2);
  const g = c.createRadialGradient(0, 0, R * inner, 0, 0, R); g.addColorStop(0, a); g.addColorStop(1, b); c.fillStyle = g; c.fillRect(-cv.width, -cv.height, cv.width * 2, cv.height * 2);
  return cv;
}
