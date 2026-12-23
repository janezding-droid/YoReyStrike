/** 武器／被動／道具的程序化圖形。座標系：以 (0,0) 為中心、約 ±26；朝右為前方。 */
import { PAL } from '../config/palette';
import { arcLine, circ, INK, line, oval, poly, rod, rrect, shade, TAU, type Ctx } from './draw';

import { GLYPHS2, SHOTS2 } from './glyphs2';

export type Glyph = (c: Ctx, k: string) => void;
const WOOD = '#7a5230', STEEL = PAL.steel, IRON = PAL.iron;
const spin = (c: Ctx, a: number, f: () => void): void => { c.save(); c.rotate(a); f(); c.restore(); };
const at = (c: Ctx, x: number, y: number, a: number, s: number, f: () => void): void => { c.save(); c.translate(x, y); c.rotate(a); c.scale(s, s); f(); c.restore(); };
const bladeH = (c: Ctx, k: string, L = 24): void => { poly(c, [-6, -4.5, L - 6, -4.5, L + 2, 0, L - 6, 4.5, -6, 4.5], k); line(c, [-4, 0, L - 5, 0], shade(k, -0.35), 1.5); };
const sword = (c: Ctx, k: string): void => { rod(c, [-22, 0, -8, 0], WOOD, 4, 2); bladeH(c, k); rrect(c, -10, -9, 5, 18, 2, PAL.goldDeep); circ(c, -23, 0, 3, PAL.gold, INK, 2); };
const axeHead = (c: Ctx, k: string, x: number, s = 1): void => { poly(c, [x - 5 * s, 0, x - 8 * s, -15 * s, x + 4 * s, -20 * s, x + 12 * s, -10 * s, x + 12 * s, 2 * s, x + 4 * s, 0], k); line(c, [x - 3 * s, -15 * s, x + 4 * s, -17 * s, x + 9 * s, -9 * s, x + 9.5 * s, 0], shade(k, 0.5), 2); };
const bird = (c: Ctx, k: string): void => {
  poly(c, [-6, -2, -20, -22, 2, -12, 12, -3, 22, 0, 12, 4, 2, 12, -20, 22, -6, 2, -22, 6, -17, 0, -22, -6], k);
  circ(c, 12, -2, 1.8, '#fff', null); poly(c, [19, -2, 26, 1, 19, 3], PAL.gold, INK, 2);
};
const flame = (c: Ctx, k: string): void => { poly(c, [0, -24, 8, -10, 15, -12, 17, 6, 8, 20, -8, 20, -17, 6, -12, -6, -7, -2], k); poly(c, [1, -6, 7, 5, 4, 14, -5, 14, -8, 5], '#ffe28a', null); };
const heart = (c: Ctx, k: string): void => { c.beginPath(); c.moveTo(0, 18); c.bezierCurveTo(-30, -4, -16, -24, 0, -9); c.bezierCurveTo(16, -24, 30, -4, 0, 18); c.fillStyle = k; c.fill(); c.strokeStyle = INK; c.lineWidth = 3; c.stroke(); };
const rock = (c: Ctx, k: string): void => { poly(c, [-20, -6, -10, -20, 8, -21, 21, -8, 20, 9, 7, 21, -12, 19, -22, 7], k); line(c, [-10, -9, 0, -3, -4, 8], shade(k, -0.4), 2.5); line(c, [7, -12, 12, -2], shade(k, -0.4), 2.5); poly(c, [-14, -8, -8, -16, 4, -17, -4, -11], shade(k, 0.25), null); };

export const GLYPHS: Record<string, Glyph> = {
  knight_sword: (c, k) => spin(c, -Math.PI / 4, () => sword(c, k)),
  throwing_dagger: (c, k) => { rod(c, [-20, 0, -8, 0], '#3a3a44', 4, 2); circ(c, -22, 0, 4, null, '#3a3a44', 3); poly(c, [-9, -7, 4, -5, 24, 0, 4, 5, -9, 7, -4, 0], k); line(c, [-3, 0, 18, 0], shade(k, -0.4), 1.5); },
  war_axe: (c, k) => { rod(c, [0, 24, 0, -22], WOOD, 5, 2); axeHead(c, k, 2, 0.95); c.save(); c.scale(-1, 1); axeHead(c, k, 2, 0.95); c.restore(); },
  holy_shield: (c, k) => { poly(c, [-17, -20, 0, -24, 17, -20, 17, 2, 0, 24, -17, 2], k); poly(c, [-11, -15, 0, -18, 11, -15, 11, 1, 0, 16, -11, 1], shade(k, -0.45), null); rrect(c, -2.5, -15, 5, 28, 1, PAL.gold, null); rrect(c, -9, -8, 18, 5, 1, PAL.gold, null); },
  fire_pot: (c, k) => { c.save(); c.translate(2, -12); c.scale(0.55, 0.55); flame(c, k); c.restore(); circ(c, 0, 8, 15, '#6a4a32'); rrect(c, -8, -10, 16, 7, 2, '#8a6242'); arcLine(c, 0, 8, 9, 2.6, 4.2, '#b98a5a', 3); },
  cavalry_lance: (c, k) => { rod(c, [-26, 0, -6, 0], WOOD, 5, 2); poly(c, [-8, -7, 27, 0, -8, 7], k); poly(c, [-12, -10, -6, -10, -6, 10, -12, 10], PAL.goldDeep); line(c, [-4, -1, 18, 0], '#fff', 1.5); },
  war_drum_aura: (c, k) => { rrect(c, -18, -10, 36, 24, 5, '#7a2f33'); oval(c, 0, -10, 18, 7, k); line(c, [-18, -4, -9, 12, 0, -2, 9, 12, 18, -4], PAL.gold, 2.5); rod(c, [-20, -24, -5, -12], WOOD, 3, 1.5); rod(c, [20, -24, 5, -12], WOOD, 3, 1.5); },
  judgment_thunder: (c, k) => { poly(c, [4, -26, -14, 3, -2, 3, -7, 26, 15, -6, 3, -6, 12, -26], k); line(c, [5, -20, -6, -1], '#fff', 2); },
  scout_falcon: (c, k) => bird(c, k),
  phantom_knight: (c, k) => { poly(c, [-15, 2, -12, -18, 0, -25, 12, -18, 15, 2, 19, 24, 8, 18, 0, 25, -8, 18, -19, 24], k); poly(c, [-9, -8, 9, -8, 7, -2, 2, -3, 0, 4, -2, -3, -7, -2], '#101830', null); poly(c, [0, -25, 0, -33, 12, -27, 3, -22], shade(k, 0.5), INK, 2); },
  flail_chain: (c, k) => { for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU; poly(c, [Math.cos(a - 0.22) * 14, Math.sin(a - 0.22) * 14, Math.cos(a) * 25, Math.sin(a) * 25, Math.cos(a + 0.22) * 14, Math.sin(a + 0.22) * 14], shade(k, 0.3), INK, 2); } circ(c, 0, 0, 16, k); circ(c, -5, -5, 5, shade(k, 0.5), null); },
  ballista_bolt: (c, k) => { rod(c, [-25, 0, 12, 0], WOOD, 7, 2.5); poly(c, [8, -11, 28, 0, 8, 11, 12, 0], STEEL); poly(c, [-27, -9, -15, -4, -15, 4, -27, 9, -22, 0], k); },
  frost_rune: (c, k) => { for (let i = 0; i < 6; i++) spin(c, (i / 6) * TAU, () => { line(c, [0, 0, 24, 0], INK, 8); }); for (let i = 0; i < 6; i++) spin(c, (i / 6) * TAU, () => { line(c, [0, 0, 24, 0], k, 4); line(c, [13, -6, 18, 0, 13, 6], k, 3); }); circ(c, 0, 0, 5, '#fff', INK, 2); },
  blood_whip: (c, k) => { c.lineCap = 'round'; for (const [col, lw] of [[INK, 10], [k, 5]] as const) { c.beginPath(); c.moveTo(-20, 20); c.bezierCurveTo(-6, -30, 8, 22, 22, -16); c.strokeStyle = col; c.lineWidth = lw; c.stroke(); } rod(c, [-24, 25, -16, 10], '#4a2c20', 6, 2); poly(c, [17, -14, 26, -26, 26, -10], shade(k, 0.3), INK, 2); },
  powder_mine: (c, k) => { rrect(c, -16, -12, 32, 34, 8, k); rrect(c, -17, -5, 34, 5, 1, IRON, INK, 2); rrect(c, -17, 10, 34, 5, 1, IRON, INK, 2); rod(c, [0, -12, 4, -20, 10, -22], '#c9a870', 2.5, 1.5); circ(c, 11, -23, 4, PAL.fire, null); circ(c, 11, -23, 2, '#fff', null); },
  ricochet_chakram: (c, k) => { c.beginPath(); for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU; c.lineTo(Math.cos(a) * 25, Math.sin(a) * 25); c.lineTo(Math.cos(a + 0.36) * 18, Math.sin(a + 0.36) * 18); } c.closePath(); c.arc(0, 0, 10, 0, TAU, true); c.fillStyle = k; c.fill('evenodd'); c.strokeStyle = INK; c.lineWidth = 3; c.stroke(); arcLine(c, 0, 0, 14, 3.4, 5.2, '#fff', 2); },
  raven_swarm: (c, k) => { at(c, 3, 4, 0, 0.9, () => bird(c, k)); at(c, -14, -15, 0.3, 0.42, () => bird(c, shade(k, -0.2))); },
  silver_chain: (c, k) => { for (let i = -1; i <= 1; i++) { c.save(); c.translate(i * 14, i * -10); c.rotate(-0.6 + (i ? 0 : 0)); oval(c, 0, 0, 11, 7, null, INK, 9); oval(c, 0, 0, 11, 7, null, k, 4.5); c.restore(); } },
  trebuchet_rock: (c, k) => rock(c, k),
  plague_censer: (c, k) => { line(c, [-12, -26, -8, -8], IRON, 2.5); line(c, [12, -26, 8, -8], IRON, 2.5); circ(c, 0, 6, 15, '#6a6a4a'); poly(c, [-13, -2, 0, -14, 13, -2], '#8a8a5c'); for (const x of [-7, 0, 7]) circ(c, x, 8, 2.6, k, null); circ(c, -18, -8, 6, k, null); circ(c, 19, -12, 5, k, null); circ(c, 14, -21, 3, k, null); },
  executioner_axe: (c, k) => { rod(c, [-12, 24, 6, -22], WOOD, 5, 2); spin(c, 0.35, () => { poly(c, [-2, -4, -2, -22, 14, -25, 23, -12, 22, 4, 12, 2], k); line(c, [14, -21, 19, -11, 18, 0], '#fff', 2); }); },
  bone_spikes: (c, k) => { poly(c, [-25, 22, -18, -8, -10, 22], shade(k, -0.15)); poly(c, [-13, 22, 0, -26, 12, 22], k); poly(c, [9, 22, 19, -12, 25, 22], shade(k, -0.15)); line(c, [0, -14, 2, 14], shade(k, -0.35), 2); },
  cursed_banner: (c, k) => { rod(c, [-14, 26, -14, -25], WOOD, 4, 2); poly(c, [-13, -23, 22, -20, 15, -8, 22, 5, -13, 6], k); circ(c, 1, -9, 5.5, '#e8dfcc', INK, 2); circ(c, -1, -10, 1.3, INK, null); circ(c, 3.4, -10, 1.3, INK, null); circ(c, -14, -26, 3.5, PAL.gold, INK, 2); },
  resonance_bell: (c, k) => { poly(c, [-18, 15, -12, 6, -11, -8, 0, -20, 11, -8, 12, 6, 18, 15], k); circ(c, 0, 19, 4.5, shade(k, -0.4)); circ(c, 0, -22, 4, null, k, 3); line(c, [-5, -7, -6, 8], shade(k, 0.5), 3); },
  twin_scythes: (c, k) => { const s = (): void => { rod(c, [-14, 18, 4, -14], WOOD, 3.5, 2); poly(c, [2, -16, 10, -24, 25, -14, 23, -2, 14, -12, 4, -10], k); }; s(); c.save(); c.rotate(Math.PI); s(); c.restore(); },
  acid_mortar: (c, k) => { poly(c, [-6, -22, 6, -22, 6, -8, 18, 14, 13, 22, -13, 22, -18, 14, -6, -8], '#7e9aa0'); poly(c, [-9, 1, 9, 1, 15, 14, 11, 19, -11, 19, -15, 14], k, null); rrect(c, -8, -26, 16, 6, 2, WOOD, INK, 2.5); circ(c, -3, 10, 2.5, '#fff', null); circ(c, 5, 14, 1.8, '#fff', null); },
  soul_lantern: (c, k) => { arcLine(c, 0, -16, 8, Math.PI, TAU, IRON, 3); poly(c, [-12, -15, 12, -15, 15, 15, -15, 15], '#2a2c38'); c.save(); c.translate(0, 2); c.scale(0.5, 0.5); flame(c, k); c.restore(); rrect(c, -16, 14, 32, 6, 2, IRON); rrect(c, -13, -18, 26, 5, 2, IRON); line(c, [-13, -12, -15, 14], IRON, 2.5); line(c, [13, -12, 15, 14], IRON, 2.5); },
  bastion_wave: (c, k) => { for (let i = 0; i < 3; i++) { c.globalAlpha = 1 - i * 0.3; arcLine(c, -22 + (2 - i) * 9, 0, 20, -1.1, 1.1, INK, 10); arcLine(c, -22 + (2 - i) * 9, 0, 20, -1.1, 1.1, k, 5); } c.globalAlpha = 1; poly(c, [10, -9, 25, 0, 10, 9], k); },
  holy_nails: (c, k) => { for (let i = 0; i < 3; i++) spin(c, (i / 3) * TAU - 1.57, () => { poly(c, [8, -4, 4, 0, 8, 4, 24, 4, 26, 0, 24, -4], k, INK, 2.5); line(c, [6, 0, 20, 0], shade(k, -0.35), 1.5); }); circ(c, 0, 0, 3, PAL.blood, null); },
  chrono_hourglass: (c, k) => { poly(c, [-12, -19, 12, -19, 2, 0, 12, 19, -12, 19, -2, 0], '#bcd0e0'); poly(c, [-7, -11, 7, -11, 0, 0], k, null); poly(c, [-9, 17, 9, 17, 0, 7], k, null); rrect(c, -17, -25, 34, 7, 2, PAL.goldDeep); rrect(c, -17, 18, 34, 7, 2, PAL.goldDeep); },
  shadow_fang: (c, k) => { poly(c, [-24, 14, -12, -6, 2, -14, 25, -20, 12, -4, 0, 8, -14, 16], k); poly(c, [-14, 24, -2, 10, 10, 4, 26, 4, 14, 14, 2, 21], shade(k, -0.35)); line(c, [-10, 0, 14, -14], shade(k, 0.6), 2); circ(c, -20, 18, 3.5, PAL.blood, INK, 2); },
  splinter_star: (c, k) => { star(c, -3, 3, 20, 8, k); star(c, 19, -17, 8, 3.2, shade(k, 0.35)); star(c, 20, 15, 6, 2.5, shade(k, 0.35)); star(c, -20, -20, 5.5, 2.2, shade(k, 0.35)); circ(c, -3, 3, 5, '#fff', null); },
  siege_turret: (c, k) => { poly(c, [-16, 25, -6, 4, 6, 4, 16, 25, 8, 25, 0, 12, -8, 25], WOOD); rod(c, [-20, -4, 20, -4], k, 6, 2.5); c.beginPath(); c.moveTo(4, -24); c.quadraticCurveTo(20, -4, 4, 16); c.strokeStyle = INK; c.lineWidth = 8; c.stroke(); c.strokeStyle = shade(k, -0.2); c.lineWidth = 4; c.stroke(); line(c, [4, -23, -12, -4, 4, 15], '#e8dfcc', 1.6); poly(c, [16, -9, 28, -4, 16, 1], STEEL, INK, 2); },
  martyr_sigil: (c, k) => { arcLine(c, 0, 0, 22, 0, TAU, INK, 8); arcLine(c, 0, 0, 22, 0, TAU, k, 4); for (let i = 0; i < 8; i++) spin(c, (i / 8) * TAU, () => poly(c, [22, -4, 29, 0, 22, 4], k, INK, 1.5)); c.save(); c.scale(0.6, 0.6); c.translate(0, 2); heart(c, shade(k, -0.1)); c.restore(); rrect(c, -1.8, -8, 3.6, 17, 1, '#fff0d8', null); rrect(c, -6, -4, 12, 3.6, 1, '#fff0d8', null); },
  dawn_beam: (c, k) => { for (let i = 0; i < 8; i++) spin(c, (i / 8) * TAU, () => poly(c, [12, -4, i % 2 ? 21 : 28, 0, 12, 4], k, INK, 2)); circ(c, 0, 0, 12, k); circ(c, 0, 0, 6.5, '#fff', null); },
  abyss_vortex: (c, k) => { circ(c, 0, 0, 24, shade(k, -0.65)); for (let j = 0; j < 3; j++) { c.beginPath(); for (let i = 0; i <= 16; i++) { const a = (j / 3) * TAU + i * 0.24, r = 22 - i * 1.15; c.lineTo(Math.cos(a) * r, Math.sin(a) * r); } c.strokeStyle = j ? k : shade(k, 0.45); c.lineWidth = 4; c.stroke(); } circ(c, 0, 0, 5, '#0a0612', null); },
  // ── 被動
  giant_slayer: (c, k) => { poly(c, [-22, 4, -24, -14, -12, -5, 0, -20, 12, -5, 24, -14, 22, 4], k); rrect(c, -22, 4, 44, 7, 2, shade(k, -0.35)); spin(c, 1.57, () => { poly(c, [-22, -4, 14, -4, 26, 0, 14, 4, -22, 4], STEEL, INK, 2.5); }); },
  doom_brand: (c, k) => { poly(c, [-15, -20, 15, -20, 18, -2, 10, 8, 10, 20, -10, 20, -10, 8, -18, -2], '#e8dfcc'); circ(c, -7, -5, 5, k, INK, 2); circ(c, 7, -5, 5, k, INK, 2); poly(c, [0, 1, 3, 8, -3, 8], INK, null); line(c, [-4, 13, -4, 20], INK, 2); line(c, [4, 13, 4, 20], INK, 2); },
  thorn_mail: (c, k) => { for (const [x, y, a] of [[-19, -12, 3.6], [19, -12, -0.5], [-19, 6, 3.1], [19, 6, 0], [-11, 20, 2.2], [11, 20, 0.95]] as const) at(c, x, y, a, 1, () => poly(c, [-3, -5, 9, 0, -3, 5], '#e6dcc4', INK, 2)); poly(c, [-17, -20, -7, -20, 0, -13, 7, -20, 17, -20, 15, 0, 9, 20, -9, 20, -15, 0], k); line(c, [0, -12, 0, 17], shade(k, -0.45), 2.5); },
  berserk_heart: (c, k) => { heart(c, k); line(c, [-3, -10, 3, -2, -4, 5, 1, 13], INK, 3); poly(c, [-24, -14, -17, -27, -13, -14], '#ffb84a', INK, 2); poly(c, [24, -14, 17, -27, 13, -14], '#ffb84a', INK, 2); },
  phantom_cloak: (c, k) => { c.globalAlpha = 0.35; poly(c, [-20, 24, -14, -10, 0, -22, 8, -10, 6, 24], k, null); c.globalAlpha = 1; poly(c, [-10, 24, -7, -10, 6, -25, 19, -10, 24, 24, 14, 18, 7, 24, 0, 18], k); poly(c, [-1, -9, 6, -17, 13, -9, 12, 1, 0, 1], '#12121e', null); circ(c, 3.5, -5, 1.6, '#fff', null); circ(c, 9, -5, 1.6, '#fff', null); },
  stoic_seal: (c, k) => { poly(c, [0, -25, 22, -12, 22, 12, 0, 25, -22, 12, -22, -12], k); poly(c, [0, -16, 14, -8, 14, 8, 0, 16, -14, 8, -14, -8], shade(k, -0.55), null); circ(c, 0, 0, 6, '#fff', null); line(c, [-11, 0, 11, 0], shade(k, 0.5), 2); },
  might_crest: (c, k) => { poly(c, [-17, -18, 17, -18, 17, 4, 0, 23, -17, 4], k); poly(c, [0, -13, 4, -3, 13, -3, 6, 3, 8, 12, 0, 7, -8, 12, -6, 3, -13, -3, -4, -3], PAL.gold, null); },
  eagle_eye: (c, k) => { c.beginPath(); c.moveTo(-25, 0); c.quadraticCurveTo(0, -24, 25, 0); c.quadraticCurveTo(0, 24, -25, 0); c.fillStyle = '#f4ecd8'; c.fill(); c.strokeStyle = INK; c.lineWidth = 3.5; c.stroke(); circ(c, 0, 0, 10, k); circ(c, 0, 0, 4.5, INK, null); circ(c, 3, -4, 2, '#fff', null); },
  iron_anvil: (c, k) => { poly(c, [-26, -14, 22, -14, 22, -2, 8, 2, 8, 10, 16, 20, -16, 20, -8, 10, -8, 2, -18, -4], k); line(c, [-18, -10, 18, -10], '#fff', 2); },
  steel_cuirass: (c, k) => { poly(c, [-20, -20, -8, -22, 0, -15, 8, -22, 20, -20, 18, -2, 13, 20, -13, 20, -18, -2], k); line(c, [0, -14, 0, 19], shade(k, -0.4), 2.5); line(c, [-13, 4, 0, 8, 13, 4], shade(k, -0.4), 2.5); },
  alchemist_oil: (c, k) => { poly(c, [-5, -23, 5, -23, 5, -10, 16, 6, 16, 20, -16, 20, -16, 6, -5, -10], '#5a4636'); poly(c, [0, -5, 9, 8, 6, 15, -6, 15, -9, 8], k, null); rrect(c, -7, -26, 14, 6, 2, WOOD, INK, 2.5); },
  swift_boots: (c, k) => { poly(c, [-10, -22, 6, -22, 6, 4, 22, 10, 22, 20, -12, 20], k); rrect(c, -12, -24, 20, 7, 2, shade(k, 0.3)); poly(c, [-10, -4, -27, -13, -22, -2, -26, 2, -19, 6, -11, 5], '#f2efe6', INK, 2.5); },
  vital_chalice: (c, k) => { poly(c, [-16, -20, 16, -20, 12, -1, 4, 6, 4, 14, 13, 21, -13, 21, -4, 14, -4, 6, -12, -1], PAL.gold); oval(c, 0, -19, 15, 5, k); },
  quiver_haste: (c, k) => { for (let i = -1; i <= 1; i++) { rod(c, [i * 8, 4, i * 11, -20], WOOD, 2.5, 1.5); poly(c, [i * 11 - 5, -17, i * 11, -27, i * 11 + 5, -17], k, INK, 2); } poly(c, [-13, -6, 13, -6, 9, 24, -9, 24], '#6a4a32'); rrect(c, -14, -8, 28, 6, 2, PAL.goldDeep); },
  leech_fang: (c, k) => { poly(c, [-18, -18, -4, -18, -8, 20], '#f2e9d8'); poly(c, [18, -18, 4, -18, 8, 20], '#f2e9d8'); rrect(c, -22, -23, 44, 9, 4, k); circ(c, -8, 23, 3.5, PAL.blood, null); circ(c, 8, 23, 3.5, PAL.blood, null); },
  scroll_area: (c, k) => { rrect(c, -15, -18, 30, 36, 1, '#e6d8b4'); rrect(c, -20, -24, 40, 8, 4, '#c9b27a'); rrect(c, -20, 16, 40, 8, 4, '#c9b27a'); circ(c, 0, 0, 10, null, k, 3); circ(c, 0, 0, 4, k, null); },
  clover_relic: (c, k) => { line(c, [0, 4, 6, 25], INK, 7); line(c, [0, 4, 6, 25], shade(k, -0.3), 3); for (let i = 0; i < 4; i++) c.save(), c.rotate((i / 4) * TAU + 0.78), c.translate(0, -12), c.scale(0.52, 0.52), heart2(c, k), c.restore(); },
  scholar_tome: (c, k) => { poly(c, [-20, -20, 16, -20, 20, -16, 20, 20, -16, 20, -20, 16], '#e8dfcc'); rrect(c, -20, -22, 34, 38, 3, k); rrect(c, -16, -18, 5, 30, 1, PAL.gold, null); circ(c, 3, -3, 7, null, PAL.gold, 2.5); line(c, [3, -10, 3, 4], PAL.gold, 2); },
  herb_poultice: (c, k) => { line(c, [0, 24, 0, -8], shade(k, -0.4), 4); for (const [x, y, a] of [[0, -14, 0], [-10, 0, -0.9], [10, 0, 0.9], [-9, 13, -1.1], [9, 13, 1.1]] as const) oval(c, x, y, 6, 11, k, INK, 2.5, a); },
  lode_charm: (c, k) => { for (const [col, lw] of [[INK, 18], [k, 11]] as const) { c.beginPath(); c.moveTo(-13, -20); c.lineTo(-13, 2); c.arc(0, 2, 13, Math.PI, 0, true); c.lineTo(13, -20); c.lineCap = 'butt'; c.strokeStyle = col; c.lineWidth = lw; c.stroke(); } rrect(c, -19, -24, 12, 9, 0, '#f2efe6', INK, 2.5); rrect(c, 7, -24, 12, 9, 0, '#f2efe6', INK, 2.5); },
  // ── 祝福
  bless_war: (c, k) => { spin(c, -0.78, () => sword(c, k)); spin(c, -2.36, () => sword(c, k)); },
  bless_guard: (c, k) => heart(c, k),
  bless_wind: (c, k) => { for (const [y, l] of [[-12, 18], [0, 26], [12, 14]] as const) { line(c, [-24, y, l - 8, y], INK, 9); arcLine(c, l - 8, y - 5, 5, -2, 1.57, INK, 9); line(c, [-24, y, l - 8, y], k, 4); arcLine(c, l - 8, y - 5, 5, -2, 1.57, k, 4); } },
  bless_fate: (c, k) => { poly(c, [0, -26, 6, -7, 26, 0, 6, 7, 0, 26, -6, 7, -26, 0, -6, -7], k); circ(c, 0, 0, 4, '#fff', null); },
  // ── 道具
  meat: (c) => { rod(c, [-20, 18, -8, 6], '#f0e8d8', 5, 2.5); circ(c, -22, 15, 4, '#f0e8d8', INK, 2.5); circ(c, -18, 21, 4, '#f0e8d8', INK, 2.5); oval(c, 6, -5, 17, 13, '#a8542c', INK, 3, -0.7); oval(c, 3, -9, 8, 4, '#d98a52', null, 0, -0.7); },
  magnet: (c) => GLYPHS.lode_charm(c, '#d8304a'),
  bomb: (c) => { circ(c, 0, 4, 18, '#3a3340'); circ(c, -6, -2, 5, '#6a6078', null); poly(c, [0, -5, 3, 2, 10, 4, 3, 7, 0, 14, -3, 7, -10, 4, -3, 2], PAL.gold, null); rod(c, [8, -11, 14, -20], '#c9a870', 3, 1.5); circ(c, 15, -22, 5, PAL.fire, null); },
  coin: (c) => { circ(c, 0, 0, 16, PAL.gold); circ(c, 0, 0, 11, null, PAL.goldDeep, 2); poly(c, [0, -8, 6, 0, 0, 8, -6, 0], PAL.goldDeep, null); },
  chest: (c) => { rrect(c, -24, -6, 48, 26, 3, '#7a4a28'); c.beginPath(); c.moveTo(-24, -6); c.quadraticCurveTo(-22, -24, 0, -24); c.quadraticCurveTo(22, -24, 24, -6); c.closePath(); c.fillStyle = '#93592f'; c.fill(); c.strokeStyle = INK; c.lineWidth = 3; c.stroke(); for (const x of [-16, 10]) rrect(c, x, -21, 6, 41, 0, PAL.goldDeep, null); rrect(c, -24, -8, 48, 5, 0, PAL.goldDeep, INK, 2); rrect(c, -6, -11, 12, 13, 2, PAL.gold); circ(c, 0, -5, 2, INK, null); },
  ...GLYPHS2,
};
function star(c: Ctx, x: number, y: number, R: number, r: number, k: string): void { const p: number[] = []; for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU - Math.PI / 2, q = i % 2 ? r : R; p.push(x + Math.cos(a) * q, y + Math.sin(a) * q); } poly(c, p, k, INK, R > 10 ? 3 : 2); }
function heart2(c: Ctx, k: string): void { heart(c, k); }

/** 投射物別名 → 使用哪個圖形 */
export const VIS_ALIAS: Record<string, string> = {
  hunter_bolt: 'throwing_dagger', rock_roll: 'trebuchet_rock', rock_bit: 'trebuchet_rock', acid_mortar: 'acid_mortar', stress: 'throwing_dagger',
};
/** 朝向型投射物專用圖形 */
export const SHOT_GLYPHS: Record<string, Glyph> = {
  ...SHOTS2,
  holy_sword: (c, k) => { spin(c, 0, () => { bladeH(c, k, 26); rrect(c, -9, -8, 4, 16, 2, PAL.gold, INK, 2); rod(c, [-18, 0, -9, 0], PAL.goldDeep, 4, 2); }); },
  blood_wave: (c, k) => crescent(c, k), spirit_wave: (c, k) => crescent(c, k),
  bone_hammer: (c, k) => { rod(c, [0, 25, 0, -8], WOOD, 5, 2); rrect(c, -21, -23, 42, 19, 4, k); rrect(c, -21, -23, 8, 19, 2, '#e6dcc4', INK, 2.5); rrect(c, 13, -23, 8, 19, 2, '#e6dcc4', INK, 2.5); line(c, [-9, -18, 9, -18], '#fff', 2); },
  ice_shard: (c, k) => { poly(c, [-20, 0, -6, -8, 24, 0, -6, 8], k); line(c, [-8, -2, 14, 0], '#fff', 2); },
  ghost_bolt: (c, k) => { c.globalAlpha = 0.35; poly(c, [-28, 0, 4, -11, 4, 11], k, null); c.globalAlpha = 1; circ(c, 8, 0, 11, k, INK, 2.5); circ(c, 10, -2, 5, '#fff', null); },
  splinter_star: (c, k) => { star(c, 0, 0, 24, 9, k); circ(c, 0, 0, 6, '#fff', null); }, splinter_bit: (c, k) => { star(c, 0, 0, 22, 8, shade(k, 0.35)); },
  turret_bolt: (c, k) => { rod(c, [-22, 0, 10, 0], WOOD, 4, 2); poly(c, [8, -7, 26, 0, 8, 7], STEEL, INK, 2.5); poly(c, [-25, -6, -15, 0, -25, 6], k, INK, 2); },
  holy_nails: (c, k) => { poly(c, [-22, -6, -17, -6, -17, -3, 14, -3, 26, 0, 14, 3, -17, 3, -17, 6, -22, 6], k, INK, 2.5); },
};
function crescent(c: Ctx, k: string): void {
  const g = c.createLinearGradient(-14, 0, 20, 0); g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.5, k); g.addColorStop(1, '#ffffff');
  c.beginPath(); c.arc(-12, 0, 30, -1.15, 1.15); c.quadraticCurveTo(8, 0, -12 + 30 * Math.cos(1.15), -30 * Math.sin(1.15)); c.closePath(); c.fillStyle = g; c.fill();
}
