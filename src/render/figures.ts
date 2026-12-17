/** 程序化人物：以共同骨架 + 頭盔／武器部件組合出兵種與 24 位首領。原點在腳底中心，身高約 52。 */
import type { BossLook, HelmLook, WeaponLook } from '../config/bosses';
import { PAL } from '../config/palette';
import { arcLine, circ, INK, line, oval, poly, rod, rrect, shade, TAU, type Ctx } from './draw';

const WOOD = '#6e4a2c', STEEL = '#b9c2ce', SKIN: string = PAL.skin;
export interface FigureOpt { body: string; trim: string; cape: string | null; weapon: (c: Ctx) => void; helm: (c: Ctx) => void; bulk?: number; legs?: string; mount?: string }

function horse(c: Ctx, col: string, step: number, trim: string): void {
  for (const [x, p] of [[-15, 1], [-8, -1], [10, -1], [17, 1]] as const) rod(c, [x, -14, x + step * p * 4, 0], shade(col, -0.3), 4.5, 2);
  line(c, [-21, -20, -28, -8], INK, 8); line(c, [-21, -20, -28, -8], shade(col, -0.45), 4);
  oval(c, 0, -19, 22, 10, col); poly(c, [12, -22, 22, -40, 34, -35, 33, -29, 25, -28, 21, -15], col);
  poly(c, [14, -26, 18, -42, 23, -41, 19, -24], shade(col, -0.5), null); circ(c, 27, -35, 1.6, '#ff5a3a', null);
  poly(c, [-13, -27, 12, -27, 14, -12, 4, -16, -4, -11, -14, -14], trim);
}
/** 通用人形；step ∈ {-1,0,1} 為步態 */
export function figure(c: Ctx, o: FigureOpt, step: number): void {
  const b = o.bulk ?? 1;
  c.save();
  if (o.mount) { horse(c, o.mount, step, o.body); c.translate(-2, -17); c.scale(0.86, 0.86); }
  const bob = o.mount ? 0 : Math.abs(step) * -1.5;
  if (o.cape) { c.save(); c.translate(0, bob); poly(c, [-9 * b, -35, 8 * b, -35, 8 * b - 2, -6, -4, -3 + step, -17 * b - step * 2, -5], o.cape); c.restore(); }
  if (!o.mount) {
    const leg = o.legs ?? '#2c2a30';
    rrect(c, -9 * b + step * 2, -12, 7 * b, 12 - (step > 0 ? 2 : 0), 2, leg); rrect(c, 2 * b - step * 2, -12, 7 * b, 12 - (step < 0 ? 2 : 0), 2, leg);
  }
  c.translate(0, bob);
  poly(c, [-12 * b, -34, 12 * b, -34, 10 * b, -20, 12 * b, -9, -12 * b, -9, -10 * b, -20], o.body);
  poly(c, [-9 * b, -32, -2 * b, -32, -3 * b, -11, -9 * b, -11], shade(o.body, 0.16), null);
  rrect(c, -11 * b, -20, 22 * b, 4, 1, o.trim, INK, 1.5);
  circ(c, -12 * b, -31, 5.5 * b, shade(o.body, -0.2), INK, 2.5);
  c.save(); c.translate(0, -38); c.scale(0.96, 0.96); o.helm(c); c.restore();
  c.save(); c.translate(13 * b, -22); o.weapon(c); c.restore();
  circ(c, 12.5 * b, -30, 6 * b, o.trim, INK, 2.5); circ(c, 13.5 * b, -20, 3.6, shade(o.trim, -0.25), INK, 2);
  c.restore();
}

const visor = (c: Ctx, col = '#ff5a3a'): void => { poly(c, [-1, -8, 10, -8, 10, -4, -1, -4], '#0c0a0e', null); circ(c, 3, -6, 1.4, col, null); circ(c, 8, -6, 1.4, col, null); };
const face = (c: Ctx, skin = SKIN): void => { circ(c, 0, -5, 10, skin); circ(c, 3.5, -5, 1.5, INK, null); circ(c, 8, -5, 1.5, INK, null); };
export const HELMS: Record<HelmLook, (c: Ctx, body: string, trim: string) => void> = {
  horned: (c, b, t) => { poly(c, [-8, -12, -21, -22, -16, -7], '#e6dcc4'); poly(c, [8, -12, 21, -24, 15, -7], '#e6dcc4'); poly(c, [-10, 3, -11, -10, 0, -17, 11, -10, 11, 3], shade(b, 0.12)); visor(c); line(c, [0, -16, 0, 2], t, 2.5); },
  great: (c, b, t) => { poly(c, [-10, 4, -11, -14, 11, -14, 12, 4], shade(b, 0.25)); visor(c); line(c, [-10, -11, 11, -11], t, 2.5); line(c, [4, -2, 4, 3], INK, 1.5); line(c, [8, -2, 8, 3], INK, 1.5); },
  hood: (c, b) => { circ(c, 1, -4, 9, '#16141a', null); circ(c, 4, -5, 1.6, '#ffcf5a', null); circ(c, 8.5, -5, 1.6, '#ffcf5a', null); c.beginPath(); c.moveTo(10, 4); c.quadraticCurveTo(17, -10, 2, -18); c.quadraticCurveTo(-16, -16, -12, 5); c.lineTo(-4, 4); c.quadraticCurveTo(-6, -10, 4, -11); c.quadraticCurveTo(10, -9, 8, 4); c.closePath(); c.fillStyle = shade(b, -0.1); c.fill(); c.strokeStyle = INK; c.lineWidth = 3; c.stroke(); },
  plume: (c, b, t) => { c.beginPath(); c.moveTo(0, -15); c.quadraticCurveTo(-8, -32, -24, -18); c.quadraticCurveTo(-14, -18, -8, -8); c.closePath(); c.fillStyle = t; c.fill(); c.strokeStyle = INK; c.lineWidth = 2.5; c.stroke(); poly(c, [-10, 3, -10, -10, 0, -16, 11, -10, 11, 3], STEEL); visor(c); },
  hat: (c, b, t) => { face(c); oval(c, 1, -11, 20, 5, shade(b, -0.1)); poly(c, [-9, -12, -3, -27, 6, -25, 11, -12], shade(b, 0.08)); line(c, [-8, -14, 10, -14], t, 3); line(c, [-8, -16, -20, -28], t, 3); },
  bald: (c, _b, t) => { face(c, '#c08a64'); arcLine(c, 0, -5, 10, Math.PI, TAU, shade(t, -0.2), 3); line(c, [1, -9, 10, -8], INK, 2); poly(c, [-2, 0, 10, 0, 8, 8, 2, 9], '#5a2c18', INK, 2); },
  crown: (c, b, t) => { face(c, '#cfa07c'); poly(c, [-11, -10, -13, -24, -6, -16, 0, -26, 6, -16, 13, -24, 11, -10], t); circ(c, 0, -14, 2, PAL.blood, null); poly(c, [-2, 0, 10, 0, 7, 7, 1, 7], shade(b, -0.3), INK, 2); },
  beast: (c, b, t) => { poly(c, [-10, 4, -12, -8, -14, -20, -5, -14, 5, -14, 12, -21, 12, -8, 18, -2, 10, 4], shade(b, 0.1)); circ(c, 5, -7, 2, '#ffcf5a', null); poly(c, [10, -1, 17, -1, 14, 4], t, INK, 1.5); line(c, [-6, -10, -2, 0], shade(b, -0.3), 2); },
  skull: (c, _b, t) => { circ(c, 0, -6, 11, '#e0d8c6'); rrect(c, -3, 0, 12, 6, 1, '#e0d8c6', INK, 2); circ(c, 2, -6, 3, INK, null); circ(c, 9, -6, 2.6, INK, null); circ(c, 2.4, -6, 1.2, t, null); circ(c, 9, -6, 1.2, t, null); line(c, [1, 1, 1, 5], INK, 1.5); line(c, [5, 1, 5, 5], INK, 1.5); },
  topknot: (c, _b, t) => { face(c); c.beginPath(); c.arc(0, -6, 11, 2.7, TAU + 0.1); c.closePath(); c.fillStyle = '#1c1820'; c.fill(); c.strokeStyle = INK; c.lineWidth = 2.5; c.stroke(); circ(c, -2, -20, 5, '#1c1820', INK, 2); line(c, [-7, -17, 4, -17], t, 3); },
};
export const WEAPON_LOOKS: Record<WeaponLook, (c: Ctx, trim: string) => void> = {
  greatsword: (c, t) => { rod(c, [0, 8, 2, -2], WOOD, 4, 2); poly(c, [-4, -4, 8, -4, 12, -42, 5, -52, -1, -42], STEEL); line(c, [3, -6, 5, -44], shade(STEEL, -0.35), 2); rrect(c, -8, -6, 20, 5, 2, t, INK, 2); },
  hammer: (c, t) => { rod(c, [0, 14, 4, -34], WOOD, 5, 2); rrect(c, -13, -50, 34, 19, 3, '#5a4a48'); rrect(c, -8, -46, 6, 11, 1, t, null); rrect(c, 10, -46, 6, 11, 1, t, null); },
  tower: (c, t) => { poly(c, [-7, -22, 13, -24, 15, 16, 4, 22, -7, 16], '#6c7a90'); circ(c, 4, -2, 6, t, INK, 2.5); line(c, [4, -20, 4, -9], t, 3); line(c, [4, 5, 4, 17], t, 3); },
  rock: (c) => { poly(c, [-12, -14, -2, -30, 14, -30, 24, -16, 18, -3, 0, -2], '#8b8378'); line(c, [2, -24, 6, -14, 0, -8], '#544e46', 2); },
  staff: (c, t) => { rod(c, [2, 20, 4, -38], WOOD, 3.5, 2); circ(c, 4, -44, 8, null, INK, 7); circ(c, 4, -44, 8, null, t, 3.5); circ(c, -3, -37, 2.5, t, INK, 1.5); circ(c, 11, -37, 2.5, t, INK, 1.5); },
  lance: (c, t) => { rod(c, [-12, 10, 8, -8], WOOD, 4, 2); poly(c, [4, -12, 13, -3, 42, -38], STEEL); circ(c, 6, -6, 6, t, INK, 2); },
  crossbow: (c, t) => { rod(c, [-6, 2, 18, -6], WOOD, 5, 2); for (const [k, w] of [[INK, 8], [t, 4]] as const) { c.beginPath(); c.moveTo(6, -22); c.quadraticCurveTo(24, -12, 20, 12); c.strokeStyle = k; c.lineWidth = w; c.stroke(); } line(c, [6, -22, 2, 0, 20, 12], '#e6dcc4', 1.2); poly(c, [18, -9, 29, -10, 20, -3], STEEL, INK, 2); },
  halberd: (c, t) => { rod(c, [0, 20, 6, -38], WOOD, 3.5, 2); poly(c, [4, -40, 8, -56, 11, -38], STEEL, INK, 2.5); poly(c, [6, -38, 22, -42, 20, -22, 6, -26], STEEL); poly(c, [4, -34, -8, -32, 4, -26], t, INK, 2); },
  ram: (c, t) => { rod(c, [-14, 6, 24, -12], WOOD, 10, 2.5); poly(c, [20, -20, 42, -20, 28, -3], '#6a7280'); line(c, [2, -8, 6, 3], t, 4); },
  axe: (c, t) => { rod(c, [-2, 16, 6, -40], WOOD, 5, 2); poly(c, [6, -22, 4, -48, 24, -54, 30, -34, 22, -18], STEEL); poly(c, [4, -44, -12, -50, -13, -28, 2, -24], STEEL); line(c, [22, -49, 26, -35, 20, -23], t, 2.5); },
  bird: (c, t) => { rod(c, [0, 6, 6, -10], WOOD, 4, 2); poly(c, [2, -16, -6, -36, 8, -28, 14, -22, 22, -20, 14, -15], '#4a4468'); poly(c, [20, -21, 27, -19, 20, -17], t, INK, 1.5); circ(c, 14, -20, 1.5, '#fff', null); },
  horn: (c, t) => { c.beginPath(); c.moveTo(-2, -4); c.quadraticCurveTo(14, 2, 16, -22); c.lineTo(28, -24); c.quadraticCurveTo(24, 10, -2, 4); c.closePath(); c.fillStyle = '#d8c49a'; c.fill(); c.strokeStyle = INK; c.lineWidth = 3; c.stroke(); line(c, [16, -20, 27, -21], t, 3); },
  talisman: (c, t) => { for (let i = 0; i < 3; i++) { c.save(); c.translate(6, -6); c.rotate(-0.5 + i * 0.5); rrect(c, -4, -30, 9, 22, 1, t, INK, 2); line(c, [0.5, -26, 0.5, -13], PAL.blood, 2); c.restore(); } },
  spear: (c, t) => { rod(c, [-4, 22, 6, -34], WOOD, 3.5, 2); poly(c, [1, -34, 8, -56, 13, -32, 7, -28], STEEL); poly(c, [2, -30, 12, -28, 8, -20], t, INK, 1.5); },
  tome: (c, t) => { poly(c, [-6, -14, 8, -10, 22, -14, 22, 4, 8, 8, -6, 4], '#e8dfcc'); line(c, [8, -10, 8, 8], INK, 2); line(c, [-2, -8, 5, -6], t, 2); line(c, [11, -6, 18, -8], t, 2); circ(c, 8, -24, 5, t, null); circ(c, 8, -24, 2.5, '#fff', null); },
  scepter: (c, t) => { rod(c, [0, 18, 5, -32], '#8a6a2c', 4, 2); poly(c, [-4, -34, 5, -52, 15, -34, 5, -28], t); circ(c, 5, -38, 4, PAL.blood, INK, 1.5); },
  saber: (c, t) => { rod(c, [-2, 8, 0, -2], '#26323a', 4, 2); c.beginPath(); c.moveTo(-3, -4); c.quadraticCurveTo(6, -30, 26, -44); c.quadraticCurveTo(16, -24, 5, -3); c.closePath(); c.fillStyle = '#e2eef2'; c.fill(); c.strokeStyle = INK; c.lineWidth = 3; c.stroke(); rrect(c, -6, -5, 13, 4, 1, t, INK, 1.5); },
  sun: (c, t) => { rod(c, [0, 18, 5, -22], '#a8761c', 4, 2); for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU; line(c, [5 + Math.cos(a) * 10, -34 + Math.sin(a) * 10, 5 + Math.cos(a) * 17, -34 + Math.sin(a) * 17], INK, 6); line(c, [5 + Math.cos(a) * 10, -34 + Math.sin(a) * 10, 5 + Math.cos(a) * 17, -34 + Math.sin(a) * 17], t, 3); } circ(c, 5, -34, 10, '#ffd23f'); },
  bell: (c, t) => { rod(c, [0, 0, 8, -14], WOOD, 4, 2); poly(c, [-8, 14, -4, -8, 8, -16, 20, -8, 24, 14], '#8a7448'); line(c, [-6, 8, 22, 8], t, 3); circ(c, 8, 18, 4, '#3a3440', INK, 2); },
  bow: (c, t) => { for (const [k, w] of [[INK, 8], [t, 4]] as const) { c.beginPath(); c.moveTo(0, -36); c.quadraticCurveTo(28, -8, 0, 22); c.strokeStyle = k; c.lineWidth = w; c.stroke(); } line(c, [0, -36, -5, -7, 0, 22], '#e6dcc4', 1.2); rod(c, [-6, -7, 22, -7], WOOD, 2.5, 1.5); poly(c, [20, -12, 30, -7, 20, -2], STEEL, INK, 2); },
  chain: (c, t) => { for (let i = 0; i < 5; i++) oval(c, 4 + i * 3, 4 - i * 8, 4.5, 3, null, INK, 5, 1.1), oval(c, 4 + i * 3, 4 - i * 8, 4.5, 3, null, STEEL, 2, 1.1); arcLine(c, 24, -40, 8, 2, 6, INK, 8); arcLine(c, 24, -40, 8, 2, 6, t, 4); },
  torch: (c) => { rod(c, [0, 16, 4, -24], WOOD, 5, 2); poly(c, [5, -56, 13, -40, 18, -42, 16, -28, 5, -22, -5, -28, -6, -40, 0, -36], PAL.fire); poly(c, [5, -42, 10, -32, 5, -25, 0, -32], '#ffe28a', null); },
};
export function bossFigure(c: Ctx, l: BossLook, step: number): void {
  figure(c, { body: l.body, trim: l.trim, cape: l.cape, bulk: 0.92 + (l.bulk - 1) * 0.8, weapon: (x) => WEAPON_LOOKS[l.weapon](x, l.trim), helm: (x) => HELMS[l.helm](x, l.body, l.trim), mount: l.mount ? shade(l.cape, 0.12) : undefined }, step);
}
/** 一般兵種 */
export const ENEMY_FIG: Record<string, (c: Ctx, step: number) => void> = {
  serf: (c, s) => figure(c, { body: '#6e5a42', trim: '#8d7650', cape: null, bulk: 0.9, helm: (x) => { face(x, '#c99a78'); oval(x, 0, -11, 15, 4.5, '#b09458'); poly(x, [-8, -12, -3, -21, 5, -21, 9, -12], '#b09458'); }, weapon: (x) => { rod(x, [-2, 20, 4, -26], WOOD, 3, 1.5); line(x, [-3, -38, -2, -27, 10, -28, 11, -39], INK, 6); line(x, [-3, -38, -2, -27, 10, -28, 11, -39], STEEL, 2.6); line(x, [4, -28, 4, -40], STEEL, 2.6); } }, s),
  goblin: (c, s) => { c.save(); c.scale(0.92, 0.84); figure(c, { body: '#4a3a2c', trim: '#7a5a34', cape: null, bulk: 0.84, legs: '#5f7a3a', helm: (x) => { poly(x, [-8, -6, -25, -14, -10, 2], '#76954a'); poly(x, [9, -6, 22, -13, 11, 1], '#76954a'); circ(x, 0, -5, 10.5, '#84a654'); circ(x, 3, -6, 2.6, '#ffe04a', INK, 1.5); circ(x, 9, -6, 2.4, '#ffe04a', INK, 1.5); poly(x, [2, 0, 5, 4, 7, 0], '#fff', null); }, weapon: (x) => { rod(x, [-1, 5, 1, -2], WOOD, 3.5, 1.5); poly(x, [-3, -3, 6, -3, 7, -20, 1, -25], STEEL, INK, 2.5); } }, s); c.restore(); },
  shield: (c, s) => figure(c, { body: '#4c566a', trim: '#98a2b4', cape: '#2c3240', bulk: 1.08, helm: (x) => { poly(x, [-11, 4, -11, -9, 0, -17, 11, -9, 11, 4], '#7c889e'); poly(x, [0, -7, 10, -7, 10, -4, 0, -4], '#0c0a0e', null); rrect(x, -13, -10, 26, 3.5, 1, '#5c6678', INK, 1.5); }, weapon: (x) => { rod(x, [0, 8, 2, -22], WOOD, 3, 1.5); poly(x, [-3, -22, 4, -38, 9, -21], STEEL, INK, 2.5); } }, s),
  cavalry: (c, s) => figure(c, { body: '#6a3438', trim: '#c8a05a', cape: '#3a1c22', mount: '#57453a', helm: (x) => HELMS.plume(x, '#6a3438', '#c8434a'), weapon: (x) => { rod(x, [-16, 8, 34, -16], WOOD, 4, 2); poly(x, [32, -21, 50, -24, 36, -9], STEEL, INK, 2.5); } }, s),
  archer: (c, s) => figure(c, { body: '#3e4c38', trim: '#7a6a44', cape: '#2a3426', bulk: 0.9, helm: (x) => HELMS.hood(x, '#465a3e', ''), weapon: (x) => WEAPON_LOOKS.crossbow(x, '#8a6a44') }, s),
  heavy: (c, s) => figure(c, { body: '#3a3842', trim: '#b8434a', cape: '#5a1a22', bulk: 1.22, helm: (x) => HELMS.great(x, '#4a4854', '#b8434a'), weapon: (x) => WEAPON_LOOKS.greatsword(x, '#b8434a') }, s),
};
export function playerFigure(c: Ctx, step: number): void {
  figure(c, { body: '#8e9cb4', trim: PAL.gold, cape: '#2f5fa8', bulk: 0.98, legs: '#4c566a',
    helm: (x) => { poly(x, [-10, 3, -11, -10, 0, -17, 11, -10, 11, 3], '#c9d4e4'); poly(x, [0, -8, 11, -8, 11, -4, 0, -4], '#10131c', null); circ(x, 4, -6, 1.5, '#8fd8ff', null); circ(x, 9, -6, 1.5, '#8fd8ff', null); line(x, [0, -16, 0, 2], PAL.gold, 2.5); poly(x, [0, -16, -14, -24, -20, -12, -8, -11], '#e2e8f4', INK, 2.5); },
    weapon: (x) => { rod(x, [0, 8, 1, -1], '#4a3020', 4, 2); poly(x, [-3, -4, 5, -4, 9, -32, 4, -39, 0, -32], '#e8eef8'); rrect(x, -7, -6, 16, 4.5, 2, PAL.gold, INK, 2); } }, step);
}
export function ghostKnight(c: Ctx, col: string): void {
  figure(c, { body: col, trim: '#ffffff', cape: shade(col, -0.3), bulk: 0.95, legs: shade(col, -0.4), helm: (x) => HELMS.plume(x, col, '#ffffff'), weapon: (x) => WEAPON_LOOKS.greatsword(x, '#ffffff') }, 0);
}
