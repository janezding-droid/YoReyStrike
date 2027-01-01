/** 啟動入口：生命週期組裝、DPR／視窗自適應、暫停規則。 */
import { HONOR, LEVELUP, MAX_FRAME_DT, VETERAN } from './config/balance';
import { DIFFICULTIES } from './config/difficulty';
import type { WeaponId } from './config/weapons';
import { InputManager } from './input/inputManager';
import { Renderer } from './render/renderer';
import { Bot } from './sim/bot';
import { createWorld, Engine } from './sim/engine';
import { seedFromString } from './sim/rng';
import { InputDiag } from './ui/inputDiag';
import { BlinkButton } from './ui/blinkButton';
import { isAdmin, onRename, profile, setName, setRun, typedAdmin } from './net/cloud';
import { pushName } from './net/names';
import { fetchNotice } from './net/notice';
import { BulletinModal } from './ui/bulletin';
import { shoot } from './ui/menuShot';
import { NameModal } from './ui/nameModal';
import { fetchOnline, gmTarget, Presence } from './net/online';
import { resumeCoop, type CoopNet } from './net/coop';
import { newCoop } from './sim/coop';
import { mateFx } from './sim/coopGhost';
import { CoopGame } from './ui/coopGame';
import { coopStats } from './ui/coopResult';
import { COOP } from './config/coop';
import { CoopHud, CoopLobby } from './ui/coopUi';
import { applyGm, canSpectate } from './ui/gm';
import { PVP } from './config/pvp';
import { WEAPON_MAP } from './config/weapons';
import { newPvp, openPvp, setPool } from './sim/pvp';
import type { PvpLink } from './net/pvp';
import { PvpGame } from './ui/pvpGame';
import { TeamLink } from './ui/teamLink';
import { sidesOf, teamOf } from './sim/pvpRules';
import { gearView, PvpHud, PvpResult } from './ui/pvpHud';
import { PvpLobby } from './ui/pvpLobby';
import { ConfirmModal } from './ui/confirmModal';
import { DebugHud } from './ui/debugHud';
import { AI_NOTE, GameOverModal, TitleModal } from './ui/gameOverModal';
import { Hud } from './ui/hud';
import { LevelUpModal } from './ui/levelUpModal';
import { PauseModal, type Settings } from './ui/pauseCodexModal';
import { Store } from './ui/store';
import { clearRun, loadRun, newSlot, runMeta, saveRun, soloRuns, type Slot } from './ui/runSave';
import { bossCount, honored, type World } from './sim/world';
import { BountyModal, FxModal, bountyIds } from './ui/boost';
import { RoomsModal } from './ui/rooms';
import { Pokes } from './ui/poke';
import { Inbox, PARTY, fetchRooms, type Invite } from './net/party';
import { bountyKill, canHunt, fetchFx } from './net/boost';
import { addWin, LONG_TEAM, saveTeam } from './net/teamLog';
import { cleanFx } from './config/multiFx';
import { settlePhase, refreshStats, closeChest, evolve, grantPassive, grantWeapon, openChest } from './sim/progression';
import { dropPickup } from './sim/loot';
import { spawnBoss, spawnLegend, spawnEnemy } from './sim/spawn';
import { spawnTwins } from './sim/twins';
import { breakRune } from './sim/runes';
import { grantLoan } from './sim/boons';
import { WATCH, Watched } from './net/watch';
import { type Panel, scrollAt } from './ui/mirror';
import { OnlineModal } from './ui/onlineModal';
import { WatchView } from './ui/watchView';
import { NoticeModal } from './ui/noticeModal';
import { dayOf, REST, resting, restSoon } from './config/rest';
import { RUNE_KINDS } from './config/biomes';
import { takeBack, UpdateModal } from './ui/updateModal';
import { checkUpdate } from './net/version';
import { Guide, GuideCard, guideWorld } from './ui/guide';
import { FeedbackModal } from './ui/feedbackModal';
import { flushFeedback } from './net/feedback';
import { CloudModal } from './ui/cloudModal';
import { boardOver, MIN_RUN, runUpload, submitAiRun, submitCoopRun, submitPvpRun, submitRun, flushOutbox, touchBoard } from './net/board';
import { activeFx, pickFx } from './sim/schools';
import { SCHOOL_MAP, type SchoolId } from './config/schools';
import { AutoSpeed } from './ui/autoSpeed';
import { defaultPlan, seedPlan, poolPanel } from './ui/wishPanel';
import { autoActive, autoResolve } from './sim/progression';
import './ui/style.css';

const canvas = document.getElementById('game') as HTMLCanvasElement, ui = document.getElementById('ui') as HTMLElement;
const store = new Store(), renderer = new Renderer(canvas), input = new InputManager(canvas, ui), bot = new Bot();
const settings: Settings = { dmgText: 'all', detail: false, autoSlow: true, kbCut: 0, ...store.settings, auto: { ...defaultPlan(), ...store.settings.auto } };
let autoTold = false;
/** 目前這一局存在哪一格；gmSpeed：互動指定的倍速（0＝正常） */
let slot: Slot = 'a', gmSpeed = 0;
let engine: Engine | null = null, saveT = 0, paused = false, starter: WeaponId = 'knight_sword', last = performance.now(), overT = 0, resizeQueued = true;

const confirm = new ConfirmModal(ui);
const diag = new InputDiag(ui, input, () => engine, () => paused);
const hud = new Hud(ui, () => (watch ? watch.pause() : pause()), () => cycleSpeed(), (id) => switchFx(id));
const notice = new NoticeModal(ui);
/** 觀看別人的對局（測試身分）；此時自己的局停在暫停選單 */
let watch: WatchView | null = null;
/** 正在被觀看：送出世界與操作 */
const watched = new Watched({ view: () => ({ u: panelNow(), sw: engine?.world.coop || pvp || gmSpeed > 0 ? gameSpeed : speed.wish, lk: !!pvp || (engine?.world.field.speed ?? 0) > 0, st: engine?.world.phase === 'gameover' ? 4 : paused ? 1 : levelUp.open ? 2 : 0, sp: Math.round(debug.scale * gameSpeed * 100) / 100, j: input.stickAt(), z: [innerWidth, innerHeight] }), menu: () => shoot(ui), say: (t, hard, i) => (sayQ = { t, hard, i }), mark: (on) => { title.watched(on); pauseUi.refresh(); } });
/** 收到的自訂戰報：暫停或選牌時先留著，回到戰場才顯示，否則會被面板蓋住 */
let sayQ: { t: string; hard: boolean; i: number } | null = null;
function showSay(): void { const s = sayQ; if (!s || paused || levelUp.open || over.open || hud.pinned) return; sayQ = null; if (s.hard) hud.fixed(s.t, WATCH.hard); else hud.banner(s.t, 'boss-in'); watched.shown = s.i; }
/** 目前開著的面板：讓觀看端重現 */
function panelNow(): Panel | null {
  const w = engine?.world; if (!w) return null;
  if (over.open) return { k: 'ov', shame: !!w.stats.ai && !honored(w), y: scrollAt(over.root) };
  if (pauseUi.open) { const { dmgText, autoSlow, kbCut, detail, gm, pool } = settings; return { k: 'ps', p: pauseUi.state, s: { dmgText, autoSlow, kbCut, detail, gm: !!gm, pool: pauseUi.state.wtab === 'pool' ? pool ?? [] : [] }, gt: gmTarget(), y: scrollAt(pauseUi.root) }; }
  if (levelUp.open) { const v = levelUp.picking; return { k: 'lv', c: w.choices, rr: w.rerolls, bn: w.banishes, lv: w.level, pn: w.pendingLevels, ban: v.ban, dt: v.dt, y: scrollAt(levelUp.root) }; }
  return null;
}
/** 切換額外效果（同時只能啟用一個） */
function switchFx(id?: SchoolId): void {
  const w = engine?.world; if (watch || !w || w.phase !== 'playing' || paused) return;
  const was = activeFx(w), now = pickFx(w, id); watched.dirty(); if (now && now !== was) hud.banner(`額外效果改為【${SCHOOL_MAP[now].fxName}】`, 'good');
}
/** 遊戲速度 1×／2×／3×：首領在場或低血量時自動降為 1×；對決中固定 1× */
const speed = new AutoSpeed(settings.autoSlow);
let gameSpeed = 1;
function syncSpeed(): void {
  // 枯竭沙漏在場：倍速由它決定，不受自動降速與手動調整影響
  const sand = engine?.world.field.speed ?? 0; if (sand > 0) { gameSpeed = sand; hud.setSpeed(sand, sand, true); return; }
  // 對戰賽點：倍速每秒跳動，所有人相同
  if (pvp) { gameSpeed = pvp.rate; hud.setSpeed(gameSpeed, gameSpeed, true); return; }
  if (engine?.world.coop) { gameSpeed = engine.world.coop.speed; hud.setSpeed(gameSpeed); return; }
  if (gmSpeed > 0) { gameSpeed = gmSpeed; hud.setSpeed(gmSpeed, gmSpeed); return; }
  // 測試身分：倍速由畫面上的倍速列決定
  if (quickSpeed()) { gameSpeed = 1; hud.speeds(debug.scale, (v) => { debug.state.scale = v; syncSpeed(); }); return; }
  gameSpeed = speed.speed; hud.setSpeed(gameSpeed, speed.wish);
}
const quickSpeed = (): boolean => { const w = engine?.world; return !!w && !w.pvp && !w.coop && !w.duel && !guide.on && isAdmin(); };
function cycleSpeed(): void { if (watch || pvp) return; if (quickSpeed()) { const l = [0.5, 1, 3, 5, 10]; debug.state.scale = l[(l.indexOf(debug.scale) + 1) % l.length]; syncSpeed(); return; } if (engine && engine.world.field.speed > 0) return; if (coop && engine) { coop.vote(engine.world); return; } speed.set(gameSpeed >= 3 ? 1 : gameSpeed + 1); syncSpeed(); }
/** 每幀檢查是否要自動降速或恢復，切換時提示一次 */
function autoSpeed(w: World, dt: number): void {
  const was = speed.reason, wasSp = gameSpeed;
  speed.update(dt, bossCount(w), w.player.hp / w.player.stats.maxHp); syncSpeed();
  if (gameSpeed === wasSp || quickSpeed() || w.duel || w.coop || gmSpeed > 0 || w.field.speed > 0) return;
  if (speed.reason) hud.banner(speed.reason === 'boss' ? '首領在場，暫時回到 1 倍速' : '生命偏低，暫時回到 1 倍速', '', true);
  else if (was) hud.banner(`恢復 ${gameSpeed} 倍速`, '', true);
}
const levelUp = new LevelUpModal(ui, resumeFromModal, settings, () => store.setSettings(settings), () => {
  // 選牌途中切換：這一次就交給志願處理
  const w = engine?.world; if (!w) return;
  settings.auto.on = true; seedPlan(w, settings.auto); store.setSettings(settings); levelUp.hide();
  autoResolve(w); w.choices = []; w.phase = 'playing'; settlePhase(w); resumeFromModal();
});
const over = new GameOverModal(ui, (seed) => begin(starter, seed), () => toTitle());
const title = new TitleModal(ui, store, () => diag.toggle(), (w, s, d) => { starter = w; store.diff = d; const go = (): void => named(() => newGame(s)); if (!store.guided && !store.history.length && !soloRuns().length) guideCard.offer(() => named(startGuide), () => { store.guided = true; go(); }); else go(); }, resumeSaved, (t) => { title.hide(); cloud.present(t); }, () => feedback.present(), () => { if (!closed() && !outdated()) named(() => { title.hide(); lobby.present(); }); }, () => { if (!store.ai && !closed() && !outdated()) named(() => { title.hide(); coopLobby.present(); }); }, startGuide, () => notice.say(AI_NOTE), (m) => online.present(m), { fx: () => fxUi.present(), bounty: () => bountyUi.present(), rooms: () => { if (!closed() && !outdated()) named(() => rooms.present()); }, notice: () => bulletin.present() });
const fxUi = new FxModal(ui), bountyUi = new BountyModal(ui, (ids) => { store.seeHunts(ids); title.live({ bounty: false }); }), bulletin = new BulletinModal(ui, (at) => { store.notice = at; title.live({ notice: false }); }), pokes = new Pokes(ui), myStart = (): WeaponId => (store.starter && WEAPON_MAP[store.starter as WeaponId] ? (store.starter as WeaponId) : starter);
const rooms = new RoomsModal(ui, myStart, (n) => { if (store.ai) { n.close(); notice.say('AI 模式不能合作，請先按「手動」。'); return; } title.hide(); if (n.late) startCoop(n, null); else coopLobby.adopt(n); });
/** 收到房間邀請：點了戰報才加入；正在玩的局先存檔或退出 */
const inbox = new Inbox((i) => { const kind = i.k === 'coop' ? '合作' : '對戰'; if (lobby.busyRoom || coopLobby.busyRoom) return; pokes.show(`${i.n}邀請你加入${kind}房間`, '點擊後加入', PARTY.invSec, () => accept(i)); });
function accept(i: Invite): void {
  if (closed() || outdated()) return; if (i.k === 'coop' && store.ai) { notice.say('AI 模式不能合作，請先按「手動」。'); return; }
  const go = (): void => { if (watch) stopWatch(); if (engine) { autosave(); toTitle(); } for (const m of [cloud, feedback, online, rooms, fxUi, bountyUi, bulletin, lobby, coopLobby]) if (m.open) m.hide(); named(() => { title.hide(); if (i.k === 'coop') coopLobby.join(i.c); else lobby.join(i.c); }); };
  if (pvp || coop) confirm.ask('離開目前的對局？', pvp ? '離開對戰視同認輸。' : '你的角色會由人機代打，之後可以回來接手。', '加入房間', go); else go();
}
let lookT = 0, lookN = 0, playing = false, vetAsk = false;
/** 標題畫面：定時看有沒有人在合作、有沒有懸賞；每兩次順便看有沒有人能觀戰 */
function lookAround(raw: number): void { if (!title.open || (lookT -= raw) > 0) return; lookT = PARTY.look / 1000; const peek = lookN++ % 2 === 0; void Promise.all([fetchRooms(), bountyIds(), peek ? fetchOnline() : null, fetchNotice()]).then(([r, b, l, n]) => { if (peek && l) playing = l.some((q) => canSpectate(q) && q.v === __BUILD__); title.live({ rooms: !!r?.length, bounty: store.newHunt(b), play: playing, notice: !!n?.t && n.at > store.notice }); }); veteran(); }
/** 封神榜上有 10 分鐘以上的紀錄：標題的新手導引收進暫停的設定 */
function veteran(): void { if (store.vet || vetAsk) return; if (DIFFICULTIES.some((d) => (store.best(d.id)?.time ?? 0) >= VETERAN)) { store.vet = true; title.veteran(); return; } vetAsk = true; void boardOver(VETERAN).then((v) => { if (v) { store.vet = true; title.veteran(); } }); }
/** 從標題觀看：種子碼輸入通行字樣才會出現入口；結束後回到同一個清單 */
const online = new OnlineModal(ui, (pid, name, mute, own) => startWatch(pid, name, true, mute, own));
/** 開新局：會蓋掉存檔時先確認 */
function newGame(s = ''): void {
  if (closed() || outdated()) return;
  const go = (): void => begin(starter, /^\d+$/.test(s) ? seedFromString(s) : undefined), n = newSlot();
  if (n.over) confirm.ask('開新的一局？', soloRuns().length > 1 ? '其中一格存檔將被覆蓋，另一格會保留。' : '上一局的存檔將被覆蓋。', '開新局', go); else go();
}
// ── 新手導引：練習世界不存檔、不計入紀錄 ──
const guideCard = new GuideCard(ui), guide = new Guide(ui, endGuide);
function startGuide(): void { if (closed() || outdated()) return; leaveDuel(); const w = guideWorld(); start(w); w.cheats.noXp = false; document.body.dataset.guide = '1'; guide.start(w); }
function endGuide(done: boolean): void { store.guided = true; toTitle(); guideCard.end(done, () => newGame(), () => undefined); }
/** 反饋附帶的環境資訊：版本、螢幕、目前或最近一局 */
const feedback = new FeedbackModal(ui, () => {
  const w = engine?.world, h = store.history[0], run = w ? `進行中 ${w.diff.name} ${Math.round(w.time)}秒 Lv.${w.level}｜${w.weapons.map((i) => i.id + i.level + (i.evolved ? '*' : '')).join()}` : h ? `上一局 ${h.diff ?? ''} ${Math.round(h.time)}秒 Lv.${h.level}` : '尚無紀錄';
  return `${__BUILD__}｜${innerWidth}×${innerHeight} ${matchMedia('(pointer:coarse)').matches ? '觸控' : '滑鼠'}｜${run}`;
});
const nameUi = new NameModal(ui);
/** 沒有暱稱時先問一次 */
const named = (go: () => void): void => nameUi.ask(!!profile().name, setName, go);
const update = new UpdateModal(ui);
/** 有新版時擋下開局與讀檔；回傳 true＝已擋下 */
const outdated = (): boolean => { if (!update.blocking) return false; if (update.ready) applyUpdate(); else update.present(); return true; };
/** 每分鐘檢查新版；一發現就更新 */
function lookForUpdate(): void { void checkUpdate().then((v) => { update.need = v; if (v) applyUpdate(); }); }
/** 正在上傳成績時先等它送完，最多等這麼久（毫秒） */
let sending = 0, sendingAt = 0;
const track = (p: Promise<unknown>): void => { sending++; sendingAt = Date.now(); void p.finally(() => { sending--; if (update.need) applyUpdate(); }); };
/** 存檔後立刻換到新版，並記下要接回的那一局。對戰無法存檔，因此打完那一場才更新；戰報與成績上傳完成後也會立刻更新 */
function applyUpdate(): void {
  const w = engine?.world; if (pvp || (w?.phase === 'gameover' && !over.open)) return; if (sending > 0 && Date.now() - sendingAt < 12_000) return;
  if (!update.ready) { if (!update.auto && !engine && !watch) update.present(); return; }
  if (watch) stopWatch(); let back: string | null = null;
  if (w && w.phase !== 'gameover' && !guide.on) { back = coop ? 'coop' : slot; if (!autosave()) return; } // 存檔失敗就不換頁，寧可晚一點也不弄丟進度
  leaveDuel(); engine = null; watched.world(null); update.run(back); // 清掉目前世界，離開頁面時的自動存檔才不會用錯的格子覆蓋
}
setInterval(lookForUpdate, 60_000);
const cloud = new CloudModal(ui, () => store.play, () => { if (!engine) title.present(); });
// ── 對戰模式 ──
const pvpHud = new PvpHud(ui, (t, hot) => hud.duel(t, hot));
let pvp: PvpGame | null = null;
const lobby = new PvpLobby(ui, () => (store.starter && WEAPON_MAP[store.starter as WeaponId] ? (store.starter as WeaponId) : starter), startPvp, () => { if (!engine) title.present(); }, () => poolPanel(() => settings.pool ?? [], (v) => { settings.pool = v; apply(); }));
const pvpEnd = new PvpResult(ui, () => { pvpEnd.hide(); if (closed()) toTitle(); else lobby.present(); }, () => { pvpEnd.hide(); toTitle(); });
function startPvp(link: PvpLink): void {
  leaveDuel(); const d = link.data, u = d.u[link.side], world = createWorld(d.seed, (WEAPON_MAP[u.starter as WeaponId] ? u.starter : 'knight_sword') as WeaponId, PVP.diff);
  world.fx = d.fx ?? null; if (link.practice && !d.fx) void fetchFx().then((v) => { world.fx = cleanFx(v, 'pvp'); refreshStats(world); });
  world.duel = { code: link.code, side: link.side }; world.pvp = newPvp(link.side, d.n, d.mode); if (d.mode === 'team') world.pvp.teams = sidesOf(d).map((i) => teamOf(d, i)); openPvp(world, settings.pool); world.stats.tainted = true; // 對戰局不進存活封神榜
  const g = new PvpGame(link, { say: (t, c) => hud.banner(t, c), over: (order, st) => endPvp(g, order, st.pts) }); pvp = g;
  // NvN：發育階段與隊友共用一張地圖，沿用合作模式的同步
  let team: CoopGame | null = null; if (d.mode === 'team') { const first = sidesOf(d).find((i) => teamOf(d, i) === teamOf(d, link.side) && !d.u[i].bot) ?? link.side; world.coop = { ...newCoop(link.side), lead: link.side === first, leadSide: first, term: link.side === first ? 1 : 0 }; team = new CoopGame(new TeamLink(link), { say: (t, c) => hud.banner(t, c), over: () => undefined, chat: (i, n, t) => coopHud.chat.push(i, n, t) }, true); }
  start(world); if (team) { coop = team; coopHud.start(team); } pvpHud.start(g);
}
/** 對戰結束：先顯示名次，再於背景寫入 Elo */
function endPvp(g: PvpGame, order: number[], pts: number[]): void {
  if (engine && !g.link.practice) track(submitPvpRun(engine.world));
  if (coop) { coop.close(); coop = null; coopHud.stop(); } pvp = null; engine = null; watched.world(null); paused = false; input.enabled = false; hud.root.hidden = true; pvpHud.stop(); levelUp.hide(); pauseUi.hide(); confirm.hide();
  pvpEnd.present(g, order, pts); track(g.link.settle(order).finally(() => g.link.close())); lookForUpdate();
}
// ── 合作模式 ──
let coop: CoopGame | null = null;
const coopHud = new CoopHud(ui, (t) => hud.banner(t, '', true));
const coopLobby = new CoopLobby(ui, () => (store.starter && WEAPON_MAP[store.starter as WeaponId] ? (store.starter as WeaponId) : starter), (n) => startCoop(n, null), resumeCoopSave, () => { if (!engine) title.present(); }, (n, yes) => pokes.show(`${n}申請加入房間`, '點擊同意', PARTY.askSec, yes));
function startCoop(net: CoopNet, saved: World | null): void {
  leaveDuel(); const d = net.data, me = d.u[net.side], world = saved ?? createWorld(d.seed, (WEAPON_MAP[me.starter as WeaponId] ? me.starter : 'knight_sword') as WeaponId, d.diff);
  world.fx = d.fx ?? null; refreshStats(world); world.coop ??= newCoop(net.side); world.mates = []; world.ghosts = []; if (saved) { world.coop.lead = false; world.coop.term = 0; } else world.field.runes = store.runeMask(); world.coop.fresh = !saved && net.late; world.stats.tainted = true; // 不計入封神榜
  const g = new CoopGame(net, { say: (t, c) => hud.banner(t, c, false, c === 'ex' ? 5 : 0), over: () => { levelUp.hide(); pauseUi.hide(); confirm.hide(); paused = false; overT = 0.4; last = performance.now(); }, win: () => hud.fixed('🎉恭喜通關🎉', COOP.winMs / 1000), chat: (i, n, t) => coopHud.chat.push(i, n, t), ask: (pid, n) => pokes.show(`${n}申請加入遊戲`, '點擊同意', PARTY.askSec, () => net.approve(pid)), record: (r, won) => { if (isAdmin()) return; if (r.t >= LONG_TEAM) track(saveTeam(net.cid, r)); if (won) track(addWin()); } }); g.returning = net.back; start(world); slot = 'coop'; coop = g; coopHud.start(g); syncSpeed(); autosave();
}
async function resumeCoopSave(): Promise<string> {
  if (closed() || outdated()) return '';
  const m = runMeta('coop'), w = m && loadRun('coop'); if (!m?.cid || !w) return '找不到合作存檔。'; const n = await resumeCoop(m.cid, m.side ?? 0);
  if (typeof n === 'string') { if (n === 'over') { clearRun('coop'); return '這支隊伍已經全滅，存檔已結束。'; } return n; } coopLobby.hide(); if (n.late) { startCoop(n, null); return ''; } startCoop(n, w); pause(); return '';
}
const debug = new DebugHud(ui, () => engine, renderer), blinkBtn = new BlinkButton(ui, () => { if (!paused) input.blink(); });
/** 局內的身分在開局時就定下來；對戰結束的畫面也算局外 */
setRun(() => (engine ? !!engine.world.stats.adm : null)); onRename(() => void pushName()); void pushName();
const presence = new Presence();
/** 最近一次操作：停在主選單或暫停畫面太久時，在線清單標成離線 */
let touchedAt = Date.now(); for (const t of ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchmove'] as const) addEventListener(t, () => (touchedAt = Date.now()), { capture: true, passive: true });
const pauseUi = new PauseModal(ui, { resume, quit: () => { const go = (): void => { autosave(); toTitle(); }; if (!guide.on && !engine?.world.duel && !coop) { go(); return; } confirm.ask('回到標題？', guide.on ? '導引不會存檔，之後可以再玩一次。' : engine?.world.duel ? '離開視同認輸。' : '你的角色會由人機代打，之後可從「合作」或「在線合作」回來接手。', '回到標題', go); }, guide: () => (store.vet && !guide.on && !pvp && !coop ? () => { autosave(); startGuide(); } : null), endRun: () => (isAdmin() && !pvp && !coop && !guide.on) ? endRun() : confirm.ask('提早結算？', engine?.world.stats.ai && !honored(engine.world) ? `AI 模式還沒擊敗 ${HONOR.need}，這局只會計入數據總覽的 AI 分頁。` : (engine?.world.time ?? 0) < MIN_RUN ? '開局未滿一分鐘，這局不會計入封神榜與數據總覽。' : '立即結束本局，以目前的存活時間與擊殺計算成績並列入紀錄。', '結算', endRun), settings, apply, debug: { state: debug.state, resume: () => { resume(); openPhase(); }, watch: startWatch }, diag: () => diag.toggle(), watched: () => watched.on, rivals: () => (pvp ? pvp.foes().map((i) => gearView(pvp!.link.data, i)) : []) });

function apply(): void { renderer.fx.textMode = settings.dmgText; speed.enabled = settings.autoSlow; if (engine) bindWorld(engine.world); if (engine?.world.pvp) setPool(engine.world, settings.pool ?? []); watched.dirty(); store.setSettings(settings); layout(); }
/** 把玩家設定交給模擬 */
function bindWorld(w: World): void { w.auto = settings.auto; w.kbScale = 1 - settings.kbCut / 100; }
/** 休息時段：擋下開局、讀檔、對戰與合作；回傳 true＝已擋下 */
const closed = (): boolean => { if (!resting(Date.now())) return false; notice.say(REST.msg); return true; };
let restDay = -1, restT = 0;
/** 每秒檢查：快到時提醒一次；時間到就把單機與合作存檔並送回標題，對戰與正在看的戰報不打斷 */
function restCheck(raw: number): void {
  if ((restT -= raw) > 0) return; restT = 1; const now = Date.now(), w = engine?.world;
  if (restSoon(now) && restDay !== dayOf(now)) { restDay = dayOf(now); if (w && !w.pvp) hud.fixed(REST.soon, REST.warnSec); }
  if (!resting(now) || !w || w.pvp || w.duel || w.phase === 'gameover' || over.open) return;
  if (watch) stopWatch(); confirm.hide(); autosave(); toTitle(); notice.say(REST.msg);
}
// ── 觀看 ──
let fromTitle = false;
function startWatch(pid: string, name: string, lobbyside = false, mute = false, own = true): void {
  if (watch || (lobbyside ? !!engine : !isAdmin())) return; fromTitle = lobbyside; if (lobbyside) title.hide(); pauseUi.hide(); hud.root.hidden = true; hud.speeds(null); blinkBtn.update(null); document.body.dataset.watch = '1';
  watch = new WatchView(ui, renderer, hud, pauseUi, { pid, name, mute, own }, { exit: stopWatch, resize: () => (resizeQueued = true), blink: (w, hit) => { blinkBtn.update(w); if (hit) blinkBtn.flash(); } });
}
function stopWatch(): void {
  const v = watch; if (!v) return; watch = null; v.close(); delete document.body.dataset.watch; doResize(); hud.reset(); renderer.reset(); blinkBtn.update(null); const w = engine?.world; hud.root.hidden = !w; last = performance.now();
  if (w) { syncSpeed(); pauseUi.present(w, 'debug'); } else { title.present(); if (fromTitle) online.present(); }
}
function layout(): void { document.body.dataset.layout = input.layout; }
function begin(w: WeaponId, seed = (Math.random() * 0xffffffff) >>> 0): void {
  if (closed() || outdated()) return;
  leaveDuel();
  const s = newSlot(); clearRun(s.slot); const world = createWorld(seed, w, store.play); if (store.ai) world.stats.ai = true; world.field.runes = store.runeMask(); start(world); slot = s.slot;
}
/** 讓某個世界開始跑（新局或讀檔） */
function start(world: World): void {
  (document.activeElement as HTMLElement | null)?.blur(); // 焦點留在種子碼欄位會吃掉鍵盤操作
  if (world.tick === 0) world.stats.adm = typedAdmin(); gmSpeed = 0; sayQ = null; const adm = !!world.stats.adm, solo = !world.pvp && !world.duel && !world.coop; world.cheats.noXp = world.cheats.blink = world.cheats.freeRoll = solo && adm; if (!solo || !adm) world.cheats.noBoss = world.cheats.oneHit = false; if (adm) world.stats.tainted = true;
  debug.reset(); speed.reset(); autoTold = world.level >= LEVELUP.autoLevel; bindWorld(world);
  over.hide(); title.hide(); pauseUi.hide(); levelUp.hide();
  world.view.hw = renderer.cam.hw; world.view.hh = renderer.cam.hh; saveT = 0;
  engine = new Engine(world); engine.onStep = (i) => watched.step(i); watched.world(world); hud.speeds(null); syncSpeed(); renderer.reset(); hud.reset(); hud.root.hidden = false; input.clear(); input.enabled = true; paused = false; overT = 0; last = performance.now();
}
/** 中途離開連線局：對戰視同認輸；合作保留進度並通知隊友 */
function leaveDuel(): void {
  if (guide.on) { guide.stop(); delete document.body.dataset.guide; }
  if (pvp) { if (coop) { coop.close(); coop = null; coopHud.stop(); } pvp.forfeit(); pvp = null; pvpHud.stop(); }
  if (coop) { const w = engine?.world; autosave(); if (w) coop.quit(w); coop = null; coopHud.stop(); }
}
/** 讀取存檔：先停在暫停選單，讓玩家準備好再繼續 */
function resumeSaved(from: Slot): void {
  if (closed() || outdated()) return;
  const w = loadRun(from);
  if (!w) { title.present(); return; }
  start(w); slot = from; pause();
}
function autosave(): boolean {
  const w = engine?.world; if (!w || w.duel || guide.on || w.phase === 'gameover') return false;
  if (coop) { const d = coop.net.data; return saveRun(w, 'coop', { cid: coop.net.cid, side: coop.net.side, who: Object.entries(d.u).filter(([i]) => Number(i) !== coop!.net.side).map(([, u]) => u?.name).filter(Boolean).join('、') }); } if (w.time < MIN_RUN) return false; /* 未滿一分鐘的局不留存檔 */ return saveRun(w, slot);
}
function toTitle(): void { leaveDuel(); engine = null; watched.world(null); paused = false; input.enabled = false; hud.root.hidden = true; over.hide(); pauseUi.hide(); levelUp.hide(); title.present(); lookForUpdate(); }
/** 提早結算：直接進入戰報流程（照常寫入紀錄） */
function endRun(): void {
  if (!engine || engine.world.phase === 'gameover') return;
  if (pvp || guide.on) { toTitle(); return; } // 對戰中提早結束＝放棄
  if (coop) { autosave(); toTitle(); return; } // 合作局不能單方面結算：等同退出
  const w = engine.world; w.stats.endedEarly = true; w.phase = 'gameover'; watched.dirty(); clearRun(slot);
  levelUp.hide(); pauseUi.hide(); paused = false; overT = 1.05; last = performance.now();
}
/** 暫停或離開時，這一局若已超過自己的紀錄就先更新封神榜；同一局之後打得更久會再覆蓋 */
let touched: { w: World; t: number } | null = null;
function touchRecord(): void {
  const w = engine?.world; if (!w || w.pvp || w.duel || w.coop || guide.on || w.phase === 'gameover' || w.stats.tainted || w.time < MIN_RUN || (touched?.w === w && w.time - touched.t < 5)) return;
  touched = { w, t: w.time }; if (!w.stats.ai) store.touch({ time: w.time, level: w.level, kills: w.stats.kills, bosses: w.stats.bossKills, seed: w.seed, diff: w.diff.id }); track(touchBoard(w));
}
function pause(): void { if (!engine || paused || engine.world.phase === 'gameover') return; paused = true; autosave(); touchRecord(); input.clear(); if (!levelUp.open) { pauseUi.present(engine.world); lookForUpdate(); } }
function resume(): void { watched.dirty(); paused = false; pauseUi.hide(); input.clear(); last = performance.now(); if (engine) engine.acc = 0; }
function resumeFromModal(): void { watched.dirty(); input.release(); last = performance.now(); openPhase(); }
/** 依模擬 phase 開啟對應面板 */
function openPhase(): void {
  if (!engine) return; const w = engine.world;
  if (w.phase === 'levelup' && !levelUp.open) { if (debug.auto) { bot.resolve(w); return; } input.hold(); levelUp.present(w); }
  else if (w.phase === 'chest') { if (debug.auto) bot.resolve(w); else takeChest(w); }
}
/** 面板開著但模擬已離開該階段（傳送進決鬥、隊伍結算等）：一律收起，不留下按不動的面板 */
function dropStale(w: World): void {
  if (!levelUp.open || w.phase === 'levelup') return;
  levelUp.hide(); input.release(); if (paused && !pauseUi.open) { paused = false; }
}
/** 開箱：獎勵在模擬端已直接套用，這裡只顯示獲得什麼並繼續 */
function takeChest(w: World): void {
  const c = w.chest; if (!c) return;
  hud.loot(c.tier, c.prizes.map((p) => ({ id: p.choice.id, name: p.choice.name, tag: p.choice.tag, evo: p.choice.kind === 'evolve' || !!w.weapons.find((x) => x.id === p.choice.id)?.evolved })));
  closeChest(w); openPhase(); // 不清除輸入：按住的方向鍵與搖桿要延續，角色才不會停住
}
const IDLE = { mx: 0, my: 0, aim: false, ax: 1, ay: 0 };
function frame(now: number): void {
  requestAnimationFrame(frame);
  const raw = Math.max(0, (now - last) / 1000), dt = Math.min(MAX_FRAME_DT, raw); last = now;
  if (resizeQueued) doResize();
  restCheck(raw);
  if (watch) { watch.frame(raw); return; }
  inbox.update(); lookAround(raw); if (!engine) { watched.tick(); presence.update(null, false, 1, () => undefined, lobby.open || pvpEnd.open ? '對戰大廳' : coopLobby.open ? '合作大廳' : '主選單', false, touchedAt); diag.update(raw); blinkBtn.update(null); return; }
  const w = engine.world;
  // 對人機的對戰：唯一的真人暫停或選牌時整場停住
  const halt = pvp !== null && pvp.solo && (paused || (w.phase !== 'playing' && w.phase !== 'gameover')); if (pvp) pvp.link.freeze(halt);
  if (pvp && !halt) { pvp.update(w, dt); if (!engine) { renderer.draw(w, 0, 0); return; } pvpHud.update(w, dt); }
  if (coop) coopHud.root.hidden = !!w.pvp?.on; if (coop && !halt && !w.pvp?.on) { coop.update(w, raw, paused || w.phase === 'levelup' || w.phase === 'chest'); coopHud.update(w, raw); }
  dropStale(w);
  const allow = !!settings.gm && gmTarget(); presence.update(guide.on ? null : w, allow, gameSpeed, (c) => { applyGm(w, c, (v) => { gmSpeed = v; syncSpeed(); }); watched.dirty(); }, undefined, paused, touchedAt);
  const waiting = pvp !== null && pvp.waitMs() > 0;
  // 合作：暫停時戰場照常進行，只有自己不動、不出手也不會被攻擊
  if ((!paused || coop) && !waiting && !halt) {
    if (raw < 0.25 && w.phase === 'playing') renderer.lod.push(raw * 1000);
    if (debug.auto || debug.scale !== 1) w.stats.tainted = true;
    saveT += raw; if (saveT > 30 && w.phase === 'playing') { saveT = 0; autosave(); }
    if (settings.auto.on && w.level >= LEVELUP.autoLevel - 1) seedPlan(w, settings.auto);
    if (!autoTold && autoActive(w)) { autoTold = true; hud.banner(`Lv.${LEVELUP.autoLevel}：改為依志願自動升級（暫停 → 志願 可調整）`, 'good'); }
    const t0 = performance.now(); w.evN = 0;
    engine.advance(dt, paused ? IDLE : debug.auto ? bot.think(w) : input.read(), debug.scale * gameSpeed); engine.simMs = performance.now() - t0;
    if (w.phase === 'playing' || coop) autoSpeed(w, raw); if (coop) mateFx.on = engine.simMs < (mateFx.on ? 14 : 7);
    noteRunes(w); countKills(w); renderer.consume(w); hud.consume(w); w.evN = 0;
    if (!paused) openPhase();
    if (w.phase === 'gameover' && !over.open) {
      if (coop || overT === 0) clearRun(slot);
      overT += dt;
      if (overT > 1.1) { input.enabled = false; const s = w.stats; if (w.stats.ai && !honored(w)) over.shame(); else if (coop) over.coop(w, coopStats(coop, w)); else over.present(w, w.stats.ai || w.stats.adm || w.time < MIN_RUN ? { best: null, isBest: false } : store.record({ time: w.time, level: w.level, kills: s.kills, bosses: s.bossKills, seed: w.seed, diff: w.diff.id })); if (coop) { track(submitCoopRun(w)); coop = null; coopHud.stop(); } if (w.stats.ai) track(submitAiRun(w)); track(submitRun(runUpload(w))); lookForUpdate(); }
    }
    showSay(); hud.update(w, dt); guide.update(w, dt);
    if (!engine) return; // 導引剛結束，已回到標題
  }
  watched.tick(); renderer.draw(w, engine.alpha, paused && !coop ? 0 : dt); debug.update(raw); diag.update(raw); blinkBtn.update(paused || waiting ? null : w);
}
/** 懸賞：我打倒的首領與傳奇。合作時只算自己補上最後一擊的；AI 模式、練習與除錯不算 */
function countKills(w: World): void {
  if (guide.on || w.stats.ai || !canHunt() || (pvp && pvp.link.practice) || (!w.pvp && !w.coop && w.stats.tainted)) return;
  for (let i = 0; i < w.evN; i++) { const e = w.events[i]; if (e.type !== 'bossKill' || e.c === 2) continue; if (e.c === 0 && (w.pvp?.on || (w.coop && !e.s))) continue; for (const n of e.s.split('＆')) void bountyKill(n).then((l) => { for (const t of l) hud.banner(t, 'good'); }); }
}
/** 看過某種符文石的說明後，接下來 3 局都不再出現它的戰報 */
function noteRunes(w: World): void { if (w.pvp || guide.on) return; for (let i = 0; i < w.evN; i++) { const e = w.events[i]; if (e.type === 'shrine' && e.b) store.muteRune(e.a, RUNE_KINDS.length); } }
function doResize(): void {
  resizeQueued = false; const k = watch?.ratio ?? 0; let W = innerWidth, H = innerHeight; if (k) { W = Math.min(innerWidth, innerHeight * k); H = W / k; }
  const x = (innerWidth - W) / 2, y = (innerHeight - H) / 2; renderer.resize(W, H, devicePixelRatio || 1, x, y); canvas.style.inset = k ? `${y}px auto auto ${x}px` : ''; canvas.style.width = k ? `${W}px` : ''; canvas.style.height = k ? `${H}px` : '';
  if (watch) { layout(); return; } if (engine) { watched.dirty(); engine.world.view.hw = renderer.cam.hw; engine.world.view.hh = renderer.cam.hh; } layout();
}
addEventListener('resize', () => (resizeQueued = true)); addEventListener('orientationchange', () => (resizeQueued = true));
addEventListener('pagehide', () => { autosave(); touchRecord(); });
document.addEventListener('visibilitychange', () => { if (watch) { last = performance.now(); return; } if (document.hidden) { autosave(); pause(); if (pvp?.solo) pvp.link.freeze(true); else if (coop && engine && !engine.world.pvp?.on) coop.away(engine.world); } else { last = performance.now(); if (pvp?.solo && paused) return; if (!paused || levelUp.open) { paused = false; } } });
/** 右鍵閃現（電腦） */
addEventListener('pointerdown', (e) => { if (e.button === 2 && e.pointerType === 'mouse' && engine && !watch && !paused && engine.world.phase === 'playing') input.blink(); }, { capture: true });
addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
  if (notice.key(e.code) || confirm.key(e.code) || online.key(e.code) || rooms.key(e.code) || fxUi.key(e.code) || bountyUi.key(e.code) || bulletin.key(e.code)) { e.preventDefault(); return; }
  if (watch) { if (e.code === 'Escape' || e.code === 'KeyP') watch.pause(); return; }
  if (update.key(e.code) || nameUi.key(e.code)) return;
  if (guideCard.key(e.code)) { e.preventDefault(); return; }
  if (feedback.key(e.code) || cloud.key(e.code) || lobby.key(e.code) || coopLobby.key(e.code)) return;
  if (title.key(e.code) || levelUp.key(e.code)) { e.preventDefault(); return; }
  if (!paused && pvpHud.key(e.code)) return;
  if (e.code === 'KeyG') { switchFx(); return; }
  if (e.code === 'KeyF' && engine && engine.world.phase === 'playing' && !paused) { cycleSpeed(); return; }
  if ((e.code === 'Space' || e.code === 'ShiftLeft' || e.code === 'ShiftRight') && engine && !paused && engine.world.phase === 'playing') { e.preventDefault(); if (!e.repeat) input.blink(); return; }
  if (e.code === 'Escape' || e.code === 'KeyP') { if (pauseUi.open) resume(); else if (!levelUp.open) pause(); }
});
apply(); toTitle();
// 剛更新完：直接接回原本那一局（停在暫停選單）
{ const b = takeBack(); if (b === 'coop') void resumeCoopSave().then((e) => { if (e) notice.say(e); }); else if (b) { title.hide(); resumeSaved(b as Slot); } }
requestAnimationFrame(frame); void flushOutbox(); void flushFeedback();
// 自動化測試掛勾（唯讀使用）
(window as unknown as Record<string, unknown>).__game = { hud, get engine() { return engine; }, get pvp() { return pvp; }, get coop() { return coop; }, get slot() { return slot; }, get guide() { return guide; }, get watch() { return watch; }, watched, startWatch, stopWatch, renderer, debug, input, begin, dev: { dropPickup, grantPassive, grantWeapon, evolve, spawnEnemy, spawnBoss, spawnTwins, breakRune, grantLoan, openChest, spawnLegend } };
