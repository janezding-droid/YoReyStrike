/** 裝飾特效：粒子、刀光、爆裂、跳字。皆為固定容量環形緩衝，僅讀取模擬事件，不影響模擬。 */
import { POOL } from '../config/balance';
import { LEGENDS } from '../config/legends';
import { RUNES, runeKindOf } from '../config/biomes';
import { bossColorAt } from '../config/bossSigs';
import { PAL } from '../config/palette';
import { SCHOOLS } from '../config/schools';
import type { SimEvent } from '../sim/contracts';
import type { Camera } from './camera';
import { arcLine, line, makeCanvas, rgba, TAU, type Ctx } from './draw';
import type { LodManager } from './lodManager';

interface Particle { x: number; y: number; vx: number; vy: number; t: number; dur: number; s: number; col: string; g: number; drag: number }
interface Shape { kind: 'arc' | 'line' | 'burst' | 'chain' | 'ring' | 'pillar' | 'sigil' | 'crack' | 'beam'; x: number; y: number; a: number; b: number; c: number; d: number; t: number; dur: number; col: string; seed: number; fade: number }
interface Text { x: number; y: number; vx: number; vy: number; t: number; dur: number; v: number; tier: number; uid: number; pop: number }

const TIER_COL = [PAL.text.normal, PAL.text.crit, PAL.text.super, PAL.text.ultra, PAL.text.heal, PAL.text.shred];
const CH = '0123456789.KMBTE+-';
const CW = 26, CHH = 38;
const R = Math.random;
const GHOST_FX = new Set<SimEvent['type']>(['arc', 'line', 'burst', 'ring', 'chain']);

export class FxRenderer {
  private ps: Particle[] = []; private pi = 0;
  private shapes: Shape[] = []; private si = 0;
  private texts: Text[] = []; private ti = 0;
  private atlas: HTMLCanvasElement | null = null;
  /** 鄰近合併索引（LOD 2 以上） */
  private cellKey = new Int32Array(256).fill(-1); private cellT = new Float64Array(256);
  time = 0; bombFlash = 0;
  /** all：全部；crit：只顯示暴擊與治療；off：只顯示治療 */
  textMode: 'all' | 'crit' | 'off' = 'all'; liveTexts = 0;
  constructor(private lod: LodManager) {
    for (let i = 0; i < POOL.particles; i++) this.ps.push({ x: 0, y: 0, vx: 0, vy: 0, t: 1, dur: 0, s: 1, col: '#fff', g: 0, drag: 2 });
    for (let i = 0; i < 160; i++) this.shapes.push({ kind: 'arc', x: 0, y: 0, a: 0, b: 0, c: 0, d: 0, t: 1, dur: 0, col: '#fff', seed: 0, fade: 1 });
    for (let i = 0; i < POOL.texts; i++) this.texts.push({ x: 0, y: 0, vx: 0, vy: 0, t: 1, dur: 0, v: 0, tier: 0, uid: 0, pop: 1 });
  }
  /** 丟棄字型圖集，下次使用時重建 */
  purge(): void { this.atlas = null; }
  reset(): void { for (const p of this.ps) p.t = p.dur; for (const s of this.shapes) s.t = s.dur; for (const t of this.texts) t.t = t.dur; this.bombFlash = 0; this.totemT = 0; this.words = []; }
  get liveParticles(): number { let n = 0; for (const p of this.ps) if (p.t < p.dur) n++; return n; }

  particle(x: number, y: number, vx: number, vy: number, dur: number, s: number, col: string, g = 0, drag = 2.5): void {
    const p = this.ps[this.pi]; this.pi = (this.pi + 1) % this.ps.length;
    p.x = x; p.y = y; p.vx = vx; p.vy = vy; p.t = 0; p.dur = dur; p.s = s; p.col = col; p.g = g; p.drag = drag;
  }
  spray(x: number, y: number, n: number, sp: number, col: string, s = 3, dur = 0.4, g = 0): void {
    const k = n * this.lod.particleRate, m = Math.floor(k) + (R() < k % 1 ? 1 : 0);
    for (let i = 0; i < m; i++) { const a = R() * TAU, v = sp * (0.35 + R() * 0.8); this.particle(x, y, Math.cos(a) * v, Math.sin(a) * v, dur * (0.6 + R() * 0.7), s * (0.6 + R() * 0.8), col, g); }
  }
  private shape(kind: Shape['kind'], x: number, y: number, a: number, b: number, c: number, d: number, dur: number, col: string): void {
    const s = this.shapes[this.si]; this.si = (this.si + 1) % this.shapes.length;
    s.kind = kind; s.x = x; s.y = y; s.a = a; s.b = b; s.c = c; s.d = d; s.t = 0; s.dur = dur; s.col = this.tint ?? col; s.seed = R() * 99; s.fade = this.fade;
  }
  /** 傳送軌跡：紫色粒子沿路徑停留 2 秒 */
  private trail(x0: number, y0: number, x1: number, y1: number): void {
    const dx = x1 - x0, dy = y1 - y0, n = Math.min(60, Math.ceil(Math.hypot(dx, dy) / 9));
    for (let i = 0; i <= n; i++) for (let k = 0; k < 4; k++) { const q = (i + R()) / (n + 1), j = (R() - 0.5) * 22; this.particle(x0 + dx * q + j, y0 + dy * q + (R() - 0.5) * 22 - 6, (R() - 0.5) * 16, -6 - R() * 14, 1.7 + R() * 0.3, 4 + R() * 4.5, k ? (k > 1 ? '#7a3ae0' : '#b07aff') : '#ecdcff', 0, 0.6); }
  }
  /** 不滅誓約再起：黃綠粒子從身上噴發 3 秒 */
  totemT = 0;
  totem(x: number, y: number, dt: number): void {
    if (this.totemT <= 0) return; this.totemT -= dt; const n = Math.min(6, Math.ceil(170 * dt));
    for (let i = 0; i < n; i++) { const a = R() * TAU, v = 90 + R() * 240; this.particle(x, y - 14, Math.cos(a) * v, Math.sin(a) * v * 0.8 - 150, 0.8 + R() * 0.7, 3.5 + R() * 4, ['#ffe24a', '#5ae04a', '#fff6b0', '#a8f05a'][Math.floor(R() * 4)], 420, 1.4); }
  }
  text(x: number, y: number, v: number, tier: number, uid: number): void {
    if (tier !== 4 && (this.textMode === 'off' || (tier === 0 && (this.textMode === 'crit' || this.liveTexts > 45)))) return;
    if (this.lod.mergeText && tier < 4) {
      const cell = ((Math.floor(x / 70) * 31 + Math.floor(y / 70) * 17) & 255) >>> 0, k = this.cellKey[cell];
      if (k >= 0 && this.time - this.cellT[cell] < 0.14) { const t = this.texts[k]; if (t.t < t.dur && Math.abs(t.x - x) < 110) { t.v += v; t.tier = Math.max(t.tier, tier); t.pop = Math.min(1.5, t.pop + 0.05); t.t = Math.min(t.t, 0.1); return; } }
      this.cellKey[cell] = this.ti; this.cellT[cell] = this.time;
    } else if (uid) for (let i = 1; i <= 12; i++) { const t = this.texts[(this.ti - i + this.texts.length) % this.texts.length]; if (t.uid === uid && t.t < 0.08) { t.v += v; t.tier = Math.max(t.tier, tier); return; } }
    const t = this.texts[this.ti]; this.ti = (this.ti + 1) % this.texts.length;
    t.x = x + (R() - 0.5) * 14; t.y = y; t.vx = (R() - 0.5) * 50; t.vy = -95 - R() * 30; t.t = 0; t.dur = tier ? 0.72 : 0.55; t.v = v; t.tier = tier; t.uid = uid; t.pop = 1;
  }
  /** 其他玩家的武器特效一律染成他的座位顏色 */
  private tint: string | null = null; private fade = 1;
  /** 別人的武器：以座位顏色重現；k＜1 是隊友，淡化才不會蓋住自己的 */
  ghost(e: SimEvent, cam: Camera, col: string, k = 1): void { if (!GHOST_FX.has(e.type)) return; this.tint = col; this.fade = k; this.handle(e, cam); this.tint = null; this.fade = 1; }
  handle(e: SimEvent, cam: Camera): void {
    if (!cam.visible(e.x, e.y, 420) && e.type !== 'bomb') return;
    switch (e.type) {
      case 'dmg': if (cam.visible(e.x, e.y, 20)) this.text(e.x, e.y, e.a, e.b > 0 ? e.b : e.d ? 5 : 0, e.c); break;
      case 'heal': this.text(e.x, e.y - 34, e.a, 4, 0); this.spray(e.x, e.y - 14, 8, 60, PAL.text.heal, 3, 0.6, -60); break;
      case 'kill': this.spray(e.x, e.y - 8, e.a === 2 ? 60 : e.a === 1 ? 18 : 5, e.a ? 240 : 130, e.s === 'goblin' ? '#5c7a34' : '#8a1f2c', e.a ? 5 : 3.4, 0.45, 220); this.spray(e.x, e.y - 8, e.a ? 10 : 2, 100, '#d8ccb4', 2.6, 0.4, 260); break;
      case 'crate': this.spray(e.x, e.y, 14, 170, e.a ? PAL.jar : PAL.crateEdge, 4.5, 0.5, 320); break;
      case 'playerCC': this.spray(e.x, e.y - 14, e.a === 1 ? 16 : 10, 150, e.a === 1 ? '#ffe36a' : '#7ab8ff', 3, 0.45, 0); break;
      case 'playerHurt': this.spray(e.x, e.y - 12, 14, 190, PAL.blood, 4, 0.4, 200); cam.addShake(4); break;
      case 'arc': {
        const st: Record<string, [string, number]> = { sword: ['#e8f0ff', 0.2], sword2: ['#ff3b52', 0.24], exec: ['#c9d2e0', 0.26], exec2: ['#ff2e4a', 0.3], spirit: ['#8fb8ff', 0.2], legion: ['#ffe27a', 0.22], halberd: ['#8ad0a0', 0.22], dragon: ['#ff6a4a', 0.28], bone: ['#e6dcc4', 0.16] };
        const [col, dur] = st[e.s] ?? ['#fff', 0.2]; this.shape('arc', e.x, e.y, e.a, e.b, e.c, e.d, dur, col);
        if (e.s.startsWith('exec')) cam.addShake(1.6);
        break;
      }
      case 'line': this.shape('line', e.x, e.y, e.a, e.b, e.c, e.s === 'banner' ? 1 : 0, e.s === 'banner' ? 0.5 : 0.2, e.s === 'shadow' ? '#ff5ac8' : e.s === 'whip2' ? '#ff3b6a' : e.s === 'banner' ? '#ffcf5a' : e.s === 'halberd' ? '#8ad0a0' : e.s === 'dragon' ? '#ff6a4a' : e.s === 'fist' ? '#ffd24a' : '#d8405a'); break;
      case 'chain': this.shape('chain', e.x, e.y, e.a, e.b, 0, 0, 0.22, e.s === 'chain2' ? '#fff0b8' : e.s === 'prism' ? '#a8f0ff' : '#dce8ff'); break;
      case 'ring': this.shape('ring', e.x, e.y, e.a, 0, 0, 0, 0.4, '#ffe2a0'); break;
      case 'burst': this.burst(e, cam); break;
      case 'slam': {
        // 首領招式落地：圓形裂地、直線光刃、扇形刀光、環形震波
        const k = Math.min(1, e.a / 160);
        if (e.b === 0) { this.shape('ring', e.x, e.y, e.a, 0, 0, 0, 0.34, '#ff6a3c'); this.shape('crack', e.x, e.y, e.a, 0, 0, 0, 0.55, '#ffb07a'); this.spray(e.x, e.y, 7 + 9 * k, 230, '#8a7a68', 4.5, 0.5, 160); this.spray(e.x, e.y, 5, 160, '#ff7a3c', 4, 0.4); }
        else if (e.b === 1) this.shape('beam', e.x, e.y, e.a, e.c, e.d, 0, 0.26, '#ff7a4a');
        else if (e.b === 2) this.shape('arc', e.x, e.y, e.a, e.c, e.d, 0, 0.26, '#ff7a4a');
        else { this.shape('ring', e.x, e.y, e.a, 0, 0, 0, 0.36, '#ff6a3c'); this.shape('ring', e.x, e.y, (e.a + e.d) / 2, 0, 0, 0, 0.3, '#ffd0a0'); }
        cam.addShake(Math.min(4, 1 + e.a / 60)); break;
      }
      case 'dodge': this.shape('ring', e.x, e.y, 34, 0, 0, 0, 0.3, '#a8b4ff'); this.spray(e.x, e.y - 12, 10, 160, '#a8b4ff', 3, 0.35); break;
      case 'blink': { const n = 12; for (let i = 0; i <= n; i++) { const q = i / n; this.spray(e.x + (e.a - e.x) * q, e.y + (e.b - e.y) * q - 8, 4, 60, i % 3 === 0 ? '#e8d4ff' : i & 1 ? '#b07aff' : '#8a4af0', 5, 0.4, 0); } this.shape('ring', e.x, e.y, e.c, 0, 0, 0, 0.32, '#b07aff'); this.shape('ring', e.a, e.b, e.c, 0, 0, 0, 0.36, '#e0c8ff'); cam.addShake(2.5); break; }
      case 'pvp': if (e.a === 2) { cam.addShake(9); this.bombFlash = 0.25; this.shape('pillar', e.x, e.y, 60, 0, 0, 0, 1.2, '#c8f05a'); for (let i = 0; i < 3; i++) this.shape('ring', e.x, e.y, 160 + i * 120, 0, 0, 0, 0.6 + i * 0.15, '#c8f05a'); this.spray(e.x, e.y, 60, 420, '#c8f05a', 5, 1); break; } if (e.a === 3 || e.a === 4) { cam.addShake(5); this.shape('sigil', e.x, e.y, 170, 0, 0, 0, 1, '#ff6a4a'); break; } cam.addShake(6); for (let i = 0; i < 3; i++) this.shape('ring', e.x, e.y, 140 + i * 120, 0, 0, 0, 0.5 + i * 0.12, '#c8bcff'); this.shape('pillar', e.x, e.y, 46, 0, 0, 0, 0.9, '#c8bcff'); break;
      case 'blinkLost': this.shape('burst', e.x, e.y, 60, 0, 0, 0, 0.35, '#3a9cff'); cam.addShake(5); break;
      case 'warp': this.shape('ring', e.x, e.y, 60, 0, 0, 0, 0.4, '#b07aff'); this.shape('ring', e.a, e.b, 60, 0, 0, 0, 0.45, '#e0c8ff'); this.spray(e.a, e.b, 16, 200, '#b07aff', 4, 0.5); this.trail(e.x, e.y, e.a, e.b); break;
      case 'deathLock': cam.addShake(7); this.shape('sigil', e.x, e.y, 170, 0, 0, 0, 1.3, '#a050ff'); this.shape('ring', e.x, e.y, 220, 0, 0, 0, 0.6, '#c890ff'); this.spray(e.x, e.y, 50, 300, '#a050ff', 5, 1); break;
      case 'rift': this.shape('sigil', e.x, e.y, 130, 0, 0, 0, 1.2, '#b07aff'); this.shape('pillar', e.x, e.y, 34, 0, 0, 0, 1, '#d8b8ff'); break;
      case 'splat': this.spray(e.x, e.y, 46, 330, '#f4f2ea', 6, 0.7, 260); this.shape('ring', e.x, e.y, 90, 0, 0, 0, 0.4, '#8ad04a'); cam.addShake(4); break;
      case 'dash': cam.addShake(2.5); break;
      case 'block': this.spray(e.x, e.y, 3, 150, e.a ? '#ffe9a8' : '#cfd8e6', 2.6, 0.22); break;
      case 'execute': this.shape('burst', e.x, e.y, 46, 0, 0, 0, 0.25, '#ff2e4a'); this.spray(e.x, e.y, 14, 260, '#ff2e4a', 4, 0.4); break;
      case 'bomb': this.bombFlash = 0.35; cam.addShake(9); for (let i = 0; i < 3; i++) this.shape('ring', e.x, e.y, 300 + i * 220, 0, 0, 0, 0.5 + i * 0.1, '#fff0b8'); break;
      case 'bossKill': cam.addShake(9); this.spray(e.x, e.y, 80, 380, PAL.gold, 5, 0.9, 120); this.shape('ring', e.x, e.y, 320, 0, 0, 0, 0.7, PAL.gold); this.shape('pillar', e.x, e.y, 46, 0, 0, 0, 0.9, PAL.gold); break;
      case 'bossSpawn': { const k = bossColorAt(e.a); cam.addShake(7); this.shape('pillar', e.x, e.y, 60, 0, 0, 0, 1.1, k); this.shape('sigil', e.x, e.y, 150, 0, 0, 0, 1.3, k); this.spray(e.x, e.y, 50, 360, k, 5, 0.9); break; }
      case 'bossRage': cam.addShake(8); { const k = bossColorAt(e.a); this.shape('sigil', e.x, e.y, 170, 0, 0, 0, 1.2, k); this.shape('pillar', e.x, e.y, 44, 0, 0, 0, 0.9, k); for (let i = 1; i < 4; i++) this.shape('ring', e.x, e.y, 130 * i, 0, 0, 0, 0.4 + i * 0.13, k); } this.shape('ring', e.x, e.y, 260, 0, 0, 0, 0.6, PAL.danger); this.spray(e.x, e.y - 20, 40, 320, PAL.danger, 5, 0.7); break;
      case 'ult': { const k = SCHOOLS[e.a]?.color ?? '#fff'; cam.addShake(5); this.shape('pillar', e.x, e.y, 34, 0, 0, 0, 0.6, k); for (let i = 0; i < 3; i++) this.shape('ring', e.x, e.y, 130 + i * 90, 0, 0, 0, 0.45 + i * 0.12, k); this.spray(e.x, e.y, 34, 380, k, 5, 0.7); this.shape('sigil', e.x, e.y, 95, 0, 0, 0, 0.75, k); this.word(e.x, e.y - 70, e.s, k); break; }
      case 'sig': cam.addShake(6); this.shape('sigil', e.x, e.y, 120, 0, 0, 0, 1.1, `#${(e.c >>> 0).toString(16).padStart(6, '0')}`); this.shape('ring', e.x, e.y, 210, 0, 0, 0, 0.6, `#${(e.c >>> 0).toString(16).padStart(6, '0')}`); this.word(e.x, e.y - 92, e.s, `#${(e.c >>> 0).toString(16).padStart(6, '0')}`, 1.7); break;
      case 'revive': this.totemT = 3; cam.addShake(9); this.bombFlash = 0.25; this.shape('pillar', e.x, e.y, 60, 0, 0, 0, 1.2, '#ffe8b0'); for (let i = 0; i < 3; i++) this.shape('ring', e.x, e.y, 160 + i * 120, 0, 0, 0, 0.6 + i * 0.15, '#ffe8b0'); this.spray(e.x, e.y, 60, 420, '#ffe8b0', 5, 1); break;
      case 'shrine': { const k = RUNES[runeKindOf(e.a)].color; this.shape('pillar', e.x, e.y, 36, 0, 0, 0, 0.9, k); this.shape('sigil', e.x, e.y, 90, 0, 0, 0, 0.9, k); this.spray(e.x, e.y, 40, 300, k, 5, 0.8, -60); break; }
      case 'plate': cam.addShake(2); this.shape('ring', e.x, e.y, 80, 0, 0, 0, 0.45, '#e8e0ff'); this.spray(e.x, e.y, 16, 170, '#e8e0ff', 4, 0.5, -60); break;
      case 'law': cam.addShake(12); for (let i = 0; i < 4; i++) this.shape('ring', e.x, e.y, 140 + i * 120, 0, 0, 0, 0.5 + i * 0.2, '#ff3b30'); break;
      case 'legendWake': cam.addShake(9); { const k = LEGENDS[e.a].color; for (let i = 0; i < 4; i++) this.shape('ring', e.x, e.y, 150 + i * 110, 0, 0, 0, 0.6 + i * 0.2, k); this.shape('pillar', e.x, e.y, 90, 0, 0, 0, 1.8, k); this.spray(e.x, e.y - 40, 60, 320, '#8a8698', 6, 1.2, 260); } break;
      case 'plague': this.spray(e.x, e.y - 14, 30, 200, '#9ad05a', 5, 0.8, -30); this.spray(e.x, e.y - 14, 12, 160, '#17141f', 7, 0.7, 60); break;
      case 'timeStop': cam.addShake(6); for (let i = 0; i < 4; i++) this.shape('ring', e.x, e.y, 180 + i * 150, 0, 0, 0, 0.7 + i * 0.12, '#ffcf6a'); this.spray(e.x, e.y - 30, 50, 340, '#ffe29a', 4, 1, 120); break;
      case 'devour': cam.addShake(4); for (let i = 0; i <= 14; i++) { const q = i / 14; this.spray(e.x + (e.a - e.x) * q, e.y + (e.b - e.y) * q, 3, 70, i & 1 ? '#0a1a2a' : '#5ac8e8', 7, 0.8, -20); } this.shape('ring', e.a, e.b, 90, 0, 0, 0, 0.5, '#5ac8e8'); break;
      case 'tideRise': cam.addShake(7); this.shape('sigil', e.x, e.y, 130, 0, 0, 0, 1.1, '#2a8aa8'); this.spray(e.x, e.y, 60, 280, '#0a1420', 8, 1.1, -60); break;
      case 'tideEnd': this.spray(e.x, e.y, 50, 300, '#0a1420', 7, 0.9); this.shape('ring', e.x, e.y, 150, 0, 0, 0, 0.6, '#5ac8e8'); break;
      case 'sealHit': this.shape('ring', e.x, e.y, 34, 0, 0, 0, 0.25, '#ff5a4a'); this.spray(e.x, e.y, 9, 210, '#ff6a4a', 4, 0.35); break;
      case 'shotBlock': this.spray(e.x, e.y, 4, 110, '#b8b0a8', 3, 0.3, 80); break;
      case 'ban': cam.addShake(4); this.shape('sigil', e.x, e.y, 90, 0, 0, 0, 0.8, '#ff6ab0'); this.spray(e.x, e.y, 26, 220, '#ff6ab0', 4, 0.6); break;
      case 'prismHit': for (let i = 0; i < 3; i++) this.spray(e.x, e.y + 20, e.a / 3, 260, ['#7ae8ff', '#ff8ae0', '#fff2a0'][i], 5, 0.6, 60); break;
      case 'prismSplit': cam.addShake(8); this.bombFlash = 0.18; for (let i = 0; i < 3; i++) this.shape('ring', e.x, e.y, 280 + i * 60, 0, 0, 0, 0.6, ['#7ae8ff', '#ff8ae0', '#fff2a0'][i]); break;
      case 'greyBlood': cam.addShake(8); this.shape('sigil', e.x, e.y, 150, 0, 0, 0, 1.2, '#b8b4c0'); this.spray(e.x, e.y, 60, 300, '#b8b4c0', 6, 0.9); break;
      case 'greyEnd': cam.addShake(5); this.shape('pillar', e.x, e.y, 50, 0, 0, 0, 0.9, '#ff5a4a'); this.shape('ring', e.x, e.y, 200, 0, 0, 0, 0.6, '#ff5a4a'); break;
      case 'vacuum': for (let i = 0; i < 3; i++) this.shape('ring', e.x, e.y, 420 - i * 120, 0, 0, 0, 0.5 + i * 0.12, '#8fd8ff'); break;
      case 'twinFall': cam.addShake(6); this.shape('sigil', e.x, e.y, 130, 0, 0, 0, 1.1, '#7ad0ff'); this.spray(e.x, e.y, 40, 260, '#9fe8ff', 5, 0.9, -80); break;
      case 'twinRise': cam.addShake(8); this.shape('pillar', e.x, e.y, 56, 0, 0, 0, 1, '#7ad0ff'); this.shape('ring', e.x, e.y, 240, 0, 0, 0, 0.6, '#7ad0ff'); this.spray(e.x, e.y, 50, 320, '#7ad0ff', 5, 0.8); break;
      case 'levelup': this.shape('pillar', e.x, e.y, 26, 0, 0, 0, 0.8, '#8fd8ff'); this.spray(e.x, e.y, 24, 200, '#8fd8ff', 4, 0.7, -80); break;
      case 'evolve': this.shape('pillar', e.x, e.y, 40, 0, 0, 0, 1.1, PAL.gold); this.spray(e.x, e.y, 50, 300, PAL.gold, 5, 0.9, -60); break;
    }
  }
  /** 招式名稱浮字：同時最多四條 */
  private words: { x: number; y: number; t: number; dur: number; s: string; col: string }[] = [];
  private word(x: number, y: number, s: string, col: string, dur = 1.1): void { if (this.words.length > 3) this.words.shift(); this.words.push({ x, y, t: 0, dur, s, col }); }
  drawWords(c: Ctx): void {
    c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round';
    for (const w of this.words) {
      const u = w.t / w.dur, k = u < 0.12 ? 1.6 - (u / 0.12) * 0.6 : 1; c.globalAlpha = Math.min(1, (1 - u) * 3); c.save(); c.translate(w.x, w.y - u * 16); c.scale(k, k);
      c.font = '900 27px "Noto Serif TC", "Songti TC", "PMingLiU", serif'; c.strokeStyle = '#0c0a0c'; c.lineWidth = 7; c.strokeText(w.s, 0, 0); c.fillStyle = w.col; c.fillText(w.s, 0, 0); c.restore();
    }
    c.globalAlpha = 1;
  }
  private burst(e: SimEvent, cam: Camera): void {
    const { x, y, a: r, s } = e;
    switch (s) {
      case 'thunder': this.shape('pillar', x, y, 16, 0, 0, 0, 0.26, '#d8ecff'); this.shape('burst', x, y, r, 0, 0, 0, 0.24, '#ffe88a'); this.spray(x, y, 7, 230, '#ffe88a', 3, 0.3); break;
      case 'frost': this.shape('burst', x, y, r, 0, 0, 0, 0.3, '#a8e4ff'); this.spray(x, y, 12, 200, '#d8f4ff', 4, 0.5); break;
      case 'fire': this.shape('burst', x, y, r, 0, 0, 0, 0.3, PAL.fire); this.spray(x, y, 14, 230, '#ffb84a', 4.5, 0.5, -40); this.spray(x, y, 5, 80, '#4a4040', 8, 0.7, -70); if (e.b) cam.addShake(2); break;
      case 'rock': this.shape('burst', x, y, r, 0, 0, 0, 0.26, '#c8b89a'); this.spray(x, y, e.b ? 18 : 6, 240, '#8b8378', 5, 0.5, 300); if (e.b) cam.addShake(2.5); break;
      case 'spike': this.shape('burst', x, y, r, 1, 0, 0, 0.36, '#e6dcc4'); this.spray(x, y, 2, 90, '#6a6258', 3.5, 0.35, 160); break;
      case 'acid': this.spray(x, y, 8, 150, PAL.acid, 4, 0.4, 160); break;
      case 'blood': this.spray(x, y, 10, 210, PAL.blood, 3.6, 0.4, 180); break;
      case 'claw': case 'holy': this.shape('burst', x, y, r, 0, 0, 0, 0.2, s === 'holy' ? '#ffe27a' : '#e8c89a'); this.spray(x, y, 4, 150, s === 'holy' ? '#ffe27a' : '#c79a5e', 3, 0.3); break;
      case 'chrono': this.shape('ring', x, y, r * 1.1, 0, 0, 0, 0.4, '#b8a0ff'); this.shape('burst', x, y, r, 0, 0, 0, 0.3, '#b8a0ff'); cam.addShake(2); break;
      case 'shadow': { const u = Math.cos(e.c) * 30, v = Math.sin(e.c) * 30; this.shape('line', x + u, y + v, 64, e.c + Math.PI, 9, 0, 0.2, e.b ? '#ff5ac8' : '#a08cf0'); this.spray(x, y, 6, 190, e.b ? '#ff5ac8' : '#8a7ac8', 3, 0.3); break; }
      case 'martyr': this.shape('burst', x, y, r, 0, 0, 0, 0.28, '#d8304a'); this.spray(x, y, 12, 260, PAL.blood, 4, 0.4); break;
      case 'vortex': this.shape('burst', x, y, r, 0, 0, 0, 0.32, '#7a6aff'); this.shape('ring', x, y, r * 1.15, 0, 0, 0, 0.35, '#c8b8ff'); this.spray(x, y, 14, 260, '#9a8aff', 4, 0.45); break;
      case 'thorns': this.shape('burst', x, y, r, 0, 0, 0, 0.22, '#9ac87a'); this.spray(x, y, 10, 240, '#e6dcc4', 3, 0.3); break;
      case 'pillar': this.shape('ring', x, y, r, 0, 0, 0, 0.35, '#ffe9a8'); this.spray(x, y, 4, 180, '#d8cba8', 3, 0.3, 120); break;
      case 'fist': this.shape('burst', x, y, r, 0, 0, 0, 0.22, '#ffb45a'); this.spray(x, y, e.b ? 18 : 6, 260, '#ffd24a', 4, 0.35); if (e.b) { this.shape('ring', x, y, r * 1.2, 0, 0, 0, 0.35, '#fff0c0'); cam.addShake(3); } break;
      case 'sword': this.shape('burst', x, y, r, 0, 0, 0, 0.3, '#e8d8ff'); this.shape('ring', x, y, r * 1.2, 0, 0, 0, 0.4, '#fff'); this.spray(x, y, e.b ? 20 : 6, 300, '#e8d8ff', 4.5, 0.5, 200); if (e.b) cam.addShake(3); break;
      case 'curse': this.shape('burst', x, y, r, 0, 0, 0, 0.3, '#c05a9a'); this.shape('sigil', x, y, r * 0.8, 0, 0, 0, 0.4, '#ff8ac8'); this.spray(x, y, 9, 220, '#ff8ac8', 3.6, 0.4); break;
      case 'crush': this.shape('burst', x, y, r, 0, 0, 0, 0.2, '#9ec3ff'); break;
    }
  }
  update(dt: number): void {
    this.time += dt; this.bombFlash = Math.max(0, this.bombFlash - dt);
    for (const p of this.ps) { if (p.t >= p.dur) continue; p.t += dt; const d = Math.exp(-p.drag * dt); p.vx *= d; p.vy = p.vy * d + p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; }
    for (const s of this.shapes) if (s.t < s.dur) s.t += dt;
    for (let i = this.words.length - 1; i >= 0; i--) if ((this.words[i].t += dt) >= this.words[i].dur) this.words.splice(i, 1);
    this.liveTexts = 0;
    for (const t of this.texts) if (t.t < t.dur) { this.liveTexts++; t.t += dt; t.vy += 260 * dt; t.x += t.vx * dt; t.y += t.vy * dt; }
  }
  /** 刀光與爆裂；alpha 由高密度係數壓低 */
  drawShapes(c: Ctx, cam: Camera, K: number): void {
    c.lineCap = 'round';
    for (const s of this.shapes) {
      if (s.t >= s.dur) continue; const k = K * s.fade;
      const u = s.t / s.dur, f = 1 - u;
      switch (s.kind) {
        case 'arc': {
          // 刀光：弧帶由起點掃向終點，尾端漸細
          const full = s.c > 6, dir = s.d ? -1 : 1, a0 = s.b - (dir * s.c) / 2, p = Math.min(1, u * 2.2), tail = Math.max(0, u * 1.8 - 0.8), n = 14, A = (q: number): number => a0 + dir * s.c * (tail + (p - tail) * q);
          c.globalAlpha = (s.a > 130 ? 0.46 : 0.66) * k * Math.min(1, f * 2);
          c.beginPath();
          for (let i = 0; i <= n; i++) c.lineTo(s.x + Math.cos(A(i / n)) * s.a, s.y + Math.sin(A(i / n)) * s.a);
          for (let i = n; i >= 0; i--) { const q = i / n, r = s.a * (1 - 0.42 * Math.sin(Math.PI * Math.min(1, q * 0.75 + 0.12)) * (full ? 0.7 : 1)); c.lineTo(s.x + Math.cos(A(q)) * r, s.y + Math.sin(A(q)) * r); }
          c.closePath(); c.fillStyle = s.col; c.fill();
          arcLine(c, s.x, s.y, s.a - 1, dir > 0 ? A(0) : A(1), dir > 0 ? A(1) : A(0), '#fff', 2.5);
          break;
        }
        case 'line': {
          const x = Math.cos(s.b), y = Math.sin(s.b);
          if (s.d === 1) { c.globalAlpha = 0.6 * f * k; line(c, [s.x, s.y, s.x + x * s.a, s.y + y * s.a], s.col, 9); c.globalAlpha = 0.9 * f * k; line(c, [s.x, s.y, s.x + x * s.a, s.y + y * s.a], '#fff', 2); break; }
          const L = s.a * Math.min(1, u * 3), w = s.c * Math.sin(Math.PI * Math.min(1, u + 0.25));
          c.globalAlpha = 0.8 * Math.min(1, f * 2) * k; c.beginPath(); c.moveTo(s.x, s.y);
          c.quadraticCurveTo(s.x + x * L * 0.5 - y * w * 1.6, s.y + y * L * 0.5 + x * w * 1.6, s.x + x * L, s.y + y * L);
          c.quadraticCurveTo(s.x + x * L * 0.5 - y * w * 0.4, s.y + y * L * 0.5 + x * w * 0.4, s.x, s.y); c.fillStyle = s.col; c.fill(); c.strokeStyle = '#fff'; c.lineWidth = 1.4; c.stroke();
          break;
        }
        case 'chain': {
          c.globalAlpha = f * k; const dx = s.a - s.x, dy = s.b - s.y, d = Math.hypot(dx, dy) || 1, n = Math.max(2, Math.floor(d / 22)), pts: number[] = [];
          for (let i = 0; i <= n; i++) { const o = i === 0 || i === n ? 0 : Math.sin(i * 12.9 + s.seed) * 7; pts.push(s.x + (dx * i) / n - (dy / d) * o, s.y + (dy * i) / n + (dx / d) * o); }
          line(c, pts, rgba(s.col, 0.4), 8); line(c, pts, '#fff', 2.4); break;
        }
        case 'burst':
          if (s.b === 1) { c.globalAlpha = Math.min(1, f * 3) * k; const h = s.a * 1.7 * Math.min(1, u * 6) * (u > 0.6 ? (1 - u) / 0.4 : 1); for (let i = -1; i <= 1; i++) { const x = s.x + i * s.a * 0.5, y = s.y + s.a * 0.3 + Math.abs(i) * 3; c.beginPath(); c.moveTo(x - 6, y); c.lineTo(x + i * 5, y - h * (i ? 0.7 : 1)); c.lineTo(x + 6, y); c.closePath(); c.fillStyle = s.col; c.fill(); c.strokeStyle = '#1a1614'; c.lineWidth = 2; c.stroke(); } break; }
          c.globalAlpha = 0.42 * f * k; c.fillStyle = s.col; c.beginPath(); c.arc(s.x, s.y, s.a * (0.55 + 0.45 * Math.sqrt(u)), 0, TAU); c.fill();
          c.globalAlpha = 0.85 * f * k; arcLine(c, s.x, s.y, s.a * (0.5 + 0.5 * Math.sqrt(u)), 0, TAU, '#fff', 3 * f + 0.5); break;
        case 'ring': c.globalAlpha = 0.5 * f * k; arcLine(c, s.x, s.y, s.a * (0.4 + 0.6 * Math.sqrt(u)), 0, TAU, s.col, 6 * f + 1); break;
        case 'crack': {
          c.globalAlpha = Math.min(1, f * 1.8) * Math.max(0.6, k); for (let i = 0; i < 7; i++) { const a = s.seed + (i / 7) * TAU, L = s.a * Math.min(1, u * 5) * (0.7 + 0.3 * Math.sin(i * 5 + s.seed)), q = a + Math.sin(i * 3.7 + s.seed) * 0.35; const pts = [s.x + Math.cos(a) * s.a * 0.12, s.y + Math.sin(a) * s.a * 0.12, s.x + Math.cos(q) * L * 0.55, s.y + Math.sin(q) * L * 0.55, s.x + Math.cos(a) * L, s.y + Math.sin(a) * L]; line(c, pts, '#1a0c08', 5 * f + 2); line(c, pts, s.col, 2.4 * f + 0.6); } break;
        }
        case 'beam': {
          const x = Math.cos(s.b), y = Math.sin(s.b); c.lineCap = 'butt'; c.globalAlpha = 0.6 * f * Math.max(0.6, k); line(c, [s.x, s.y, s.x + x * s.a, s.y + y * s.a], s.col, s.c * f + 2); c.globalAlpha = 0.95 * f; line(c, [s.x, s.y, s.x + x * s.a, s.y + y * s.a], '#fff', s.c * 0.3 * f + 1); c.lineCap = 'round'; break;
        }
        case 'sigil': {
          // 旋轉法陣：兩層逆向多邊形
          const r = s.a * (0.6 + 0.4 * Math.sqrt(Math.min(1, u * 3))); c.globalAlpha = 0.85 * Math.min(1, f * 2.2) * k; arcLine(c, s.x, s.y, r, 0, TAU, s.col, 3); arcLine(c, s.x, s.y, r * 0.8, 0, TAU, s.col, 1.5);
          for (let j = 0; j < 2; j++) { c.beginPath(); for (let i = 0; i < 4; i++) { const a = (i / 3) * TAU + (j ? -1 : 1) * u * 2.4 + j * 1.05; c.lineTo(s.x + Math.cos(a) * r, s.y + Math.sin(a) * r); } c.strokeStyle = j ? '#fff' : s.col; c.lineWidth = 2; c.stroke(); } break;
        }
        case 'pillar': c.globalAlpha = 0.7 * f * k; c.fillStyle = s.col; { const w = s.a * (0.4 + f); c.fillRect(s.x - w / 2, s.y - cam.hh * 2, w, cam.hh * 2); c.fillStyle = '#fff'; c.fillRect(s.x - w / 6, s.y - cam.hh * 2, w / 3, cam.hh * 2); } break;
      }
    }
    c.globalAlpha = 1;
  }
  drawParticles(c: Ctx, cam: Camera): void {
    for (const p of this.ps) {
      if (p.t >= p.dur || !cam.visible(p.x, p.y, 8)) continue;
      const f = 1 - p.t / p.dur, s = p.s * (0.4 + f * 0.6);
      c.globalAlpha = Math.min(1, f * 1.6); c.fillStyle = p.col; c.fillRect(p.x - s / 2, p.y - s / 2, s, s);
    }
    c.globalAlpha = 1;
  }
  private buildAtlas(): HTMLCanvasElement {
    const { cv, c } = makeCanvas(CW * CH.length, CHH * TIER_COL.length);
    c.font = '900 30px "Arial Black", "Noto Sans TC", "Microsoft JhengHei", system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    TIER_COL.forEach((col, t) => { for (let i = 0; i < CH.length; i++) { const x = i * CW + CW / 2, y = t * CHH + CHH / 2; c.strokeStyle = '#0c0a0c'; c.lineWidth = 7; c.strokeText(CH[i], x, y, CW - 3); c.fillStyle = col; c.fillText(CH[i], x, y, CW - 3); } });
    return cv;
  }
  drawTexts(c: Ctx, cam: Camera): void {
    const atlas = (this.atlas ??= this.buildAtlas());
    for (const t of this.texts) {
      if (t.t >= t.dur || !cam.visible(t.x, t.y, 40)) continue;
      const u = t.t / t.dur, base = t.tier === 3 ? 0.78 : t.tier === 2 ? 0.66 : t.tier === 1 || t.tier === 4 ? 0.56 : 0.4;
      const k = base * t.pop * (u < 0.15 ? 0.7 + u * 4 : 1.3 - Math.min(0.3, (u - 0.15) * 1.2)), str = (t.tier === 4 ? '+' : '') + short(t.v), w = CW * k * 0.78;
      c.globalAlpha = u > 0.6 ? (1 - u) / 0.4 : 1;
      let x = t.x - (w * str.length) / 2;
      for (let i = 0; i < str.length; i++, x += w) { const q = CH.indexOf(str[i]); if (q >= 0) c.drawImage(atlas, q * CW, t.tier * CHH, CW, CHH, x - (CW * k - w) / 2, t.y - (CHH * k) / 2, CW * k, CHH * k); }
    }
    c.globalAlpha = 1;
  }
}
export function short(v: number): string {
  if (!(v > 0)) return '0';
  if (v < 1) return '1';
  if (v < 10000) return String(Math.round(v));
  for (const [d, s] of [[1e12, 'T'], [1e9, 'B'], [1e6, 'M'], [1e3, 'K']] as const) if (v >= d) { const q = v / d; return q >= 10000 ? q.toExponential(1).replace('e+', 'E') : (q >= 100 ? q.toFixed(0) : q.toFixed(1)) + s; }
  return String(Math.round(v));
}
