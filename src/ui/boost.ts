/** 標題的「多人增益」與「懸賞」：玩家查看；測試身分可以修改。 */
import { BOSSES } from '../config/bosses';
import { LEGENDS } from '../config/legends';
import { FX_ITEMS, FX_LIMIT, fxOk, fxText, FX_TITLE, type FxKind, type FxSet } from '../config/multiFx';
import { bountyBad, dropBounty, fetchBounties, fetchFx, leftOf, postBounty, running, saveFx, type BountyRow } from '../net/boost';
import { isAdmin, profile } from '../net/cloud';
import { btn, el, Modal } from './dom';

/** 某一類效果的清單；沒有設定時寫明沒有加成 */
export function fxList(kind: FxKind, v: FxSet): HTMLElement {
  const d = el('dl', 'fxlist'); for (const x of FX_ITEMS) if (x.kind === kind) { const r = el('div'), n = v[x.id] ?? 0; r.append(el('dt', '', x.name), el('dd', n ? '' : 'zero', fxText(n))); d.append(r); } return d;
}
/** 等待室裡的「目前效果」 */
export function fxNow(kind: FxKind): HTMLElement { const b = el('div', 'fxnow'); b.append(el('h4', '', `目前${FX_TITLE[kind]}`)); void fetchFx(true).then((v) => b.append(fxList(kind, v))); return b; }
/** 還有多久開始 */
export const until = (ms: number): string => { const s = Math.max(0, Math.ceil(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return h ? `${h} 小時 ${m} 分` : m ? `${m} 分 ${s % 60} 秒` : `${s} 秒`; };

export class FxModal extends Modal {
  constructor(host: HTMLElement) { super(host, 'cloud boost'); }
  key(code: string): boolean { if (!this.open) return false; if (code === 'Escape') this.hide(); return true; }
  present(): void { this.root.replaceChildren(el('div', 'panel narrow', '讀取中…')); this.show(); void fetchFx(true).then((v) => { if (this.open) this.draw(v, null); }); }
  private draw(v: FxSet, edit: FxKind | null, msg = ''): void {
    const p = el('div', 'panel narrow'), body = el('div', 'body'), admin = isAdmin(); p.append(el('h2', '', '多人增益'));
    for (const k of ['pvp', 'coop'] as const) { body.append(admin && edit !== k ? btn(`${FX_TITLE[k]}（點一下修改）`, 'btn small fxhead', () => this.draw(v, k)) : el('h3', '', FX_TITLE[k])); body.append(edit === k ? this.form(v, k) : fxList(k, v)); }
    body.append(el('p', 'hint', '開局當下的數值對房內所有人生效，直到那一局結束。')); if (msg) body.append(el('p', 'note warn', msg)); const bar = el('div', 'bar'); bar.append(btn('關閉', 'btn primary', () => this.hide())); p.append(body, bar); this.root.replaceChildren(p);
  }
  private form(v: FxSet, k: FxKind): HTMLElement {
    const f = el('div', 'fxform'), ins = FX_ITEMS.filter((x) => x.kind === k).map((x) => { const r = el('label'), i = el('input', 'namein'), err = el('em', 'bad'); i.type = 'number'; i.inputMode = 'text'; i.min = String(-FX_LIMIT); i.max = String(FX_LIMIT); i.value = String(v[x.id] ?? 0); i.addEventListener('keydown', (e) => e.stopPropagation()); r.append(el('span', '', `${x.name}增加`), i, el('span', '', '%'), err); f.append(r); return { x, i, err }; });
    f.append(btn('儲存', 'btn primary', () => {
      const out: FxSet = {}, bad: string[] = []; for (const q of ins) { const n = q.i.value.trim() === '' ? NaN : Number(q.i.value), ok = fxOk(n); q.err.textContent = ok ? '' : '錯誤'; if (!ok) bad.push(q.x.name); out[q.x.id] = ok ? n : 0; }
      void saveFx(out).then((ok) => this.draw(ok ? { ...v, ...out } : v, null, ok ? (bad.length ? `已儲存。${bad.join('、')}超出 −${FX_LIMIT}～${FX_LIMIT}，以 +0% 計。` : '已儲存。') : '暫時連不上雲端，沒有儲存。'));
    })); return f;
  }
}
export class BountyModal extends Modal {
  private timer = 0; private off = 0; private rows: BountyRow[] = [];
  constructor(host: HTMLElement, /** 看過了：記下目前這一批 */ private seen: (ids: string[]) => void) { super(host, 'cloud boost'); }
  key(code: string): boolean { if (!this.open) return false; if (code === 'Escape') this.hide(); return true; }
  override hide(): void { super.hide(); clearInterval(this.timer); }
  present(msg = ''): void {
    if (!this.open) this.root.replaceChildren(el('div', 'panel narrow', '讀取中…')); this.show(); clearInterval(this.timer);
    void fetchBounties().then(({ rows, now }) => { if (!this.open) return; this.rows = rows; this.seen(live(rows)); this.off = now - Date.now(); this.draw(msg); this.timer = window.setInterval(() => this.tick(), 1000); });
  }
  private now(): number { return Date.now() + this.off; }
  private tick(): void { for (const q of this.root.querySelectorAll<HTMLElement>('[data-at]')) { const ms = Number(q.dataset.at) - this.now(); if (ms <= 0) { this.present(); return; } q.textContent = `${until(ms)}後開始`; } }
  private draw(msg: string): void {
    const p = el('div', 'panel narrow'), body = el('div', 'body'), now = this.now(), me = profile().pid, admin = isAdmin(); p.append(el('h2', '', '懸賞'));
    if (!this.rows.length) body.append(el('p', 'note', '目前沒有懸賞。'));
    let sec = ''; const near = this.rows.some((b) => b.at > now); for (const b of this.rows) {
      const k = b.at > now ? '即將出現' : '進行中'; if (near && k !== sec) { sec = k; body.append(el('h3', '', k)); }
      const c = el('div', 'bounty' + (running(b, now) ? ' on' : '')), left = leftOf(b), st = el('span', 'bst', left ? `剩 ${left}／${b.w} 份` : '已領完'); c.append(el('b', '', `擊殺 ${b.x} 個${b.y}，獎勵 ${b.z} 杯`), st);
      if (b.at > now) { const t = el('span', 'bst', `${until(b.at - now)}後開始`); t.dataset.at = String(b.at); c.append(t); }
      const got = Object.values(b.got ?? {}); if (got.length) c.append(el('p', 'hint', `已完成：${got.map((g) => g.n).join('、')}`));
      const pr = Object.entries(b.p ?? {}).filter(([pid, q]) => q.c > 0 && !b.got?.[pid]).sort((a, z) => z[1].c - a[1].c); if (pr.length) { const l = el('div', 'bprog'); for (const [pid, q] of pr) l.append(el('span', pid === me ? 'me' : '', `${q.n}（${q.c}/${b.x}）`)); c.append(l); }
      if (admin) c.append(btn('下架', 'btn small', () => void dropBounty(b.id).then(() => this.present()))); body.append(c);
    }
    body.append(el('p', 'hint', '單機、合作與真人對戰都算，AI 模式不算。合作時算給最後一擊的人，每人每個懸賞限領一份，獎勵直接加到對戰杯數。')); if (admin) body.append(this.form()); if (msg) body.append(el('p', 'note warn', msg)); const bar = el('div', 'bar'); bar.append(btn('關閉', 'btn primary', () => this.hide())); p.append(body, bar); this.root.replaceChildren(p);
  }
  private form(): HTMLElement {
    const f = el('div', 'fxform'), num = (label: string, v: number, unit: string): HTMLInputElement => { const r = el('label'), i = el('input', 'namein'); i.type = 'number'; i.value = String(v); i.addEventListener('keydown', (e) => e.stopPropagation()); r.append(el('span', '', label), i, el('span', '', unit)); f.append(r); return i; };
    f.append(el('h3', '', '新增懸賞')); const r = el('label'), y = el('select', 'pracn'); for (const n of [...BOSSES.map((b) => b.name), ...LEGENDS.map((l) => l.name)]) y.append(el('option', '', n)); r.append(el('span', '', '首領'), y); f.append(r);
    const x = num('擊殺數', 1, '個'), z = num('獎勵', 10, '杯'), w = num('份數', 1, '份'), h = num('多久後開始', 0, '小時'), m = num('', 0, '分');
    f.append(btn('發布懸賞', 'btn primary', () => { const b = { x: Number(x.value), y: y.value, z: Number(z.value), w: Number(w.value) }, d = Number(h.value) * 60 + Number(m.value), bad = bountyBad(b, d); if (bad) { this.draw(bad); return; } void postBounty(b, d).then((e) => this.present(e || '已發布。')); })); return f;
  }
}
/** 還能領或即將出現的懸賞編號 */
const live = (l: readonly BountyRow[]): string[] => l.filter((b) => leftOf(b) > 0).map((b) => b.id);
/** 標題用：目前的懸賞（含即將出現的） */
export async function bountyIds(): Promise<string[]> { return live((await fetchBounties()).rows); }
