/** 無限地面：以世界座標噪聲連續繪製，區塊邊界無縫；障礙物具頂面／立面與斜投影。 */
import { MAP } from '../config/balance';
import { BIOMES, type BiomeDef } from '../config/biomes';
import { PAL } from '../config/palette';
import type { Obstacle } from '../sim/contracts';
import { biomeOf, type WorldMap } from '../sim/mapGen';
import { hash2 } from '../sim/rng';
import type { World } from '../sim/world';
import type { Camera } from './camera';
import { circ, INK, line, makeCanvas, oval, poly, rgba, rrect, shade, type Ctx } from './draw';

const RES = 1.4, LRU = 22, PLAIN_PAVE = 0.74;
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
  /** 多人模式：各地形用同一個鋪石率，石板邊緣不做淡出 */
  plain = false;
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
  /** 以噪聲扭曲查詢座標，讓生態區邊界彎曲並互相滲透 */
  private biomeAt(x: number, y: number, s: number): BiomeDef {
    const q = 300, ox = (noise(x / 330, y / 330, s ^ 501) - 0.5) * q, oy = (noise(x / 330 + 9, y / 330, s ^ 502) - 0.5) * q;
    return BIOMES[biomeOf(Math.floor((x + ox) / MAP.chunk), Math.floor((y + oy) / MAP.chunk), s)];
  }
  private build(w: World, cx: number, cy: number): HTMLCanvasElement {
    const C = MAP.chunk, { cv, c } = makeCanvas(C * RES, C * RES), s = w.seed, X = cx * C, Y = cy * C;
    c.scale(RES, RES); c.translate(-X, -Y);
    c.fillStyle = '#232125'; c.fillRect(X, Y, C, C);
    // 1) 大面積色塊：每塊依所在生態區取色
    const B = 64;
    for (let pass = 0; pass < 2; pass++) for (let gy = Math.floor(Y / B) - 2; gy <= (Y + C) / B + 2; gy++) for (let gx = Math.floor(X / B) - 2; gx <= (X + C) / B + 2; gx++) {
      const x = gx * B + H(gx, gy, s ^ 1) * B, y = gy * B + H(gx, gy, s ^ 2) * B, bio = this.biomeAt(x, y, s), e = noise(gx / 9, gy / 9, s ^ 77);
      const col = pass === 0 ? bio.base : (e > 0.5 ? bio.soil : bio.stone)[hash2(gx, gy, s) % (e > 0.5 ? bio.soil.length : bio.stone.length)];
      const r = 74 + H(gx, gy, s ^ 3) * 50, g = c.createRadialGradient(x, y, 4, x, y, r);
      g.addColorStop(0, rgba(col, pass === 0 ? 0.95 : 0.75)); g.addColorStop(1, rgba(col, 0)); c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2);
    }
    // 2) 石板：依「鋪石度」噪聲決定是否存在，邊緣自然碎裂
    const TW = 58, TH = 42;
    for (let ry = Math.floor(Y / TH) - 1; ry <= (Y + C) / TH + 1; ry++) for (let rx = Math.floor(X / TW) - 2; rx <= (X + C) / TW + 1; rx++) {
      const x = rx * TW + (ry & 1 ? TW / 2 : 0), y = ry * TH, bio = this.biomeAt(x, y, s), p = noise(rx / 7, ry / 8, s ^ 5), h = H(rx, ry, s ^ 6);
      if (p + h * 0.3 < (this.plain ? PLAIN_PAVE : bio.pave)) continue;
      const j = (k: number): number => (H(rx * 3 + k, ry * 5 - k, s ^ 7) - 0.5) * 7;
      const col = bio.stone[hash2(rx, ry, s ^ 8) % 4];
      const q = [x + 3 + j(1), y + 3 + j(2), x + TW - 3 + j(3), y + 3 + j(4), x + TW - 3 + j(5), y + TH - 3 + j(6), x + 3 + j(7), y + TH - 3 + j(8)];
      c.globalAlpha = this.plain ? 1 : Math.min(1, (p + h * 0.3 - bio.pave + 0.02) * 5);
      poly(c, q, shade(col, 0.03 + h * 0.045), bio.seam, 2.5);
      line(c, [q[0] + 3, q[1] + 2.5, q[2] - 3, q[3] + 2.5], 'rgba(200,205,225,0.07)', 1.5);
      if (h > 0.86) { const cr = [x + 14, y + 4, x + 24 + j(9), y + 18, x + 20, y + 28, x + 34 + j(3), y + TH - 5]; line(c, cr, bio.seam, 1.8); if (bio.id === 'scorch') line(c, cr, rgba(bio.accent, 0.55), 1.4); }
      if (h < 0.3) { c.fillStyle = rgba(bio.tuft, 0.4); c.beginPath(); c.ellipse(x + 10 + h * 60, y + TH - 5, 13, 6, 0, 0, 7); c.fill(); }
      c.globalAlpha = 1;
    }
    this.scatter(c, X, Y, s);
    return cv;
  }
  /** 3) 散布細節：各生態區的植被、碎屑與大型地貌 */
  private scatter(c: Ctx, X: number, Y: number, s: number): void {
    const C = MAP.chunk, D = 46, E = 168;
    // 大型地貌：岩漿裂縫、冰面、毒水、血窪、晶簇
    for (let gy = Math.floor(Y / E) - 1; gy <= (Y + C) / E + 1; gy++) for (let gx = Math.floor(X / E) - 1; gx <= (X + C) / E + 1; gx++) {
      const h = H(gx, gy, s ^ 61); if (h > 0.42) continue;
      const x = (gx + H(gx, gy, s ^ 62)) * E, y = (gy + H(gx, gy, s ^ 63)) * E, bio = this.biomeAt(x, y, s), R = 34 + H(gx, gy, s ^ 64) * 40;
      const blob = (k: number, fill: string, stroke: string | null, lw = 2): void => { c.beginPath(); for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2, r = R * k * (0.75 + 0.45 * H(gx * 13 + i, gy, s ^ 65)); c.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r * 0.6); } c.closePath(); c.fillStyle = fill; c.fill(); if (stroke) { c.strokeStyle = stroke; c.lineWidth = lw; c.stroke(); } };
      const crack = (col: string, lw: number): void => { for (let b = 0; b < 3; b++) { const pts = [x, y]; let a = b * 2.1 + h * 20, px = x, py = y; for (let i = 0; i < 5; i++) { a += (H(gx + i, gy + b, s ^ 66) - 0.5) * 1.5; px += Math.cos(a) * R * 0.36; py += Math.sin(a) * R * 0.26; pts.push(px, py); } line(c, pts, col, lw); } };
      if (bio.id === 'scorch') { crack('rgba(255,80,20,0.2)', 11); crack('#120a08', 6); crack('#b8481c', 2.2); crack('#e88a4a', 0.8); }
      else if (bio.id === 'snow') { blob(1.1, 'rgba(190,220,240,0.13)', null); if (h < 0.22) { blob(0.85, 'rgba(120,170,205,0.35)', 'rgba(210,235,250,0.4)', 1.6); line(c, [x - R * 0.4, y - 4, x + R * 0.1, y - R * 0.2], 'rgba(255,255,255,0.35)', 2); } }
      else if (bio.id === 'swamp') { blob(1.15, 'rgba(18,30,18,0.7)', null); blob(0.95, 'rgba(72,104,42,0.55)', 'rgba(150,190,80,0.28)', 2); for (let i = 0; i < 3; i++) oval(c, x + (H(gx, i, s) - 0.5) * R, y + (H(i, gy, s) - 0.5) * R * 0.6, 4 + i, 2.5 + i * 0.6, 'rgba(170,210,90,0.4)', null); }
      else if (bio.id === 'blood') { if (h < 0.2) blob(0.8, 'rgba(90,20,34,0.3)', 'rgba(150,50,64,0.16)', 1.6); else for (let i = 0; i < 12; i++) { const a = h * 99 + i * 2.4, r = R * H(gx + i, gy, s ^ 67); c.save(); c.translate(x + Math.cos(a) * r, y + Math.sin(a) * r * 0.7); c.rotate(a); oval(c, 0, 0, 4.5, 2.2, i & 1 ? '#8a2834' : '#6a1e2a', null); c.restore(); } }
      else if (bio.id === 'crystal') { for (let i = 0; i < 4; i++) { const q = x + (i - 1.5) * 13, z = 11 + H(gx, gy + i, s ^ 68) * 18; poly(c, [q - 5, y, q - 3 + i, y - z, q + 1 + i, y - z - 5, q + 6, y], rgba(['#5a78d8', '#7a9aff', '#4a5ab0', '#9a80ff'][i], 0.75), '#12152a', 1.6); line(c, [q - 1, y - 2, q - 1 + i, y - z + 2], 'rgba(220,235,255,0.5)', 1.2); } }
      else if (h < 0.09) { rrect(c, x - 13, y - 25, 26, 27, 9, '#46464e', '#17171b', 2.5); line(c, [x, y - 19, x, y - 8], '#2a2a30', 3); line(c, [x - 5, y - 15, x + 5, y - 15], '#2a2a30', 3); oval(c, x, y + 3, 17, 5, 'rgba(0,0,0,0.3)', null); }
    }
    for (let gy = Math.floor(Y / D) - 1; gy <= (Y + C) / D + 1; gy++) for (let gx = Math.floor(X / D) - 1; gx <= (X + C) / D + 1; gx++) {
      const h = H(gx, gy, s ^ 21), x = gx * D + H(gx, gy, s ^ 22) * D, y = gy * D + H(gx, gy, s ^ 23) * D; if (h > 0.34) continue;
      const bio = this.biomeAt(x, y, s), bone = PAL.ground.bone;
      if (h < 0.14) for (let i = 0; i < 4; i++) line(c, [x + i * 3 - 5, y, x + i * 4 - 8, y - 7 - H(gx, i, s) * 5], i & 1 ? bio.tuft : shade(bio.tuft, -0.3), 1.6);
      else if (h < 0.3) for (let i = 0; i < 3; i++) oval(c, x + i * 6 - 6, y + (i & 1) * 4, 2.4 + i * 0.7, 1.8 + i * 0.4, shade(bio.stone[1], 0.09), bio.seam, 1);
      else if (h < 0.31) { const a = h * 900; c.save(); c.translate(x, y); c.rotate(a); line(c, [-8, 0, 8, 0], bone, 2.5); for (const q of [-8, 8]) { oval(c, q, -2, 2.2, 2, bone, null); oval(c, q, 2, 2.2, 2, bone, null); } c.restore(); }
      else if (h < 0.313) { oval(c, x, y, 6, 5.5, bone, '#1a181a', 1.5); oval(c, x - 2, y, 1.5, 1.8, '#1a181a', null); oval(c, x + 2.4, y, 1.5, 1.8, '#1a181a', null); line(c, [x - 2, y + 5, x + 2, y + 5], bone, 3); }
      else if (h < 0.324) { c.save(); c.translate(x, y); c.rotate(h * 1234); line(c, [-12, 0, 10, 0], '#4a3c30', 2); poly(c, [10, -3, 16, 0, 10, 3], '#5a5c64', null); c.restore(); }
      else if (bio.id === 'swamp') { line(c, [x, y, x, y - 6], '#c8c0a0', 2.5); c.beginPath(); c.arc(x, y - 6, 5, Math.PI, 0); c.closePath(); c.fillStyle = '#a84a5a'; c.fill(); }
      else { c.fillStyle = 'rgba(70,16,20,0.28)'; c.beginPath(); c.ellipse(x, y, 14, 8, h * 99, 0, 7); c.ellipse(x + 15, y + 5, 4, 3, 0, 0, 7); c.fill(); }
    }
  }
  /** 障礙精靈：頂面上抬 18 單位形成高度 */
  obstacle(c: Ctx, o: Obstacle, map: WorldMap): void {
    const bi = map.chunk(Math.floor(o.x / MAP.chunk), Math.floor(o.y / MAP.chunk)).biome % BIOMES.length, bio = BIOMES[bi];
    if (o.kind === 'pillar' && bi !== 0) { this.prop(c, o, bi); return; }
    const lift = o.kind === 'pillar' ? 26 : 18, pad = 22, W = o.hw * 2 + pad * 2, Ht = o.hh * 2 + pad * 2 + lift, v = o.v % 4;
    const key = `${bi}:${o.kind}:${Math.round(o.hw)}:${Math.round(o.hh)}:${v}`;
    let cv = this.obs.get(key);
    if (!cv) {
      const m = makeCanvas(W * 2, Ht * 2); cv = m.cv; const g = m.c; g.scale(2, 2); g.translate(W / 2, pad + lift + o.hh);
      const { hw, hh } = o;
      poly(g, [-hw, hh, hw, hh, hw + 18, hh + 11, hw + 18, -hh + 14, hw, -hh], 'rgba(0,0,0,0.34)', null);
      rrect(g, -hw, -hh, hw * 2, hh * 2, 3, bio.wallSide); rrect(g, -hw, hh - lift, hw * 2, lift, 2, bio.wallSide);
      for (let y = hh - lift + 9, r = 0; y < hh; y += 9, r++) { line(g, [-hw + 2, y, hw - 2, y], shade(bio.wallSide, -0.35), 1.6); for (let x = -hw + (r & 1 ? 8 : 17); x < hw - 3; x += 18) line(g, [x, y - 8, x, y], shade(bio.wallSide, -0.35), 1.6); }
      const t = [-hw, -hh - lift, hw, -hh - lift, hw, hh - lift, -hw, hh - lift];
      if (v === 1) { t[2] -= 8; t[3] += 4; } if (v === 2) { t[0] += 9; t[1] += 3; }
      poly(g, t, bio.wallTop);
      line(g, [t[0] + 2, t[1] + 2, t[2] - 2, t[3] + 2], bio.wallEdge, 2); line(g, [-hw + 2, hh - lift, hw - 2, hh - lift], INK, 2.5);
      if (o.kind === 'pillar') { rrect(g, -hw + 6, -hh - lift + 6, hw * 2 - 12, hh * 2 - 12, 2, shade('#5a5a63', -0.14), '#3e3e46', 2); poly(g, [0, -lift - 6, 5, -lift, 0, -lift + 6, -5, -lift], '#43434c', null); }
      else if (hw > hh) for (let x = -hw + 20; x < hw - 6; x += 22) line(g, [x, -hh - lift + 2, x + 2, hh - lift - 2], shade(bio.wallTop, -0.28), 1.8); else for (let y = -hh - lift + 20; y < hh - lift - 4; y += 22) line(g, [-hw + 2, y, hw - 2, y + 1], shade(bio.wallTop, -0.28), 1.8);
      if (v === 3) oval(g, -hw + 8, hh - lift + 2, 9, 5, rgba(bio.tuft, 0.8), null);
      if (bio.id === 'scorch') line(g, [-hw + 6, hh - 3, -hw + 12, hh - lift + 5, -hw + 18, hh - 6], bio.accent, 1.8);
      if (bio.id === 'snow') for (let x = -hw + 5; x < hw - 3; x += 9) poly(g, [x - 3, hh - lift, x + 3, hh - lift, x, hh - lift + 5 + ((x * 7) & 5)], '#e8f4ff', null);
      this.obs.set(key, cv);
    }
    c.drawImage(cv, o.x - W / 2, o.y - o.hh - lift - pad, W, Ht);
  }
  /** 各生態區的柱狀障礙：熔岩柱、冰柱、枯樹樁、血葉樹、晶簇 */
  private prop(c: Ctx, o: Obstacle, bi: number): void {
    const v = o.v % 3, key = `prop:${bi}:${Math.round(o.hw)}:${v}`, W = 120, Ht = 140; let cv = this.obs.get(key);
    if (!cv) {
      const m = makeCanvas(W * 2, Ht * 2), g = m.c, r = o.hw, B = BIOMES[bi]; cv = m.cv; g.scale(2, 2); g.translate(W / 2, 104);
      oval(g, 8, 6, r * 1.5, r * 0.72, 'rgba(0,0,0,0.36)', null);
      if (B.id === 'scorch') { poly(g, [-r, 8, -r * 0.8, -30 - v * 6, -r * 0.2, -46, r * 0.5, -38, r, -12, r * 0.95, 9, 0, 15], B.wallSide); poly(g, [-r * 0.8, -30 - v * 6, -r * 0.2, -46, r * 0.5, -38, 0, -28], B.wallTop); line(g, [-3, 10, 4, -6, -4, -18, 3, -30], '#ff5a1c', 4); line(g, [-3, 10, 4, -6, -4, -18, 3, -30], '#ffd08a', 1.4); }
      else if (B.id === 'snow') { for (const [x, h, w] of [[-9, 40 + v * 5, 9], [8, 30, 8], [0, 58 - v * 6, 11]] as const) { poly(g, [x - w, 9, x - w * 0.7, -h * 0.7, x, -h, x + w * 0.7, -h * 0.66, x + w, 9], '#8fc0de'); poly(g, [x - w, 9, x - w * 0.7, -h * 0.7, x, -h, x - 1, 9], '#d8f0ff', null); } oval(g, 0, 9, r * 1.15, 7, '#dceaf6', null); }
      else if (B.id === 'swamp') { poly(g, [-r, 10, -r * 0.7, -24, -r * 0.9, -34, r * 0.1, -29, r * 0.8, -37, r * 0.72, -10, r * 1.1, 10, 0, 14], '#4a4030'); oval(g, 0, -29, r * 0.78, 7, '#7a6a4a'); oval(g, 0, -29, r * 0.4, 3.4, '#5a4c34', null); for (const [x, y] of [[-10, -6], [9, -15], [2, 3]] as const) oval(g, x, y, 8, 5, B.tuft, null); if (v === 1) { line(g, [13, -20, 21, -23], '#c8b890', 3); g.beginPath(); g.arc(21, -23, 7, Math.PI, 0); g.closePath(); g.fillStyle = '#b05a4a'; g.fill(); } }
      else if (B.id === 'blood') { poly(g, [-9, 10, -6, -34, -20, -58, -14, -60, -1, -42, 10, -66, 15, -62, 6, -34, 9, 10], '#3a2a2e'); for (const [x, y, q] of [[-20, -62, 17], [14, -68, 19], [-2, -78, 18], [26, -52, 12]] as const) circ(g, x, y, q, '#7a2230', INK, 2.5); for (const [x, y, q] of [[-24, -67, 8], [10, -75, 9], [-6, -84, 8]] as const) circ(g, x, y, q, '#a83440', null); }
      else { for (const [x, h, w, col] of [[-13, 34, 8, '#4a58b8'], [12, 40 + v * 5, 8, '#6a5ad0'], [0, 64 - v * 5, 12, '#6a8af0']] as const) { poly(g, [x - w, 9, x - w - 2, -h * 0.62, x + 1, -h, x + w + 1, -h * 0.55, x + w, 9], col, '#12152a'); poly(g, [x - w, 9, x - w - 2, -h * 0.62, x + 1, -h, x - 1, 9], shade(col, 0.4), null); } }
      this.obs.set(key, cv);
    }
    c.drawImage(cv, o.x - W / 2, o.y - 104, W, Ht);
  }
}
