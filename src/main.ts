/** 啟動入口：生命週期組裝、DPR／視窗自適應、暫停規則。 */
import { AudioEngine } from './audio/audioEngine';
import { MAX_FRAME_DT } from './config/balance';
import type { WeaponId } from './config/weapons';
import { InputManager } from './input/inputManager';
import { Renderer } from './render/renderer';
import { Bot } from './sim/bot';
import { createWorld, Engine } from './sim/engine';
import { seedFromString } from './sim/rng';
import { InputDiag } from './ui/inputDiag';
import { ConfirmModal } from './ui/confirmModal';
import { DebugHud } from './ui/debugHud';
import { GameOverModal, TitleModal } from './ui/gameOverModal';
import { Hud } from './ui/hud';
import { LevelUpModal } from './ui/levelUpModal';
import { PauseModal, type Settings } from './ui/pauseCodexModal';
import { RouletteModal } from './ui/rouletteModal';
import { Store } from './ui/store';
import { clearRun, loadRun, runMeta, saveRun } from './ui/runSave';
import type { World } from './sim/world';
import { closeChest, evolve, grantPassive, grantWeapon, openChest } from './sim/progression';
import { dropPickup } from './sim/loot';
import { spawnEnemy } from './sim/spawn';
import { CloudModal } from './ui/cloudModal';
import { DuelHud } from './ui/duelHud';
import { runUpload, submitRun, flushOutbox } from './net/board';
import type { Duel } from './net/duel';
import './ui/style.css';

const canvas = document.getElementById('game') as HTMLCanvasElement, ui = document.getElementById('ui') as HTMLElement;
const store = new Store(), audio = new AudioEngine(), renderer = new Renderer(canvas), input = new InputManager(canvas, ui), bot = new Bot();
const settings: Settings = { mode: 'auto', aim: 'auto', muted: false, shake: true, fx: 'clear', dmgText: 'all', detail: false, chestSkip: false, ...store.settings };
let engine: Engine | null = null, saveT = 0, paused = false, starter: WeaponId = 'knight_sword', last = performance.now(), overT = 0, resizeQueued = true;

const confirm = new ConfirmModal(ui);
const diag = new InputDiag(ui, input, () => engine, () => paused);
const hud = new Hud(ui, () => pause(), () => setSpeed(gameSpeed >= 3 ? 1 : gameSpeed + 1));
/** 遊戲速度 1×／2×／3×：首領登場時自動回到 1×；對決中固定 1× */
let gameSpeed = 1, lastBosses = 0;
function setSpeed(n: number): void { gameSpeed = engine?.world.duel ? 1 : n; hud.setSpeed(gameSpeed); }
const levelUp = new LevelUpModal(ui, resumeFromModal, () => audio.click(), settings, () => store.setSettings(settings));
const roulette = new RouletteModal(ui, resumeFromModal, audio, () => { settings.chestSkip = true; store.setSettings(settings); });
const over = new GameOverModal(ui, (seed) => confirm.ask(seed === undefined ? '再戰一場？' : '以同種子重玩？', '將離開這份戰報並開始新的一局。', '開始', () => begin(starter, seed)), () => confirm.ask('回到標題？', '將離開這份戰報。成績已經保存。', '回到標題', toTitle));
const title = new TitleModal(ui, store, () => diag.toggle(), (w, s, d) => { starter = w; store.diff = d; const go = (): void => begin(w, s ? seedFromString(s) : undefined); if (runMeta()) confirm.ask('開新的一局？', '上一局的存檔將被覆蓋。', '開新局', go); else go(); }, resumeSaved, (t) => { title.hide(); cloud.present(t); });
const duelHud = new DuelHud(ui);
const cloud = new CloudModal(ui, () => store.diff, () => starter, startDuel, () => { if (!engine) title.present(); });
const debug = new DebugHud(ui, () => engine, renderer);
const pauseUi = new PauseModal(ui, { resume, restart: () => confirm.ask('重新開始？', engine?.world.duel ? '對決中重新開始視同認輸，並開一局一般遊戲。' : '本局進度與存檔都會捨棄，也不會列入紀錄。', '重新開始', () => begin(starter)), quit: () => confirm.ask('回到標題？', engine?.world.duel ? '對決中離開視同認輸，本局以目前成績結算。' : '本局已自動存檔，可從標題的「繼續上一局」接著打。', '回到標題', () => { autosave(); toTitle(); }), endRun: () => confirm.ask('提早結算？', '立即結束本局，以目前的存活時間與擊殺計算成績並列入紀錄。', '結算', endRun), settings, apply, debug: () => debug.toggle(), diag: () => diag.toggle() });

function apply(): void { input.mode = settings.mode; input.aimMode = settings.aim; audio.setMuted(settings.muted); renderer.cam.shakeScale = settings.shake ? 1 : 0; renderer.fxMode = settings.fx; renderer.fx.textMode = settings.dmgText; store.setSettings(settings); layout(); }
function layout(): void { document.body.dataset.layout = input.layout; }
function begin(w: WeaponId, seed = (Math.random() * 0xffffffff) >>> 0): void {
  leaveDuel();
  clearRun();
  start(createWorld(seed, w, store.diff));
}
/** 讓某個世界開始跑（新局或讀檔） */
function start(world: World): void {
  gameSpeed = 1; hud.setSpeed(1); lastBosses = world.wave.bossesAlive;
  audio.unlock(); over.hide(); title.hide(); pauseUi.hide(); levelUp.hide(); roulette.hide();
  world.view.hw = renderer.cam.hw; world.view.hh = renderer.cam.hh; saveT = 0;
  engine = new Engine(world); renderer.reset(); hud.reset(); hud.root.hidden = false; input.clear(); input.enabled = true; paused = false; overT = 0; last = performance.now();
}
/** 對決配對成功：同種子、同難度、同起始武器建立世界，倒數結束才開始跑 */
function startDuel(d: Duel): void {
  const D = d.data!; leaveDuel();
  const world = createWorld(D.seed, D.starter, D.diff); world.duel = { code: d.code, side: d.side };
  start(world); duelHud.start(d);
}
/** 中途離開對決：回報為陣亡（視同認輸） */
function leaveDuel(): void {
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
function toTitle(): void { leaveDuel(); engine = null; paused = false; input.enabled = false; hud.root.hidden = true; over.hide(); pauseUi.hide(); title.present(); }
/** 提早結算：直接進入戰報流程（照常寫入紀錄） */
function endRun(): void {
  if (!engine || engine.world.phase === 'gameover') return;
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
    if (settings.chestSkip) { skipChest(w); return; }
    roulette.present(w);
  }
}
/** 立即跳過轉盤：獎勵已在開箱時套用，這裡只顯示獲得什麼並繼續 */
function skipChest(w: World): void {
  const c = w.chest; if (!c) return;
  hud.loot(c.tier, c.prizes.map((p) => ({ id: p.choice.id, name: p.choice.name, tag: p.choice.tag, evo: p.choice.kind === 'evolve' || !!w.weapons.find((x) => x.id === p.choice.id)?.evolved })));
  audio.jackpot(c.tier); closeChest(w); resumeFromModal();
}
function frame(now: number): void {
  requestAnimationFrame(frame);
  const raw = Math.max(0, (now - last) / 1000), dt = Math.min(MAX_FRAME_DT, raw); last = now;
  if (resizeQueued) doResize();
  if (!engine) { diag.update(raw); return; }
  const w = engine.world;
  if (duelHud.duel) duelHud.update(w, paused);
  const waiting = duelHud.duel !== null && duelHud.waitMs() > 0;
  if (!paused && !waiting) {
    if (raw < 0.25 && w.phase === 'playing') renderer.lod.push(raw * 1000);
    if (debug.auto || debug.scale !== 1) w.stats.tainted = true;
    saveT += raw; if (saveT > 30 && w.phase === 'playing') { saveT = 0; autosave(); }
    const t0 = performance.now(); w.evN = 0;
    engine.advance(dt, debug.auto ? bot.think(w) : input.read(renderer.cam, w.player.x, w.player.y), debug.scale * gameSpeed); engine.simMs = performance.now() - t0;
    // 首領數變多（任何方式登場）就回到 1 倍速
    if (w.wave.bossesAlive > lastBosses && gameSpeed !== 1) { setSpeed(1); hud.banner('首領登場，已回到 1 倍速', ''); }
    lastBosses = w.wave.bossesAlive;
    renderer.consume(w); audio.consume(w); hud.consume(w); w.evN = 0;
    openPhase(); roulette.update(dt);
    if (w.phase === 'gameover' && !over.open) {
      if (overT === 0) { audio.gameOver(); clearRun(); }
      overT += dt;
      if (overT > 1.1) { input.enabled = false; const s = w.stats; over.present(w, store.record({ time: w.time, level: w.level, kills: s.kills, bosses: s.bossKills, score: s.score, seed: w.seed, diff: w.diff.id })); if (w.duel) over.root.querySelector('header')?.append(duelHud.resultEl); void submitRun(runUpload(w)); }
    }
    hud.update(w, dt);
  }
  renderer.draw(w, engine.alpha, paused ? 0 : dt); debug.update(raw); diag.update(raw);
}
function doResize(): void { resizeQueued = false; renderer.resize(innerWidth, innerHeight, devicePixelRatio || 1); if (engine) { engine.world.view.hw = renderer.cam.hw; engine.world.view.hh = renderer.cam.hh; } layout(); }
addEventListener('resize', () => (resizeQueued = true)); addEventListener('orientationchange', () => (resizeQueued = true));
addEventListener('pagehide', () => autosave());
document.addEventListener('visibilitychange', () => { if (document.hidden) { autosave(); pause(); audio.freeze(true); } else { last = performance.now(); if (!paused || levelUp.open || roulette.open) { paused = false; audio.freeze(false); } } });
addEventListener('pointerdown', () => { if (!paused) audio.unlock(); }, { capture: true });
addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement) return;
  if (confirm.key(e.code)) { e.preventDefault(); return; }
  if (e.code === 'F3') { e.preventDefault(); debug.toggle(); return; }
  if (!paused) audio.unlock();
  if (cloud.key(e.code)) return;
  if (title.key(e.code) || roulette.key(e.code) || levelUp.key(e.code)) { e.preventDefault(); return; }
  if (e.code === 'KeyF' && engine && engine.world.phase === 'playing' && !paused) { setSpeed(gameSpeed >= 3 ? 1 : gameSpeed + 1); return; }
  if (e.code === 'Escape' || e.code === 'KeyP') { if (pauseUi.open) resume(); else if (!levelUp.open && !roulette.open) pause(); }
});
apply(); toTitle(); requestAnimationFrame(frame); void flushOutbox();
// 自動化測試掛勾（唯讀使用）
(window as unknown as Record<string, unknown>).__game = { get engine() { return engine; }, renderer, debug, input, audio, begin, dev: { dropPickup, grantPassive, grantWeapon, evolve, spawnEnemy, openChest } };
