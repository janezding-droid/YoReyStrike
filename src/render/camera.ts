/** 跟隨相機、視野裁剪、CSS ↔ 世界座標換算。 */
import { VIEW } from '../config/balance';
export class Camera {
  x = 0; y = 0; hw = 640; hh = 360;
  /** 每世界單位對應的 CSS 像素 */
  scale = 1; cssW = 1; cssH = 1; dpr = 1;
  resize(cssW: number, cssH: number, dpr: number): void {
    this.cssW = Math.max(1, cssW); this.cssH = Math.max(1, cssH); this.dpr = Math.min(VIEW.maxDpr, Math.max(1, dpr));
    const area = cssW >= cssH ? VIEW.landscapeArea : VIEW.portraitArea, ar = Math.min(2.4, Math.max(0.42, cssW / cssH));
    const h = Math.sqrt(area / ar), w = h * ar;
    this.scale = Math.max(cssW / w, cssH / h);
    this.hw = cssW / this.scale / 2; this.hh = cssH / this.scale / 2;
  }
  follow(x: number, y: number): void { this.x = x; this.y = y; }
  visible(x: number, y: number, r: number): boolean { return Math.abs(x - this.x) < this.hw + r && Math.abs(y - this.y) < this.hh + r; }
  apply(c: CanvasRenderingContext2D): void {
    const k = this.scale * this.dpr;
    c.setTransform(k, 0, 0, k, (this.hw - this.x) * k, (this.hh - this.y) * k);
  }
  toWorld(cssX: number, cssY: number): { x: number; y: number } { return { x: cssX / this.scale - this.hw + this.x, y: cssY / this.scale - this.hh + this.y }; }
}
