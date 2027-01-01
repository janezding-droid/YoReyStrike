/** 觀看畫面：收到對方的世界後，用對方的操作在這裡重播，並顯示搖桿、閃現與狀態。 */
import type { SimInput } from '../sim/contracts';
import { FIXED_DT } from '../config/balance';
import { step } from '../sim/engine';
import { closeChest } from '../sim/progression';
import { InputTape, MARK_EVERY, markOf, readInput } from '../sim/replay';
import { loadWorld } from '../sim/saveState';
import type { World } from '../sim/world';
import { type Key, type Pack, unsqueeze, WATCH } from '../net/watch';
import { WatcherNet } from '../net/watcher';
import type { Renderer } from '../render/renderer';
import { btn, el } from './dom';
import type { Hud } from './hud';
import { Mirror } from './mirror';
import { ReportForm } from './reportForm';
import type { PauseModal } from './pauseCodexModal';

const PER_FRAME = 120;
export class WatchView {
  readonly root = el('div', 'watchview'); world: World | null = null;
  private net: WatcherNet; private tapes = new Map<number, InputTape>(); private next: { q: Omit<Key, 'd'>; w: World; at: number } | null = null; private g = -1; private acc = 0; private last: Pack | null = null; private heard = 0; private born = Date.now(); private marks = new Map<number, number>(); private syncT = 0; private gone = false; private input: SimInput = { mx: 0, my: 0, aim: false, ax: 1, ay: 0, blink: false }; private size = ''; private sentT = 0; private said: { t: string; hard: boolean; i: number; ok: boolean } | null = null; private err = ''; private n = 0;
  private top = el('div', 'vname'); private note = el('div', 'wnote'); private stick = el('div', 'stick on'); private knob = el('div', 'stick-knob'); private off = el('div', 'woff'); private send: HTMLButtonElement; private quit: HTMLButtonElement; private form = el('div', 'wform'); private menuBtn: HTMLButtonElement;
  private mirror = new Mirror(); private quick: ReportForm; private full: ReportForm;
  constructor(host: HTMLElement, private r: Renderer, private hud: Hud, private menu: PauseModal, private who: { pid: string; name: string; /** 只能看，不能發送戰報 */ mute?: boolean; /** 從在線玩家清單進來：用自己的螢幕版面，也看得到對方的選單 */ own?: boolean }, private h: { exit(): void; resize(): void; blink(w: World | null, hit: boolean): void }) {
    this.stick.append(this.knob); this.send = btn('發送戰報', 'btn small wsend', () => this.compose()); this.form.hidden = this.off.hidden = true; this.quit = btn('退出觀看', 'btn wquit', () => this.h.exit());
    const hooks = { blocked: () => this.blocked(), send: (t: string, h: boolean) => this.report(t, h), wait: () => this.sentT - Date.now(), status: () => this.status() };
    this.quick = new ReportForm(hooks, [btn('取消', 'btn small', () => (this.form.hidden = true))], () => (this.form.hidden = true)); this.full = new ReportForm(hooks); this.form.append(this.quick.root); this.menuBtn = btn('觀看選單', 'btn small wmenu', () => this.pause());
    this.root.append(this.mirror.root, this.menuBtn, this.quit, this.top, this.note, this.stick, this.send, this.form, this.off); host.append(this.root);
    this.r.gems = false; this.net = new WatcherNet(who.pid, { pack: (p) => this.onPack(p), key: (q, s) => this.onKey(q, s) }, !!who.own);
  }
  /** 對方的畫面比例，用來在自己的螢幕上留出相同形狀的範圍；0＝用自己的螢幕 */
  get ratio(): number { if (this.who.own) return 0; const z = this.last?.z; return z && z[0] > 0 && z[1] > 0 ? z[0] / z[1] : 0; }
  private tape(g: number): InputTape { let t = this.tapes.get(g); if (!t) { for (const k of this.tapes.keys()) if (k < g - 1) this.tapes.delete(k); this.tapes.set(g, (t = new InputTape())); } return t; }
  private onPack(p: Pack): void {
    this.heard = Date.now(); if (p.st === 3 && p.mn && this.who.own) { void this.lobby(p); return; } this.shot = null; if (p.st === 3) { this.last = this.last ? { ...this.last, st: 3, u: null } : null; this.leave(); return; } if (this.gone) this.back(); this.echo(p);
    this.last = p; this.tape(p.g).add(p.a, p.r, p.g === this.g && this.world ? this.world.tick : 0); if (p.g === this.g && p.h[0] >= 0) { this.marks.set(p.h[0], p.h[1]); if (this.marks.size > 90) this.marks.delete(this.marks.keys().next().value as number); }
    const z = p.z.join(); if (z !== this.size) { this.size = z; this.h.resize(); }
  }
  /** 對方在主選單等畫面：重現他開著的選單 */
  private shot: unknown[] | null = null; private shotI = 0;
  private async lobby(p: Pack): Promise<void> {
    const mn = p.mn!; if (this.gone) this.back(); try { const l = JSON.parse(await unsqueeze(mn.z, mn.d)) as unknown; if (!Array.isArray(l) || p.i < this.shotI || (this.last?.st !== 3 && this.last && p.i < this.last.i)) return; this.shotI = p.i; this.shot = l; } catch { return; }
    this.last = p; if (this.world) { this.world = null; this.g = -1; this.next = null; this.net.drop(); this.menu.hide(); this.hud.root.hidden = true; this.r.reset(); }
  }
  private onKey(q: Omit<Key, 'd'>, s: string): void {
    if (q.b !== __BUILD__) { this.err = '對方使用的版本不同，更新後才能觀看'; return; }
    try { const w = loadWorld(s); if (w.coop) w.coop.lead = q.lead; this.next = { q, w, at: Date.now() }; this.err = ''; } catch { this.err = '畫面資料有誤，重新同步中'; this.resync(); }
  }
  private resync(): void { const now = Date.now(); if (now - this.syncT < 1500) return; this.syncT = now; this.net.resync(); }
  private swap(): void {
    const N = this.next!; this.next = null; const fresh = !this.world || N.q.g !== this.g; if (fresh) { this.marks.clear(); this.hud.reset(); this.r.reset(); this.hud.root.hidden = false; }
    this.world = N.w; this.g = N.q.g; this.acc = 0; this.tape(this.g).drop(N.q.t); for (const k of this.marks.keys()) if (k < N.q.t) this.marks.delete(k);
  }
  frame(raw: number): void {
    const now = Date.now(), P = this.last; this.net.tick(); this.n += raw;
    const N = this.next, W = this.world; if (N && !this.shot && (!W || N.q.g !== this.g || W.tick >= N.q.t || W.phase !== 'playing' || this.tape(this.g).end <= W.tick || now - N.at > 1200)) this.swap();
    const w = this.world; let hit = false;
    if (w && P && !this.gone) hit = this.play(w, P, raw);
    if (!this.gone && now - (this.heard || this.born) > (this.heard ? WATCH.lost : WATCH.wait)) this.leave();
    this.root.classList.toggle('under', this.menu.open); this.panel(P, w); this.labels(P, w); this.sticks(P); this.h.blink(w && !this.gone ? w : null, hit);
    if (w) { this.hud.update(w, raw); this.r.draw(w, Math.min(1, this.acc), this.gone ? 0 : raw); } this.cool(now);
  }
  /** 重播：落後就稍微加快、太接近就放慢，畫面才會平順 */
  private play(w: World, P: Pack, raw: number): boolean {
    const T = this.tape(this.g), back = T.end - w.tick, want = (this.net.linked ? 10 : 55) * P.sp, k = 1 + Math.max(-0.7, Math.min(4, (back - want) / (want * 1.5))); let hit = false;
    this.acc += (Math.min(0.25, raw) / FIXED_DT) * P.sp * k; w.evN = 0; const live = P.live;
    for (let i = 0; this.acc >= 1 && i < PER_FRAME && w.phase === 'playing'; i++) {
      const v = T.take(w.tick); if (v === undefined) { if (T.end > w.tick + 1) this.resync(); break; }
      const m = this.marks.get(w.tick); if (!live && m !== undefined && w.tick % MARK_EVERY === 0 && m !== markOf(w)) { this.marks.clear(); this.resync(); }
      readInput(v, this.input); hit ||= !!this.input.blink; if (live) for (const e of w.enemies.live) if (e.net) e.net.seen = w.time;
      try { step(w, this.input); } catch { this.resync(); break; } this.acc -= 1;
      if ((w.phase as string) === 'chest' && w.chest) { const c = w.chest; this.hud.loot(c.tier, c.prizes.map((p) => ({ id: p.choice.id, name: p.choice.name, tag: p.choice.tag, evo: p.choice.kind === 'evolve' || !!w.weapons.find((x) => x.id === p.choice.id)?.evolved }))); closeChest(w); }
    }
    this.acc = Math.min(this.acc, 1.5); this.r.consume(w); this.hud.consume(w); w.evN = 0; return hit;
  }
  /** 對方開著的面板與倍速 */
  private panel(P: Pack | null, w: World | null): void {
    if (P && w) this.hud.setSpeed(P.sp, P.sw ?? P.sp, !!P.lk); const u = P?.u; try { if (this.shot && !this.gone) this.mirror.menu(this.shot, 56); else if (u && w && !this.gone && P.z[0] > 0) this.mirror.show(u, w, this.r.box, this.who.own ? [innerWidth, innerHeight] : P.z, 56); else this.mirror.hide(); } catch { this.mirror.hide(); }
    this.menuBtn.hidden = !this.mirror.on || !w; this.root.classList.toggle('mirrored', this.mirror.on); this.root.classList.toggle('lobby', !!this.shot && !this.gone);
  }
  private labels(P: Pack | null, w: World | null): void {
    const t = `觀看　${this.who.name}　${this.net.linked ? '直連' : '雲端'}${this.gone ? '' : this.shot ? '　不在局內' : P?.st === 1 ? '　暫停中' : P?.st === 2 ? '　選擇升級中' : P?.st === 4 ? '　已陣亡' : ''}`; if (this.top.textContent !== t) this.top.textContent = t;
    this.quit.hidden = !!w || this.gone; const s = this.err || (!w ? (this.shot ? '' : '連線中，約需十秒') : P?.st === 4 ? '對方已陣亡' : P?.st === 1 ? '對方暫停中' : P?.st === 2 || w.phase === 'levelup' ? '對方正在選擇升級' : ''); if (this.note.textContent !== s) this.note.textContent = s; this.note.hidden = !s || this.gone || this.mirror.on;
  }
  private sticks(P: Pack | null): void {
    const b = this.r.box, j = P?.j, i = this.input, on = !!this.world && !this.gone && !this.mirror.on && (!!j || i.mx !== 0 || i.my !== 0); this.stick.style.opacity = on ? '1' : '0'; if (!on) return;
    // 用鍵盤的玩家沒有搖桿位置，固定畫在左下
    const [x, y, sx, sy] = j ?? [0.14, 0.78, i.mx, i.my]; this.stick.style.transform = `translate(${b.x + x * b.w}px,${b.y + y * b.h}px)`; this.knob.style.transform = `translate(${sx * 56}px,${sy * 56}px)`;
  }
  private leave(): void { if (this.gone) return; this.gone = true; this.form.hidden = true; this.net.drop(); if (this.said && !this.said.ok) this.said = null; const idle = this.last?.st === 3 && Date.now() - this.heard < WATCH.lost; const p = el('div', 'panel narrow'), bar = el('div', 'bar'); bar.append(btn('退出觀看', 'btn primary', () => this.h.exit())); p.append(el('p', 'msg big', idle ? '對方目前不在遊玩' : this.heard ? '該玩家已離線' : '連不上這位玩家'), ...(idle ? [el('p', 'msg', '對方還在遊戲裡，但沒有在打。重新開局後會自動接上。')] : this.heard ? [] : [el('p', 'msg', '對方可能剛離開、把遊戲切到背景，或網路不穩。稍後可以再試一次。')]), bar); this.off.replaceChildren(p); this.off.hidden = false; this.menu.hide(); }
  private back(): void { this.gone = false; this.off.hidden = true; }
  /** 觀看中的暫停：只看資訊，不影響對方 */
  pause(): void { if (this.menu.open) { this.menu.hide(); return; } if (this.world && !this.gone) this.menu.present(this.world, 'dmg', { resume: () => this.menu.hide(), quit: () => this.h.exit(), report: this.who.mute ? null : this.full.root }); }
  // ── 自訂戰報 ──
  private blocked(): string { return !this.world ? (this.shot ? '對方不在局內，無法發送' : '還沒接上對方的畫面') : this.gone || (this.last?.st ?? 0) >= 3 ? '對方不在遊玩中，無法發送' : ''; }
  private status(): string { const s = this.said; return !s ? '' : s.ok ? '已顯示在對方畫面上' : (this.last?.st ?? 0) > 0 ? '已送出，對方回到戰場時就會顯示' : '傳送中'; }
  private report(t: string, hard: boolean): void { this.sentT = Date.now() + WATCH.gap; this.said = { t, hard, i: this.net.report(t, hard), ok: false }; }
  /** 對方真的顯示了：這裡也顯示同一則 */
  private echo(p: Pack): void { const s = this.said; if (!s || s.ok || (p.sy ?? 0) < s.i) return; s.ok = true; if (s.hard) this.hud.fixed(s.t, WATCH.hard); else this.hud.banner(s.t, 'boss-in'); }
  private compose(): void { this.form.hidden = !this.form.hidden; if (!this.form.hidden) this.quick.focus(); }
  private cool(now: number): void { const s = Math.ceil((this.sentT - now) / 1000), t = s > 0 ? `發送戰報（${s}）` : '發送戰報'; if (this.send.textContent !== t) this.send.textContent = t; const no = !!this.who.mute || !!this.blocked(); this.send.hidden = no; if (no) this.form.hidden = true; this.quick.tick(); this.full.tick(); }
  close(): void { this.r.gems = true; this.net.close(); this.root.remove(); this.world = null; this.menu.hide(); }
}
