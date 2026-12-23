/** 第二批武器與被動的程序化圖形（座標規則同 glyphs.ts）。 */
import { PAL } from '../config/palette';
import { arcLine, circ, INK, line, oval, poly, rod, rrect, shade, TAU, type Ctx } from './draw';

type Glyph = (c: Ctx, k: string) => void;
const WOOD = '#7a5230';
const turn = (c: Ctx, a: number, f: () => void): void => { c.save(); c.rotate(a); f(); c.restore(); };
const put = (c: Ctx, x: number, y: number, a: number, s: number, f: () => void): void => { c.save(); c.translate(x, y); c.rotate(a); c.scale(s, s); f(); c.restore(); };
const flip = (c: Ctx, f: () => void): void => { for (const s of [1, -1]) { c.save(); c.scale(s, 1); f(); c.restore(); } };
const moon = (c: Ctx, k: string): void => { c.beginPath(); c.arc(0, 0, 24, -2.1, 2.1); c.arc(-11, 0, 19, 1.55, -1.55, true); c.closePath(); c.fillStyle = k; c.fill(); c.strokeStyle = INK; c.lineWidth = 3; c.stroke(); arcLine(c, 0, 0, 20, -1.1, 0.4, '#fff', 2); };
const needle = (c: Ctx, k: string): void => { poly(c, [-20, 0, -14, -3.5, 24, 0, -14, 3.5], k, INK, 2.5); circ(c, -17, 0, 1.6, INK, null); };
const kunai = (c: Ctx, k: string): void => { circ(c, -21, 0, 4.5, null, INK, 6); circ(c, -21, 0, 4.5, null, shade(k, -0.2), 2.5); rod(c, [-16, 0, -4, 0], '#6a3a3a', 5, 2); poly(c, [-4, 0, 3, -9, 25, 0, 3, 9], k); line(c, [0, 0, 20, 0], shade(k, -0.4), 2); };
const wolf = (c: Ctx, k: string): void => { poly(c, [-20, -22, -9, -12, 9, -12, 20, -22, 21, 0, 11, 12, 5, 23, -5, 23, -11, 12, -21, 0], k); poly(c, [-14, 0, -5, 3, -12, 5], '#fff', INK, 1.5); poly(c, [14, 0, 5, 3, 12, 5], '#fff', INK, 1.5); poly(c, [-4, 15, 4, 15, 0, 20], INK, null); line(c, [-16, -15, -12, -8], shade(k, -0.4), 2); line(c, [16, -15, 12, -8], shade(k, -0.4), 2); };
const skull = (c: Ctx, k: string): void => { c.beginPath(); c.arc(0, -5, 18, Math.PI * 0.82, Math.PI * 0.18); c.lineTo(10, 8); c.lineTo(10, 19); c.lineTo(-10, 19); c.lineTo(-10, 8); c.closePath(); c.fillStyle = k; c.fill(); c.strokeStyle = INK; c.lineWidth = 3; c.stroke(); circ(c, -7, -4, 5, INK, null); circ(c, 7, -4, 5, INK, null); poly(c, [0, 2, 3, 8, -3, 8], INK, null); for (const x of [-4, 0, 4]) line(c, [x, 12, x, 19], INK, 1.8); };
const spider = (c: Ctx, k: string): void => { for (const s of [-1, 1]) for (let i = 0; i < 4; i++) { const y = -9 + i * 6; line(c, [0, y, s * 15, y - 8 + i * 3, s * 24, y + 2 + i * 3], INK, 5); line(c, [0, y, s * 15, y - 8 + i * 3, s * 24, y + 2 + i * 3], shade(k, -0.25), 2); } circ(c, 0, 5, 12, k); circ(c, 0, -10, 7, shade(k, 0.2)); circ(c, -3, -12, 1.8, '#ff4030', null); circ(c, 3, -12, 1.8, '#ff4030', null); circ(c, 0, 5, 5, null, INK, 2); line(c, [0, 1, 0, 9], INK, 2); };
const note = (c: Ctx, k: string): void => { oval(c, -9, 14, 9, 7, k, INK, 3, -0.4); oval(c, 13, 9, 9, 7, k, INK, 3, -0.4); line(c, [-2, 12, -2, -19, 20, -24, 20, 7], INK, 6); line(c, [-2, 12, -2, -19, 20, -24, 20, 7], k, 2.5); };
const comet = (c: Ctx, k: string): void => { poly(c, [-28, -10, 6, -13, 6, 13, -28, 10, -16, 4, -30, 0, -16, -4], shade(k, 0.25), null); circ(c, 9, 0, 15, k); circ(c, 13, -4, 5, '#fff', null); };
const page = (c: Ctx, k: string): void => { poly(c, [-17, -12, 15, -16, 19, 11, -14, 15], '#f0dfc0'); for (const y of [-7, -1, 5]) line(c, [-10, y + 1, 11, y - 2], k, 2.5); circ(c, 9, 7, 4, k, null); };
const hammer = (c: Ctx, k: string): void => { rod(c, [0, 25, 0, -6], WOOD, 5, 2); rrect(c, -21, -22, 42, 20, 3, k); rrect(c, -4, -22, 8, 20, 0, PAL.goldDeep, null); line(c, [-16, -17, -7, -17], '#fff', 2.5); };
const eye = (c: Ctx, k: string): void => { oval(c, 0, 0, 23, 13, '#f6f0e0'); circ(c, 0, 0, 9, k); circ(c, 0, 0, 4, INK, null); };
const gear = (c: Ctx, k: string, R = 21): void => { for (let i = 0; i < 8; i++) put(c, 0, 0, (i / 8) * TAU, 1, () => rrect(c, R - 6, -5, 10, 10, 1, k, INK, 2.5)); circ(c, 0, 0, R - 3, k); circ(c, 0, 0, R - 13, '#2a2420', INK, 2.5); };
const pillar = (c: Ctx, k: string): void => { rrect(c, -14, -25, 28, 8, 2, k); rrect(c, -10, -17, 20, 34, 0, shade(k, -0.1)); for (const x of [-4, 3]) line(c, [x, -14, x, 14], shade(k, -0.4), 2); rrect(c, -16, 16, 32, 8, 2, k); circ(c, 0, -2, 4, PAL.gold, INK, 1.5); };
const doll = (c: Ctx, k: string): void => { poly(c, [-8, -2, 8, -2, 13, 20, -13, 20], k); line(c, [-8, 4, -20, -3], INK, 8); line(c, [-8, 4, -20, -3], k, 4); line(c, [8, 4, 20, -3], INK, 8); line(c, [8, 4, 20, -3], k, 4); circ(c, 0, -12, 11, '#e8d8b8'); for (const x of [-4, 4]) { line(c, [x - 2, -15, x + 2, -11], INK, 2); line(c, [x + 2, -15, x - 2, -11], INK, 2); } line(c, [16, -24, 2, 9], '#d8e0ea', 2.5); circ(c, 16, -24, 3, PAL.blood, INK, 1.5); };
const gem = (c: Ctx, k: string): void => { poly(c, [0, -26, 13, -8, 9, 22, -9, 22, -13, -8], k); poly(c, [0, -26, 0, 22, -9, 22, -13, -8], shade(k, 0.35), null); line(c, [-13, -8, 0, -3, 13, -8], INK, 1.8); line(c, [0, -3, 0, 22], INK, 1.8); };
const ringG = (c: Ctx, k: string): void => { circ(c, 0, 6, 15, null, INK, 10); circ(c, 0, 6, 15, null, PAL.gold, 5); poly(c, [-9, -12, 0, -24, 9, -12, 0, -4], k); line(c, [-3, -14, 0, -19], '#fff', 2); };

export const GLYPHS2: Record<string, Glyph> = {
  moon_glaive: moon, needle_fan: (c, k) => { for (let i = -2; i <= 2; i++) put(c, -8 + Math.abs(i), i * 7, i * 0.28, 0.72, () => needle(c, k)); circ(c, -18, 0, 5, WOOD, INK, 2.5); },
  spiral_kunai: (c, k) => { arcLine(c, 0, 0, 21, 0.3, 4.4, shade(k, -0.2), 3); turn(c, -0.78, () => kunai(c, k)); },
  meteor_fist: (c, k) => { poly(c, [-22, -6, -12, -13, -12, 14, -22, 10], '#6a4a32'); rrect(c, -13, -17, 30, 33, 7, k); for (const y of [-9, -1, 7]) line(c, [6, y, 17, y], INK, 2.5); rrect(c, -9, 4, 14, 11, 4, shade(k, 0.2)); poly(c, [20, -20, 27, -26, 24, -15], PAL.gold, INK, 2); },
  dragon_halberd: (c, k) => turn(c, -0.78, () => { rod(c, [-27, 0, 12, 0], WOOD, 4.5, 2); poly(c, [9, -5, 28, 0, 9, 5], PAL.steel); poly(c, [10, -4, 4, -20, -8, -14, -2, -4], k); poly(c, [10, 4, 6, 13, -1, 4], k); circ(c, 3, -11, 2, '#fff', null); }),
  heaven_blade: (c, k) => { poly(c, [-9, -8, 9, -8, 6, 17, 0, 27, -6, 17], k); line(c, [0, -6, 0, 18], '#fff', 2.5); rrect(c, -17, -13, 34, 6, 2, PAL.gold); rod(c, [0, -14, 0, -23], WOOD, 4, 2); circ(c, 0, -25, 3, PAL.gold, INK, 2); },
  oath_hammer: hammer,
  mirror_aegis: (c, k) => { circ(c, 0, 0, 23, PAL.goldDeep); circ(c, 0, 0, 17, k); poly(c, [-12, 5, 5, -12, 9, -8, -8, 9], '#fff', null); for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU; circ(c, Math.cos(a) * 20, Math.sin(a) * 20, 1.8, PAL.gold, null); } },
  sanctum_pillar: pillar,
  venom_serpent: (c, k) => { for (const [col, w] of [[INK, 14], [k, 8]] as const) { c.beginPath(); c.moveTo(-23, 12); c.bezierCurveTo(-13, -22, -3, 26, 9, -4); c.strokeStyle = col; c.lineWidth = w; c.stroke(); } poly(c, [4, -8, 13, -19, 26, -13, 24, -4, 11, 0], k); circ(c, 17, -12, 2.2, '#fff', null); line(c, [24, -8, 29, -6], PAL.blood, 2); },
  locust_jar: (c, k) => { poly(c, [-9, -8, 9, -8, 17, 6, 11, 23, -11, 23, -17, 6], '#8a5a3a'); rrect(c, -11, -13, 22, 6, 2, '#6a4228'); for (const [x, y] of [[-13, -20], [0, -24], [14, -18], [20, -6]] as const) { oval(c, x, y, 5, 3, k, INK, 1.8, 0.5); line(c, [x - 2, y - 2, x - 5, y - 6], '#fff', 1.4); } circ(c, 0, 9, 5, k, INK, 2); },
  curse_doll: doll, prism_totem: (c, k) => { gem(c, k); for (const [x, col] of [[18, '#ff8a8a'], [23, '#ffe27a'], [20, '#8affa0']] as const) line(c, [9, -2, x, 8 + (x - 20) * 3], col, 2.5); },
  war_harp: (c, k) => { for (const [col, w] of [[INK, 12], [k, 6]] as const) { c.beginPath(); c.moveTo(-14, 22); c.lineTo(-17, -17); c.quadraticCurveTo(-4, -28, 8, -15); c.quadraticCurveTo(16, -9, 22, -16); c.moveTo(-14, 22); c.quadraticCurveTo(13, 16, 20, -14); c.strokeStyle = col; c.lineWidth = w; c.stroke(); } for (let i = 0; i < 4; i++) line(c, [-9 + i * 6, -17 + i * 2, -8 + i * 6, 16 - i * 4], '#fff', 1.5); },
  star_orb: (c, k) => { circ(c, 0, 0, 17, shade(k, -0.5)); circ(c, -3, -3, 11, k, null); circ(c, -6, -7, 4, '#fff', null); for (const [w, col] of [[6, INK], [3, '#ffe9b0']] as const) { c.beginPath(); c.ellipse(0, 0, 26, 9, -0.4, 0, TAU); c.strokeStyle = col; c.lineWidth = w; c.stroke(); } },
  frost_wolves: wolf, bone_legion: skull, clock_spider: spider, comet_staff: (c, k) => { rod(c, [-20, 24, 6, -8], WOOD, 4.5, 2); put(c, 9, -11, 0.7, 0.62, () => comet(c, k)); },
  blood_codex: (c, k) => { rrect(c, -19, -22, 38, 44, 3, shade(k, -0.35)); rrect(c, -14, -22, 33, 40, 2, k); eye2(c); for (const y of [-15, 12]) line(c, [-9, y, 13, y], PAL.gold, 2); line(c, [-16, -20, -16, 20], INK, 2); },
  // ── 被動
  wind_feather: (c, k) => turn(c, -0.75, () => { oval(c, 3, 0, 22, 9, k); line(c, [-26, 0, 20, 0], INK, 2.2); for (const x of [-6, 2, 10]) { line(c, [x, 0, x + 6, -6], shade(k, -0.4), 1.8); line(c, [x, 0, x + 6, 6], shade(k, -0.4), 1.8); } }),
  spare_quiver: (c, k) => { rrect(c, -19, -9, 38, 30, 4, k); rrect(c, -19, -9, 38, 9, 3, shade(k, -0.3)); for (const x of [-11, 0, 11]) poly(c, [x - 4, -10, x, -25, x + 4, -10], PAL.steel, INK, 2.2); rrect(c, -4, 2, 8, 9, 1, PAL.gold, INK, 2); },
  streak_ring: (c, k) => { ringG(c, k); for (const a of [-0.9, 0, 0.9]) put(c, 0, -14, a, 1, () => line(c, [0, -13, 0, -17], k, 3)); },
  titan_belt: (c, k) => { rrect(c, -27, -9, 54, 18, 3, k); rrect(c, -11, -14, 22, 28, 3, PAL.gold); rrect(c, -5, -8, 10, 16, 1, INK, null); for (const x of [-20, 18]) circ(c, x, 0, 2.6, PAL.gold, INK, 1.5); },
  sunder_gauntlet: (c, k) => { rrect(c, -20, -3, 18, 22, 3, shade(k, -0.25)); rrect(c, -6, -17, 26, 28, 6, k); for (const x of [0, 7, 14]) poly(c, [x - 3, -17, x, -26, x + 3, -17], PAL.steel, INK, 2); line(c, [2, -11, 9, -3, 5, 2, 13, 8], INK, 2.5); },
  dawn_paint: (c, k) => { for (let i = 0; i < 7; i++) { const a = Math.PI + (i / 6) * Math.PI; line(c, [Math.cos(a) * 17, 7 + Math.sin(a) * 17, Math.cos(a) * 27, 7 + Math.sin(a) * 27], INK, 6); line(c, [Math.cos(a) * 17, 7 + Math.sin(a) * 17, Math.cos(a) * 26, 7 + Math.sin(a) * 26], k, 3); } c.beginPath(); c.arc(0, 7, 13, Math.PI, 0); c.closePath(); c.fillStyle = k; c.fill(); c.strokeStyle = INK; c.lineWidth = 3; c.stroke(); line(c, [-25, 14, 25, 14], INK, 4); line(c, [-16, 21, 16, 21], k, 3); },
  ward_totem: (c, k) => { rrect(c, -11, -24, 22, 46, 5, k); eyeAt(c, -12); rrect(c, -6, 1, 12, 5, 1, INK, null); flip(c, () => poly(c, [11, -6, 24, -14, 21, 1, 11, 3], shade(k, 0.2))); rrect(c, -15, 18, 30, 6, 1, WOOD); },
  mirror_plate: (c, k) => { poly(c, [-15, -23, 15, -23, 20, 3, 0, 25, -20, 3], k); poly(c, [-9, -17, 1, -17, -9, 6, -14, 2], '#fff', null); line(c, [0, -20, 0, 20], shade(k, -0.4), 2); },
  undying_oath: (c, k) => { flip(c, () => poly(c, [3, 2, 14, -18, 27, -20, 22, -2, 10, 10], '#fff')); poly(c, [0, -14, 9, -4, 0, 21, -9, -4], k); circ(c, 0, -20, 5, null, INK, 6); circ(c, 0, -20, 5, null, PAL.gold, 2.5); },
  venom_vial: (c, k) => { poly(c, [-6, -20, 6, -20, 6, -7, 17, 13, 11, 23, -11, 23, -17, 13, -6, -7], '#dfe8ea'); poly(c, [-9, 3, 9, 3, 14, 13, 9, 20, -9, 20, -14, 13], k, null); rrect(c, -8, -25, 16, 6, 2, WOOD, INK, 2.5); circ(c, -4, 12, 2.5, '#fff', null); circ(c, 5, 8, 1.8, '#fff', null); },
  ash_urn: (c, k) => { poly(c, [-14, -8, 14, -8, 19, 5, 9, 23, -9, 23, -19, 5], '#5a5260'); rrect(c, -16, -13, 32, 6, 2, '#7a7280'); for (const [x, h] of [[-8, 9], [0, 13], [8, 8]] as const) poly(c, [x - 5, -13, x, -13 - h, x + 5, -13], k, INK, 2); line(c, [-11, 5, 11, 5], k, 3); },
  rot_mask: (c, k) => { poly(c, [-19, -20, 19, -20, 20, 2, 8, 10, 0, 26, -8, 10, -20, 2], k); circ(c, -9, -6, 5.5, INK, null); circ(c, 9, -6, 5.5, INK, null); circ(c, -9, -6, 2, PAL.venom, null); circ(c, 9, -6, 2, PAL.venom, null); line(c, [-3, 9, 0, 19, 3, 9], INK, 2); },
  astral_lens: (c, k) => { rod(c, [9, 9, 23, 23], PAL.goldDeep, 6, 2.5); circ(c, -4, -4, 17, PAL.gold); circ(c, -4, -4, 12, shade(k, -0.45)); for (const [x, y, r] of [[-8, -8, 2.6], [1, -3, 2], [-6, 3, 1.6]] as const) circ(c, x, y, r, '#fff', null); line(c, [-8, -8, 1, -3, -6, 3], k, 1.5); },
  echo_stone: (c, k) => { poly(c, [-10, -15, 7, -17, 14, 0, 6, 17, -10, 16, -16, 0], k); arcLine(c, -1, 0, 6, 0, TAU, '#fff', 2.5); for (const r of [21, 26]) { arcLine(c, 0, 0, r, -0.7, 0.7, k, 3); arcLine(c, 0, 0, r, 2.44, 3.84, k, 3); } },
  royal_ledger: (c, k) => { rrect(c, -20, -21, 40, 42, 3, '#7a4a30'); rrect(c, -15, -17, 32, 34, 2, '#f0e4c4', INK, 2); for (const y of [-10, -3, 4, 11]) { line(c, [-10, y, 2, y], '#6a5a4a', 2); circ(c, 10, y, 2.2, k, null); } },
  command_horn: (c, k) => { poly(c, [-25, -3, -6, -9, 16, -20, 24, -4, 19, 13, 0, 5, -23, 4], k); oval(c, 21, -4, 5, 16, shade(k, -0.45), INK, 2.5, 0.1); for (const x of [-12, 0]) line(c, [x, -7, x + 2, 6], PAL.goldDeep, 3); },
  beast_collar: (c, k) => { circ(c, 0, -2, 20, null, INK, 13); circ(c, 0, -2, 20, null, k, 7); for (let i = 0; i < 9; i++) { const a = 0.4 + (i / 9) * TAU; put(c, Math.cos(a) * 20, -2 + Math.sin(a) * 20, a, 1, () => poly(c, [2, -3, 9, 0, 2, 3], PAL.steel, INK, 1.5)); } circ(c, 0, 20, 6, PAL.gold); },
  gear_core: (c, k) => { gear(c, k); circ(c, 0, 0, 6, '#ff8a3c', INK, 2); },
  soul_ember: (c, k) => { poly(c, [0, -25, 9, -9, 14, 3, 9, 14, -9, 14, -14, 3, -7, -8], k); poly(c, [0, -9, 5, 2, 0, 10, -5, 2], '#fff', null); circ(c, -5, 1, 2, INK, null); circ(c, 5, 1, 2, INK, null); poly(c, [-13, 14, 13, 14, 9, 23, -9, 23], PAL.goldDeep); },
  pact_ring: (c, k) => { ringG(c, k); line(c, [0, 20, 0, 25], PAL.blood, 4); },
  // ── 祭壇
  shrine: (c, k) => { gem(c, k); },
};
function eye2(c: Ctx): void { put(c, 2, -2, 0, 0.55, () => eye(c, '#e02848')); }
function eyeAt(c: Ctx, y: number): void { for (const x of [-4.5, 4.5]) { circ(c, x, y, 3.2, '#fff', INK, 1.8); circ(c, x, y, 1.2, INK, null); } }

/** 朝向型投射物 */
export const SHOTS2: Record<string, Glyph> = {
  needle_fan: needle, spiral_kunai: kunai, mirror_shard: (c, k) => { poly(c, [-18, 0, 0, -8, 26, 0, 0, 8], k); poly(c, [-12, 0, 0, -4, 18, 0], '#fff', null); },
  dragon_wave: (c, k) => { poly(c, [-30, -8, -8, -13, 8, -11, 12, -21, 18, -10, 29, -3, 20, 1, 28, 6, 10, 11, -8, 13, -30, 8, -20, 0], k); circ(c, 14, -5, 2.6, '#fff', null); line(c, [-22, 0, 2, 0], shade(k, 0.4), 3); },
  venom_serpent: (c, k) => { for (const [col, w] of [[INK, 13], [k, 8]] as const) { c.beginPath(); c.moveTo(-28, 4); c.bezierCurveTo(-18, -13, -10, 13, 4, 0); c.strokeStyle = col; c.lineWidth = w; c.stroke(); } poly(c, [2, -8, 14, -9, 26, 0, 14, 9, 2, 8], k); circ(c, 13, -4, 2, '#fff', null); circ(c, 13, 4, 2, '#fff', null); },
  meteor_rock: comet, comet_staff: comet, blood_page: page, war_note: note, clock_spider: (c, k) => turn(c, Math.PI / 2, () => spider(c, k)),
};
