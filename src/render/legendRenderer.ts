/** 地方傳奇的繪製：封印陣、壓力板、本體、黑暗、黑潮、沙粒與方向提示。 */
import { ROOTS } from './rootArt';
import { LEGEND, LEGEND_BASE, LEGEND_FX, LEGENDS } from '../config/legends';
import type { Enemy } from '../sim/contracts';
import { LAW } from '../config/laws';
import { nearHurts } from '../sim/legendAI';
import { lawsIn } from '../sim/laws';
import { aloft, dying } from '../sim/legendAI2';
import { inArena } from '../sim/pvpLegends';
import { platePos, plate, platesDone, rootR } from '../sim/legends';
import type { World } from '../sim/world';
import type { Camera } from './camera';
import { arcLine, circ, INK, line, oval, poly, rgba, shade, TAU, type Ctx } from './draw';
import { legendFigure, walkerBlade } from './legendFigures';
import { blit, blitRot, type Sprite, type SpriteCache } from './spriteCache';

const SERIF = '"Noto Serif TC", "Songti TC", "PMingLiU", serif';
export function legendSprite(sp: SpriteCache, i: number, mirror = false, stone = false, bare = false): Sprite {
  const D = LEGENDS[i];
  return sp.get(`legend:${i}:${mirror ? 'm' : ''}${stone ? 's' : ''}${bare ? 'b' : ''}`, 190, 200, 0.5, 0.88, (c) => {
    oval(c, 0, 2, 44, 12, 'rgba(0,0,0,0.45)', null); if (mirror) c.scale(-1, 1); legendFigure(c, D.id, D.color, bare);
    if (stone) { c.globalCompositeOperation = 'source-atop'; c.fillStyle = 'rgba(132,134,164,0.6)'; c.fillRect(-100, -180, 200, 210); }
  }, 2);
}
function label(c: Ctx, txt: string, x: number, y: number, px: number, col: string): void {
  c.font = `900 ${px}px ${SERIF}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round'; c.strokeStyle = '#0a080c'; c.lineWidth = px * 0.26; c.strokeText(txt, x, y); c.fillStyle = col; c.fillText(txt, x, y);
}
/** alt＝淺藍色那一組：石面也是藍的，並刻菱形，和偏藍的傳奇原色仍分得出來 */
const plateSprite = (sp: SpriteCache, col: string, on: boolean, alt: boolean, dye = false): Sprite => sp.get(`plate:${col}:${on ? 1 : 0}:${alt ? 1 : 0}:${dye ? 1 : 0}`, 84, 72, 0.5, 0.5, (c) => {
  const y = on ? 4 : -3; oval(c, 0, 7, 33, 21, 'rgba(0,0,0,0.5)', null); if (!on) oval(c, 0, 4, 30, 19, '#2e2c36');
  oval(c, 0, y, 30, 19, on ? shade(col, -0.35) : dye ? shade(col, -0.2) : alt ? '#7fb4dc' : '#6c6878'); oval(c, 0, y, 21, 12, on ? col : dye ? shade(col, -0.5) : alt ? '#3d6f99' : '#4c4958', on ? '#ffffff' : INK, 2);
  line(c, on ? [-7, y, -1, y + 5, 9, y - 6] : [-7, y, 7, y], on ? '#ffffff' : alt ? 'rgba(0,0,0,0)' : '#a8a4b8', 3); if (!on && !alt) line(c, [0, y - 5, 0, y + 5], '#a8a4b8', 3); if (!on && alt) poly(c, [0, y - 8, 10, y, 0, y + 8, -10, y], '#d6f0ff', INK, 1.5);
});
/**
 * 封印陣之間的地面刻線：兩端都還在＝完全連續的長直線；一端已倒下＝長箭頭指向還活著的那位；都倒下就不畫。
 * 先裁到畫面內再畫，長線也不耗效能。
 */
function drawLinks(c: Ctx, w: World, cam: Camera): void {
  const x0 = cam.x - cam.hw - 40, x1 = cam.x + cam.hw + 40, y0 = cam.y - cam.hh - 40, y1 = cam.y + cam.hh + 40, down = (x: number, y: number): boolean => w.map.sites.some((s) => s.state === 2 && s.x === x && s.y === y);
  c.lineCap = 'butt';
  for (const l of w.map.links) {
    let { ax: px, ay: py, bx: qx, by: qy } = l; const len = Math.hypot(qx - px, qy - py), gap = (LEGEND.plateR + 74) / len; let lo = gap, hi = 1 - gap;
    for (const [p, d, a, b] of [[px, qx - px, x0, x1], [py, qy - py, y0, y1]] as const) {
      if (Math.abs(d) < 1e-6) { if (p < a || p > b) hi = -1; continue; }
      const u = (a - p) / d, v = (b - p) / d; lo = Math.max(lo, Math.min(u, v)); hi = Math.min(hi, Math.max(u, v));
    }
    if (hi <= lo) continue;
    const da = down(px, py), db = down(qx, qy); if (da && db) continue;
    if (db) { [px, py, qx, qy] = [qx, qy, px, py]; [lo, hi] = [1 - hi, 1 - lo]; }
    const ux = (qx - px) / len, uy = (qy - py) / len, at2 = (s: number, o: number): [number, number] => [px + ux * s - uy * o, py + uy * s + ux * o], a = lo * len, b = hi * len;
    c.globalAlpha = 0.5; line(c, [...at2(a, 0), ...at2(b, 0)], '#0b0912', 26);
    c.globalAlpha = 0.42; for (const o of [-9, 9]) line(c, [...at2(a, o), ...at2(b, o)], '#8a7cc0', 2.5);
    if (!da && !db) { c.globalAlpha = 0.75; line(c, [...at2(a, 0), ...at2(b, 0)], '#c8bcff', 5); c.globalAlpha = 1; continue; }
    // 長箭頭：每 340 一支，指向還沒倒下的一方
    c.globalAlpha = 0.85; for (let k = Math.floor((a - 280) / 340); k * 340 < b; k++) { const s = k * 340 + 40; if (s < gap * len || s + 260 > len * (1 - gap)) continue; line(c, [...at2(s, 0), ...at2(s + 215, 0)], '#c8bcff', 7); poly(c, [...at2(s + 260, 0), ...at2(s + 206, -22), ...at2(s + 206, 22)], '#e4dcff', INK, 2.5); }
    c.globalAlpha = 1;
  }
}
/** 封印陣（單位腳下） */
export function drawSites(c: Ctx, w: World, cam: Camera, sp: SpriteCache, t: number): void {
  drawLinks(c, w, cam); drawLaws(c, w, cam, sp, t); drawRealm(c, w, sp, t);
  for (const e of w.enemies.live) if (e.alive && !e.tide && e.bossRt?.def.id === 'tree' && cam.visible(e.x, e.y, rootR(w, e))) ROOTS(c, sp, e.x, e.y, t, rootR(w, e) / LEGEND_FX.root.r);
  // 靠近就失血的範圍；錯位棱鏡的虛影也畫，才看不出本體
  const N = LEGEND.near.r; for (const e of w.enemies.live) if (e.alive && !e.tide && !dying(e) && !aloft(e) && (e.phantom || (e.bossRt?.lg && nearHurts(e) && (!w.pvp?.on || inArena(w, e)))) && cam.visible(e.x, e.y, N)) { c.globalAlpha = 0.16 + 0.05 * Math.sin(t * 5); circ(c, e.x, e.y, N, '#c01828', null); c.globalAlpha = 0.6; c.setLineDash([14, 9]); c.lineDashOffset = -t * 26; arcLine(c, e.x, e.y, N, 0, TAU, '#ff5a4a', 2.5); c.setLineDash([]); c.globalAlpha = 1; }
  for (const s of w.map.sites) {
    if (!cam.visible(s.x, s.y, LEGEND.plateR + 120)) continue;
    if (s.i < 0 || s.state === 2) continue; // 尚未決定身分；或已化為符文石陣
    const D = LEGENDS[s.i], n = platesDone(s), R = LEGEND.plateR;
    if (s.state === 1) { c.globalAlpha = 0.22; blitRot(c, sp.runeRing(D.color), s.x, s.y, (R * 2) / 128, t * 0.05); c.globalAlpha = 1; continue; }
    c.globalAlpha = 0.5; blit(c, sp.disc('seal' + s.i, D.color, 0.42, 0), s.x, s.y, (R * 2.7) / 128);
    c.globalAlpha = 0.85; blitRot(c, sp.runeRing(D.color), s.x, s.y, (R * 2.35) / 128, t * 0.08); blitRot(c, sp.runeRing(D.color), s.x, s.y, (R * 1.15) / 128, -t * (0.12 + n * 0.12)); c.globalAlpha = 1;
    for (let k = 0; k < LEGEND.plates; k++) {
      platePos(s, k); const on = (s.mask & (1 << k)) !== 0, x = plate.x, y = plate.y, alt = k % 2 === 1, col = alt ? D.alt ?? LEGEND.half.color : D.color;
      // 踩過的板子把光灌進中央
      c.globalAlpha = on ? 0.75 : 0.22; line(c, [x, y, s.x + (x - s.x) * 0.3, s.y + (y - s.y) * 0.3], on ? col : '#8a8698', on ? 4 : 2); c.globalAlpha = 1;
      if (!on) { c.globalAlpha = 0.45 + 0.35 * Math.sin(t * 4 + k); arcLine(c, x, y, 38 * LEGEND.plateScale, 0, TAU, col, 3); c.globalAlpha = 1; }
      blit(c, plateSprite(sp, col, on, alt, !!D.alt), x, y, LEGEND.plateScale);
    }
  }
}
/** 五大法則壓力板：兩倍大、更厚的紅色石板；踩住時外圈轉滿 */
function drawLaws(c: Ctx, w: World, cam: Camera, sp: SpriteCache, t: number): void {
  if (!w.coop || w.pvp) return; const f = w.field, R = LAW.r + 40, s = LEGEND.plateScale * LAW.scale;
  for (const q of lawsIn(w.map, cam.x - cam.hw - R, cam.y - cam.hh - R, cam.x + cam.hw + R, cam.y + cam.hh + R)) {
    if (f.laws.includes(q.k)) continue; const on = f.lawK === q.k && f.lawP > 0;
    c.globalAlpha = 0.3 + 0.12 * Math.sin(t * 3); blit(c, sp.disc('law', LAW.color, 0.6, 0), q.x, q.y, (LAW.r * 3) / 128); c.globalAlpha = 0.7; blitRot(c, sp.runeRing(LAW.color), q.x, q.y, (LAW.r * 2.5) / 128, -t * 0.3); c.globalAlpha = 1;
    for (let k = 0; k < 3; k++) oval(c, q.x, q.y + (5 * LAW.thick - k * 3.5) * s * 0.6, 31 * s, 19.5 * s, k ? '#4a1512' : '#2a0c0c', INK, 2); // 側面
    blit(c, plateSprite(sp, LAW.color, on, false), q.x, q.y - 3 * LAW.thick, s); c.globalAlpha = 0.6; arcLine(c, q.x, q.y, LAW.r, 0, TAU, LAW.color, 3); c.globalAlpha = 1;
    if (on) arcLine(c, q.x, q.y, LAW.r, -TAU / 4, -TAU / 4 + TAU * Math.min(1, f.lawP / LAW.hold), '#ffe0d8', 9);
  }
}
/** 被封印的石像、鎖鏈與名字（單位之上） */
export function drawSealed(c: Ctx, w: World, cam: Camera, sp: SpriteCache, t: number): void {
  for (const s of w.map.sites) {
    if (s.i < 0 || (s.state !== 0 && s.state !== 3)) continue;
    if (!cam.visible(s.x, s.y, 220)) continue;
    const D = LEGENDS[s.i], n = platesDone(s), wake = s.state === 3, j = wake ? Math.sin(t * 60) * 3 : 0, g = c.createLinearGradient(0, s.y - cam.hh * 1.2, 0, s.y);
    g.addColorStop(0, rgba(D.color, 0)); g.addColorStop(1, rgba(D.color, wake ? 0.6 : 0.26)); c.fillStyle = g; c.fillRect(s.x - 26, s.y - cam.hh * 1.2, 52, cam.hh * 1.2);
    blit(c, legendSprite(sp, s.i, false, !wake), s.x + j, s.y + 22, 1.15);
    // 鎖鏈隨踩過的板子一條條斷開
    for (let k = 0; k < 4; k++) if (n < ((k + 1) * LEGEND.plates) / 4) { const a = -0.55 + k * 0.36, y = s.y - 18 - k * 24, u = Math.cos(a) * 46, v = Math.sin(a) * 14; for (let i = 0; i <= 8; i++) { const q = i / 8 - 0.5; circ(c, s.x + u * 2 * q, y + v * 2 * q + Math.cos(q * 3) * 8, 5, D.alt ? (i & 1 ? D.alt : D.color) : i & 1 ? '#9a96a8' : '#6a6678', INK, 2.5); } }
    label(c, D.name, s.x, s.y + 58, 30, D.color);
  }
}
/** 傳奇本體（含虛影，外觀完全相同） */
export function drawLegend(c: Ctx, sp: SpriteCache, e: Enemy, x: number, y: number, t: number): void {
  const i = e.boss - LEGEND_BASE, D = LEGENDS[i], mirror = Math.cos(e.face) < 0 && !D.still, s = legendSprite(sp, i, mirror, false, true), feet = y + e.r * 0.75, k = (e.r / 32) * (D.still ? 0.95 : 0.88), rage = e.phantom || e.bossRt?.phase === 2, blue = !aloft(e) && (e.bossRt?.lg?.blueT ?? 0) > 0;
  c.globalAlpha = 0.7; blitRot(c, sp.runeRing(blue ? '#4aa8ff' : D.color), x, feet - 4, (e.r * (rage ? 4 : 3.4)) / 128, t * (rage ? 1.4 : 0.5));
  c.globalAlpha = rage ? 0.5 : 0.32; blit(c, sp.disc('aura' + D.color, D.color, 0.75, 0), x, y - e.r * 0.6, (e.r * (rage ? 5.4 : 4.2)) / 128); c.globalAlpha = 1;
  if (dying(e)) { const q = Math.max(0, e.bossRt!.lg!.a) / LEGEND_FX.bird.fuse, kk = k * (1 + q * 1.1 + Math.sin(t * (12 + q * 40)) * 0.05); blit(c, q > 0.6 && Math.sin(t * 40) > 0 ? sp.white(`legend:${i}:${mirror ? 'm' : ''}`, s) : s, x, feet - 20 * q, kk); return; }
  // 跳在空中：影子留在地上，本體沿拋物線升降
  if (aloft(e)) { const q = Math.max(0, Math.min(1, 1 - e.bossRt!.lg!.a / LEGEND_FX.thor.air)), h = Math.sin(q * Math.PI) * LEGEND_FX.thor.high; c.globalAlpha = 0.5; oval(c, x, feet, e.r * (1.3 - q * 0.3), e.r * 0.45, '#0a0610', null); c.globalAlpha = 0.5; line(c, [x, feet - h - e.r * 1.2, x - Math.cos(e.face) * 46, feet - h - e.r * 1.2 + (q < 0.5 ? 60 : -60)], D.alt ?? D.color, 14); c.globalAlpha = 1; blit(c, s, x, feet - h, k * (1 + h / 900)); return; }
  const bob = D.still ? 0 : Math.sin(t * 2.6) * 3;
  blit(c, e.flash > 0 ? sp.white(`legend:${i}:${mirror ? 'm' : ''}`, s) : s, x, feet + bob, k);
  // 空間行者：出招時整把劍亮起藍光或紅光
  if (D.id !== 'walker') return; const L = e.bossRt?.lg, gate = L?.gate ?? 0, m = mirror ? -1 : 1, col = gate === 4 ? (L!.a > LEGEND_FX.walker.raise / 2 ? '#4aa8ff' : '#ff3a2a') : gate === 2 ? '#4aa8ff' : gate === 3 ? '#ff3a2a' : undefined;
  c.save(); c.translate(x, feet + bob); c.scale(k * m, k);
  // 舉刀：以握柄為軸轉到頭頂正上方
  if (gate === 4) { c.translate(2, -62); c.rotate(-0.42); c.translate(-16, 26); c.scale(1.25, 1.25); }
  if (col) { const p = c.globalAlpha; c.globalAlpha = 0.35 + 0.2 * Math.sin(t * 40); line(c, [42, -54, 80, -144], col, 34); c.globalAlpha = p; }
  walkerBlade(c, col); if (col) line(c, [46, -62, 77, -138], '#ffffff', 4); c.restore();
}
/** 黑潮型態：腳下黑水、身後黑霧（畫在本體之前） */
export function drawTideBack(c: Ctx, sp: SpriteCache, e: Enemy, x: number, y: number, t: number): void {
  const R = e.r; c.globalAlpha = 0.85; oval(c, x, y + R * 0.7, R * 2.1 + Math.sin(t * 3) * 4, R * 0.95, '#04080e', null);
  c.globalAlpha = 0.75; blit(c, sp.disc('tide', '#02050a', 0.95, 0), x, y - R * 0.5, (R * 5.4) / 128);
  c.globalAlpha = 0.7; for (let i = 0; i < 2; i++) { const q = (t * 0.7 + i * 0.5) % 1; c.globalAlpha = 0.6 * (1 - q); arcLine(c, x, y + R * 0.7, R * (1.2 + q * 1.6), 0, TAU, '#2a8aa8', 2.5); } c.globalAlpha = 1;
}
/** 黑霧觸手（畫在本體之後） */
export function drawTideFront(c: Ctx, e: Enemy, x: number, y: number, t: number): void {
  for (let i = 0; i < 7; i++) { const q = (t * 0.55 + i * 0.37) % 1, a = i * 2.4 + t * 0.6, px = x + Math.cos(a) * e.r * 1.25, py = y + e.r * 0.7 - q * e.r * 3.2; c.globalAlpha = 0.8 * (1 - q); circ(c, px + Math.sin(t * 3 + i) * 5, py, e.r * 0.34 * (1 - q * 0.6), '#03060c', null); }
  c.globalAlpha = 1; circ(c, x - 5, y - e.r * 1.35, 2.6, '#5ae0ff', null); circ(c, x + 6, y - e.r * 1.35, 2.6, '#5ae0ff', null);
}
/** 黑夜射手的黑暗（單位之上、預警之下） */
export function drawDark(c: Ctx, w: World, cam: Camera, t: number): void {
  const k = w.field.dark; if (!k || !cam.visible(k.x, k.y, k.r)) return;
  const r = k.r * (1 + Math.sin(t * 2) * 0.02), g = c.createRadialGradient(k.x, k.y, r * 0.2, k.x, k.y, r); g.addColorStop(0, 'rgba(4,2,12,0.9)'); g.addColorStop(0.8, 'rgba(6,4,18,0.82)'); g.addColorStop(1, 'rgba(6,4,18,0.35)');
  c.fillStyle = g; c.beginPath(); c.arc(k.x, k.y, r, 0, TAU); c.fill(); c.globalAlpha = 0.7; arcLine(c, k.x, k.y, r, t * 0.3, t * 0.3 + TAU * 0.92, '#8a7aff', 3); c.globalAlpha = 1;
  // 黑暗中仍看得到一雙眼睛，手動走位可以追
  for (const e of w.enemies.live) if (e.bossRt?.lg) { circ(c, e.x - 5, e.y - e.r * 1.6, 3, '#b8a8ff', null); circ(c, e.x + 6, e.y - e.r * 1.6, 3, '#b8a8ff', null); }
}
/** 空間行者的結界邊框與三座傳送門（單位腳下） */
export function drawRealm(c: Ctx, w: World, sp: SpriteCache, t: number): void {
  for (const q of w.field.splats) { c.globalAlpha = 0.95; for (const [dx, dy, r] of [[0, 0, 26], [-24, 8, 13], [22, 12, 15], [6, -22, 12], [-10, 24, 9], [34, -10, 6], [-32, -12, 6]]) oval(c, q.x + dx, q.y + dy, r, r * 0.72, '#f4f2ea', '#b8b4a4', 2.5); oval(c, q.x - 2, q.y - 3, 12, 8, '#8a8a78', null); circ(c, q.x + 6, q.y + 2, 3, '#4a4a40', null); c.globalAlpha = 1; }
  const L = w.field.lock; if (!L) return;
  c.strokeStyle = 'rgba(8,4,18,0.8)'; c.lineWidth = 14; c.strokeRect(L.x - L.hw + 5, L.y - L.hh + 5, L.hw * 2 - 10, L.hh * 2 - 10); c.strokeStyle = '#b07aff'; c.lineWidth = 3; c.setLineDash([22, 12]); c.lineDashOffset = -t * 40; c.strokeRect(L.x - L.hw + 10, L.y - L.hh + 10, L.hw * 2 - 20, L.hh * 2 - 20); c.setLineDash([]);
  const R = LEGEND_FX.walker.portalR, wait = w.field.portT > 0;
  // 用過的傳送門：熄滅成暗紅，等人離開就變成禁制
  for (const q of w.field.spent) { c.globalAlpha = 0.6 + 0.3 * Math.sin(t * 9); oval(c, q.x, q.y, R, R, '#1a0408', '#ff3626', 4); arcLine(c, q.x, q.y, R * 0.55, t * 6, t * 6 + 4, '#ff3626', 3); c.globalAlpha = 1; }
  w.field.portals.forEach((q) => {
    const i = Math.abs(Math.round(q.x + q.y)) % 3; // 顏色跟著位置，門增減時不會變色
    const col = ['#7ae8ff', '#ffb45a', '#c89aff'][i % 3]; c.globalAlpha = wait ? 0.45 : 1; oval(c, q.x, q.y, R * 1.12, R * 1.12, '#0a0614', col, 5); blitRot(c, sp.runeRing(col), q.x, q.y, (R * 2.1) / 128, t * (i ? -1.6 : 1.6));
    for (let k = 0; k < 3; k++) arcLine(c, q.x, q.y, R * (0.3 + k * 0.22), t * 3 + k, t * 3 + k + 3.6, col, 3); c.globalAlpha = 1;
  });
}
