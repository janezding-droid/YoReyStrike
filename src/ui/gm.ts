/** 管理員互動的執行端（在對方的遊戲裡跑）與除錯分頁的線上玩家面板。 */
import type { EnemyId } from '../config/enemies';
import { WEAPON_MAP, type WeaponId } from '../config/weapons';
import { TAU } from '../sim/math';
import { blink } from '../sim/movement';
import { spawnEnemy } from '../sim/spawn';
import { loadParse } from '../sim/pvpRules';
import { heal } from '../sim/combat';
import { pickSpawnPos, spawnPos } from '../sim/waveDirector';
import type { World } from '../sim/world';
import { fetchOnline, gmTarget, SEALED, sendGm, type GmCmd, type OnlineRow } from '../net/online';
import { bossList, summon } from './debugPanel';
import { btn, clock, el, iconEl } from './dom';

export function mob(w: World, n: number): void { const ids: EnemyId[] = ['serf', 'goblin', 'shield', 'cavalry', 'archer', 'heavy']; for (let i = 0; i < n; i++) { pickSpawnPos(w, 20); const k = w.rng.range(0.45, 1); spawnEnemy(w, ids[w.rng.int(w.rng.chance(0.1) ? 6 : 5)], w.player.x + (spawnPos.x - w.player.x) * k, w.player.y + (spawnPos.y - w.player.y) * k); } }
/** 套用一則指令。只作用在單機局；效果直接呈現，不發出戰報，該局不列入排行榜 */
export function applyGm(w: World, c: GmCmd, setSpeed: (v: number) => void): void {
  if (w.pvp || w.coop || w.phase === 'gameover') return; w.stats.tainted = true; const n0 = w.evN, p = w.player, v = Number(c.v);
  if (c.a === 'mob') mob(w, Math.min(500, Math.max(0, v))); else if (c.a === 'boss' || c.a === 'legend') { const x = bossList().find((q) => q.key === String(c.v)); if (x) summon(w, x); }
  else if (c.a === 'blink') { const a = Math.random() * TAU; p.blinkN++; if (!blink(w, Math.cos(a), Math.sin(a))) p.blinkN--; }
  else if (c.a === 'speed') setSpeed(Math.max(0, Math.min(5, Math.round(v * 4) / 4)));
  else if (c.a === 'seal') { const i = w.weapons.find((q) => q.id === c.v); if (i) i.offUntil = (i.offUntil ?? 0) >= SEALED ? 0 : SEALED; }
  else if (c.a === 'last') w.cheats.last = v > 0; else if (c.a === 'bosslock') w.cheats.bossLock = v > 0; else if (c.a === 'heal') heal(w, p.stats.maxHp * 0.3); else if (c.a === 'plague') p.plagueT = Math.max(p.plagueT, 10);
  for (let i = n0; i < w.evN; i++) if (['bossSpawn', 'plague', 'toast', 'legendWake'].includes(w.events[i].type)) w.events[i].type = 'dash';
}
let sel = '';
/** 線上玩家清單：所有人可看狀態；開放互動的「定逾」才有操作按鈕 */
export function onlinePanel(): HTMLElement {
  const box = el('div', 'gm'), list = el('div', 'gmlist'), note = el('p', 'hint', '讀取中…'); let timer = 0;
  const draw = (rows: (OnlineRow & { pid: string })[] | null): void => {
    if (!rows) { note.textContent = '暫時連不上雲端。'; return; } note.textContent = rows.length ? `${rows.length} 人在線。只有名字含「定逾」、且本人在設定開啟「允許管理員互動」的玩家可以操作。` : '目前沒有其他人在線。';
    list.replaceChildren(...rows.map((r) => {
      const c = el('div', 'gmrow' + (r.gm ? ' can' : '')), h = btn('', 'gmhead', () => { sel = sel === r.pid ? '' : r.pid; draw(rows); }), g = loadParse(r.g), off = new Set((r.off ?? '').split(',')); h.append(el('b', '', r.name), el('span', '', `${r.mode}・${r.diff}　${clock(r.t)}　Lv.${r.lv}　生命 ${r.hp}／${r.mhp}　擊殺 ${r.k}`)); c.append(h);
      const icons = (l: typeof g.w, seal: boolean): HTMLElement => { const d = el('div', 'slots'); for (const x of l) { const can = seal && !!r.gm && gmTarget(r.name) && sel === r.pid, q = el(can ? 'button' : 'div', 'slot' + (x.evo ? ' evo' : '') + (off.has(x.id) ? ' off' : '')); q.append(iconEl(x.id, x.evo), el('em', '', String(x.lv))); if (can) q.addEventListener('click', () => { q.classList.toggle('off'); void sendGm(r, 'seal', x.id); }); d.append(q); } return d; };
      c.append(icons(g.w, true), icons(g.p, false)); if (sel !== r.pid) return c;
      if (!r.gm || !gmTarget(r.name)) { c.append(el('p', 'hint', gmTarget(r.name) ? '對方尚未開啟「允許管理員互動」。' : '這位玩家只能檢視。')); return c; }
      const go = (t: string, a: GmCmd['a'], v: number | string): HTMLButtonElement => { const b = btn(t, 'btn small', () => { b.disabled = true; void sendGm(r, a, v).then((ok) => { b.disabled = false; if (!ok) note.textContent = '送出失敗，請再試一次。'; }); }); return b; }, row = (...x: HTMLElement[]): HTMLElement => { const d = el('div', 'dbgrow'); d.append(...x); return d; };
      const pick = el('select', 'namein'); pick.setAttribute('aria-label', '首領'); for (const b of bossList()) { const o = el('option', '', `${b.kind === 'legend' ? '傳奇　' : ''}${b.name}`); o.value = b.key; pick.append(o); }
      const sp = el('select', 'namein'); sp.setAttribute('aria-label', '倍速'); for (let i = 0; i <= 12; i++) { const o = el('option', '', i ? `${i / 4}×` : '恢復正常'); o.value = String(i / 4); if (r.sp === i / 4) o.selected = true; sp.append(o); }
      const st = el('dl', 'stats'); for (const [a, b] of Object.entries(r.st ?? {})) { const q = el('div'); q.append(el('dt', '', a), el('dd', '', b)); st.append(q); }
      c.append(st, row(go('+100 怪', 'mob', 100), go('+500 怪', 'mob', 500), go('隨機閃現', 'blink', 1), go('治療 30%', 'heal', 1), go('瘟疫 10 秒', 'plague', 1), go('鎖血 1 滴', 'last', 1), go('解除鎖血', 'last', 0), go('Boss 鎖血', 'bosslock', 1), go('解除 Boss 鎖血', 'bosslock', 0)), row(pick, btn('生成首領', 'btn small', () => void sendGm(r, bossList().find((b) => b.key === pick.value)?.kind === 'legend' ? 'legend' : 'boss', pick.value)), sp, btn('套用倍速', 'btn small', () => void sendGm(r, 'speed', sp.value))), el('p', 'hint', `點武器圖示可暫時封印或解除（${g.w.map((x) => WEAPON_MAP[x.id as WeaponId]?.name).filter(Boolean).join('、')}）。約 2 秒後生效。`)); return c;
    }));
  };
  const load = (): void => { void fetchOnline().then((r) => { if (document.activeElement instanceof HTMLSelectElement && box.contains(document.activeElement)) return; draw(r); }); };
  load(); timer = window.setInterval(() => { if (!box.isConnected) { clearInterval(timer); return; } load(); }, 4000); box.append(note, list); return box;
}
