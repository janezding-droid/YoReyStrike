/** 我方地面特效：持續火海／毒霧／酸液先畫到低解析合成層，再以封頂透明度疊上，避免大量疊加糊成一片。 */
import { PAL } from '../config/palette';
import type { Zone } from '../sim/contracts';
import type { World } from '../sim/world';
import type { Camera } from './camera';
import { arcLine, INK, line, makeCanvas, rgba, TAU, type Ctx } from './draw';
import { blit, blitRot, type SpriteCache } from './spriteCache';

const LOW = 2.5, CAP = 0.5;
const SOFT: Partial<Record<Zone['kind'], [string, string]>> = {
  fire: ['#ff7a1c', '#ffd23f'], ember: ['#d8481c', '#ff9a3c'], poison: ['#4f9a3a', '#a6e06a'], acid: ['#9ab82a', '#e6ff7a'], shock: ['#5a8ad8', '#d8ecff'], ghostfire: ['#3a78d8', '#9fe8ff'],
};
export class ZoneRenderer {
  private layer = makeCanvas(2, 2);
  private c: Ctx; private w = 2; private h = 2;
  constructor(ctx: Ctx, private sprites: SpriteCache) { this.c = ctx; }
  purge(): void { this.layer = makeCanvas(2, 2); this.w = this.h = 2; }
  draw(w: World, cam: Camera, time: number, motes: (x: number, y: number, col: string) => void, rate: number, capMul = 1): void {
    const c = this.c, L = this.layer, W = Math.ceil((cam.hw * 2) / LOW), H = Math.ceil((cam.hh * 2) / LOW);
    if (W !== this.w || H !== this.h) { L.cv.width = W; L.cv.height = H; this.w = W; this.h = H; }
    let any = false;
    const g = L.c, ox = cam.x - cam.hw, oy = cam.y - cam.hh;
    for (const z of w.zones.live) {
      const col = SOFT[z.kind];
      if (!col || !cam.visible(z.x, z.y, z.r)) continue;
      if (!any) { g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, W, H); any = true; }
      const a = Math.min(1, z.age * 5, (z.life - z.age) * 3), r = z.r * (1 + 0.035 * Math.sin(time * 9 + z.idx)), x = (z.x - ox) / LOW, y = (z.y - oy) / LOW;
      if (a <= 0) continue;
      g.globalAlpha = a;
      blit(g, this.sprites.disc(z.kind, col[0], 0.95, 0.35), x, y, (r * 2) / 128 / LOW);
      // 內部流動的亮斑
      for (let k = 0; k < 4; k++) { const t = time * (z.kind === 'poison' ? 0.6 : 1.7) + k * 1.57 + z.idx, q = r * 0.55; blit(g, this.sprites.disc(z.kind + 'b', col[1], 0.85, 0), x + (Math.cos(t) * q) / LOW, y + (Math.sin(t * 1.3 + k) * q) / LOW, (r * (0.5 + 0.12 * Math.sin(t * 3))) / 128 / LOW); }
      if (z.kind !== 'shock' && Math.random() < 0.09 * rate) { const b = Math.random() * TAU, q = Math.random() * r * 0.9; motes(z.x + Math.cos(b) * q, z.y + Math.sin(b) * q, col[1]); }
    }
    if (any) { g.globalAlpha = 1; c.globalAlpha = CAP * capMul; c.drawImage(L.cv, ox, oy, cam.hw * 2, cam.hh * 2); c.globalAlpha = 1; }
    for (const z of w.zones.live) if (!SOFT[z.kind] && cam.visible(z.x, z.y, z.r + 60)) this.special(c, z, time);
  }
  private special(c: Ctx, z: Zone, time: number): void {
    const col = z.evolved ? z.src.def.evoColor : z.src.def.color, S = this.sprites;
    switch (z.kind) {
      case 'thunder': case 'frost': {
        const k = z.b > 0 ? 1 - Math.max(0, z.delay) / z.b : 1;
        c.globalAlpha = 0.55;
        if (z.kind === 'frost') { blitRot(c, S.runeRing('#8fd8ff'), z.x, z.y, (z.r * 2) / 128, time * 0.8); c.globalAlpha = 0.18 * k + 0.05; c.fillStyle = PAL.ice; c.beginPath(); c.arc(z.x, z.y, z.r * k, 0, TAU); c.fill(); }
        else { arcLine(c, z.x, z.y, z.r * (1.3 - 0.3 * k), 0, TAU, rgba(col, 0.8), 2); c.globalAlpha = 0.25 * k; c.fillStyle = col; c.fillRect(z.x - 7 * k - 2, z.y - 420, 14 * k + 4, 420); }
        c.globalAlpha = 1; break;
      }
      case 'windup': { const k = 1 - Math.max(0, z.delay) / z.b; c.globalAlpha = 0.5; arcLine(c, z.x, z.y, z.r, -1.57, -1.57 + TAU * k, col, 4); c.globalAlpha = 1; break; }
      case 'mine': {
        const lit = z.fired, b = lit && Math.floor(time * 30) % 2 === 0;
        c.fillStyle = 'rgba(0,0,0,0.35)'; c.beginPath(); c.ellipse(z.x, z.y + 8, 13, 5, 0, 0, TAU); c.fill();
        const s = S.glyph('powder_mine', z.evolved ? '#a8432c' : '#7a5230');
        blit(c, b ? S.white('glyph:mine' + (z.evolved ? 1 : 0), s) : s, z.x, z.y, z.evolved ? 0.62 : 0.46);
        break;
      }
      case 'banner': {
        if (z.b) {
          // 跟隨型王旗：只畫淡色邊界與背上小旗，不遮擋戰場
          c.globalAlpha = 0.06; c.fillStyle = col; c.beginPath(); c.arc(z.x, z.y, z.r, 0, TAU); c.fill();
          c.globalAlpha = 0.45; c.setLineDash([16, 12]); c.lineDashOffset = -time * 20; arcLine(c, z.x, z.y, z.r, 0, TAU, col, 2); c.setLineDash([]); c.globalAlpha = 1;
          blitRot(c, S.glyph('cursed_banner', col), z.x - 15, z.y - 30, 0.55, Math.sin(time * 3) * 0.08);
          break;
        }
        c.globalAlpha = 0.13; c.fillStyle = col; c.beginPath(); c.arc(z.x, z.y, z.r, 0, TAU); c.fill();
        c.globalAlpha = 0.6; c.setLineDash([16, 10]); c.lineDashOffset = -time * 26; arcLine(c, z.x, z.y, z.r, 0, TAU, col, 2.5); c.setLineDash([]); c.globalAlpha = 1;
        c.fillStyle = 'rgba(0,0,0,0.4)'; c.beginPath(); c.ellipse(z.x - 14, z.y + 4, 11, 4, 0, 0, TAU); c.fill();
        blitRot(c, S.glyph('cursed_banner', col), z.x, z.y - 22, 1, Math.sin(time * 2 + z.idx) * 0.05);
        break;
      }
      case 'chrono': {
        const a = Math.min(1, z.age * 4, (z.life - z.age) * 4);
        c.globalAlpha = 0.2 * a; c.fillStyle = col; c.beginPath(); c.arc(z.x, z.y, z.r, 0, TAU); c.fill();
        c.globalAlpha = 0.65 * a; arcLine(c, z.x, z.y, z.r, 0, TAU, col, 2);
        for (let i = 0; i < 12; i++) { const t = (i / 12) * TAU, r0 = z.r * 0.86; line(c, [z.x + Math.cos(t) * r0, z.y + Math.sin(t) * r0, z.x + Math.cos(t) * z.r, z.y + Math.sin(t) * z.r], col, 2); }
        const h = (z.age / z.life) * TAU - 1.57; line(c, [z.x, z.y, z.x + Math.cos(h) * z.r * 0.75, z.y + Math.sin(h) * z.r * 0.75], '#fff', 3); line(c, [z.x, z.y, z.x + Math.cos(h * 3) * z.r * 0.45, z.y + Math.sin(h * 3) * z.r * 0.45], '#fff', 2);
        c.globalAlpha = 1; break;
      }
      case 'net': {
        c.globalAlpha = 0.75 * Math.min(1, (z.life - z.age) * 4);
        for (let k = 0; k + 1 < z.nodeN; k++) { const p = [z.nodes[k * 2], z.nodes[k * 2 + 1], z.nodes[k * 2 + 2], z.nodes[k * 2 + 3]]; line(c, p, 'rgba(40,32,10,0.7)', 6); c.setLineDash([7, 5]); c.lineDashOffset = time * 40; line(c, p, col, 3.5); c.setLineDash([]); }
        c.globalAlpha = 1; break;
      }
      case 'vortex': {
        const a = Math.min(1, z.age * 5, (z.life - z.age) * 5);
        c.globalAlpha = 0.42 * a; c.fillStyle = '#0c0818'; c.beginPath(); c.arc(z.x, z.y, z.r, 0, TAU); c.fill();
        for (let j = 0; j < 4; j++) { c.beginPath(); for (let i = 0; i <= 14; i++) { const q = i / 14, b = (j / 4) * TAU + time * 3.2 + q * 3.4, r = z.r * (1 - q * 0.9); c.lineTo(z.x + Math.cos(b) * r, z.y + Math.sin(b) * r); } c.globalAlpha = 0.6 * a; c.strokeStyle = col; c.lineWidth = 3; c.stroke(); }
        c.globalAlpha = 1; break;
      }
      case 'sword': {
        const k = z.b > 0 ? 1 - Math.max(0, z.delay) / z.b : 1, s = S.glyph('heaven_blade', col), big = (z.r / 32) * 0.7; // 劍身縮為七成，避免遮住戰場；傷害範圍仍以地面圓圈為準
        if (z.delay > 0) { c.globalAlpha = 0.5; arcLine(c, z.x, z.y, z.r * (1.25 - 0.25 * k), 0, TAU, col, 2); c.globalAlpha = 0.14 * k; c.fillStyle = col; c.beginPath(); c.arc(z.x, z.y, z.r, 0, TAU); c.fill(); c.globalAlpha = Math.min(1, k * 1.6); blit(c, s, z.x, z.y - 24 * big - 520 * (1 - k * k), big); }
        else { const f = Math.min(1, (z.life - z.age) * 4); c.globalAlpha = 0.3 * f; blitRot(c, S.runeRing(col), z.x, z.y, (z.r * 2) / 128, time * 0.7); c.globalAlpha = f; blit(c, s, z.x, z.y - 20 * big, big); }
        c.globalAlpha = 1; break;
      }
      case 'pillar': {
        const a = Math.min(1, z.age * 5, (z.life - z.age) * 3), q = Math.max(0, 1 - (z.age - z.b) * 4);
        c.globalAlpha = 0.32 * a; arcLine(c, z.x, z.y, z.r, 0, TAU, col, 1.5); c.globalAlpha = a; c.fillStyle = 'rgba(0,0,0,0.4)'; c.beginPath(); c.ellipse(z.x, z.y + 6, 19, 7, 0, 0, TAU); c.fill();
        blit(c, S.glyph('sanctum_pillar', col), z.x, z.y - 18 + (1 - Math.min(1, z.age * 5)) * 30 - q * 3, 1.05); c.globalAlpha = 1; break;
      }
      case 'swarm': {
        const a = Math.min(1, z.age * 4, (z.life - z.age) * 3); c.globalAlpha = 0.12 * a; c.fillStyle = col; c.beginPath(); c.arc(z.x, z.y, z.r, 0, TAU); c.fill(); c.globalAlpha = 0.95 * a;
        for (let i = 0; i < 26; i++) { const t = time * (3 + (i % 5) * 0.7) + i * 2.4, r = z.r * (0.25 + 0.75 * Math.abs(Math.sin(i * 7.3 + time * 0.9))), x = z.x + Math.cos(t) * r, y = z.y + Math.sin(t * 1.23) * r * 0.85; c.fillStyle = INK; c.fillRect(x - 4, y - 3, 8, 6); c.fillStyle = i % 3 ? col : '#fff'; c.fillRect(x - 2.5, y - 1.5, 5, 3); }
        c.globalAlpha = 1; break;
      }
      case 'curse': {
        const k = z.age / z.life; c.globalAlpha = 0.35; arcLine(c, z.x, z.y, z.r, -1.57, -1.57 + TAU * k, col, 2.5); c.globalAlpha = 0.95; blitRot(c, S.glyph('curse_doll', col), z.x, z.y - 48 - Math.sin(time * 5 + z.idx) * 3, 0.42 + 0.2 * k, Math.sin(time * (6 + 20 * k)) * 0.15); c.globalAlpha = 1; break;
      }
      case 'prism': {
        const a = Math.min(1, z.age * 5, (z.life - z.age) * 3), lit = Math.max(0, 1 - (z.age - z.b) * 4); c.globalAlpha = a; c.fillStyle = 'rgba(0,0,0,0.4)'; c.beginPath(); c.ellipse(z.x, z.y + 6, 13, 5, 0, 0, TAU); c.fill();
        blit(c, S.disc('prism', col, 0.8, 0), z.x, z.y - 32, 0.5 + lit * 0.5); blit(c, S.glyph('prism_totem', col), z.x, z.y - 30 + Math.sin(time * 2.4 + z.idx) * 4, 0.95); c.globalAlpha = 1; break;
      }
      case 'song': {
        const f = Math.min(1, (z.life - z.age) * 2); c.globalAlpha = 0.75 * f; for (let i = 0; i < 6; i++) { const t = time * 1.8 + (i / 6) * TAU; blitRot(c, S.shot('war_note', z.evolved, 'war_harp'), z.x + Math.cos(t) * 46, z.y - 8 + Math.sin(t) * 30, 0.36, Math.sin(time * 6 + i) * 0.3); } c.globalAlpha = 0.4 * f; arcLine(c, z.x, z.y, 46 + 14 * Math.sin(time * 9), 0, TAU, col, 2); c.globalAlpha = 1; break;
      }
      case 'aegis': {
        const x = z.x + Math.cos(z.a) * 30, y = z.y + Math.sin(z.a) * 30, r = z.r * 0.72, k = z.b / (z.src.p.chargeMax || 5);
        c.globalAlpha = 0.75; arcLine(c, z.x, z.y, 30 + r * 0.55, z.a - 0.95, z.a + 0.95, INK, 8); arcLine(c, z.x, z.y, 30 + r * 0.55, z.a - 0.95, z.a + 0.95, col, 4 + k * 3); c.globalAlpha = 0.9; blit(c, S.glyph('mirror_aegis', col), x, y, 0.62 + k * 0.16); if (k > 0) { c.globalAlpha = 0.5 * k; blit(c, S.disc('aegis', '#ffffff', 0.9, 0), x, y, 0.5); } c.globalAlpha = 1; break;
      }
      case 'turret': {
        const s = S.glyph('siege_turret', col), left = Math.cos(z.a) < 0, kick = Math.max(0, 1 - (z.age - z.b) * 8) * 4;
        c.globalAlpha = Math.min(1, z.age * 6, (z.life - z.age) * 3);
        c.fillStyle = 'rgba(0,0,0,0.4)'; c.beginPath(); c.ellipse(z.x, z.y + 8, 16, 6, 0, 0, TAU); c.fill();
        c.save(); c.translate(z.x - Math.cos(z.a) * kick, z.y - 8); if (left) c.scale(-1, 1); blit(c, s, 0, 0, z.evolved ? 0.85 : 0.7); c.restore();
        c.globalAlpha = 1; break;
      }
      case 'beam': {
        const px = z.x, py = z.y;
        for (let k = 0; k < z.b; k++) {
          const a = z.a + (k / z.b) * TAU, ex = px + Math.cos(a) * z.r, ey = py + Math.sin(a) * z.r, g = c.createLinearGradient(px, py, ex, ey);
          g.addColorStop(0, rgba(col, 0.75)); g.addColorStop(1, rgba(col, 0.08));
          c.beginPath(); c.moveTo(px, py); c.arc(px, py, z.r, a - 0.22, a); c.closePath(); c.globalAlpha = 0.16; c.fillStyle = col; c.fill();
          c.globalAlpha = 0.6; line(c, [px, py, ex, ey], g as unknown as string, z.c * 1.7); c.globalAlpha = 0.85; line(c, [px, py, px + (ex - px) * 0.92, py + (ey - py) * 0.92], '#fff', 2);
        }
        c.globalAlpha = 1; break;
      }
      case 'ring': { const k = z.r / z.r1; c.globalAlpha = 0.75 * (1 - k * 0.75); arcLine(c, z.x, z.y, z.r, 0, TAU, col, 7 * (1 - k) + 2.5); if (z.r > 14) arcLine(c, z.x, z.y, z.r - 9, 0, TAU, col, 1.5); c.globalAlpha = 1; break; }
    }
  }
}
