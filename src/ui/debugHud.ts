/** F3 除錯與壓測面板。 */
import { POOL } from '../config/balance';
import { WEAPONS, WEAPON_MAX, type WeaponId } from '../config/weapons';
import type { Renderer } from '../render/renderer';
import type { EnemyId } from '../config/enemies';
import type { Engine } from '../sim/engine';
import { addXp, findWeapon, grantPassive, grantWeapon, openChest } from '../sim/progression';
import { spawnBoss, spawnEnemy } from '../sim/spawn';
import { jumpToMinute, pickSpawnPos, spawnPos } from '../sim/waveDirector';
import { btn, el } from './dom';

export class DebugHud {
  readonly root = el('div', 'debug'); scale = 1; auto = false;
  private out = el('pre'); private t = 0; private frames = 0; private fps = 0; private q0 = 0; private qps = 0; private ticks = 0; private sync: () => void = () => undefined;
  constructor(host: HTMLElement, private eng: () => Engine | null, private r: Renderer) {
    this.root.hidden = true; const row = (...b: HTMLElement[]): void => { const d = el('div', 'drw'); d.append(...b); this.root.append(d); };
    this.root.append(this.out);
    const spd = [0.25, 1, 2, 5, 10].map((s) => btn(`${s}x`, s === 1 ? 'on' : '', () => { this.scale = s; spd.forEach((b) => b.classList.toggle('on', b.textContent === `${s}x`)); }));
    const w = (f: (e: Engine) => void) => (): void => { const e = this.eng(); if (e && e.world.phase === 'playing') f(e); };
    const god = btn('無敵', '', () => { const e = this.eng(); if (e) god.classList.toggle('on', (e.world.cheats.god = !e.world.cheats.god)); }), bot = btn('自動遊玩', '', () => bot.classList.toggle('on', (this.auto = !this.auto)));
    const ns = btn('停止產怪', '', () => { const e = this.eng(); if (e) ns.classList.toggle('on', (e.world.cheats.noSpawn = !e.world.cheats.noSpawn)); });
    row(...spd); row(god, bot, ns);
    this.sync = (): void => { const c = this.eng()?.world.cheats; if (c) { god.classList.toggle('on', c.god); ns.classList.toggle('on', c.noSpawn); } };
    const mob = (n: number) => w((e) => { const ids: EnemyId[] = ['serf', 'goblin', 'shield', 'cavalry', 'archer', 'heavy'], W = e.world; for (let i = 0; i < n; i++) { pickSpawnPos(W, 20); const k = W.rng.range(0.45, 1); spawnEnemy(W, ids[W.rng.int(W.rng.chance(0.1) ? 6 : 5)], W.player.x + (spawnPos.x - W.player.x) * k, W.player.y + (spawnPos.y - W.player.y) * k); } });
    row(btn('+100 怪', '', mob(100)), btn('+500 怪', '', mob(500)), btn('生首領', '', w((e) => { const W = e.world; pickSpawnPos(W, 50); spawnBoss(W, W.wave.bossOrder++, spawnPos.x, spawnPos.y); })), btn('首領半血', '', w((e) => { for (const x of e.world.enemies.live) if (x.role === 'boss') x.hp = Math.min(x.hp, x.maxHp * 0.51); })));
    row(btn('升級', '', w((e) => addXp(e.world, e.world.xpNext - e.world.xp))), btn('1 獎', '', w((e) => openChest(e.world, 1))), btn('3 獎', '', w((e) => openChest(e.world, 3))), btn('5 獎', '', w((e) => openChest(e.world, 5))));
    const min = el('input'); min.type = 'number'; min.value = '12'; min.min = '0'; min.addEventListener('keydown', (e) => e.stopPropagation()); row(el('span', '', '跳至分鐘'), min, btn('跳轉', '', w((e) => jumpToMinute(e.world, Number(min.value) || 0))));
    const sel = el('select'); for (const d of WEAPONS) { const o = el('option', '', d.name); o.value = d.id; sel.append(o); }
    row(sel, btn('取得／升級', '', w((e) => grantWeapon(e.world, sel.value as WeaponId))), btn('直接超武', '', w((e) => this.evo(e, sel.value as WeaponId))));
    row(btn('LOD 自動', 'on', () => (this.r.lod.forced = -1)), ...[0, 1, 2, 3].map((n) => btn(String(n), '', () => (this.r.lod.forced = n))));
    this.root.addEventListener('click', () => { const e = this.eng(); if (e) e.world.stats.tainted = true; }, { capture: true });
    host.append(this.root);
  }
  /** 補齊配方後走正式寶箱流程，確保驗證的是真實進化路徑 */
  private evo(e: Engine, id: WeaponId): void {
    const W = e.world, d = WEAPONS.find((x) => x.id === id)!, main = d.fusesInto ?? id, m = WEAPONS.find((x) => x.id === main)!;
    if (findWeapon(W, main)?.evolved) return;
    const up = (k: WeaponId): void => { while ((findWeapon(W, k)?.level ?? 0) < WEAPON_MAX) grantWeapon(W, k); }; up(main);
    if (m.evo.partner) up(m.evo.partner); else if (m.evo.passive && !W.passives.some((p) => p.id === m.evo.passive)) grantPassive(W, m.evo.passive);
    openChest(W, 1);
  }
  toggle(): void { this.root.hidden = !this.root.hidden; }
  update(dt: number): void {
    this.frames++; this.t += dt; const e = this.eng(); if (e) this.ticks += e.ticks;
    if (this.t < 0.25) return;
    this.fps = this.frames / this.t; this.frames = 0; this.t = 0;
    if (this.root.hidden || !e) return;
    this.sync();
    const w = e.world, q = w.grid.queries + w.gemGrid.queries + w.shotGrid.queries; this.qps = this.ticks ? (q - this.q0) / this.ticks : 0; this.q0 = q; this.ticks = 0;
    const u = (p: { count: number; peak: number }, c: number): string => `${p.count}/${c}（峰 ${p.peak}）`;
    this.out.textContent = [`FPS ${this.fps.toFixed(0)}　模擬 ${e.simMs.toFixed(2)}ms　渲染 ${this.r.renderMs.toFixed(2)}ms`, `LOD ${this.r.lod.level}（${this.r.lod.avg.toFixed(1)}ms）　密度 x${(1 + w.wave.density).toFixed(2)}　倍速 ${this.scale}x`, `敵人 ${u(w.enemies, POOL.enemies)}`, `投射物 ${u(w.projectiles, POOL.projectiles)}　區域 ${u(w.zones, POOL.zones)}`, `敵彈 ${u(w.shots, POOL.shots)}　預警 ${w.telegraphs.count}`, `寶石 ${u(w.gems, POOL.gems)}　合併 ${w.stats.gemMerges}`, `粒子 ${this.r.fx.liveParticles}/${POOL.particles}　區塊 ${w.map.size}　繪製 ${this.r.drawn}`, `網格查詢 ${this.qps.toFixed(0)}/tick　事件丟棄 ${w.evDropped}`, `畫布重建 ${this.r.restores}　繪製錯誤 ${this.r.drawErrors}`, `種子 ${w.seed}　座標 ${w.player.x.toFixed(0)},${w.player.y.toFixed(0)}`].join('\n');
  }
}
