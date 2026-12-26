/** 新手導引：在練習場裡一步一步操作。只改動自己的練習世界，不存檔、不計入紀錄。 */
import { BLINK } from '../config/balance';
import { GUIDE as G } from '../config/guide';
import { WEAPON_MAP, WEAPON_MAX } from '../config/weapons';
import type { Hazard, Telegraph } from '../sim/contracts';
import { createWorld } from '../sim/engine';
import { dropGem, dropPickup } from '../sim/loot';
import { TAU } from '../sim/math';
import { findPassive, grantPassive } from '../sim/progression';
import { spawnBoss, spawnEnemy, spawnHazard, spawnTelegraph } from '../sim/spawn';
import type { World } from '../sim/world';
import { btn, el, Modal } from './dom';

const touch = (): boolean => matchMedia('(pointer:coarse)').matches;
export function guideWorld(): World {
  const w = createWorld(G.seed, 'knight_sword', 'normal'); w.cheats.noSpawn = true; w.cheats.last = true; w.cheats.noXp = true; w.stats.tainted = true;
  w.map.clearBox({ x: 0, y: 0, hw: G.clear, hh: G.clear }); return w;
}
interface Step { title: string; text: () => string; enter?(w: World): void; /** 回傳完成度 0～1 */ tick(w: World, dt: number): number; count?: () => string }
export class Guide {
  readonly root = el('div', 'guide'); private no = el('small'); private h = el('b'); private p = el('p'); private bar = el('i'); private note = el('em');
  private i = -1; private rest = 0; private steps: Step[] = []; on = false;
  constructor(host: HTMLElement, private finish: (done: boolean) => void) {
    const head = el('div', 'ghead'), b = el('div', 'gbar'); head.append(this.no, this.h, btn('跳過導引', 'btn small', () => this.finish(false))); b.append(this.bar); this.root.append(head, this.p, b, this.note); this.root.hidden = true; host.append(this.root);
  }
  start(w: World): void { this.steps = script((t) => (this.note.textContent = t)); this.on = true; this.root.hidden = false; this.i = -1; this.next(w); }
  stop(): void { this.on = false; this.root.hidden = true; }
  /** 目前第幾步（測試用） */
  get step(): number { return this.i; }
  private next(w: World): void {
    this.i++; this.rest = 0; if (this.i >= this.steps.length) { this.finish(true); return; }
    const s = this.steps[this.i]; w.player.hp = w.player.stats.maxHp; this.no.textContent = `${this.i + 1}／${this.steps.length}`; this.h.textContent = s.title; this.p.textContent = s.text(); this.note.textContent = ''; this.bar.style.transform = 'scaleX(0)'; this.root.classList.remove('ok'); s.enter?.(w);
  }
  update(w: World, dt: number): void {
    if (!this.on) return; w.map.sites.length = 0; // 練習場不放封印地，避免誤踩壓力板放出地方傳奇
    const hide = w.phase !== 'playing'; if (this.root.hidden !== hide) this.root.hidden = hide; if (hide) return;
    if (this.rest > 0) { if ((this.rest -= dt) <= 0) this.next(w); return; }
    const k = Math.min(1, this.steps[this.i].tick(w, dt)); this.bar.style.transform = `scaleX(${k.toFixed(3)})`;
    if (k >= 1) { this.rest = G.rest; this.note.textContent = '做到了！'; this.root.classList.add('ok'); }
  }
}
const sweep = (w: World): void => { for (const e of w.enemies.live) e.alive = false; for (const s of w.shots.live) s.alive = false; for (const t of w.telegraphs.live) t.alive = false; for (const h of w.hazards.live) h.alive = false; };
const ring = (w: World, id: 'serf' | 'goblin', n: number, r: number): void => { for (let i = 0; i < n; i++) spawnEnemy(w, id, w.player.x + Math.cos((i / n) * TAU) * r, w.player.y + Math.sin((i / n) * TAU) * r); };
function script(say: (t: string) => void): Step[] {
  let x = 0, y = 0, walked = 0, base = 0, ok = 0, wait = 0, hurt = 0, t: Telegraph | null = null, h: Hazard | null = null;
  /** 紅圈與藍條共用：一次結束就判定有沒有受傷 */
  const judge = (w: World, over: boolean, bad: string): boolean => { if (!over) return false; if (w.stats.damageTaken > hurt) { say(bad); w.player.hp = w.player.stats.maxHp; } else { ok++; say(ok < G.need ? '很好，再一次！' : ''); } wait = G.gap; return true; };
  return [
    { title: '移動', text: () => (touch() ? (innerWidth >= innerHeight ? '按住畫面左半邊往任一方向拖，角色就會走。' : '按住畫面任何空白處往任一方向拖，角色就會走。') : '用 WASD 或方向鍵移動。'),
      enter: (w) => { x = w.player.x; y = w.player.y; walked = 0; }, tick: (w) => { walked += Math.hypot(w.player.x - x, w.player.y - y); x = w.player.x; y = w.player.y; return walked / G.move; } },
    { title: '武器會自動攻擊', text: () => `你不用按攻擊，只要走位。靠近敵人，讓長劍砍倒 ${G.kills} 個。`,
      enter: (w) => { base = w.stats.kills; ring(w, 'serf', G.foes, 260); }, tick: (w) => { if (!w.enemies.count) ring(w, 'serf', G.foes, 260); return (w.stats.kills - base) / G.kills; } },
    { title: '撿經驗、升級', text: () => '敵人會掉經驗晶石，走過去就會吸進來。撿滿後會跳出選牌，選一張喜歡的。',
      enter: (w) => { sweep(w); w.cheats.noXp = false; base = w.level; for (let i = 0; i < G.gems; i++) dropGem(w, w.player.x + Math.cos((i / G.gems) * TAU) * 190, w.player.y + Math.sin((i / G.gems) * TAU) * 190, (w.xpNext - w.xp) / (G.gems - 2)); },
      tick: (w) => { if (w.level > base) return 1; if (!w.gems.count) dropGem(w, w.player.x + 160, w.player.y, w.xpNext - w.xp + 0.1); return w.xp / w.xpNext; } },
    { title: '紅色＝快離開', text: () => `紅色範圍填滿就會爆炸，走出去就沒事。躲開 ${G.need} 次。`,
      enter: (w) => { sweep(w); w.cheats.noXp = true; ok = 0; wait = 0.6; t = null; },
      tick: (w, dt) => { if (t) { if (judge(w, !t.alive || t.t >= t.dur, '被炸到了，看到紅圈就往外走。')) t = null; } else if ((wait -= dt) <= 0 && ok < G.need) { hurt = w.stats.damageTaken; w.player.iframe = 0; t = spawnTelegraph(w, 'circle', w.player.x, w.player.y, 0, G.red.r, 0, G.red.tele, G.red.dmg, null); } return ok / G.need; } },
    { title: '藍色＝站住別動', text: () => `藍色攻擊只打正在移動的人。它碰到你的那一刻放開${touch() ? '手指' : '按鍵'}站好，撐過 ${G.need} 次。`,
      enter: (w) => { sweep(w); ok = 0; wait = 1; h = null; },
      tick: (w, dt) => {
        if (h) { if (judge(w, !h.alive || h.x > w.player.x + 90, '你在動所以受傷了。藍色過來時停下來。')) { h.alive = false; h = null; } }
        else if ((wait -= dt) <= 0 && ok < G.need) { hurt = w.stats.damageTaken; w.player.blueT = 0; const B = G.blue; h = spawnHazard(w, 'bar', w.player.x - B.from, w.player.y, B.half, 9, B.dmg, null); if (h) { h.ang = Math.PI / 2; h.len = B.len; h.vx = B.speed; h.vy = 0; h.arm = B.arm; h.blue = true; } }
        return ok / G.need;
      } },
    { title: '閃現脫身', text: () => `被包圍時${touch() ? '按右下角的閃現' : '按空白鍵'}，往移動方向瞬移並震開敵人。最多存 ${BLINK.max} 次。碰到藍色攻擊時別用，會吃滿傷害。`,
      enter: (w) => { sweep(w); w.player.blinkN = BLINK.max; ring(w, 'goblin', G.ring, G.ringR); }, tick: (w) => (w.player.blinkT > 0 ? 1 : 0) },
    { title: '寶箱與進化', text: () => { const d = WEAPON_MAP.knight_sword; return `武器練到 Lv.${WEAPON_MAX}，再配上對應的被動，開寶箱就會進化成超武。條件已經幫你湊齊，去撿寶箱。`.replace('武器', d.name); },
      enter: (w) => { sweep(w); const i = w.weapons[0], q = i.def.evo.passive; i.level = Math.max(i.level, WEAPON_MAX); if (q && !findPassive(w, q)) grantPassive(w, q); const near = w.player.fx < 0 ? -230 : 230; dropPickup(w, 'chest', w.player.x + near, w.player.y); },
      tick: (w) => { if (w.weapons[0].evolved) return 1; if (!w.pickups.live.some((p) => p.alive && p.kind === 'chest')) dropPickup(w, 'chest', w.player.x + 160, w.player.y); return 0; } },
    { title: '打倒第一位首領', text: () => '首領每隔一段時間會登場，右上角有名字與倒數。用剛進化的武器打倒他：紅色躲開，藍色站住。',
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
  offer(yes: () => void, no: () => void): void { this.card('第一次玩？', [el('p', 'msg', '花兩分鐘走一遍新手導引，學會走位、躲招和進化。之後也能從標題畫面再看。')], ['開始導引', yes], ['直接開戰', no]); }
  end(done: boolean, play: () => void, home: () => void): void {
    const l = el('ul', 'gtips'); for (const [a, b] of [['難度', '先從「正常」開始。'], ['組合', '同一流派的武器湊越多，額外效果越強。'], ['符文石', '踩上去就會觸發，四種顏色效果不同。'], ['地方傳奇', '踩滿封印地的六塊壓力板才會放他出來，很強，準備好再踩。'], ['合作', '2～4 人同一片戰場。誰擊殺誰拿經驗，首領獎勵人人有份；隊友倒下就靠近 5 秒救他。'], ['對戰', '先清怪養成，時間到全員進決鬥場。對方的劍氣和箭都是真的，靠走位和閃現躲。'], ['看不懂時', '按「暫停」可以查圖鑑與名詞說明。']]) { const q = el('li'); q.append(el('b', '', a), el('span', '', b)); l.append(q); }
    this.card(done ? '導引完成！' : '已跳過導引', [el('p', 'msg', done ? '你已經會基本功了。正式開打前記住這幾點：' : '正式開打前記住這幾點：'), l], ['開始正式遊戲', play], ['回到標題', home]);
  }
  key(code: string): boolean { if (!this.open) return false; if (code === 'Enter' || code === 'NumpadEnter') this.main?.(); return true; }
}
