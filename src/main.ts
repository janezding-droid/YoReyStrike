/** 啟動入口：生命週期組裝、DPR／視窗自適應、暫停規則。 */
import { AudioEngine } from './audio/audioEngine';
import { LEVELUP, MAX_FRAME_DT } from './config/balance';
import type { WeaponId } from './config/weapons';
import { InputManager } from './input/inputManager';
import { Renderer } from './render/renderer';
import { Bot } from './sim/bot';
import { createWorld, Engine } from './sim/engine';
import { seedFromString } from './sim/rng';
import { InputDiag } from './ui/inputDiag';
import { BlinkButton } from './ui/blinkButton';
import { isAdmin, setRunning } from './net/cloud';
import { gmTarget, Presence } from './net/online';
import { resumeCoop, type CoopNet } from './net/coop';
import { newCoop } from './sim/coop';
import { mateFx } from './sim/coopGhost';
import { CoopGame } from './ui/coopGame';
import { CoopHud, CoopLobby } from './ui/coopUi';
import { applyGm } from './ui/gm';
import { PVP } from './config/pvp';
import { WEAPON_MAP } from './config/weapons';
import { newPvp } from './sim/pvp';
import type { PvpLink } from './net/pvp';
import { PvpGame } from './ui/pvpGame';
import { PvpHud, PvpResult } from './ui/pvpHud';
import { PvpLobby } from './ui/pvpLobby';
import { ConfirmModal } from './ui/confirmModal';
import { DebugHud } from './ui/debugHud';
import { GameOverModal, TitleModal } from './ui/gameOverModal';
import { Hud } from './ui/hud';
import { LevelUpModal } from './ui/levelUpModal';
import { PauseModal, type Settings } from './ui/pauseCodexModal';
import { RouletteModal } from './ui/rouletteModal';
import { Store } from './ui/store';
import { clearRun, loadRun, newSlot, runMeta, saveRun, soloRuns, type Slot } from './ui/runSave';
import { bossCount, type World } from './sim/world';
import { settlePhase, closeChest, evolve, grantPassive, grantWeapon, openChest } from './sim/progression';
import { dropPickup } from './sim/loot';
import { spawnBoss, spawnLegend, spawnEnemy } from './sim/spawn';
import { spawnTwins } from './sim/twins';
import { breakRune } from './sim/runes';
import { grantLoan } from './sim/boons';
import { UpdateModal } from './ui/updateModal';
import { checkUpdate } from './net/version';
import { Guide, GuideCard, guideWorld } from './ui/guide';
import { FeedbackModal } from './ui/feedbackModal';
import { flushFeedback } from './net/feedback';
import { CloudModal } from './ui/cloudModal';
import { runUpload, submitCoopLegends, submitPvpRun, submitRun, flushOutbox } from './net/board';
import { activeFx, pickFx } from './sim/schools';
import { SCHOOL_MAP, type SchoolId } from './config/schools';
import { AutoSpeed } from './ui/autoSpeed';
import { defaultPlan, seedPlan } from './ui/wishPanel';
import { autoActive, autoResolve } from './sim/progression';
import './ui/style.css';

const canvas = document.getElementById('game') as HTMLCanvasElement, ui = document.getElementById('ui') as HTMLElement;
const store = new Store(), audio = new AudioEngine(), renderer = new Renderer(canvas), input = new InputManager(canvas, ui), bot = new Bot();
const settings: Settings = { mode: 'auto', aim: 'auto', muted: false, shake: true, fx: 'clear', dmgText: 'all', detail: false, chestSkip: false, autoSlow: true, kbCut: 0, ...store.settings, auto: { ...defaultPlan(), ...store.settings.auto } };
let autoTold = false;
/** 目前這一局存在哪一格；gmSpeed：管理員互動指定的倍速（0＝正常） */
let slot: Slot = 'a', gmSpeed = 0;
let engine: Engine | null = null, saveT = 0, paused = false, starter: WeaponId = 'knight_sword', last = performance.now(), overT = 0, resizeQueued = true;

const confirm = new ConfirmModal(ui);
const diag = new InputDiag(ui, input, () => engine, () => paused);
const hud = new Hud(ui, () => pause(), () => cycleSpeed(), (id) => switchFx(id));
/** 切換額外效果（同時只能啟用一個） */
function switchFx(id?: SchoolId): void {
  const w = engine?.world; if (!w || w.phase !== 'playing' || paused) return;
  const was = activeFx(w), now = pickFx(w, id); if (now && now !== was) hud.banner(`額外效果改為【${SCHOOL_MAP[now].fxName}】`, 'good');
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
  gameSpeed = speed.speed; hud.setSpeed(gameSpeed, speed.wish);
}
function cycleSpeed(): void { if (engine && engine.world.field.speed > 0) return; if (coop && engine) { coop.vote(engine.world); return; } speed.set(gameSpeed >= 3 ? 1 : gameSpeed + 1); syncSpeed(); }
/** 每幀檢查是否要自動降速或恢復，切換時提示一次 */
function autoSpeed(w: World, dt: number): void {
  const was = speed.reason, wasSp = gameSpeed;
  speed.update(dt, bossCount(w), w.player.hp / w.player.stats.maxHp); syncSpeed();
  if (gameSpeed === wasSp || w.duel || w.coop || gmSpeed > 0 || w.field.speed > 0) return;
  if (speed.reason) hud.banner(speed.reason === 'boss' ? '首領在場，暫時回到 1 倍速' : '生命偏低，暫時回到 1 倍速', '', true);
  else if (was) hud.banner(`恢復 ${gameSpeed} 倍速`, '', true);
}
const levelUp = new LevelUpModal(ui, resumeFromModal, () => audio.click(), settings, () => store.setSettings(settings), () => {
  // 選牌途中切換：這一次就交給志願處理
  const w = engine?.world; if (!w) return;
  settings.auto.on = true; seedPlan(w, settings.auto); store.setSettings(settings); levelUp.hide();
  autoResolve(w); w.choices = []; w.phase = 'playing'; settlePhase(w); resumeFromModal();
});
const roulette = new RouletteModal(ui, resumeFromModal, audio, () => { settings.chestSkip = true; store.setSettings(settings); });
const over = new GameOverModal(ui, (seed) => confirm.ask(seed === undefined ? '再戰一場？' : '以同種子重玩？', '將離開這份戰報並開始新的一局。', '開始', () => begin(starter, seed)), () => confirm.ask('回到標題？', '將離開這份戰報。成績已經保存。', '回到標題', toTitle));
const title = new TitleModal(ui, store, () => diag.toggle(), (w, s, d) => { starter = w; store.diff = d; const go = (): void => newGame(s); if (!store.guided && !store.history.length && !soloRuns().length) guideCard.offer(startGuide, () => { store.guided = true; go(); }); else go(); }, resumeSaved, (t) => { title.hide(); cloud.present(t); }, () => feedback.present(), () => { title.hide(); lobby.present(); }, () => { title.hide(); coopLobby.present(); }, startGuide);
/** 開新局：會蓋掉存檔時先確認 */
function newGame(s = ''): void {
  const go = (): void => begin(starter, s ? seedFromString(s) : undefined), n = newSlot();
  if (n.over) confirm.ask('開新的一局？', soloRuns().length > 1 ? '其中一格存檔將被覆蓋，另一格會保留。' : '上一局的存檔將被覆蓋。', '開新局', go); else go();
}
// ── 新手導引：練習世界不存檔、不計入紀錄 ──
const guideCard = new GuideCard(ui), guide = new Guide(ui, endGuide);
function startGuide(): void { if (update.blocking) { update.present(); return; } leaveDuel(); const w = guideWorld(); start(w); w.cheats.noXp = true; document.body.dataset.guide = '1'; guide.start(w); }
function endGuide(done: boolean): void { store.guided = true; toTitle(); guideCard.end(done, () => newGame(), () => undefined); }
/** 反饋附帶的環境資訊：版本、螢幕、目前或最近一局 */
const feedback = new FeedbackModal(ui, () => {
  const w = engine?.world, h = store.history[0], run = w ? `進行中 ${w.diff.name} ${Math.round(w.time)}秒 Lv.${w.level}｜${w.weapons.map((i) => i.id + i.level + (i.evolved ? '*' : '')).join()}` : h ? `上一局 ${h.diff ?? ''} ${Math.round(h.time)}秒 Lv.${h.level}` : '尚無紀錄';
  return `${__BUILD__}｜${innerWidth}×${innerHeight} ${matchMedia('(pointer:coarse)').matches ? '觸控' : '滑鼠'}｜${run}`;
});
const update = new UpdateModal(ui);
/** 檢查新版；later＝戰報畫面，可先看完再更新 */
function lookForUpdate(later = false): void { void checkUpdate().then((v) => { update.need = v; if (v && (later ? over.open : !engine)) update.present(later); }); }
const cloud = new CloudModal(ui, () => store.diff, () => { if (!engine) title.present(); });
// ── 對戰模式 ──
const pvpHud = new PvpHud(ui);
let pvp: PvpGame | null = null;
const lobby = new PvpLobby(ui, () => (store.starter && WEAPON_MAP[store.starter as WeaponId] ? (store.starter as WeaponId) : starter), startPvp, () => { if (!engine) title.present(); });
const pvpEnd = new PvpResult(ui, () => { pvpEnd.hide(); lobby.present(); }, () => { pvpEnd.hide(); toTitle(); });
function startPvp(link: PvpLink): void {
  leaveDuel(); const d = link.data, u = d.u[link.side], world = createWorld(d.seed, (WEAPON_MAP[u.starter as WeaponId] ? u.starter : 'knight_sword') as WeaponId, PVP.diff);
  world.duel = { code: link.code, side: link.side }; world.pvp = newPvp(link.side, d.n, d.mode); world.stats.tainted = true; // 對戰局不進存活排行榜
  const g = new PvpGame(link, { say: (t, c) => hud.banner(t, c), over: (order, st) => endPvp(g, order, st.pts) }); pvp = g; start(world); pvpHud.start(g);
}
/** 對戰結束：先顯示名次，再於背景寫入 Elo */
function endPvp(g: PvpGame, order: number[], pts: number[]): void {
  if (engine && !g.link.practice) void submitPvpRun(engine.world);
  pvp = null; engine = null; paused = false; input.enabled = false; hud.root.hidden = true; pvpHud.stop(); levelUp.hide(); roulette.hide(); pauseUi.hide(); confirm.hide(); audio.freeze(false);
  pvpEnd.present(g, order, pts); void g.link.settle(order).finally(() => g.link.close());
}
// ── 合作模式 ──
let coop: CoopGame | null = null;
const coopHud = new CoopHud(ui, (t) => hud.banner(t, '', true));
const coopLobby = new CoopLobby(ui, () => store.diff, () => (store.starter && WEAPON_MAP[store.starter as WeaponId] ? (store.starter as WeaponId) : starter), (n) => startCoop(n, null), resumeCoopSave, () => { if (!engine) title.present(); });
function startCoop(net: CoopNet, saved: World | null): void {
  leaveDuel(); const d = net.data, me = d.u[net.side], world = saved ?? createWorld(d.seed, (WEAPON_MAP[me.starter as WeaponId] ? me.starter : 'knight_sword') as WeaponId, d.diff);
  world.coop ??= newCoop(net.side); world.mates = []; world.ghosts = []; if (saved) { world.coop.lead = false; world.coop.term = 0; } world.stats.tainted = true; // 不計入排行榜
  const g = new CoopGame(net, { say: (t, c) => hud.banner(t, c, false, c === 'ex' ? 5 : 0), over: () => { /* 由戰報流程接手 */ }, chat: (i, n, t) => coopHud.chat.push(i, n, t) }); start(world); slot = 'coop'; coop = g; coopHud.start(g); syncSpeed(); autosave();
}
async function resumeCoopSave(): Promise<string> {
  const m = runMeta('coop'), w = m && loadRun('coop'); if (!m?.cid || !w) return '找不到合作存檔。'; const n = await resumeCoop(m.cid, m.side ?? 0);
  if (typeof n === 'string') { if (n === 'over') { clearRun('coop'); return '這支隊伍已經全滅，存檔已結束。'; } return n; } coopLobby.hide(); startCoop(n, w); pause(); return '';
}
const debug = new DebugHud(ui, () => engine, renderer), blinkBtn = new BlinkButton(ui, () => { if (!paused) input.blink(); });
setRunning(() => (engine !== null && engine.world.phase !== 'gameover') || soloRuns().length > 0 || runMeta('coop') !== null);
const presence = new Presence();
const pauseUi = new PauseModal(ui, { resume, restart: () => confirm.ask('重新開始？', guide.on ? '離開導引，開一局一般遊戲。' : engine?.world.duel ? '對戰中重新開始視同認輸，並開一局一般遊戲。' : coop ? '你會退出合作局（進度已存檔），並開一局一般遊戲。' : '本局進度與存檔都會捨棄，也不會列入紀錄。', '重新開始', () => { if (guide.on) { toTitle(); newGame(); return; } if (!pvp && !coop) clearRun(slot); begin(starter); }), quit: () => confirm.ask('回到標題？', guide.on ? '導引不會存檔，之後可從標題再玩一次。' : engine?.world.duel ? '離開視同認輸。' : coop ? '進度已存檔，可從「合作」繼續；隊友會收到你退出的戰報。' : '本局已自動存檔，可從標題的「繼續上一局」接著打。', '回到標題', () => { autosave(); toTitle(); }), endRun: () => confirm.ask('提早結算？', '立即結束本局，以目前的存活時間與擊殺計算成績並列入紀錄。', '結算', endRun), settings, apply, debug: { state: debug.state, resume: () => { resume(); openPhase(); } }, diag: () => diag.toggle(), feedback: () => feedback.present() });

function apply(): void { input.mode = settings.mode; input.aimMode = settings.aim; audio.setMuted(settings.muted); renderer.cam.shakeScale = settings.shake ? 1 : 0; renderer.fxMode = settings.fx; renderer.fx.textMode = settings.dmgText; speed.enabled = settings.autoSlow; if (engine) bindWorld(engine.world); store.setSettings(settings); layout(); }
/** 把玩家設定交給模擬 */
function bindWorld(w: World): void { w.auto = settings.auto; w.kbScale = 1 - settings.kbCut / 100; }
function layout(): void { document.body.dataset.layout = input.layout; }
function begin(w: WeaponId, seed = (Math.random() * 0xffffffff) >>> 0): void {
  if (update.blocking) { update.present(); return; }
  leaveDuel();
  const s = newSlot(); clearRun(s.slot); start(createWorld(seed, w, store.diff)); slot = s.slot;
}
/** 讓某個世界開始跑（新局或讀檔） */
function start(world: World): void {
  gmSpeed = 0; const solo = !world.pvp && !world.duel && !world.coop; world.cheats.noXp = world.cheats.blink = solo && isAdmin(); if (!solo || !isAdmin()) world.cheats.noBoss = false; if (isAdmin()) world.stats.tainted = true;
  debug.reset(); speed.reset(); autoTold = world.level >= LEVELUP.autoLevel; bindWorld(world);
  audio.unlock(); over.hide(); title.hide(); pauseUi.hide(); levelUp.hide(); roulette.hide();
  world.view.hw = renderer.cam.hw; world.view.hh = renderer.cam.hh; saveT = 0;
  engine = new Engine(world); syncSpeed(); renderer.reset(); hud.reset(); hud.root.hidden = false; input.clear(); input.enabled = true; paused = false; overT = 0; last = performance.now();
}
/** 中途離開連線局：對戰視同認輸；合作保留進度並通知隊友 */
function leaveDuel(): void {
  if (guide.on) { guide.stop(); delete document.body.dataset.guide; }
  if (pvp) { pvp.forfeit(); pvp = null; pvpHud.stop(); }
  if (coop) { const w = engine?.world; autosave(); if (w) coop.quit(w); coop = null; coopHud.stop(); }
}
/** 讀取存檔：先停在暫停選單，讓玩家準備好再繼續 */
function resumeSaved(from: Slot): void {
  const w = loadRun(from);
  if (!w) { title.present(); return; }
  start(w); slot = from; pause();
}
function autosave(): void {
  const w = engine?.world; if (!w || w.duel || guide.on || w.phase === 'gameover') return;
  if (coop) { const d = coop.net.data; saveRun(w, 'coop', { cid: coop.net.cid, side: coop.net.side, who: Object.entries(d.u).filter(([i]) => Number(i) !== coop!.net.side).map(([, u]) => u?.name).filter(Boolean).join('、') }); } else saveRun(w, slot);
}
function toTitle(): void { leaveDuel(); engine = null; paused = false; input.enabled = false; hud.root.hidden = true; over.hide(); pauseUi.hide(); levelUp.hide(); roulette.hide(); title.present(); if (update.blocking) update.present(); else lookForUpdate(); }
/** 提早結算：直接進入戰報流程（照常寫入紀錄） */
function endRun(): void {
  if (!engine || engine.world.phase === 'gameover') return;
  if (pvp || guide.on) { toTitle(); return; } // 對戰中提早結束＝放棄
  if (coop) { autosave(); toTitle(); return; } // 合作局不能單方面結算：等同退出
  const w = engine.world; w.stats.endedEarly = true; w.phase = 'gameover'; clearRun(slot);
  levelUp.hide(); roulette.hide(); pauseUi.hide(); paused = false; audio.freeze(false); overT = 1.05; last = performance.now();
}
function pause(): void { if (!engine || paused || engine.world.phase === 'gameover') return; paused = true; autosave(); input.clear(); audio.freeze(true); if (!levelUp.open && !roulette.open) pauseUi.present(engine.world); }
function resume(): void { paused = false; pauseUi.hide(); audio.freeze(false); input.clear(); last = performance.now(); if (engine) engine.acc = 0; }
function resumeFromModal(): void { input.release(); last = performance.now(); openPhase(); }
/** 依模擬 phase 開啟對應面板 */
function openPhase(): void {
  if (!engine) return; const w = engine.world;
  if (w.phase === 'levelup' && !levelUp.open) { if (debug.auto) { bot.resolve(w); return; } audio.levelUp(); input.hold(); levelUp.present(w); }
  else if (w.phase === 'chest' && !roulette.open) {
    if (debug.auto) { bot.resolve(w); return; }
    if (settings.chestSkip || w.pvp) { skipChest(w); return; } // 對戰中不播轉盤，時間不等人
    input.hold(); roulette.present(w);
  }
}
/** 面板開著但模擬已離開該階段（傳送進決鬥、隊伍結算等）：一律收起，不留下按不動的面板 */
function dropStale(w: World): void {
  const a = levelUp.open && w.phase !== 'levelup', b = roulette.open && w.phase !== 'chest'; if (!a && !b) return;
  if (a) levelUp.hide(); if (b) roulette.hide(); input.release(); if (paused && !pauseUi.open) { paused = false; audio.freeze(false); }
}
/** 立即跳過轉盤：獎勵已在開箱時套用，這裡只顯示獲得什麼並繼續 */
function skipChest(w: World): void {
  const c = w.chest; if (!c) return;
  hud.loot(c.tier, c.prizes.map((p) => ({ id: p.choice.id, name: p.choice.name, tag: p.choice.tag, evo: p.choice.kind === 'evolve' || !!w.weapons.find((x) => x.id === p.choice.id)?.evolved })));
  audio.jackpot(c.tier); closeChest(w); openPhase(); // 不清除輸入：按住的方向鍵與搖桿要延續，角色才不會停住
}
const IDLE = { mx: 0, my: 0, aim: false, ax: 1, ay: 0 };
function frame(now: number): void {
  requestAnimationFrame(frame);
  const raw = Math.max(0, (now - last) / 1000), dt = Math.min(MAX_FRAME_DT, raw); last = now;
  if (resizeQueued) doResize();
  if (!engine) { presence.update(null, false, 1, () => undefined); diag.update(raw); blinkBtn.update(null); return; }
  const w = engine.world;
  if (pvp) { pvp.update(w, dt); if (!engine) { renderer.draw(w, 0, 0); return; } pvpHud.update(w, dt); }
  if (coop) { coop.update(w, raw, paused || w.phase === 'levelup' || w.phase === 'chest'); coopHud.update(w, raw); }
  dropStale(w);
  const allow = !!settings.gm && gmTarget(); presence.update(guide.on ? null : w, allow, gameSpeed, (c) => applyGm(w, c, (v) => { gmSpeed = v; syncSpeed(); }));
  const waiting = pvp !== null && pvp.waitMs() > 0;
  // 合作：暫停時戰場照常進行，只有自己不動、不出手也不會被攻擊
  if ((!paused || coop) && !waiting) {
    if (raw < 0.25 && w.phase === 'playing') renderer.lod.push(raw * 1000);
    if (debug.auto || debug.scale !== 1) w.stats.tainted = true;
    saveT += raw; if (saveT > 30 && w.phase === 'playing') { saveT = 0; autosave(); }
    if (settings.auto.on && w.level >= LEVELUP.autoLevel - 1) seedPlan(w, settings.auto);
    if (!autoTold && autoActive(w)) { autoTold = true; hud.banner(`Lv.${LEVELUP.autoLevel}：改為依志願自動升級（暫停 → 志願 可調整）`, 'good'); }
    const t0 = performance.now(); w.evN = 0;
    engine.advance(dt, paused ? IDLE : debug.auto ? bot.think(w) : input.read(renderer.cam, w.player.x, w.player.y), debug.scale * gameSpeed); engine.simMs = performance.now() - t0;
    if (w.phase === 'playing' || coop) autoSpeed(w, raw); if (coop) mateFx.on = engine.simMs < (mateFx.on ? 14 : 7);
    renderer.consume(w); audio.consume(w); hud.consume(w); w.evN = 0;
    if (!paused) openPhase(); roulette.update(dt);
    if (w.phase === 'gameover' && !over.open) {
      if (overT === 0) { audio.gameOver(); clearRun(slot); }
      overT += dt;
      if (overT > 1.1) { input.enabled = false; const s = w.stats; over.present(w, w.coop || isAdmin() ? { best: null, isBest: false } : store.record({ time: w.time, level: w.level, kills: s.kills, bosses: s.bossKills, score: s.score, seed: w.seed, diff: w.diff.id })); if (coop) { void submitCoopLegends(w); coop = null; coopHud.stop(); } void submitRun(runUpload(w)); lookForUpdate(true); }
    }
    hud.update(w, dt); guide.update(w, dt);
    if (!engine) return; // 導引剛結束，已回到標題
  }
  renderer.draw(w, engine.alpha, paused && !coop ? 0 : dt); debug.update(raw); diag.update(raw); blinkBtn.update(paused || waiting ? null : w);
}
function doResize(): void { resizeQueued = false; renderer.resize(innerWidth, innerHeight, devicePixelRatio || 1); if (engine) { engine.world.view.hw = renderer.cam.hw; engine.world.view.hh = renderer.cam.hh; } layout(); }
addEventListener('resize', () => (resizeQueued = true)); addEventListener('orientationchange', () => (resizeQueued = true));
addEventListener('pagehide', () => autosave());
document.addEventListener('visibilitychange', () => { if (document.hidden) { autosave(); pause(); if (coop && engine) coop.away(engine.world); audio.freeze(true); } else { last = performance.now(); if (!paused || levelUp.open || roulette.open) { paused = false; audio.freeze(false); } } });
addEventListener('pointerdown', () => { if (!paused) audio.unlock(); }, { capture: true });
addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
  if (confirm.key(e.code)) { e.preventDefault(); return; }
  if (!paused) audio.unlock();
  if (update.key(e.code)) return;
  if (guideCard.key(e.code)) { e.preventDefault(); return; }
  if (feedback.key(e.code) || cloud.key(e.code) || lobby.key(e.code) || coopLobby.key(e.code)) return;
  if (title.key(e.code) || roulette.key(e.code) || levelUp.key(e.code)) { e.preventDefault(); return; }
  if (!paused && pvpHud.key(e.code)) return;
  if (e.code === 'KeyG') { switchFx(); return; }
  if (e.code === 'KeyF' && engine && engine.world.phase === 'playing' && !paused) { cycleSpeed(); return; }
  if ((e.code === 'Space' || e.code === 'ShiftLeft' || e.code === 'ShiftRight') && engine && !paused && engine.world.phase === 'playing') { e.preventDefault(); if (!e.repeat) input.blink(); return; }
  if (e.code === 'Escape' || e.code === 'KeyP') { if (pauseUi.open) resume(); else if (!levelUp.open && !roulette.open) pause(); }
});
apply(); toTitle(); requestAnimationFrame(frame); void flushOutbox(); void flushFeedback();
// 自動化測試掛勾（唯讀使用）
(window as unknown as Record<string, unknown>).__game = { get engine() { return engine; }, get pvp() { return pvp; }, get coop() { return coop; }, get slot() { return slot; }, get guide() { return guide; }, renderer, debug, input, audio, begin, dev: { dropPickup, grantPassive, grantWeapon, evolve, spawnEnemy, spawnBoss, spawnTwins, breakRune, grantLoan, openChest, spawnLegend } };
