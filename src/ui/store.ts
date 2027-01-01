/** 本機紀錄（僅最佳成績、歷史、設定）；任何環境下存取失敗都靜默退化為記憶體。 */
import { DEFAULT_DIFFICULTY, DIFFICULTY_MAP, type DifficultyId } from '../config/difficulty';
import { HONOR, MIN_RUN } from '../config/balance';
import type { Settings } from './pauseCodexModal';
export interface RunRecord { time: number; level: number; kills: number; bosses: number; seed: number; diff?: DifficultyId }
interface Data { bests: Partial<Record<DifficultyId, RunRecord>>; diff?: DifficultyId; starter?: string; history: RunRecord[]; settings: Partial<Settings>; slain?: number[]; /** 各種符文石的戰報還要靜音幾局 */ mute?: number[]; vet?: boolean; /** 看過的懸賞編號、看過的公告時間 */ hunts?: string[]; notice?: number; /** 已看過或略過新手導引 */ guided?: boolean; /** AI 模式 */ ai?: boolean }
const KEY = 'yourui-tegong-v1';
export class Store {
  private d: Data = { bests: {}, history: [], settings: {} };
  constructor() { try { const s = localStorage.getItem(KEY); if (s) { const p = JSON.parse(s) as Partial<Data> & { best?: RunRecord }; this.d = { bests: p.bests ?? (p.best ? { ultra: p.best } : {}), diff: p.diff, starter: p.starter, guided: p.guided, vet: p.vet, history: Array.isArray(p.history) ? p.history : [], settings: p.settings ?? {}, slain: p.slain, mute: p.mute, ai: p.ai === true, hunts: p.hunts, notice: p.notice }; this.purge(); } } catch { /* 無儲存權限 */ } }
  /** 刪除未滿一分鐘的本機紀錄 */
  private purge(): void { const d = this.d, n = d.history.length; d.history = d.history.filter((r) => r.time >= MIN_RUN); let hit = d.history.length !== n; for (const k of Object.keys(d.bests) as DifficultyId[]) if ((d.bests[k]?.time ?? MIN_RUN) < MIN_RUN) { delete d.bests[k]; hit = true; } if (hit) this.save(); }
  private save(): void { try { localStorage.setItem(KEY, JSON.stringify(this.d)); } catch { /* 同上 */ } }
  /** 舊版紀錄沒有難度欄位，視為超地獄 */
  best(d: DifficultyId): RunRecord | null { return this.d.bests[d] ?? null; }
  get diff(): DifficultyId { return this.d.diff && DIFFICULTY_MAP[this.d.diff] ? this.d.diff : DEFAULT_DIFFICULTY; } set diff(d: DifficultyId) { this.d.diff = d; this.save(); }
  get ai(): boolean { return !!this.d.ai; } set ai(v: boolean) { this.d.ai = v; this.save(); }
  /** 實際開局用的難度：AI 模式固定，手動時的選擇不受影響 */
  get play(): DifficultyId { return this.ai ? HONOR.diff : this.diff; }
  /** 封神榜上有 10 分鐘以上的紀錄（查過一次就記住） */
  get vet(): boolean { return !!this.d.vet; } set vet(v: boolean) { this.d.vet = v; this.save(); }
  /** 看過懸賞清單；之後有沒看過的才再加驚嘆號 */
  seeHunts(ids: string[]): void { this.d.hunts = ids; this.save(); }
  newHunt(ids: readonly string[]): boolean { const s = new Set(this.d.hunts ?? []); return ids.some((i) => !s.has(i)); }
  get notice(): number { return this.d.notice ?? 0; } set notice(at: number) { this.d.notice = at; this.save(); }
  get guided(): boolean { return !!this.d.guided; } set guided(v: boolean) { this.d.guided = v; this.save(); }
  get starter(): string | undefined { return this.d.starter; } set starter(id: string | undefined) { this.d.starter = id; this.save(); }
  /** 各地方傳奇的累計擊敗次數：決定下次封印的是哪一位 */
  slain(n: number): number[] { const a = this.d.slain ?? []; return Array.from({ length: n }, (_, i) => a[i] ?? 0); }
  addSlain(i: number): void { const a = this.d.slain ?? []; for (let k = 0; k <= i; k++) a[k] ??= 0; a[i]++; this.d.slain = a; this.save(); }
  /** 開新局：回傳仍在靜音的符文石種類（位元），並各扣一局 */
  runeMask(): number { const m = this.d.mute ?? []; let b = 0; m.forEach((n, i) => { if (n > 0) { b |= 1 << i; m[i] = n - 1; } }); if (b) this.save(); return b; }
  muteRune(i: number, kinds: number): void { const m = (this.d.mute ??= []); for (let k = 0; k < kinds; k++) m[k] ??= 0; m[i] = 3; this.save(); }
  get history(): RunRecord[] { return this.d.history; } get settings(): Partial<Settings> { return this.d.settings; }
  setSettings(s: Settings): void { this.d.settings = { ...s }; this.save(); }
  /** 局還沒結束：只更新最佳成績，不寫入歷史 */
  touch(r: RunRecord): void { const k = r.diff ?? 'ultra', p = this.best(k); if (!p || r.time > p.time) { this.d.bests[k] = r; this.save(); } }
  record(r: RunRecord): { best: RunRecord | null; isBest: boolean } {
    const k = r.diff ?? 'ultra', prev = this.best(k), isBest = !prev || r.time > prev.time || (prev.seed === r.seed && r.time === prev.time); if (isBest) this.d.bests[k] = r;
    this.d.history = [r, ...this.d.history].slice(0, 12); this.save(); return { best: prev, isBest };
  }
}
