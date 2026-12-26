/** 離屏精靈快取 + 外部貼圖替換接口（SpriteProvider）。 */
import { RUNES, RUNE_KINDS, runeKindOf } from '../config/biomes';
import { BOSSES } from '../config/bosses';
import { PAL } from '../config/palette';
import { WEAPON_MAP, type WeaponId } from '../config/weapons';
import { arcLine, circ, INK, line, makeCanvas, oval, poly, rgba, rrect, shade, TAU, type Ctx } from './draw';
import { bossFigure, ENEMY_FIG, ghostKnight, playerFigure } from './figures';
import { GLYPHS, SHOT_GLYPHS, VIS_ALIAS } from './glyphs';

/** 已繪製精靈：世界單位尺寸與錨點（0..1） */
export interface Sprite { cv: CanvasImageSource; w: number; h: number; ax: number; ay: number }
/**
 * 外部貼圖替換接口：回傳 null 則使用程序化繪製。
 * key 範例：enemy:serf:0、boss:0:1、player:0、shot:war_axe、tile:pillar
 */
export interface SpriteProvider { resolve(key: string): Sprite | null }

const FIG = { w: 132, h: 112, ox: 62, oy: 100 };
const STEP = [-1, 0, 1, 0];

export class SpriteCache {
  private map = new Map<string, Sprite>();
  constructor(private provider: SpriteProvider | null = null, private res = 2) {}
  setProvider(p: SpriteProvider | null): void { this.provider = p; this.map.clear(); }
  /** 清空快取：顯示卡重置後暫存畫布可能被清成透明，需重新繪製 */
  clear(): void { this.map.clear(); }
  get size(): number { return this.map.size; }

  get(key: string, w: number, h: number, ax: number, ay: number, draw: (c: Ctx) => void, res = this.res): Sprite {
    let s = this.map.get(key);
    if (s) return s;
    s = this.provider?.resolve(key) ?? undefined;
    if (!s) {
      const { cv, c } = makeCanvas(w * res, h * res);
      c.scale(res, res); c.translate(w * ax, h * ay);
      draw(c);
      s = { cv, w, h, ax, ay };
    }
    this.map.set(key, s);
    return s;
  }
  /** 受擊閃白剪影 */
  /** 單色剪影：受擊閃白；ink 為黑潮型態的墨色覆蓋 */
  white(key: string, base: Sprite, ink = false): Sprite {
    const k = `${key}|${ink ? 'k' : 'w'}`;
    let s = this.map.get(k);
    if (s) return s;
    const src = base.cv as HTMLCanvasElement, { cv, c } = makeCanvas(src.width, src.height);
    c.drawImage(src, 0, 0); c.globalCompositeOperation = ink ? 'source-atop' : 'source-in'; c.fillStyle = ink ? 'rgba(3,8,16,0.8)' : '#fff'; c.fillRect(0, 0, cv.width, cv.height);
    s = { ...base, cv }; this.map.set(k, s);
    return s;
  }
  private figureSprite(key: string, mirror: boolean, f: (c: Ctx) => void, res = this.res): Sprite {
    const ax = mirror ? 1 - FIG.ox / FIG.w : FIG.ox / FIG.w;
    return this.get(key + (mirror ? 'm' : ''), FIG.w, FIG.h, ax, FIG.oy / FIG.h, (c) => {
      oval(c, 0, 0, 19, 6.5, 'rgba(0,0,0,0.42)', null);
      if (mirror) c.scale(-1, 1);
      f(c);
    }, res);
  }
  enemy(id: string, frame: number, mirror: boolean): Sprite { return this.figureSprite(`enemy:${id}:${frame}`, mirror, (c) => ENEMY_FIG[id](c, STEP[frame]), 1.7); }
  boss(idx: number, frame: number, mirror: boolean): Sprite { return this.figureSprite(`boss:${idx}:${frame}`, mirror, (c) => bossFigure(c, BOSSES[idx].look, STEP[frame]), 3); }
  player(frame: number, mirror: boolean): Sprite { return this.figureSprite(`player:${frame}`, mirror, (c) => playerFigure(c, STEP[frame]), 3); }
  ghost(mirror: boolean, gold: boolean): Sprite { return this.figureSprite(`ghost:${gold}`, mirror, (c) => ghostKnight(c, gold ? '#ffd98a' : '#8fb8ff')); }

  /** 我方投射物（±30 單位，朝右） */
  shot(vis: string, evolved: boolean, weapon: string): Sprite {
    const def = WEAPON_MAP[weapon as WeaponId], col = evolved ? def.evoColor : def.color;
    return this.get(`shot:${vis}:${evolved ? 1 : 0}:${weapon}`, 68, 68, 0.5, 0.5, (c) => {
      if (evolved) glow(c, col, 33, 0.35);
      (SHOT_GLYPHS[vis] ?? GLYPHS[VIS_ALIAS[vis] ?? vis] ?? GLYPHS.throwing_dagger)(c, col);
    });
  }
  glyph(id: string, col: string): Sprite { return this.get(`glyph:${id}:${col}`, 64, 64, 0.5, 0.5, (c) => GLYPHS[id](c, col)); }
  gem(tier: number): Sprite {
    const s = 7 + tier * 1.7, col = PAL.gem[tier];
    return this.get(`gem:${tier}`, s * 4, s * 4, 0.5, 0.5, (c) => {
      glow(c, col, s * 2, 0.35);
      poly(c, [0, -s * 1.25, s * 0.85, -s * 0.2, 0, s * 1.25, -s * 0.85, -s * 0.2], col, INK, 2);
      poly(c, [0, -s * 1.1, -s * 0.7, -s * 0.2, 0, 0], shade(col, 0.55), null); poly(c, [0, 0, s * 0.7, -s * 0.2, 0, s * 1.05], shade(col, -0.3), null);
    });
  }
  /** 敵彈：深黑描邊 + 亮紅核心 */
  enemyShot(vis: string, r: number): Sprite {
    return this.get(`eshot:${vis}:${r}`, r * 6, r * 4, 0.5, 0.5, (c) => {
      if (vis === 'bolt') { line(c, [-r * 2.3, 0, r * 2, 0], '#000', r * 1.5); line(c, [-r * 2.2, 0, r, 0], PAL.danger, r * 0.75); poly(c, [r * 0.5, -r, r * 2.5, 0, r * 0.5, r], PAL.danger, '#000', 3); line(c, [-r, 0, r * 1.7, 0], '#ffe0d8', r * 0.3); return; }
      if (vis === 'crow') { circ(c, 0, 0, r * 1.5, 'rgba(154,208,90,0.3)', null); poly(c, [r * 1.9, 0, r * 0.4, -r * 0.6, -r * 1.2, -r * 1.7, -r * 0.7, -r * 0.3, -r * 2.2, 0, -r * 0.7, r * 0.3, -r * 1.2, r * 1.7, r * 0.4, r * 0.6], '#17141f', PAL.danger, 2.5); circ(c, r * 0.8, -r * 0.2, r * 0.22, '#d8ff7a', null); return; }
      if (vis === 'bomb') { circ(c, 0, 0, r * 1.6, 'rgba(120,230,60,0.35)', null); circ(c, 0, 0, r, '#4a8a2a', '#0a1406', 3.5); circ(c, -r * 0.3, -r * 0.3, r * 0.35, '#d8ff9a', null); line(c, [r * 0.6, -r * 0.6, r * 1.1, -r * 1.3], '#ffd24a', 3); return; }
      circ(c, 0, 0, r * 1.45, 'rgba(255,40,30,0.28)', null);
      circ(c, 0, 0, r + 1, vis === 'fire' ? '#ff7a1c' : PAL.danger, '#000', 3.5);
      if (vis === 'stone') { poly(c, [-r * 0.6, -r * 0.2, 0, -r * 0.7, r * 0.6, -r * 0.1, r * 0.2, r * 0.6, -r * 0.4, r * 0.5], '#5a2a24', null); circ(c, 0, 0, r * 0.3, '#ffd0c0', null); } else circ(c, 0, 0, r * 0.45, '#fff0e6', null);
    });
  }
  disc(key: string, col: string, inner: number, outer: number): Sprite {
    return this.get(`disc:${key}`, 128, 128, 0.5, 0.5, (c) => { const g = c.createRadialGradient(0, 0, 4, 0, 0, 63); g.addColorStop(0, rgba(col, inner)); g.addColorStop(0.75, rgba(col, (inner + outer) / 2)); g.addColorStop(1, rgba(col, outer)); c.fillStyle = g; c.beginPath(); c.arc(0, 0, 63, 0, TAU); c.fill(); }, 1);
  }
  crown(col: string): Sprite { return this.get(`crown:${col}`, 40, 28, 0.5, 1, (c) => { poly(c, [-15, -3, -17, -20, -8, -12, 0, -24, 8, -12, 17, -20, 15, -3], col); circ(c, 0, -7, 2.5, PAL.blood, null); circ(c, -9, -7, 1.8, PAL.blood, null); circ(c, 9, -7, 1.8, PAL.blood, null); }); }
  runeRing(col: string): Sprite {
    return this.get(`rune:${col}`, 128, 128, 0.5, 0.5, (c) => {
      arcLine(c, 0, 0, 58, 0, TAU, rgba(col, 0.9), 3); arcLine(c, 0, 0, 46, 0, TAU, rgba(col, 0.5), 1.5);
      for (let i = 0; i < 12; i++) { c.save(); c.rotate((i / 12) * TAU); c.translate(52, 0); line(c, i % 3 ? [-3, -3, 3, 3] : [-4, 0, 4, 0], col, 2); line(c, i % 2 ? [3, -3, -3, 3] : [0, -4, 0, 4], col, 2); c.restore(); }
      for (let t = 0; t < 2; t++) { c.beginPath(); for (let i = 0; i < 3; i++) { const a = (i / 3) * TAU + (t * Math.PI) / 3; c.lineTo(Math.cos(a) * 44, Math.sin(a) * 44); } c.closePath(); c.strokeStyle = rgba(col, 0.35); c.lineWidth = 2; c.stroke(); }
    }, 1.5);
  }
  crate(kind: string, v = 0): Sprite {
    if (kind === 'shrine') { const m = RUNE_KINDS.indexOf(runeKindOf(v)), col = RUNES[runeKindOf(v)].color; return this.get(`crate:shrine:${m}`, 84, 96, 0.5, 0.8, (c) => { oval(c, 0, 4, 34, 13, 'rgba(0,0,0,0.42)', null); glow(c, col, 38, 0.4); poly(c, [-28, 2, -21, -9, 21, -9, 28, 2, 20, 10, -20, 10], '#4a4650'); poly(c, [-20, -8, -15, -17, 15, -17, 20, -8], '#5c5864'); poly(c, [0, -66, 13, -44, 8, -20, -8, -20, -13, -44], col); poly(c, [0, -66, 0, -20, -8, -20, -13, -44], shade(col, 0.45), null); line(c, [-13, -44, 0, -39, 13, -44], INK, 1.8); for (const x of [-15, 0, 15]) circ(c, x, 1, 2.4, col, null); if (m === 0) { line(c, [-7, -48, 7, -28], '#ffffff', 3); line(c, [7, -48, -7, -28], '#ffffff', 3); } else if (m === 1) { line(c, [0, -52, 0, -28], '#ffffff', 3); line(c, [-6, -34, 6, -34], '#ffffff', 3); } else if (m === 2) { c.strokeStyle = '#ffffff'; c.lineWidth = 3; c.beginPath(); c.arc(0, -38, 7, 0, 7); c.stroke(); } else { line(c, [-8, -38, 8, -38], '#ffffff', 3); line(c, [-4, -43, -9, -38, -4, -33], '#ffffff', 2.5); line(c, [4, -43, 9, -38, 4, -33], '#ffffff', 2.5); } }); }
    return this.get(`crate:${kind}`, 48, 48, 0.5, 0.62, (c) => {
      oval(c, 0, 10, 17, 6, 'rgba(0,0,0,0.4)', null);
      if (kind === 'jar') { glow(c, PAL.crateEdge, 20, 0.2); poly(c, [-7, -17, 7, -17, 6, -11, 13, -2, 10, 11, -10, 11, -13, -2, -6, -11], PAL.jar, PAL.outline, 3); rrect(c, -9, -19, 18, 4, 2, PAL.crateEdge, INK, 2); line(c, [-9, -1, 9, -1], '#6a3c22', 2.5); line(c, [-8, -5, -6, 5], '#d89a6a', 2.5); return; }
      glow(c, PAL.crateEdge, 22, 0.22);
      rrect(c, -15, -16, 30, 27, 2, PAL.crate); rrect(c, -15, -16, 30, 7, 2, PAL.crateEdge, INK, 2);
      line(c, [-12, -6, 12, 8], '#5a3818', 4); line(c, [-13, 1, 13, 1], '#6a4420', 2); rrect(c, -15, -16, 5, 27, 1, '#5a5048', INK, 1.5); rrect(c, 10, -16, 5, 27, 1, '#5a5048', INK, 1.5);
    });
  }
}
export function glow(c: Ctx, col: string, r: number, a: number): void {
  const g = c.createRadialGradient(0, 0, r * 0.2, 0, 0, r); g.addColorStop(0, rgba(col, a)); g.addColorStop(1, rgba(col, 0));
  c.fillStyle = g; c.beginPath(); c.arc(0, 0, r, 0, TAU); c.fill();
}
export function blit(c: Ctx, s: Sprite, x: number, y: number, k = 1): void { const w = s.w * k, h = s.h * k; c.drawImage(s.cv, x - w * s.ax, y - h * s.ay, w, h); }
export function blitRot(c: Ctx, s: Sprite, x: number, y: number, k: number, a: number): void { c.save(); c.translate(x, y); c.rotate(a); blit(c, s, 0, 0, k); c.restore(); }
