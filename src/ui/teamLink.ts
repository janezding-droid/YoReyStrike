/** NvN 發育：把對戰房當成「只有自己這一隊」的合作房，讓合作模式的同步直接沿用。 */
import type { CoopLink, CoopRoom, CoopSnap } from '../net/coop';
import type { PvpLink } from '../net/pvp';
import type { MeshHooks } from '../net/rtc';
import { sidesOf, teamOf } from '../sim/pvpRules';

export class TeamLink implements CoopLink {
  readonly cid = 'team'; hooks: MeshHooks | null = null;
  constructor(readonly net: PvpLink) { if (net.wire) net.wire.hooks = { state: (i, d) => { if (this.ours(i)) this.hooks?.state(i, d); }, event: (i, d) => { if (this.ours(i)) this.hooks?.event(i, d); }, link: (i, on) => { if (this.ours(i)) this.hooks?.link?.(i, on); } }; }
  private ours(i: number): boolean { const d = this.net.data; return teamOf(d, i) === teamOf(d, this.net.side); }
  get side(): number { return this.net.side; }
  get data(): CoopRoom {
    const d = this.net.data, u: CoopRoom['u'] = {}, s: Record<string, CoopSnap> = {}, q: NonNullable<CoopRoom['q']> = {};
    for (const i of sidesOf(d)) {
      if (!this.ours(i) || !d.u[i]) continue; const x = d.s?.[i]; u[i] = { pid: d.u[i].pid, name: d.u[i].name, starter: d.u[i].starter, ...(d.u[i].bot ? { bot: 1 as const } : {}) };
      if (x && x.cn < 0) s[i] = { x: x.x, y: x.y, hp: x.hp / 100, lv: x.lv, k: x.k, t: 0, bk: 0, dn: x.dead, down: false, hold: false, at: x.at }; if (d.q?.[i]) q[i] = { t: 0, lv: x?.lv ?? 1, k: x?.k ?? 0, bk: 0, dps: 0, at: 0 };
    }
    return { kind: 'coop', state: 'coop', cid: 'team', code: this.net.code, seed: d.seed, diff: 'ultra', build: d.build, created: d.created, u, s, q };
  }
  now(): number { return this.net.now(); }
  send(): void { /* 對戰狀態已含存活訊號 */ } async over(): Promise<void> { /* 由對戰流程結束 */ } bye(): void { /* 同上 */ } close(): void { if (this.net.wire) this.net.wire.hooks = null; }
  tick(): void { this.net.wire?.tick(); }
  linked(i: number): boolean { return this.net.wire?.linked(i) ?? false; }
  state(to: number, d: ArrayBuffer | string): void { this.net.wire?.state(to, d); }
  relay(d: string): boolean { return this.net.wire?.relay(d) ?? false; }
  event(d: unknown, to: number): void { this.net.wire?.event(d, to); }
  talk(on: boolean): Promise<string> { return this.net.wire?.talk(on) ?? Promise.resolve('隊友都是人機'); }
  get talking(): boolean { return this.net.wire?.talking ?? false; }
}
