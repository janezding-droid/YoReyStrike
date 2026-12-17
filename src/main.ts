/** 啟動入口：生命週期組裝、DPR／視窗自適應、暫停規則。 */
import { AudioEngine } from './audio/audioEngine';
import { MAX_FRAME_DT } from './config/balance';
import type { WeaponId } from './config/weapons';
import { InputManager } from './input/inputManager';
import { Renderer } from './render/renderer';
import { Bot } from './sim/bot';
import { createWorld, Engine } from './sim/engine';
import { seedFromString } from './sim/rng';
import { DebugHud } from './ui/debugHud';
import { GameOverModal, TitleModal } from './ui/gameOverModal';
import { Hud } from './ui/hud';
import { LevelUpModal } from './ui/levelUpModal';
import { PauseModal, type Settings } from './ui/pauseCodexModal';
import { RouletteModal } from './ui/rouletteModal';
import { Store } from './ui/store';
import './ui/style.css';

const canvas = document.getElementById('game') as HTMLCanvasElement, ui = document.getElementById('ui') as HTMLElement;
const store = new Store(), audio = new AudioEngine(), renderer = new Renderer(canvas), input = new InputManager(canvas, ui), bot = new Bot();
const settings: Settings = { mode: 'auto', aim: 'auto', muted: false, shake: true, ...store.settings };
let engine: Engine | null = null, paused = false, starter: WeaponId = 'knight_sword', last = performance.now(), overT = 0, resizeQueued = true;

const hud = new Hud(ui, () => pause());
const levelUp = new LevelUpModal(ui, resumeFromModal, () => audio.click());
const roulette = new RouletteModal(ui, resumeFromModal, audio);
const over = new GameOverModal(ui, (seed) => begin(starter, seed), toTitle);
const title = new TitleModal(ui, store, (w, s, d) => { starter = w; store.diff = d; begin(w, s ? seedFromString(s) : undefined); });
const debug = new DebugHud(ui, () => engine, renderer);
const pauseUi = new PauseModal(ui, { resume, restart: () => begin(starter), quit: toTitle, settings, apply, debug: () => debug.toggle() });

function apply(): void { input.mode = settings.mode; input.aimMode = settings.aim; audio.setMuted(settings.muted); renderer.cam.shakeScale = settings.shake ? 1 : 0; store.setSettings(settings); layout(); }
function layout(): void { document.body.dataset.layout = input.layout; }
function begin(w: WeaponId, seed = (Math.random() * 0xffffffff) >>> 0): void {
  audio.unlock(); over.hide(); title.hide(); pauseUi.hide(); levelUp.hide(); roulette.hide();
  const world = createWorld(seed, w, store.diff); world.view.hw = renderer.cam.hw; world.view.hh = renderer.cam.hh;
  engine = new Engine(world); renderer.reset(); hud.reset(); hud.root.hidden = false; input.clear(); input.enabled = true; paused = false; overT = 0; last = performance.now();
}
function toTitle(): void { engine = null; paused = false; input.enabled = false; hud.root.hidden = true; over.hide(); pauseUi.hide(); title.present(); }
function pause(): void { if (!engine || paused || engine.world.phase === 'gameover') return; paused = true; input.clear(); audio.freeze(true); if (!levelUp.open && !roulette.open) pauseUi.present(engine.world); }
function resume(): void { paused = false; pauseUi.hide(); audio.freeze(false); input.clear(); last = performance.now(); if (engine) engine.acc = 0; }
function resumeFromModal(): void { input.clear(); last = performance.now(); openPhase(); }
/** 依模擬 phase 開啟對應面板 */
function openPhase(): void {
  if (!engine) return; const w = engine.world;
  if (w.phase === 'levelup' && !levelUp.open) { if (debug.auto) { bot.resolve(w); return; } audio.levelUp(); levelUp.present(w); }
  else if (w.phase === 'chest' && !roulette.open) { if (debug.auto) { bot.resolve(w); return; } roulette.present(w); }
}
function frame(now: number): void {
  requestAnimationFrame(frame);
  const raw = Math.max(0, (now - last) / 1000), dt = Math.min(MAX_FRAME_DT, raw); last = now;
  if (resizeQueued) doResize();
  if (!engine) return;
  const w = engine.world;
  if (!paused) {
    if (raw < 0.25 && w.phase === 'playing') renderer.lod.push(raw * 1000);
    const t0 = performance.now(); w.evN = 0;
    engine.advance(dt, debug.auto ? bot.think(w) : input.read(renderer.cam, w.player.x, w.player.y), debug.scale); engine.simMs = performance.now() - t0;
    renderer.consume(w); audio.consume(w); hud.consume(w); w.evN = 0;
    openPhase(); roulette.update(dt);
    if (w.phase === 'gameover' && !over.open) {
      if (overT === 0) audio.gameOver();
      overT += dt;
      if (overT > 1.1) { input.enabled = false; const s = w.stats; over.present(w, store.record({ time: w.time, level: w.level, kills: s.kills, bosses: s.bossKills, score: s.score, seed: w.seed, diff: w.diff.id })); }
    }
    hud.update(w, dt);
  }
  renderer.draw(w, engine.alpha, paused ? 0 : dt); debug.update(raw);
}
function doResize(): void { resizeQueued = false; renderer.resize(innerWidth, innerHeight, devicePixelRatio || 1); if (engine) { engine.world.view.hw = renderer.cam.hw; engine.world.view.hh = renderer.cam.hh; } layout(); }
addEventListener('resize', () => (resizeQueued = true)); addEventListener('orientationchange', () => (resizeQueued = true));
document.addEventListener('visibilitychange', () => { if (document.hidden) { pause(); audio.freeze(true); } else { last = performance.now(); if (!paused || levelUp.open || roulette.open) { paused = false; audio.freeze(false); } } });
addEventListener('pointerdown', () => { if (!paused) audio.unlock(); }, { capture: true });
addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement) return;
  if (e.code === 'F3') { e.preventDefault(); debug.toggle(); return; }
  if (!paused) audio.unlock();
  if (title.key(e.code) || roulette.key(e.code) || levelUp.key(e.code)) { e.preventDefault(); return; }
  if (e.code === 'Escape' || e.code === 'KeyP') { if (pauseUi.open) resume(); else pause(); }
});
apply(); toTitle(); requestAnimationFrame(frame);
// 自動化測試掛勾（唯讀使用）
(window as unknown as Record<string, unknown>).__game = { get engine() { return engine; }, renderer, debug, input, audio, begin };
