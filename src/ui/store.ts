/** 本機紀錄（僅最佳成績、歷史、設定）；任何環境下存取失敗都靜默退化為記憶體。 */
import type { Settings } from './pauseCodexModal';
export interface RunRecord { time: number; level: number; kills: number; bosses: number; score: number; seed: number }
interface Data { best: RunRecord | null; history: RunRecord[]; settings: Partial<Settings> }
const KEY = 'yourui-tegong-v1';
export class Store {
  private d: Data = { best: null, history: [], settings: {} };
  constructor() { try { const s = localStorage.getItem(KEY); if (s) { const p = JSON.parse(s) as Partial<Data>; this.d = { best: p.best ?? null, history: Array.isArray(p.history) ? p.history : [], settings: p.settings ?? {} }; } } catch { /* 無儲存權限 */ } }
  private save(): void { try { localStorage.setItem(KEY, JSON.stringify(this.d)); } catch { /* 同上 */ } }
  get best(): RunRecord | null { return this.d.best; } get history(): RunRecord[] { return this.d.history; } get settings(): Partial<Settings> { return this.d.settings; }
  setSettings(s: Settings): void { this.d.settings = { ...s }; this.save(); }
  record(r: RunRecord): { best: RunRecord | null; isBest: boolean } {
    const prev = this.d.best, isBest = !prev || r.time > prev.time; if (isBest) this.d.best = r;
    this.d.history = [r, ...this.d.history].slice(0, 12); this.save(); return { best: prev, isBest };
  }
}
