/**
 * 玩家直連（WebRTC）：低延遲的狀態與事件通道，以及語音。交換連線資訊借用雲端房間節點。
 * 連不上的對象自動改走雲端（延遲較高、沒有語音），上層不需要分辨。
 */
import { RTC } from '../config/net';
import { put, randomId } from './cloud';

/** 房間資料裡與直連有關的部分：g＝連線交握（低座位_高座位），f＝雲端備援的最新狀態，e＝雲端備援的事件環 */
export interface RtcNode {
  g?: Record<string, { o?: { n: string; s: string }; a?: { n: string; s: string }; h?: string }>;
  f?: Record<string, { i: number; d: string }>; e?: Record<string, Record<string, { i: number; at: number; to: number; d: string }>>;
}
export interface MeshHooks {
  /** 可能掉包、只看最新的狀態 */ state(from: number, d: ArrayBuffer | string): void;
  /** 保證送達的事件 */ event(from: number, d: unknown): void;
  /** 直連成立或中斷 */ link?(side: number, on: boolean): void;
}
interface Peer { side: number; pc: RTCPeerConnection; nonce: string; fast: RTCDataChannel | null; sure: RTCDataChannel | null; tx: RTCRtpSender | null; audio: HTMLAudioElement | null; on: boolean; born: number; answered: boolean; lost: number }
export const canRtc = (): boolean => typeof RTCPeerConnection !== 'undefined';
export class Mesh {
  private peers = new Map<number, Peer>(); private dead = false; private sid = randomId(6); private hello = new Map<number, string>(); private seq = 0; private seen = new Map<number, Set<number>>(); private fSeq = new Map<number, number>(); private fN = 0; private fT = 0; private fBusy = false; private born: number; private mic: MediaStream | null = null; private retry = new Map<number, number>();
  constructor(private path: string, readonly side: number, private now: () => number, private node: () => RtcNode, private h: MeshHooks) { this.born = now(); }
  linked(i: number): boolean { return !!this.peers.get(i)?.on; }
  get talking(): boolean { return !!this.mic; }
  /** 定期呼叫：建立缺少的連線、處理交握、收雲端備援 */
  tick(others: readonly number[]): void {
    if (this.dead) return; const N = this.node();
    for (const i of [...this.peers.keys()]) if (!others.includes(i)) this.drop(i);
    for (const i of others) { if (canRtc()) this.shake(i, N); this.pull(i, N); }
  }
  private key(i: number): string { return this.side < i ? `${this.side}_${i}` : `${i}_${this.side}`; }
  private shake(i: number, N: RtcNode): void {
    const k = this.key(i), g = N.g?.[k], p = this.peers.get(i), t = Date.now();
    if (this.side > i) {
      // 高座位：先報到（換頁重連時低座位才知道要重新邀請），收到新的邀請就回應
      if (!this.hello.has(i)) { this.hello.set(i, this.sid); void put(`${this.path}/g/${k}/h`, this.sid); }
      if (g?.o && g.o.n.startsWith(this.sid) && g.o.n !== p?.nonce) void this.answer(i, g.o.n, g.o.s);
      return;
    }
    if (p && !p.on && p.pc.connectionState !== 'connected' && t - p.born > RTC.giveUp) { this.drop(i); this.retry.set(i, t + RTC.again); }
    if (p?.on && p.lost && t - p.lost > RTC.lost) this.drop(i);
    if (g?.h && g.h !== this.hello.get(i)) { this.hello.set(i, g.h); this.drop(i); this.retry.delete(i); }
    const q = this.peers.get(i);
    if (!q) { if (g?.h && t > (this.retry.get(i) ?? 0)) void this.offer(i, g.h); return; }
    if (g?.a && g.a.n === q.nonce && !q.answered) { q.answered = true; void q.pc.setRemoteDescription({ type: 'answer', sdp: g.a.s }).catch(() => this.drop(i)); }
  }
  private make(i: number, nonce: string): Peer {
    this.drop(i); const pc = new RTCPeerConnection({ iceServers: [{ urls: RTC.stun }] }), p: Peer = { side: i, pc, nonce, fast: null, sure: null, tx: null, audio: null, on: false, born: Date.now(), answered: false, lost: 0 }; this.peers.set(i, p);
    pc.ontrack = (e) => { if (!p.audio) { p.audio = new Audio(); p.audio.autoplay = true; } p.audio.srcObject = e.streams[0] ?? new MediaStream([e.track]); void p.audio.play().catch(() => undefined); };
    pc.onconnectionstatechange = () => { if (this.peers.get(i) !== p) return; const s = pc.connectionState; p.lost = s === 'connected' ? 0 : p.lost || Date.now(); if (s === 'failed' || s === 'closed') this.drop(i); };
    return p;
  }
  private wire(p: Peer, c: RTCDataChannel): void {
    c.binaryType = 'arraybuffer'; if (c.label === 'fast') p.fast = c; else p.sure = c;
    c.onopen = () => { if (p.fast?.readyState === 'open' && p.sure?.readyState === 'open' && !p.on) { p.on = true; this.h.link?.(p.side, true); } };
    c.onclose = () => { if (this.peers.get(p.side) === p) this.drop(p.side); };
    c.onmessage = (e) => { if (c.label === 'fast') this.h.state(p.side, e.data as ArrayBuffer | string); else { try { const m = JSON.parse(e.data as string) as { i: number; d: unknown }; this.take(p.side, m.i, m.d); } catch { /* 壞封包 */ } } };
  }
  private async offer(i: number, hello: string): Promise<void> {
    const nonce = hello + randomId(5), p = this.make(i, nonce);
    try {
      this.wire(p, p.pc.createDataChannel('fast', { ordered: false, maxRetransmits: 0 })); this.wire(p, p.pc.createDataChannel('sure'));
      p.tx = p.pc.addTransceiver('audio', { direction: 'sendrecv' }).sender; this.voice(p);
      await p.pc.setLocalDescription(await p.pc.createOffer()); await gathered(p.pc);
      if (this.peers.get(i) === p) await put(`${this.path}/g/${this.key(i)}/o`, { n: nonce, s: p.pc.localDescription!.sdp });
    } catch { this.drop(i); this.retry.set(i, Date.now() + RTC.again); }
  }
  private async answer(i: number, nonce: string, sdp: string): Promise<void> {
    const p = this.make(i, nonce);
    try {
      p.pc.ondatachannel = (e) => { this.wire(p, e.channel); if (e.channel.readyState === 'open') e.channel.onopen?.(new Event('open')); };
      await p.pc.setRemoteDescription({ type: 'offer', sdp }); const t = p.pc.getTransceivers()[0]; if (t) { t.direction = 'sendrecv'; p.tx = t.sender; this.voice(p); }
      await p.pc.setLocalDescription(await p.pc.createAnswer()); await gathered(p.pc);
      if (this.peers.get(i) === p) await put(`${this.path}/g/${this.key(i)}/a`, { n: nonce, s: p.pc.localDescription!.sdp });
    } catch { /* 等下一次邀請 */ }
  }
  private drop(i: number): void {
    const p = this.peers.get(i); if (!p) return; this.peers.delete(i); if (p.on) this.h.link?.(i, false); p.on = false; p.pc.onconnectionstatechange = null;
    if (p.audio) p.audio.srcObject = null; try { p.pc.close(); } catch { /* 已關閉 */ }
  }
  private take(from: number, i: number, d: unknown): void {
    let s = this.seen.get(from); if (!s) this.seen.set(from, (s = new Set())); if (s.has(i)) return; s.add(i); if (s.size > 600) for (const x of s) { s.delete(x); if (s.size <= 400) break; }
    this.h.event(from, d);
  }
  /** 狀態：直連的對象直接送；其餘共用雲端上的最新一份 */
  state(to: number, d: ArrayBuffer | string): void { const c = this.peers.get(to)?.fast; if (this.linked(to) && c?.readyState === 'open' && c.bufferedAmount < RTC.buffer) try { c.send(d as string); } catch { /* 即將斷線 */ } }
  /** 雲端備援狀態：有節流；回傳是否真的送出 */
  relay(d: string): boolean { const t = Date.now(); if (this.fBusy || t < this.fT) return false; this.fT = t + RTC.relayMs; this.fBusy = true; void put(`${this.path}/f/${this.side}`, { i: ++this.fN, d }).finally(() => (this.fBusy = false)); return true; }
  /** 事件：to＝−1 代表所有人 */
  event(d: unknown, others: readonly number[], to = -1): void {
    const i = this.born * 1000 + ++this.seq, list = to < 0 ? others : [to]; let cloud = false; const s = JSON.stringify({ i, d });
    for (const k of list) { const c = this.peers.get(k)?.sure; if (this.linked(k) && c?.readyState === 'open') { try { c.send(s); } catch { cloud = true; } } else cloud = true; }
    if (cloud) void put(`${this.path}/e/${this.side}/k${this.seq % RTC.ring}`, { i, at: this.now(), to, d: JSON.stringify(d) });
  }
  private pull(i: number, N: RtcNode): void {
    const f = N.f?.[i]; if (f && f.i !== this.fSeq.get(i)) { const first = !this.fSeq.has(i); this.fSeq.set(i, f.i); if (!first && !this.linked(i)) this.h.state(i, f.d); }
    const e = N.e?.[i]; if (!e) return; const l = Object.values(e).filter((x) => x && (x.to < 0 || x.to === this.side) && x.at > this.born - 500 && !this.seen.get(i)?.has(x.i)); if (!l.length) return;
    for (const x of l.sort((a, b) => a.i - b.i)) try { this.take(i, x.i, JSON.parse(x.d)); } catch { /* 壞封包 */ }
  }
  private voice(p: Peer): void { void p.tx?.replaceTrack(this.mic?.getAudioTracks()[0] ?? null).catch(() => undefined); }
  /** 開關麥克風；回傳失敗原因 */
  async talk(on: boolean): Promise<string> {
    if (!on) { this.mic?.getTracks().forEach((t) => t.stop()); this.mic = null; for (const p of this.peers.values()) this.voice(p); return ''; }
    if (!navigator.mediaDevices?.getUserMedia) return '這個瀏覽器不支援麥克風';
    try { this.mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); } catch { return '沒有麥克風權限'; }
    if (this.dead) { this.mic.getTracks().forEach((t) => t.stop()); this.mic = null; return ''; }
    for (const p of this.peers.values()) this.voice(p); return '';
  }
  close(): void { void this.talk(false); this.dead = true; for (const i of [...this.peers.keys()]) this.drop(i); }
}
/** 等連線候選收齊（最多等一小段時間），一次送出，省去逐筆交換 */
function gathered(pc: RTCPeerConnection): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((r) => { const t = setTimeout(done, RTC.gather); function done(): void { clearTimeout(t); pc.removeEventListener('icegatheringstatechange', chk); r(); } function chk(): void { if (pc.iceGatheringState === 'complete') done(); } pc.addEventListener('icegatheringstatechange', chk); });
}
export const toB64 = (b: ArrayBuffer): string => { const u = new Uint8Array(b); let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); };
export const fromB64 = (s: string): ArrayBuffer => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u.buffer; };
