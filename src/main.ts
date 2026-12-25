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
import { setRunning } from './net/cloud';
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
import { clearRun, loadRun, runMeta, saveRun } from './ui/runSave';
import { bossCount, type World } from './sim/world';
import { settlePhase, closeChest, evolve, grantPassive, grantWeapon, openChest } from './sim/progression';
import { dropPickup } from './sim/loot';
import { spawnBoss, spawnLegend, spawnEnemy } from './sim/spawn';
import { spawnTwins } from './sim/twins';
import { breakRune } from './sim/runes';
import { isLegend, LEGEND_BASE, LEGENDS } from './config/legends';
import { grantLoan } from './sim/boons';
import { UpdateModal } from './ui/updateModal';
import { checkUpdate } from './net/version';
import { FeedbackModal } from './ui/feedbackModal';
import { flushFeedback } from './net/feedback';
import { CloudModal } from './ui/cloudModal';
import { DuelHud } from './ui/duelHud';
import { runUpload, submitRun, flushOutbox } from './net/board';
import type { Duel } from './net/duel';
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
  gameSpeed = engine?.world.duel ? 1 : speed.speed; hud.setSpeed(gameSpeed, engine?.world.duel ? 1 : speed.wish);
}
function cycleSpeed(): void { if (engine && engine.world.field.speed > 0) return; speed.set(gameSpeed >= 3 ? 1 : gameSpeed + 1); syncSpeed(); }
/** 每幀檢查是否要自動降速或恢復，切換時提示一次 */
function autoSpeed(w: World, dt: number): void {
  const was = speed.reason, wasSp = gameSpeed;
  speed.update(dt, bossCount(w), w.player.hp / w.player.stats.maxHp); syncSpeed();
  if (gameSpeed === wasSp || w.duel || w.field.speed > 0) return;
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
const title = new TitleModal(ui, store, () => diag.toggle(), (w, s, d) => { starter = w; store.diff = d; const go = (): void => begin(w, s ? seedFromString(s) : undefined); if (runMeta()) confirm.ask('開新的一局？', '上一局的存檔將被覆蓋。', '開新局', go); else go(); }, resumeSaved, (t) => { title.hide(); cloud.present(t); }, () => feedback.present(), () => { title.hide(); lobby.present(); });
const duelHud = new DuelHud(ui);
/** 反饋附帶的環境資訊：版本、螢幕、目前或最近一局 */
const feedback = new FeedbackModal(ui, () => {
  const w = engine?.world, h = store.history[0], run = w ? `進行中 ${w.diff.name} ${Math.round(w.time)}秒 Lv.${w.level}｜${w.weapons.map((i) => i.id + i.level + (i.evolved ? '*' : '')).join()}` : h ? `上一局 ${h.diff ?? ''} ${Math.round(h.time)}秒 Lv.${h.level}` : '尚無紀錄';
  return `${__BUILD__}｜${innerWidth}×${innerHeight} ${matchMedia('(pointer:coarse)').matches ? '觸控' : '滑鼠'}｜${run}`;
});
const update = new UpdateModal(ui);
/** 檢查新版；later＝戰報畫面，可先看完再更新 */
function lookForUpdate(later = false): void { void checkUpdate().then((v) => { update.need = v; if (v && (later ? over.open : !engine)) update.present(later); }); }
const cloud = new CloudModal(ui, () => store.diff, () => starter, startDuel, () => { if (!engine) title.present(); });
// ── 對戰模式 ──
const pvpHud = new PvpHud(ui);
let pvp: PvpGame | null = null;
const lobby = new PvpLobby(ui, () => (store.starter && WEAPON_MAP[store.starter as WeaponId] ? (store.starter as WeaponId) : starter), startPvp, () => { if (!engine) title.present(); });
const pvpEnd = new PvpResult(ui, () => { pvpEnd.hide(); lobby.present(); }, () => { pvpEnd.hide(); toTitle(); });
function startPvp(link: PvpLink): void {
  leaveDuel(); const d = link.data, u = d.u[link.side], world = createWorld(d.seed, (WEAPON_MAP[u.starter as WeaponId] ? u.starter : 'knight_sword') as WeaponId, PVP.diff);
  world.duel = { code: link.code, side: link.side }; world.pvp = newPvp(link.side, d.n); world.stats.tainted = true; // 對戰局不進存活排行榜
  const g = new PvpGame(link, { say: (t, c) => hud.banner(t, c), over: (order, st) => endPvp(g, order, st.pts) }); pvp = g; start(world); pvpHud.start(g);
}
/** 對戰結束：先顯示名次，再於背景寫入 Elo */
function endPvp(g: PvpGame, order: number[], pts: number[]): void {
  pvp = null; engine = null; paused = false; input.enabled = false; hud.root.hidden = true; pvpHud.stop(); levelUp.hide(); roulette.hide(); pauseUi.hide(); confirm.hide(); audio.freeze(false);
  pvpEnd.present(g, order, pts); void g.link.settle(order).finally(() => g.link.close());
}
const debug = new DebugHud(ui, () => engine, renderer), blinkBtn = new BlinkButton(ui, () => { if (!paused) input.blink(); });
setRunning(() => (engine !== null && engine.world.phase !== 'gameover') || runMeta() !== null);
const pauseUi = new PauseModal(ui, { resume, restart: () => confirm.ask('重新開始？', engine?.world.duel ? '對決中重新開始視同認輸，並開一局一般遊戲。' : '本局進度與存檔都會捨棄，也不會列入紀錄。', '重新開始', () => begin(starter)), quit: () => confirm.ask('回到標題？', engine?.world.duel ? '離開視同認輸。' : '本局已自動存檔，可從標題的「繼續上一局」接著打。', '回到標題', () => { autosave(); toTitle(); }), endRun: () => confirm.ask('提早結算？', '立即結束本局，以目前的存活時間與擊殺計算成績並列入紀錄。', '結算', endRun), settings, apply, debug: { state: debug.state, resume: () => { resume(); openPhase(); } }, diag: () => diag.toggle(), feedback: () => feedback.present() });

function apply(): void { input.mode = settings.mode; input.aimMode = settings.aim; audio.setMuted(settings.muted); renderer.cam.shakeScale = settings.shake ? 1 : 0; renderer.fxMode = settings.fx; renderer.fx.textMode = settings.dmgText; speed.enabled = settings.autoSlow; if (engine) bindWorld(engine.world); store.setSettings(settings); layout(); }
/** 把玩家設定交給模擬 */
function bindWorld(w: World): void { w.auto = settings.auto; w.kbScale = 1 - settings.kbCut / 100; }
function layout(): void { document.body.dataset.layout = input.layout; }
function begin(w: WeaponId, seed = (Math.random() * 0xffffffff) >>> 0): void {
  if (update.blocking) { update.present(); return; }
  leaveDuel();
  clearRun();
  start(createWorld(seed, w, store.diff));
}
/** 讓某個世界開始跑（新局或讀檔） */
function start(world: World): void {
  debug.reset(); speed.reset(); autoTold = world.level >= LEVELUP.autoLevel; bindWorld(world);
  audio.unlock(); over.hide(); title.hide(); pauseUi.hide(); levelUp.hide(); roulette.hide();
  if (!world.duel) world.slain = store.slain(LEGENDS.length); // 對決保持雙方一致
  world.view.hw = renderer.cam.hw; world.view.hh = renderer.cam.hh; saveT = 0;
  engine = new Engine(world); syncSpeed(); renderer.reset(); hud.reset(); hud.root.hidden = false; input.clear(); input.enabled = true; paused = false; overT = 0; last = performance.now();
}
/** 對決配對成功：同種子、同難度、同起始武器建立世界，倒數結束才開始跑 */
function startDuel(d: Duel): void {
  const D = d.data!; leaveDuel();
  const world = createWorld(D.seed, D.starter, D.diff); world.duel = { code: d.code, side: d.side };
  start(world); duelHud.start(d);
}
/** 中途離開對決：回報為陣亡（視同認輸） */
function leaveDuel(): void {
  if (pvp) { pvp.forfeit(); pvp = null; pvpHud.stop(); }
  const d = duelHud.duel; if (!d) return;
  const w = engine?.world;
  if (w && w.duel && w.phase !== 'gameover') void d.report({ t: Math.round(w.time * 100) / 100, hp: 0, mhp: Math.round(w.player.stats.maxHp), lv: w.level, k: w.stats.kills, b: w.stats.bossKills, dead: true, paused: false });
  duelHud.stop();
}
/** 讀取存檔：先停在暫停選單，讓玩家準備好再繼續 */
function resumeSaved(): void {
  const w = loadRun();
  if (!w) { title.present(); return; }
  start(w); pause();
}
function autosave(): void { if (engine && !engine.world.duel && engine.world.phase !== 'gameover') saveRun(engine.world); }
function toTitle(): void { leaveDuel(); engine = null; paused = false; input.enabled = false; hud.root.hidden = true; over.hide(); pauseUi.hide(); levelUp.hide(); roulette.hide(); title.present(); if (update.blocking) update.present(); else lookForUpdate(); }
/** 提早結算：直接進入戰報流程（照常寫入紀錄） */
function endRun(): void {
  if (!engine || engine.world.phase === 'gameover') return;
  if (pvp) { toTitle(); return; } // 對戰中提早結束＝放棄
  const w = engine.world; w.stats.endedEarly = true; w.phase = 'gameover'; clearRun();
  levelUp.hide(); roulette.hide(); pauseUi.hide(); paused = false; audio.freeze(false); overT = 1.05; last = performance.now();
}
function pause(): void { if (!engine || paused || engine.world.phase === 'gameover') return; paused = true; autosave(); input.clear(); audio.freeze(true); if (!levelUp.open && !roulette.open) pauseUi.present(engine.world); }
function resume(): void { paused = false; pauseUi.hide(); audio.freeze(false); input.clear(); last = performance.now(); if (engine) engine.acc = 0; }
function resumeFromModal(): void { input.clear(); last = performance.now(); openPhase(); }
/** 依模擬 phase 開啟對應面板 */
function openPhase(): void {
  if (!engine) return; const w = engine.world;
  if (w.phase === 'levelup' && !levelUp.open) { if (debug.auto) { bot.resolve(w); return; } audio.levelUp(); levelUp.present(w); }
  else if (w.phase === 'chest' && !roulette.open) {
    if (debug.auto) { bot.resolve(w); return; }
    if (settings.chestSkip || w.pvp) { skipChest(w); return; } // 對戰中不播轉盤，時間不等人
    roulette.present(w);
  }
}
/** 立即跳過轉盤：獎勵已在開箱時套用，這裡只顯示獲得什麼並繼續 */
function skipChest(w: World): void {
  const c = w.chest; if (!c) return;
  hud.loot(c.tier, c.prizes.map((p) => ({ id: p.choice.id, name: p.choice.name, tag: p.choice.tag, evo: p.choice.kind === 'evolve' || !!w.weapons.find((x) => x.id === p.choice.id)?.evolved })));
  audio.jackpot(c.tier); closeChest(w); openPhase(); // 不清除輸入：按住的方向鍵與搖桿要延續，角色才不會停住
}
function frame(now: number): void {
  requestAnimationFrame(frame);
  const raw = Math.max(0, (now - last) / 1000), dt = Math.min(MAX_FRAME_DT, raw); last = now;
  if (resizeQueued) doResize();
  if (!engine) { diag.update(raw); blinkBtn.update(null); return; }
  const w = engine.world;
  if (duelHud.duel) duelHud.update(w, paused);
  if (pvp) { pvp.update(w, dt); if (!engine) { renderer.draw(w, 0, 0); return; } pvpHud.update(w, dt); }
  const waiting = (duelHud.duel !== null && duelHud.waitMs() > 0) || (pvp !== null && pvp.waitMs() > 0);
  if (!paused && !waiting) {
    if (raw < 0.25 && w.phase === 'playing') renderer.lod.push(raw * 1000);
    if (debug.auto || debug.scale !== 1) w.stats.tainted = true;
    saveT += raw; if (saveT > 30 && w.phase === 'playing') { saveT = 0; autosave(); }
    if (settings.auto.on && w.level >= LEVELUP.autoLevel - 1) seedPlan(w, settings.auto);
    if (!autoTold && autoActive(w)) { autoTold = true; hud.banner(`Lv.${LEVELUP.autoLevel}：改為依志願自動升級（暫停 → 志願 可調整）`, 'good'); }
    const t0 = performance.now(); w.evN = 0;
    engine.advance(dt, debug.auto ? bot.think(w) : input.read(renderer.cam, w.player.x, w.player.y), debug.scale * gameSpeed); engine.simMs = performance.now() - t0;
    if (w.phase === 'playing') autoSpeed(w, raw);
    if (!w.stats.tainted) for (let i = 0; i < w.evN; i++) { const e = w.events[i]; if (e.type === 'bossKill' && isLegend(e.a)) store.addSlain(e.a - LEGEND_BASE); }
    renderer.consume(w); audio.consume(w); hud.consume(w); w.evN = 0;
    openPhase(); roulette.update(dt);
    if (w.phase === 'gameover' && !over.open) {
      if (overT === 0) { audio.gameOver(); clearRun(); }
      overT += dt;
      if (overT > 1.1) { input.enabled = false; const s = w.stats; over.present(w, store.record({ time: w.time, level: w.level, kills: s.kills, bosses: s.bossKills, score: s.score, seed: w.seed, diff: w.diff.id })); if (w.duel) over.root.querySelector('header')?.append(duelHud.resultEl); void submitRun(runUpload(w)); lookForUpdate(true); }
    }
    hud.update(w, dt);
  }
  renderer.draw(w, engine.alpha, paused ? 0 : dt); debug.update(raw); diag.update(raw); blinkBtn.update(paused || waiting ? null : w);
}
function doResize(): void { resizeQueued = false; renderer.resize(innerWidth, innerHeight, devicePixelRatio || 1); if (engine) { engine.world.view.hw = renderer.cam.hw; engine.world.view.hh = renderer.cam.hh; } layout(); }
addEventListener('resize', () => (resizeQueued = true)); addEventListener('orientationchange', () => (resizeQueued = true));
addEventListener('pagehide', () => autosave());
document.addEventListener('visibilitychange', () => { if (document.hidden) { autosave(); pause(); audio.freeze(true); } else { last = performance.now(); if (!paused || levelUp.open || roulette.open) { paused = false; audio.freeze(false); } } });
addEventListener('pointerdown', () => { if (!paused) audio.unlock(); }, { capture: true });
addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
  if (confirm.key(e.code)) { e.preventDefault(); return; }
  if (!paused) audio.unlock();
  if (update.key(e.code)) return;
  if (feedback.key(e.code) || cloud.key(e.code) || lobby.key(e.code)) return;
  if (title.key(e.code) || roulette.key(e.code) || levelUp.key(e.code)) { e.preventDefault(); return; }
  if (!paused && pvpHud.key(e.code)) return;
  if (e.code === 'KeyG') { switchFx(); return; }
  if (e.code === 'KeyF' && engine && engine.world.phase === 'playing' && !paused) { cycleSpeed(); return; }
  if ((e.code === 'Space' || e.code === 'ShiftLeft' || e.code === 'ShiftRight') && engine && !paused && engine.world.phase === 'playing') { e.preventDefault(); if (!e.repeat) input.blink(); return; }
  if (e.code === 'Escape' || e.code === 'KeyP') { if (pauseUi.open) resume(); else if (!levelUp.open && !roulette.open) pause(); }
});
apply(); toTitle(); requestAnimationFrame(frame); void flushOutbox(); void flushFeedback();
// 自動化測試掛勾（唯讀使用）
(window as unknown as Record<string, unknown>).__game = { get engine() { return engine; }, get pvp() { return pvp; }, renderer, debug, input, audio, begin, dev: { dropPickup, grantPassive, grantWeapon, evolve, spawnEnemy, spawnBoss, spawnTwins, breakRune, grantLoan, openChest, spawnLegend } };
