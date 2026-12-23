/** 場地事件的繪製：審判法陣、雙生首領的殘魂倒數、附近符文石的方向提示。 */
import { MAP } from '../config/balance';
import { CIRCLE, RUNES, RUNE_KINDS } from '../config/biomes';
import { BOSSES } from '../config/bosses';
import { PAL } from '../config/palette';
import type { Crate } from '../sim/contracts';
import type { World } from '../sim/world';
import { at, badge } from './bossCompass';
import type { Camera } from './camera';
import { arcLine, TAU, type Ctx } from './draw';
import { blit, blitRot, type SpriteCache } from './spriteCache';

/** 審判法陣：畫在單位腳下 */
export function drawCircles(c: Ctx, w: World, cam: Camera, sp: SpriteCache, t: number): void {
  const col = RUNES.circle.color;
  for (const q of w.circles) {
    if (!cam.visible(q.x, q.y, q.r)) continue;
    const a = Math.min(1, q.t * 4, (CIRCLE.dur - q.t) * 2), beat = 1 - (q.tickT / CIRCLE.tick);
    c.globalAlpha = 0.34 * a; blit(c, sp.disc('rcircle', col, 0.8, 0.45), q.x, q.y, (q.r * 2) / 128);
    c.globalAlpha = 0.45 * a; blitRot(c, sp.runeRing(col), q.x, q.y, (q.r * 2) / 128, t * 0.35); blitRot(c, sp.runeRing(col), q.x, q.y, (q.r * 1.15) / 128, -t * 0.6);
    c.globalAlpha = 0.5 * a * (1 - beat); arcLine(c, q.x, q.y, q.r * beat, 0, TAU, '#f0e0ff', 4);
    c.globalAlpha = 0.9 * a; arcLine(c, q.x, q.y, q.r, -TAU / 4, -TAU / 4 + TAU * (1 - q.t / CIRCLE.dur), col, 4); c.globalAlpha = 1;
  }
}
/** 殘魂：半透明首領與復活倒數環 */
export function drawSouls(c: Ctx, w: World, cam: Camera, sp: SpriteCache, t: number): void {
  for (const p of w.twins) {
    const s = p.soul;
    if (!s || !cam.visible(s.x, s.y, 120)) continue;
    const bi = s.order % BOSSES.length, k = s.left / s.total, hot = s.left < 5, col = hot ? PAL.danger : '#7ad0ff';
    c.globalAlpha = 0.5 + 0.15 * Math.sin(t * (hot ? 12 : 4)); blit(c, sp.disc('tsoul', '#5ab0ff', 0.7, 0), s.x, s.y - 20, 1.5);
    c.globalAlpha = 0.45; blit(c, sp.boss(bi, 1, false), s.x, s.y + s.r * 0.75 + Math.sin(t * 2) * 5, 1.75);
    c.globalAlpha = 0.6; arcLine(c, s.x, s.y, s.r * 1.7, 0, TAU, '#0c0a0c', 9); c.globalAlpha = 1; arcLine(c, s.x, s.y, s.r * 1.7, -TAU / 4, -TAU / 4 + TAU * k, col, 6);
    c.font = '900 26px "Noto Serif TC", "Songti TC", "PMingLiU", serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round';
    const txt = String(Math.ceil(s.left)); c.strokeStyle = '#0c0a0c'; c.lineWidth = 6; c.strokeText(txt, s.x, s.y - s.r * 1.7 - 20); c.fillStyle = col; c.fillText(txt, s.x, s.y - s.r * 1.7 - 20);
  }
}
/** 最近一顆還沒打掉的符文石；每半秒搜尋一次即可 */
const NEAR = 3;
let found: Crate | null = null, nextScan = 0;
export function drawRuneCompass(c: Ctx, w: World, cam: Camera, sp: SpriteCache, topInset: number, t: number): void {
  if (t >= nextScan || t < nextScan - 1) {
    nextScan = t + 0.5; found = null;
    const cx = Math.floor(w.player.x / MAP.chunk), cy = Math.floor(w.player.y / MAP.chunk); let best = Infinity;
    for (let y = cy - NEAR; y <= cy + NEAR; y++) for (let x = cx - NEAR; x <= cx + NEAR; x++) for (const k of w.map.chunk(x, y).crates) {
      if (k.kind !== 'shrine' || k.broken) continue;
      const d = (k.x - w.player.x) ** 2 + (k.y - w.player.y) ** 2; if (d < best) { best = d; found = k; }
    }
  }
  if (!found || found.broken || cam.visible(found.x, found.y, 0)) return;
  c.globalAlpha = 0.8; badge(c, cam, found.x, found.y, topInset, RUNES[RUNE_KINDS[(found.v ?? 0) % RUNE_KINDS.length]].color, 'rgba(10,14,24,0.8)');
  blit(c, sp.crate('shrine', found.v), at.x, at.y + 9, 0.34); c.globalAlpha = 1;
}
