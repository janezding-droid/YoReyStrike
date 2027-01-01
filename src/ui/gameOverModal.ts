/** 標題畫面與陣亡戰報。 */
import { shareButton } from './share';
import { soloRuns, type Slot } from './runSave';
import { BOSSES } from '../config/bosses';
import { HONOR } from '../config/balance';
import { DIFFICULTIES, DIFFICULTY_MAP, type DifficultyId } from '../config/difficulty';
import { STARTERS, WEAPONS, WEAPON_MAP, type WeaponId } from '../config/weapons';
import type { OnlineMode } from './onlineModal';
import { ADMIN, isPass, profile, seedCode, setName, setSeedCode } from '../net/cloud';
import { short } from '../render/fxRenderer';
import { fightOf } from '../sim/loot';
import { damageRows } from '../sim/progression';
import { subTabs } from './pauseCodexModal';
import type { World } from '../sim/world';
import type { RunRecord, Store } from './store';
import { glossary } from './glossary';
import { schoolOf } from '../config/schools';
import { schoolGroups } from './schoolUi';
import { btn, clock, el, iconEl, Modal } from './dom';

export const AI_NOTE = `如果要使用外接 AI 自動遊玩，請使用此模式。難度固定為超地獄，不能合作，可以對戰。擊敗 ${HONOR.need} 才會列入榮譽榜；每一局都只計入數據總覽的「AI」分頁。按「手動」就會恢復原本的設定。`;
export class GameOverModal extends Modal {
  constructor(host: HTMLElement, private again: (seed?: number) => void, private title: () => void) { super(host, 'over'); }
  /** AI 模式沒撐到門檻：只有兩行大字 */
  shame(): void {
    const p = el('div', 'panel narrow shame'), bar = el('div', 'bar'); bar.append(btn('再戰一場', 'btn primary', () => this.again()), btn('回到標題', 'btn', () => this.title()));
    p.append(el('h2', '', '戰死沙場'), el('h2', '', '你超菜'), bar); this.root.replaceChildren(p); this.show();
  }
  /** 合作：全隊統計取代單人戰報，仍可看自己的武器傷害 */
  coop(w: World, stats: HTMLElement[]): void { this.present(w, { best: null, isBest: false }, stats); }
  present(w: World, rec: { best: RunRecord | null; isBest: boolean }, team?: HTMLElement[]): void {
    const s = w.stats, p = el('div', 'panel wide'), head = el('header');
    head.append(el('h2', '', w.coop?.won ? '成功通關' : w.stats.endedEarly ? '提早結算' : '戰死沙場'), el('p', '', s.ai ? '已列入榮譽榜' : rec.isBest ? `${w.diff.name}新紀錄！` : rec.best ? `${w.diff.name}最佳：${clock(rec.best.time)}，擊殺 ${rec.best.kills.toLocaleString()}` : ''));
    const dl = el('dl', 'stats'), rows: [string, string][] = [['難度', w.diff.name], ['存活時間', clock(w.time)], ['等級', String(w.level)], ...(s.endedEarly ? [] : [['擊殺者', s.killer || '—'] as [string, string]]), ['擊殺總數', s.kills.toLocaleString()], ['擊破首領', String(s.bossKills)], ['最高階舊王', s.topEx >= 0 ? BOSSES[s.topEx % BOSSES.length].name : '無'], ['開啟寶箱', String(s.chests)]];
    for (const [a, b] of rows) { const r = el('div'); r.append(el('dt', '', a), el('dd', '', b)); dl.append(r); }
    // 出傷分頁：全部／對王／最後一個王
    const rowsD = damageRows(w), live = w.enemies.live.filter((e) => e.role === 'boss' && e.bossRt && e.rival < 0 && !e.phantom && !e.tide && Object.keys(e.bossRt.by).length).sort((a, b) => (b.bossRt!.at ?? 0) - (a.bossRt!.at ?? 0))[0], lb = live ? fightOf(w, live) : w.lastBoss, dbox = el('div');
    const draw = (tab: 'all' | 'boss' | 'last'): void => {
      const val = (r: (typeof rowsD)[number]): number => (tab === 'all' ? r.dmg : tab === 'boss' ? r.bossDmg : r.loan ? 0 : lb?.by[r.id] ?? 0), sec = tab === 'all' ? w.time : tab === 'boss' ? s.bossTime : lb?.sec ?? 1;
      const rs = rowsD.filter((r) => val(r) > 0).sort((a, b) => val(b) - val(a)), sum = rs.reduce((a, r) => a + val(r), 0), top = rs[0] ? val(rs[0]) : 1, tb = el('div', 'dmg');
      for (const r of rs) { const v = val(r), q = el('div', 'drow'), bar = el('div', 'dbar'), f = el('i'); f.style.transform = `scaleX(${(v / top).toFixed(3)})`; bar.append(f); const mid = el('div', 'dmid'), l = el('div', 'dl'); l.append(el('b', '', r.name), el('span', '', `${short(v)}　${((v / sum) * 100).toFixed(1)}%　DPS ${short(v / Math.max(1, sec))}`)); mid.append(l, bar); q.append(iconEl(r.id, r.evolved), mid); tb.append(q); }
      const title = tab === 'all' ? '總 DPS' : tab === 'boss' ? '對王 DPS' : `對 ${lb?.name ?? '—'} DPS`;
      dbox.replaceChildren(subTabs(tab, [['all', '全部出傷'], ['boss', '對王的 DPS'], ['last', '最後一個王']], draw), el('p', 'note', sum ? `${title} ${short(sum / Math.max(1, sec))}　傷害 ${short(sum)}　${tab === 'all' ? '存活' : '交戰'} ${clock(sec)}` : tab === 'all' ? '沒有造成傷害。' : '這局還沒有和首領交手。'), tb);
    }; draw('all');
    const body = el('div', 'body'); if (team) body.append(...team); else body.append(dl); if (s.defeated.length) body.append(el('h3', '', '擊破首領'), el('p', 'names', s.defeated.join('、'))); body.append(el('h3', '', team ? '我的武器傷害' : '武器傷害'), dbox);
    const seed = el('div', 'seedrow'), cp = btn('複製種子碼', 'btn small', () => { void navigator.clipboard?.writeText(String(w.seed)).then(() => (cp.textContent = '已複製')).catch(() => (cp.textContent = String(w.seed))); }); seed.append(el('span', '', `種子碼 ${w.seed}`), cp); body.append(seed);
    const bar = el('div', 'bar'); bar.append(btn('再戰一場', 'btn primary', () => this.again()), ...(team ? [] : [btn('同種子重玩', 'btn', () => this.again(w.seed))]), btn('回到標題', 'btn', () => this.title()));
    p.append(head, body, bar); this.root.replaceChildren(p); this.show();
  }
}
export class TitleModal extends Modal {
  private pick: WeaponId = STARTERS[0]; private picked = false;
  constructor(host: HTMLElement, private store: Store, private diag: () => void, private start: (w: WeaponId, seed: string, d: DifficultyId) => void, private resume: (s: Slot) => void, private cloud: (t: 'board' | 'stats') => void, private feedback: () => void, private pvp: () => void, private coop: () => void, private guide: () => void, private aiNote: () => void, private online: (m: OnlineMode) => void, private extra: { fx(): void; bounty(): void; rooms(): void; notice(): void }) { super(host, 'title'); }
  private huntB: HTMLElement | null = null; private roomB: HTMLElement | null = null; private playB: HTMLElement | null = null; private guideB: HTMLElement | null = null; private noteB: HTMLElement | null = null; private eye: HTMLElement | null = null; private seen = false; private has = { rooms: false, bounty: false, play: false, notice: false };
  /** 有人在玩合作才出現「在線合作」；有人在打 AI 模式或對戰才出現「觀戰」；懸賞與公告有沒看過的內容時加上驚嘆號 */
  live(v: Partial<{ rooms: boolean; bounty: boolean; play: boolean; notice: boolean }>): void { const { rooms, bounty, play, notice } = (this.has = { ...this.has, ...v }); if (this.playB) this.playB.hidden = !play; if (this.roomB) this.roomB.hidden = !rooms; if (this.huntB) { this.huntB.textContent = bounty ? '懸賞！' : '懸賞'; } if (this.noteB) this.noteB.textContent = notice ? '公告！' : '公告'; }
  /** 正在被觀看：歷史紀錄旁的簡筆眼睛 */
  watched(on: boolean): void { this.seen = on; if (this.eye) this.eye.hidden = !on; }
  /** 撐過 10 分鐘的老玩家：新手導引改放在暫停的設定裡 */
  veteran(): void { if (this.guideB) this.guideB.hidden = this.store.vet; }
  present(keepSeed = ''): void {
    // 老玩家沿用上次的武器；完全沒有紀錄的新玩家預設騎士長劍
    if (!this.picked) { this.picked = true; const s = this.store.starter as WeaponId | undefined, old = this.store.history.length > 0 || DIFFICULTIES.some((d) => this.store.best(d.id)) || soloRuns().length > 0; if (old && s && WEAPON_MAP[s]) this.pick = s; else this.store.starter = this.pick; }
    const p = el('div', 'titlebox'), h = el('h1'); h.append(el('span', '', '右鋭'), el('span', '', '特攻'));
    // 暱稱：封神榜與對決顯示用，放在首頁最上方
    const who = el('label', 'who title-who'), name = el('input', 'namein'); name.maxLength = 16; name.placeholder = '輸入暱稱（所有模式共用）'; name.value = profile().name; name.setAttribute('aria-label', '暱稱');
    const ok = el('span', 'saved', '');
    name.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') name.blur(); });
    name.addEventListener('change', () => { name.value = setName(name.value).name; ok.textContent = name.value ? '已儲存' : ''; });
    who.append(el('span', '', '暱稱'), name, ok);
    // 起始武器：全部武器可選
    const cards = el('div', 'starters all');
    cards.append(...schoolGroups(WEAPONS, (x) => x.id, (x) => { const c = btn('', 'starter' + (x.id === this.pick ? ' on' : ''), () => { this.pick = x.id; this.store.starter = x.id; still(c, sync); }); c.dataset.w = x.id; c.title = x.name; c.append(iconEl(x.id), el('b', '', x.name)); return c; }));
    const go = btn('開戰', 'btn primary big', () => { const v = seed.value.trim(); if (!isPass(v)) setSeedCode(''); this.start(this.pick, v, this.store.diff); }), seed = el('input', 'seedin'); seed.placeholder = '種子碼（選填）'; seed.setAttribute('aria-label', '種子碼'); seed.maxLength = 24; if (keepSeed) setSeedCode(keepSeed); seed.value = seedCode(); seed.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') go.click(); });
    const see = btn('在線玩家', 'btn small', () => this.online(seed.value.trim() === ADMIN ? 'all' : 'plan')), seedRow = el('div', 'seedline'), peep = (): void => { const v = seed.value.trim(); see.hidden = !isPass(v); }; seedRow.append(seed); seed.addEventListener('input', () => { setSeedCode(seed.value); peep(); }); peep();
    const dr = el('div', 'diffs'); for (const x of DIFFICULTIES) { const q = btn(x.name, 'dbtn', () => { if (this.store.ai) return; this.store.diff = x.id; still(q, sync); }); q.dataset.d = x.id; q.style.setProperty('--dc', x.color); dr.append(q); }
    const best = el('p', 'best'), pd = el('span', 'pickdesc'), dd = el('p', 'desc dd');
    // AI 模式：難度鎖定、不能合作；再按一次回到原本的手動設定
    const ai = btn('', 'btn small aibtn', () => { this.store.ai = !this.store.ai; sync(); if (this.store.ai) this.aiNote(); }), duo = btn('合作', 'btn big coop', () => this.coop());
    // 換武器或難度只更新文字與外框，不重建畫面：捲動位置、種子碼與宣傳語都不動
    const sync = (): void => {
      const on = this.store.ai, diff = this.store.play, b = on ? null : this.store.best(diff); ai.textContent = on ? '手動' : 'AI'; ai.classList.toggle('on', on); ai.setAttribute('aria-label', on ? '恢復手動模式' : '切換到 AI 模式'); duo.disabled = on; for (const q of dr.children) (q as HTMLButtonElement).disabled = on && (q as HTMLElement).dataset.d !== diff; for (const c of cards.querySelectorAll<HTMLElement>('.starter')) c.classList.toggle('on', c.dataset.w === this.pick); for (const q of dr.children) q.classList.toggle('on', (q as HTMLElement).dataset.d === diff);
      best.textContent = b ? `${DIFFICULTY_MAP[diff].name}最佳 ${clock(b.time)}　Lv.${b.level}　擊殺 ${b.kills.toLocaleString()}` : on ? `AI 模式：擊敗 ${HONOR.need} 才列入榮譽榜。` : '擊敗曾逼你逃命的王，再看著他們淪為雜兵。';
      // 介紹只出現在目前所選武器的流派標題旁
      pd.replaceChildren(el('b', '', WEAPON_MAP[this.pick].name), `　${WEAPON_MAP[this.pick].desc}`); cards.querySelector(`.schsep[data-s="${schoolOf(this.pick) ?? 'free'}"]`)?.append(pd); dd.textContent = DIFFICULTY_MAP[diff].desc;
    };
    /** 說明文字行數改變時補回捲動量，按到的那一格留在手指下 */
    const still = (at: HTMLElement, f: () => void): void => { const y = at.getBoundingClientRect().top; f(); this.root.scrollTop += at.getBoundingClientRect().top - y; };
    sync();
    const promo = el('div', 'promo'), sh = shareButton(), two = el('div', 'sharerow'), hunt = (this.huntB = btn('懸賞', 'btn small bountybtn', () => this.extra.bounty())); two.append(sh.button, ai, (this.playB = btn('觀戰', 'btn small', () => this.online('play'))), btn('多人增益', 'btn small', () => this.extra.fx()), hunt, see); promo.append(two, sh.note);
    const launch = el('div', 'launch'); launch.append(dr, btn('對戰', 'btn big versus', () => this.pvp()), duo, go); // 固定在底部：不必捲動就能選難度與開戰
    // 有進行中的一局：放在暱稱正下方
    const back = soloRuns().map(({ slot, m }) => btn(`繼續上一局　${m.ai ? 'AI　' : ''}${DIFFICULTY_MAP[m.diff].name}　${clock(m.time)}　Lv.${m.level}`, 'btn resume', () => this.resume(slot)));
    const net = el('div', 'netrow'); net.append(btn('封神榜', 'btn small', () => this.cloud('board')), btn('數據總覽', 'btn small', () => this.cloud('stats')), (this.guideB = btn('新手導引', 'btn small', () => this.guide())), btn('意見反饋', 'btn small', () => this.feedback()), (this.noteB = btn('公告', 'btn small', () => this.extra.notice())), (this.roomB = btn('在線合作', 'btn small roombtn', () => this.extra.rooms()))); this.live({}); this.veteran();
    const tm = el('details', 'hist'); tm.append(el('summary', '', '名詞說明：進化、超限、地方傳奇…'), glossary());
    p.append(h, promo, net, who, ...back, cards, dd, launch, best, tm, seedRow);
    const ver = el('div', 'ver'); ver.append(el('span', '', `版本 ${__BUILD__}`), btn('觸控診斷', 'linkbtn', () => this.diag())); p.append(ver, el('p', 'hint privacy', '遊玩時間會記錄在雲端。遊玩畫面可能被觀看，AI 模式與對戰任何玩家都能觀戰；被觀看時，這一頁的「歷史紀錄」旁會出現眼睛圖示，暫停的「設定」也會註明。'));
    const hs = this.store.history, past = el('div', 'histrow'), eye = (this.eye = el('span', 'eye')); eye.title = '有人正在觀看你的畫面'; eye.setAttribute('role', 'img'); eye.setAttribute('aria-label', eye.title); eye.hidden = !this.seen; p.append(past);
    if (hs.length > 1) { const d = el('details', 'hist'); d.append(el('summary', '', '歷史紀錄')); for (const r of hs) d.append(el('div', '', `${DIFFICULTY_MAP[r.diff ?? 'ultra'].name}　${clock(r.time)}　Lv.${r.level}　擊殺 ${r.kills.toLocaleString()}　首領 ${r.bosses}`)); past.append(d); } past.append(eye);
    this.root.replaceChildren(p); this.show(); this.root.scrollTop = 0;
  }
  key(code: string): boolean { if (!this.open || (code !== 'Enter' && code !== 'Space')) return false; (this.root.querySelector('.primary') as HTMLElement).click(); return true; }
}
