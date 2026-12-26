/** 合作戰場快照的二進位格式：JSON 標頭＋每隻敵人 14 位元組。 */
import type { Enemy, EState } from './contracts';
import type { TwinPair } from './twins';

/** 標頭：t 戰場時間、at 送出時刻、n 任期、s 倍速、z 凍結、a 已處理的傷害批次、f 沙漏倍速、l 結界與傳送門、b 首領狀態、w 波次 */
export interface SnapHead { t: number; at: number; n: number; s: number; z: number; a: number[]; f: number; l: number[] | 0; b: number[][]; w: number[]; o: [number, number]; c: number; /** 雙生首領的殘魂 */ tw: TwinPair[] }
export interface SnapRow { uid: number; x: number; y: number; hp: number; vx: number; vy: number; state: EState; stun: boolean; frozen: boolean; face: number }
const REC = 14, enc = new TextEncoder(), dec = new TextDecoder(), clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, Math.round(v)));
export function packSnap(h: SnapHead, l: readonly Enemy[]): ArrayBuffer {
  h.c = l.length; const j = enc.encode(JSON.stringify(h)), b = new ArrayBuffer(4 + j.length + l.length * REC), v = new DataView(b); v.setUint32(0, j.length); new Uint8Array(b, 4, j.length).set(j); let o = 4 + j.length;
  for (const e of l) {
    v.setUint32(o, e.uid); v.setInt16(o + 4, clamp(e.x - h.o[0], -32767, 32767)); v.setInt16(o + 6, clamp(e.y - h.o[1], -32767, 32767)); v.setUint16(o + 8, clamp((e.hp / e.maxHp) * 65535, e.hp > 0 ? 1 : 0, 65535));
    v.setInt8(o + 10, clamp((e.vx + e.kbx) / 8, -127, 127)); v.setInt8(o + 11, clamp((e.vy + e.kby) / 8, -127, 127)); v.setUint8(o + 12, e.state | (e.stunT > 0 ? 8 : 0) | (e.frozen ? 16 : 0)); v.setInt8(o + 13, clamp((Math.atan2(Math.sin(e.face), Math.cos(e.face)) / Math.PI) * 127, -127, 127)); o += REC;
  }
  return b;
}
export function readSnap(b: ArrayBuffer): { h: SnapHead; l: SnapRow[] } {
  const v = new DataView(b), n = v.getUint32(0), h = JSON.parse(dec.decode(new Uint8Array(b, 4, n))) as SnapHead, l: SnapRow[] = []; let o = 4 + n;
  for (let i = 0; i < h.c && o + REC <= b.byteLength; i++, o += REC) { const f = v.getUint8(o + 12); l.push({ uid: v.getUint32(o), x: h.o[0] + v.getInt16(o + 4), y: h.o[1] + v.getInt16(o + 6), hp: v.getUint16(o + 8) / 65535, vx: v.getInt8(o + 10) * 8, vy: v.getInt8(o + 11) * 8, state: (f & 7) as EState, stun: (f & 8) > 0, frozen: (f & 16) > 0, face: (v.getInt8(o + 13) / 127) * Math.PI }); }
  return { h, l };
}
