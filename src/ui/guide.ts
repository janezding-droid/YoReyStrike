/** 新手導引：在練習場裡一步一步操作。只改動自己的練習世界，不存檔、不計入紀錄。 */
import { BLINK } from '../config/balance';
import { GUIDE as G } from '../config/guide';
import { WEAPON_MAX } from '../config/weapons';
import type { Hazard, Telegraph } from '../sim/contracts';
import { createWorld } from '../sim/engine';
import { dropPickup } from '../sim/loot';
import { TAU } from '../sim/math';
import { findPassive, grantPassive, refreshStats } from '../sim/progression';
import { spawnBoss, spawnEnemy, spawnHazard, spawnTelegraph } from '../sim/spawn';
import type { World } from '../sim/world';
import { btn, el, Modal } from './dom';

const touch = (): boolean => matchMedia('(pointer:coarse)').matches;
export function guideWorld(): World {
  const w = createWorld(G.seed, 'knight_sword', 'normal'); w.cheats.noSpawn = true; w.cheats.last = true; w.stats.tainted = true;
  w.map.clearBox({ x: 0, y: 0, hw: G.clear, hh: G.clear }); return w;
}
interface Step { title: string; text: () => string; enter?(w: World): void; /** 回傳完成度 0～1 */ tick(w: World, dt: number): number; /** 需要完成幾次：在句尾顯示進度 */ goal?: number }
export class Guide {
  readonly root = el('div', 'guide'); private no = el('small'); private h = el('b'); private p = el('p'); private note = el('em');
  private i = -1; private rest = 0; private steps: Step[] = []; on = false;
  constructor(host: HTMLElement, private finish: (done: boolean) => void) {
    const head = el('div', 'ghead'); head.append(this.no, this.h, btn('跳過導引', 'btn small', () => this.finish(false))); this.root.append(head, this.p, this.note); this.root.hidden = true; host.append(this.root);
  }
  start(w: World): void { this.steps = script((t) => (this.note.textContent = t)); this.on = true; this.root.hidden = false; this.i = -1; this.next(w); }
  stop(): void { this.on = false; this.root.hidden = true; }
  /** 目前第幾步（測試用） */
  get step(): number { return this.i; }
  private next(w: World): void {
    this.i++; this.rest = 0; if (this.i >= this.steps.length) { this.finish(true); return; }
    const s = this.steps[this.i]; w.player.hp = w.player.stats.maxHp; this.no.textContent = `${this.i + 1}／${this.steps.length}`; this.h.textContent = s.title; this.p.textContent = s.text() + (s.goal ? `（0/${s.goal}）` : ''); this.note.textContent = ''; this.root.classList.remove('ok'); s.enter?.(w);
  }
  update(w: World, dt: number): void {
    if (!this.on) return; w.map.sites.length = 0; // 練習場不放封印地，避免誤踩壓力板放出地方傳奇
    const hide = w.phase !== 'playing'; if (this.root.hidden !== hide) this.root.hidden = hide; if (hide) return;
    if (this.rest > 0) { if ((this.rest -= dt) <= 0) this.next(w); return; }
    const k = Math.min(1, this.steps[this.i].tick(w, dt)), s = this.steps[this.i];
    if (s.goal) { const t = `${s.text()}（${Math.min(s.goal, Math.floor(k * s.goal + 1e-6))}/${s.goal}）`; if (this.p.textContent !== t) this.p.textContent = t; }
    if (k >= 1) { this.rest = G.rest; this.note.textContent = ''; this.root.classList.add('ok'); }
  }
}
const sweep = (w: World): void => { for (const e of w.enemies.live) e.alive = false; for (const s of w.shots.live) s.alive = false; for (const t of w.telegraphs.live) t.alive = false; for (const h of w.hazards.live) h.alive = false; };
const ring = (w: World, id: 'serf' | 'goblin', n: number, r: number): void => { for (let i = 0; i < n; i++) spawnEnemy(w, id, w.player.x + Math.cos((i / n) * TAU) * r, w.player.y + Math.sin((i / n) * TAU) * r); };
function script(say: (t: string) => void): Step[] {
  let base = 0, ok = 0, wait = 0, hurt = 0, t: Telegraph | null = null, h: Hazard | null = null;
  /** 紅圈與藍條共用：一次結束就判定有沒有受傷 */
  const judge = (w: World, over: boolean, bad: string): boolean => { if (!over) return false; if (w.stats.damageTaken > hurt) { say(bad); w.player.hp = w.player.stats.maxHp; } else { ok++; say(''); } wait = G.gap; return true; };
  return [
    { title: '武器會自動攻擊', goal: G.kills, text: () => `不用按攻擊，只需要${touch() ? '按著畫面拖動' : '用 WASD 或方向鍵'}即可移動角色，靠近敵人讓長劍殺死五個`,
      enter: (w) => { base = w.stats.kills; ring(w, 'serf', G.foes, 260); }, tick: (w) => { if (!w.enemies.count) ring(w, 'serf', G.foes, 260); return (w.stats.kills - base) / G.kills; } },
    { title: '紅色＝快離開', goal: G.need, text: () => '紅色範圍填滿就會爆炸，走出去就沒事',
      enter: (w) => { sweep(w); ok = 0; wait = 0.6; t = null; },
      tick: (w, dt) => { if (t) { if (judge(w, !t.alive || t.t >= t.dur, '被炸到了，看到紅圈就往外走。')) t = null; } else if ((wait -= dt) <= 0 && ok < G.need) { hurt = w.stats.damageTaken; w.player.iframe = 0; t = spawnTelegraph(w, 'circle', w.player.x, w.player.y, 0, G.red.r, 0, G.red.tele, G.red.dmg, null); } return ok / G.need; } },
    { title: '藍色＝站住別動', goal: G.need, text: () => `藍色攻擊只打正在移動的人，碰到你時放開${touch() ? '手指' : '按鍵'}站好`,
      enter: (w) => { sweep(w); ok = 0; wait = 1; h = null; },
      tick: (w, dt) => {
        if (h) { if (judge(w, !h.alive || h.x > w.player.x + 90, '你在動所以受傷了。藍色過來時停下來。')) { h.alive = false; h = null; } }
        else if ((wait -= dt) <= 0 && ok < G.need) { hurt = w.stats.damageTaken; w.player.blueT = 0; const B = G.blue; h = spawnHazard(w, 'bar', w.player.x - B.from, w.player.y, B.half, 9, B.dmg, null); if (h) { h.ang = Math.PI / 2; h.len = B.len; h.vx = B.speed; h.vy = 0; h.arm = B.arm; h.blue = true; } }
        return ok / G.need;
      } },
    { title: '閃現脫身', text: () => `被包圍時${touch() ? '按右下角的閃現' : '按空白鍵'}，往移動方向瞬移並震開敵人，最多存 ${BLINK.max} 次。碰到藍色攻擊時別用。`,
      enter: (w) => { sweep(w); w.player.blinkN = BLINK.max; ring(w, 'goblin', G.ring, G.ringR); }, tick: (w) => (w.player.blinkT > 0 ? 1 : 0) },
    { title: '寶箱與進化', text: () => '武器練到五級，再配上對應的被動，開寶箱就會進化成超武。條件已經湊齊，去撿寶箱。',
      enter: (w) => { sweep(w); wait = G.chestWait; const i = w.weapons[0], q = i.def.evo.passive; i.level = Math.max(i.level, WEAPON_MAX); if (q && !findPassive(w, q)) grantPassive(w, q); refreshStats(w); },
      tick: (w, dt) => { if (w.weapons[0].evolved) return 1; if ((wait -= dt) <= 0 && !w.pickups.live.some((p) => p.alive && p.kind === 'chest')) dropPickup(w, 'chest', w.player.x + (w.player.fx < 0 ? -230 : 230), w.player.y); return 0; } },
    { title: '打倒第一位首領', text: () => '首領每隔一段時間會出現，右上角有名字與出現倒數。',
      enter: (w) => { base = w.stats.bossKills; const e = spawnBoss(w, 0, w.player.x + 420, w.player.y - 60); if (e) e.hp = e.maxHp *= G.bossHp; ring(w, 'serf', G.bossMobs, 420); },
      tick: (w) => { if (w.stats.bossKills > base) return 1; const e = w.enemies.live.find((q) => q.role === 'boss'); if (!e) { const n = spawnBoss(w, 0, w.player.x + 420, w.player.y); if (n) n.hp = n.maxHp *= G.bossHp; return 0; } if (w.player.hp < w.player.stats.maxHp * 0.3) { w.player.hp = w.player.stats.maxHp; say('正式遊戲裡生命歸零就結束了，這裡先幫你補滿。'); } return Math.min(0.99, 1 - e.hp / e.maxHp); } },
  ];
}
/** 開場詢問與結束卡片 */
export class GuideCard extends Modal {
  constructor(host: HTMLElement) { super(host, 'confirm guidecard'); }
  private main: (() => void) | null = null;
  private card(title: string, body: HTMLElement[], a: [string, () => void], b: [string, () => void]): void {
    const p = el('div', 'panel narrow'), bar = el('div', 'bar'), go = (f: () => void) => (): void => { this.hide(); f(); }; this.main = go(a[1]); p.setAttribute('role', 'dialog'); bar.append(btn(b[0], 'btn', go(b[1])), btn(a[0], 'btn primary', this.main)); p.append(el('h2', '', title), ...body, bar); this.root.replaceChildren(p); this.show();
  }
  offer(yes: () => void, no: () => void): void { this.card('第一次玩？', [el('p', 'msg', '花一分多鐘走一遍新手導引，學會走位、躲招和進化。之後也能從標題畫面再看。')], ['開始導引', yes], ['直接開戰', no]); }
  end(done: boolean, play: () => void, home: () => void): void {
    const l = el('ul', 'gtips'); for (const [a, b] of [['難度', '先從「正常」開始。'], ['組合', '同一流派的武器湊越多，額外效果越強。'], ['符文石', '踩上去就會觸發，三種顏色效果不同。'], ['地方傳奇', '踩滿封印地的六塊壓力板才會放他出來，很強，準備好再踩。'], ['合作', '最多 10 人同一片戰場，人不夠可以加入人機。誰擊殺誰拿經驗，首領獎勵人人有份；隊友倒下就靠近 5 秒救他。'], ['對戰', '先清怪養成，時間到全員進決鬥場。對方的劍氣和箭都是真的，靠走位和閃現躲。'], ['看不懂時', '按「暫停」可以查圖鑑與名詞說明。']]) { const q = el('li'); q.append(el('b', '', a), el('span', '', b)); l.append(q); }
    this.card(done ? '導引完成！' : '已跳過導引', [el('p', 'msg', done ? '你已經會基本功了。正式開打前記住這幾點：' : '正式開打前記住這幾點：'), l], ['開始正式遊戲', play], ['回到標題', home]);
  }
  key(code: string): boolean { if (!this.open) return false; if (code === 'Enter' || code === 'NumpadEnter') this.main?.(); return true; }
}
