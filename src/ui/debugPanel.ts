/** 除錯面板：暱稱為「管理員」時，由暫停選單開啟。所有操作都會讓本局不列入紀錄。 */
import { RUNE_KINDS, RUNES } from '../config/biomes';
import { BOSSES, GREY, TWIN_PAIRS } from '../config/bosses';
import type { EnemyId } from '../config/enemies';
import { LEGENDS } from '../config/legends';
import { PASSIVES, PASSIVE_MAP, passiveCap, type PassiveId } from '../config/passives';
import { WEAPONS, WEAPON_MAP, WEAPON_MAX, type WeaponId } from '../config/weapons';
import { summonLegend } from '../sim/legends';
import { addXp, findPassive, findWeapon, grantPassive, grantWeapon, openChest, weaponName } from '../sim/progression';
import { breakRune } from '../sim/runes';
import { spawnBoss, spawnEnemy } from '../sim/spawn';
import { spawnTwins } from '../sim/twins';
import { jumpToMinute, pickSpawnPos, spawnPos } from '../sim/waveDirector';
import type { World } from '../sim/world';
import { btn, el, iconEl } from './dom';
import { schoolGroups } from './schoolUi';

export interface DebugState { scale: number; auto: boolean; perf: boolean; lod: number }
export interface DebugHooks { state: DebugState; /** 回到戰鬥並處理開箱、升級等面板 */ resume(): void }
const TWINS = new Set(TWIN_PAIRS.flat());
let weapon: WeaponId = 'knight_sword', passive: PassiveId = PASSIVES[0].id, note = '';

/** 首領清單：地方傳奇 → 有特殊機制（雙生、灰血）→ 一般 */
export function bossList(): { key: string; name: string; tag: string; kind: 'legend' | 'special' | 'normal'; i: number }[] {
  const b = BOSSES.map((x, i) => { const tag = [TWINS.has(x.id) ? '雙生' : '', GREY.ids.includes(x.id) ? '灰血' : ''].filter(Boolean).join('・'); return { key: x.id, name: x.name, tag, kind: tag ? ('special' as const) : ('normal' as const), i }; });
  return [...LEGENDS.map((x, i) => ({ key: x.id as string, name: x.name, tag: '地方傳奇', kind: 'legend' as const, i })), ...b.filter((x) => x.kind === 'special'), ...b.filter((x) => x.kind === 'normal')];
}
function summon(w: World, x: ReturnType<typeof bossList>[number]): string {
  if (x.kind === 'legend') return summonLegend(w, x.i) ? `${x.name} 已解封` : `${x.name} 已經在場上，或附近沒有空位`;
  const n = BOSSES.length, base = Math.floor(w.wave.bossOrder / n) * n, pair = TWIN_PAIRS.find((p) => p.includes(x.key));
  pickSpawnPos(w, 50); const px = spawnPos.x, py = spawnPos.y;
  if (pair) { const k = base + BOSSES.findIndex((b) => b.id === pair[0]); pickSpawnPos(w, 50); spawnTwins(w, k, px, py, spawnPos.x, spawnPos.y); return `雙生首領 ${pair.map((id) => BOSSES.find((b) => b.id === id)!.name).join('＆')} 降臨`; }
  spawnBoss(w, base + x.i, px, py); return `${x.name} 降臨`;
}
function evolveNow(w: World, id: WeaponId): void {
  const main = WEAPON_MAP[id].fusesInto ?? id, m = WEAPON_MAP[main]; if (findWeapon(w, main)?.evolved) return;
  const up = (k: WeaponId): void => { while ((findWeapon(w, k)?.level ?? 0) < WEAPON_MAX) grantWeapon(w, k); }; up(main);
  if (m.evo.partner) up(m.evo.partner); else if (m.evo.passive && !findPassive(w, m.evo.passive)) grantPassive(w, m.evo.passive);
  openChest(w, 1); // 走正式寶箱流程，驗證的是真實進化路徑
}
export function debugPanel(w: World, h: DebugHooks): HTMLElement {
  const S = h.state, box = el('div', 'dbgtab');
  const redraw = (): void => { const top = box.parentElement?.scrollTop ?? 0, n = debugPanel(w, h); box.replaceWith(n); if (n.parentElement) n.parentElement.scrollTop = top; };
  const act = (f: () => string | void) => (): void => { w.stats.tainted = true; note = f() ?? ''; redraw(); };
  /** 會跳出寶箱或升級畫面的操作：先回到戰鬥 */
  const go = (f: () => void) => (): void => { w.stats.tainted = true; note = ''; f(); h.resume(); };
  const sec = (t: string, ...x: HTMLElement[]): void => { box.append(el('h3', '', t), ...x); };
  const row = (...x: HTMLElement[]): HTMLElement => { const r = el('div', 'dbgrow'); r.append(...x); return r; };
  const seg = <T>(cur: T, opts: [T, string][], set: (v: T) => void): HTMLElement => { const g = el('div', 'seg'); for (const [v, n] of opts) g.append(btn(n, v === cur ? 'on' : '', act(() => set(v)))); return g; };
  box.append(el('p', 'note', note || '使用任何功能後，本局不會列入排行榜與統計。'));

  sec('遊戲速度與狀態', seg(S.scale, [[0.25, '0.25×'], [1, '1×'], [2, '2×'], [5, '5×'], [10, '10×']], (v) => { S.scale = v; }),
    row(btn('無敵', 'btn small' + (w.cheats.god ? ' on' : ''), act(() => { w.cheats.god = !w.cheats.god; })), btn('停止產怪', 'btn small' + (w.cheats.noSpawn ? ' on' : ''), act(() => { w.cheats.noSpawn = !w.cheats.noSpawn; })), btn('自動遊玩', 'btn small' + (S.auto ? ' on' : ''), act(() => { S.auto = !S.auto; })), btn('效能資訊', 'btn small' + (S.perf ? ' on' : ''), () => { S.perf = !S.perf; redraw(); })));

  const min = el('input', 'namein'); min.type = 'number'; min.min = '0'; min.value = String(Math.floor(w.time / 60) + 1); min.setAttribute('aria-label', '分鐘'); min.addEventListener('keydown', (e) => e.stopPropagation());
  sec('時間與成長', row(min, btn('跳到這一分鐘', 'btn small', act(() => { jumpToMinute(w, Number(min.value) || 0); return `已跳到 ${Number(min.value) || 0} 分`; })), btn('升 1 級', 'btn small', go(() => addXp(w, w.xpNext - w.xp))), ...([1, 3, 5] as const).map((n) => btn(`${n} 獎寶箱`, 'btn small', go(() => openChest(w, n))))));

  const cell = (id: string, name: string, on: boolean, lv: string, pick: () => void): HTMLElement => { const c = btn('', 'starter' + (on ? ' on' : ''), () => { pick(); redraw(); }); c.title = name; c.append(iconEl(id), el('b', '', name)); if (lv) c.append(el('em', '', lv)); return c; };
  // 武器：與開局選武相同的介面
  const gw = el('div', 'starters all'), o = findWeapon(w, weapon);
  gw.append(...schoolGroups(WEAPONS, (x) => x.id, (x) => cell(x.id, x.name, x.id === weapon, ((q) => (q ? `Lv.${q.level}` : ''))(findWeapon(w, x.id)), () => { weapon = x.id; })));
  sec('獲得武器', el('p', 'desc pickname', `${o ? `${weaponName(o)}　Lv.${o.level}` : `${WEAPON_MAP[weapon].name}　未持有`}`), el('p', 'desc', WEAPON_MAP[weapon].desc),
    row(btn(o ? '升 1 級' : '取得', 'btn small primary', act(() => { grantWeapon(w, weapon); })), btn('升 10 級', 'btn small', act(() => { for (let k = 0; k < 10; k++) grantWeapon(w, weapon); })), btn('直接進化', 'btn small', go(() => evolveNow(w, weapon)))), gw);

  const gp = el('div', 'starters all'), q = findPassive(w, passive);
  gp.append(...schoolGroups(PASSIVES, (x) => x.id, (x) => cell(x.id, x.name, x.id === passive, ((z) => (z ? `Lv.${z.level}` : ''))(findPassive(w, x.id)), () => { passive = x.id; })));
  sec('獲得被動', el('p', 'desc pickname', `${PASSIVE_MAP[passive].name}　${q ? `Lv.${q.level}` : '未持有'}`), el('p', 'desc', PASSIVE_MAP[passive].desc),
    row(btn(q ? '升 1 級' : '取得', 'btn small primary', act(() => { grantPassive(w, passive); })), btn('升 10 級', 'btn small', act(() => { for (let k = 0; k < 10; k++) grantPassive(w, passive); })), btn('升到上限', 'btn small', act(() => { const cap = Math.min(200, passiveCap(passive)); for (let k = 0; k < 200 && (findPassive(w, passive)?.level ?? 0) < cap; k++) grantPassive(w, passive); }))), gp);

  sec('符文石能力', row(...RUNE_KINDS.map((k, i) => { const b = btn(`${RUNES[k].name.replace('符文石', '')}：${RUNES[k].desc}`, 'btn small rune', act(() => { breakRune(w, { x: w.player.x, y: w.player.y, r: 20, hp: 1, broken: false, kind: 'shrine', bit: 0, flash: 0, v: i }); return `${RUNES[k].name} 已觸發`; })); b.style.setProperty('--dc', RUNES[k].color); return b; })));

  const list = bossList(), group = (kind: string): HTMLElement => row(...list.filter((x) => x.kind === kind).map((x) => btn(x.tag && kind === 'special' ? `${x.name}（${x.tag}）` : x.name, 'btn small', act(() => summon(w, x)))));
  sec('生成首領', el('p', 'hint', '地方傳奇'), group('legend'), el('p', 'hint', '有特殊機制的首領（雙生會兩位一起登場）'), group('special'), el('p', 'hint', '一般首領'), group('normal'),
    row(btn('場上首領剩半血', 'btn small', act(() => { for (const x of w.enemies.live) if (x.role === 'boss' && !x.phantom) x.hp = Math.min(x.hp, x.maxHp * 0.51); return '場上首領已降到半血'; }))));

  const mob = (n: number): string => { const ids: EnemyId[] = ['serf', 'goblin', 'shield', 'cavalry', 'archer', 'heavy']; for (let i = 0; i < n; i++) { pickSpawnPos(w, 20); const k = w.rng.range(0.45, 1); spawnEnemy(w, ids[w.rng.int(w.rng.chance(0.1) ? 6 : 5)], w.player.x + (spawnPos.x - w.player.x) * k, w.player.y + (spawnPos.y - w.player.y) * k); } return `已生成 ${n} 隻`; };
  sec('壓測', row(btn('+100 怪', 'btn small', act(() => mob(100))), btn('+500 怪', 'btn small', act(() => mob(500)))), seg(S.lod, [[-1, '畫質自動'], [0, '0'], [1, '1'], [2, '2'], [3, '3']], (v) => { S.lod = v; }));
  return box;
}
