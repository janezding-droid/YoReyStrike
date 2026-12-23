/** 自動切回 1 倍速的規則（純邏輯，不碰 DOM）：首領在場或低血量時降速，情況解除後恢復玩家原本的倍速。 */
export const AUTO_SPEED = { low: 0.5, safe: 0.7, hold: 5 };
export type SlowReason = 'boss' | 'low' | null;
export class AutoSpeed {
  /** 玩家自己選的倍速 */
  wish = 1;
  /** 首領在場、低血量兩種狀態 */
  boss = false; low = false;
  /** 情況解除前玩家手動改過倍速：尊重最新設定 */
  override = false;
  private okT = 0;
  constructor(public enabled = true) {}
  reset(): void { this.wish = 1; this.boss = this.low = this.override = false; this.okT = 0; }
  get reason(): SlowReason { return !this.enabled || this.override ? null : this.boss ? 'boss' : this.low ? 'low' : null; }
  get speed(): number { return this.reason ? 1 : this.wish; }
  /** 玩家手動設定 */
  set(n: number): void { this.wish = n; if (this.boss || this.low) this.override = true; }
  /** dt 為現實秒數（暫停不計） */
  update(dt: number, bosses: number, hp: number): void {
    this.boss = bosses > 0;
    if (hp <= AUTO_SPEED.low) { this.low = true; this.okT = 0; }
    else if (this.low) { this.okT = hp >= AUTO_SPEED.safe ? this.okT + dt : 0; if (this.okT > AUTO_SPEED.hold) this.low = false; }
    if (!this.boss && !this.low) this.override = false;
  }
}
