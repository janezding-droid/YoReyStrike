/** 無限地面：以世界座標噪聲連續繪製，區塊邊界無縫；障礙物具頂面／立面與斜投影。 */
import { MAP } from '../config/balance';
import { PAL } from '../config/palette';
import type { Obstacle } from '../sim/contracts';
import { hash2 } from '../sim/rng';
import type { World } from '../sim/world';
import type { Camera } from './camera';
import { INK, line, makeCanvas, oval, poly, rgba, rrect, shade, type Ctx } from './draw';

const RES = 1.4, LRU = 22;
const H = (x: number, y: number, s: number): number => hash2(x, y, s) / 4294967296;
/** 平滑值噪聲 */
function noise(x: number, y: number, s: number): number {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = H(ix, iy, s), b = H(ix + 1, iy, s), c = H(ix, iy + 1, s), d = H(ix + 1, iy + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export class MapRenderer {
  private tiles = new Map<string, { cv: HTMLCanvasElement; at: number }>();
  private clock = 0; private obs = new Map<string, HTMLCanvasElement>();
  built = 0;
  reset(): void { this.tiles.clear(); }
  /** 連同障礙物精靈一起丟棄（顯示卡重置後使用） */
  purge(): void { this.tiles.clear(); this.obs.clear(); }
  draw(c: Ctx, w: World, cam: Camera): void {
    const C = MAP.chunk; this.clock++;
    const x0 = Math.floor((cam.x - cam.hw - 12) / C), x1 = Math.floor((cam.x + cam.hw + 12) / C), y0 = Math.floor((cam.y - cam.hh - 12) / C), y1 = Math.floor((cam.y + cam.hh + 12) / C);
    for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) c.drawImage(this.tile(w, cx, cy), cx * C, cy * C, C + 0.6, C + 0.6);
  }
  private tile(w: World, cx: number, cy: number): HTMLCanvasElement {
    const k = `${cx},${cy}`;
    let t = this.tiles.get(k);
    if (!t) {
      if (this.tiles.size >= LRU) { let ok = '', oa = Infinity; for (const [q, v] of this.tiles) if (v.at < oa) { oa = v.at; ok = q; } this.tiles.delete(ok); }
      t = { cv: this.build(w, cx, cy), at: 0 }; this.tiles.set(k, t); this.built++;
    }
    t.at = this.clock;
    return t.cv;
  }
  private build(w: World, cx: number, cy: number): HTMLCanvasElement {
    const C = MAP.chunk, { cv, c } = makeCanvas(C * RES, C * RES), s = w.seed, X = cx * C, Y = cy * C, G = PAL.ground;
    c.scale(RES, RES); c.translate(-X, -Y);
    c.fillStyle = '#232125'; c.fillRect(X, Y, C, C);
    // 1) 大面積色塊：荒原土色與焦土
    const B = 64;
    for (let gy = Math.floor(Y / B) - 2; gy <= (Y + C) / B + 2; gy++) for (let gx = Math.floor(X / B) - 2; gx <= (X + C) / B + 2; gx++) {
      const x = gx * B + H(gx, gy, s ^ 1) * B, y = gy * B + H(gx, gy, s ^ 2) * B, e = noise(gx / 9, gy / 9, s ^ 77), sc = noise(gx / 7 + 40, gy / 7, s ^ 99);
      const col = sc > 0.62 ? G.scorch[hash2(gx, gy, s) % 3] : e > 0.45 ? G.waste[hash2(gx, gy, s) % 3] : G.stone[hash2(gx, gy, s) % 4];
      const r = 70 + H(gx, gy, s ^ 3) * 50, g = c.createRadialGradient(x, y, 4, x, y, r);
      g.addColorStop(0, rgba(col, 0.75)); g.addColorStop(1, rgba(col, 0)); c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2);
    }
    // 2) 石板：依「鋪石度」噪聲決定是否存在，邊緣自然碎裂
    const TW = 58, TH = 42;
    for (let ry = Math.floor(Y / TH) - 1; ry <= (Y + C) / TH + 1; ry++) for (let rx = Math.floor(X / TW) - 2; rx <= (X + C) / TW + 1; rx++) {
      const p = noise(rx / 7, ry / 8, s ^ 5), h = H(rx, ry, s ^ 6);
      if (p + h * 0.3 < 0.62) continue;
      const j = (k: number): number => (H(rx * 3 + k, ry * 5 - k, s ^ 7) - 0.5) * 7, x = rx * TW + (ry & 1 ? TW / 2 : 0), y = ry * TH;
      const col = G.stone[hash2(rx, ry, s ^ 8) % 4];
      const q = [x + 3 + j(1), y + 3 + j(2), x + TW - 3 + j(3), y + 3 + j(4), x + TW - 3 + j(5), y + TH - 3 + j(6), x + 3 + j(7), y + TH - 3 + j(8)];
      c.globalAlpha = Math.min(1, (p + h * 0.3 - 0.6) * 5);
      poly(c, q, shade(col, 0.03 + h * 0.045), G.stoneLine, 2.5);
      line(c, [q[0] + 3, q[1] + 2.5, q[2] - 3, q[3] + 2.5], 'rgba(200,205,225,0.07)', 1.5);
      if (h > 0.86) line(c, [x + 14, y + 4, x + 24 + j(9), y + 18, x + 20, y + 28, x + 34 + j(3), y + TH - 5], G.crack, 1.8);
      if (h < 0.3) { c.fillStyle = rgba(G.moss, 0.55); c.beginPath(); c.ellipse(x + 10 + h * 60, y + TH - 5, 13, 6, 0, 0, 7); c.fill(); }
      c.globalAlpha = 1;
    }
    // 3) 散布細節：碎石、枯草、骨骸、斷箭
    const D = 46;
    for (let gy = Math.floor(Y / D) - 1; gy <= (Y + C) / D + 1; gy++) for (let gx = Math.floor(X / D) - 1; gx <= (X + C) / D + 1; gx++) {
      const h = H(gx, gy, s ^ 21), x = gx * D + H(gx, gy, s ^ 22) * D, y = gy * D + H(gx, gy, s ^ 23) * D;
      if (h < 0.14) for (let i = 0; i < 4; i++) line(c, [x + i * 3 - 5, y, x + i * 4 - 8, y - 7 - H(gx, i, s) * 5], i & 1 ? '#3b3a2a' : '#34382a', 1.6);
      else if (h < 0.3) for (let i = 0; i < 3; i++) oval(c, x + i * 6 - 6, y + (i & 1) * 4, 2.4 + i * 0.7, 1.8 + i * 0.4, '#38363a', '#19181c', 1);
      else if (h < 0.31) { const a = h * 900; c.save(); c.translate(x, y); c.rotate(a); line(c, [-8, 0, 8, 0], G.bone, 2.5); for (const q of [-8, 8]) { oval(c, q, -2, 2.2, 2, G.bone, null); oval(c, q, 2, 2.2, 2, G.bone, null); } c.restore(); }
      else if (h < 0.313) { oval(c, x, y, 6, 5.5, G.bone, '#1a181a', 1.5); oval(c, x - 2, y, 1.5, 1.8, '#1a181a', null); oval(c, x + 2.4, y, 1.5, 1.8, '#1a181a', null); line(c, [x - 2, y + 5, x + 2, y + 5], G.bone, 3); }
      else if (h < 0.324) { c.save(); c.translate(x, y); c.rotate(h * 1234); line(c, [-12, 0, 10, 0], '#4a3c30', 2); poly(c, [10, -3, 16, 0, 10, 3], '#5a5c64', null); c.restore(); }
      else if (h < 0.336) { c.fillStyle = 'rgba(70,16,20,0.28)'; c.beginPath(); c.ellipse(x, y, 14, 8, h * 99, 0, 7); c.ellipse(x + 15, y + 5, 4, 3, 0, 0, 7); c.fill(); }
    }
    return cv;
  }
  /** 障礙精靈：頂面上抬 18 單位形成高度 */
  obstacle(c: Ctx, o: Obstacle): void {
    const lift = o.kind === 'pillar' ? 26 : 18, pad = 22, W = o.hw * 2 + pad * 2, Ht = o.hh * 2 + pad * 2 + lift, v = o.v % 4;
    const key = `${o.kind}:${Math.round(o.hw)}:${Math.round(o.hh)}:${v}`;
    let cv = this.obs.get(key);
    if (!cv) {
      const m = makeCanvas(W * 2, Ht * 2); cv = m.cv; const g = m.c; g.scale(2, 2); g.translate(W / 2, pad + lift + o.hh);
      const { hw, hh } = o;
      poly(g, [-hw, hh, hw, hh, hw + 18, hh + 11, hw + 18, -hh + 14, hw, -hh], 'rgba(0,0,0,0.34)', null);
      rrect(g, -hw, -hh, hw * 2, hh * 2, 3, PAL.wallSide); rrect(g, -hw, hh - lift, hw * 2, lift, 2, PAL.wallSide);
      for (let y = hh - lift + 9, r = 0; y < hh; y += 9, r++) { line(g, [-hw + 2, y, hw - 2, y], '#222229', 1.6); for (let x = -hw + (r & 1 ? 8 : 17); x < hw - 3; x += 18) line(g, [x, y - 8, x, y], '#222229', 1.6); }
      const t = [-hw, -hh - lift, hw, -hh - lift, hw, hh - lift, -hw, hh - lift];
      if (v === 1) { t[2] -= 8; t[3] += 4; } if (v === 2) { t[0] += 9; t[1] += 3; }
      poly(g, t, PAL.wallTop);
      line(g, [t[0] + 2, t[1] + 2, t[2] - 2, t[3] + 2], PAL.wallEdge, 2); line(g, [-hw + 2, hh - lift, hw - 2, hh - lift], INK, 2.5);
      if (o.kind === 'pillar') { rrect(g, -hw + 6, -hh - lift + 6, hw * 2 - 12, hh * 2 - 12, 2, shade('#5a5a63', -0.14), '#3e3e46', 2); poly(g, [0, -lift - 6, 5, -lift, 0, -lift + 6, -5, -lift], '#43434c', null); }
      else if (hw > hh) for (let x = -hw + 20; x < hw - 6; x += 22) line(g, [x, -hh - lift + 2, x + 2, hh - lift - 2], '#44444c', 1.8); else for (let y = -hh - lift + 20; y < hh - lift - 4; y += 22) line(g, [-hw + 2, y, hw - 2, y + 1], '#44444c', 1.8);
      if (v === 3) oval(g, -hw + 8, hh - lift + 2, 9, 5, '#3a4a34', null);
      this.obs.set(key, cv);
    }
    c.drawImage(cv, o.x - W / 2, o.y - o.hh - lift - pad, W, Ht);
  }
}
