/** Web Audio 程序合成：節流、最大發聲數、連殺／連撿升調。首次互動後解鎖。 */
import type { World } from '../sim/world';

type Wave = OscillatorType;
const SCALE = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24, 26, 28, 31];
const semi = (n: number): number => Math.pow(2, n / 12);
const MAX_VOICES = 20;
/** 各類音效最短間隔（毫秒） */
const GAP: Record<string, number> = { kill: 55, gem: 45, slash: 70, bolt: 60, heavy: 80, boom: 70, zap: 70, ice: 70, hurt: 200, slam: 70, block: 60, crate: 60, orb: 90, exec: 90, bell: 120, whoosh: 70 };

export class AudioEngine {
  muted = false; volume = 0.8;
  private ctx: AudioContext | null = null; private out: GainNode | null = null; private noise: AudioBuffer | null = null;
  private last: Record<string, number> = {}; voices = 0; peakVoices = 0; private gemRun = 0; private gemAt = 0;
  unlock(): void {
    if (!this.ctx) {
      try {
        const A = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const c = (this.ctx = new A()), comp = c.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 8; comp.attack.value = 0.003; comp.release.value = 0.16;
        this.out = c.createGain(); this.out.gain.value = this.muted ? 0 : this.volume; this.out.connect(comp); comp.connect(c.destination);
        const b = (this.noise = c.createBuffer(1, c.sampleRate, c.sampleRate)), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      } catch { this.ctx = null; return; }
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }
  setMuted(m: boolean): void { this.muted = m; if (this.out && this.ctx) this.out.gain.setTargetAtTime(m ? 0 : this.volume, this.ctx.currentTime, 0.02); }
  /** 暫停時連同已排程的聲音一併凍結 */
  freeze(on: boolean): void { if (!this.ctx) return; if (on) void this.ctx.suspend(); else void this.ctx.resume(); }
  private ok(type: string): boolean {
    if (!this.ctx || this.muted || this.ctx.state !== 'running' || this.voices >= MAX_VOICES) return false;
    const n = performance.now(), g = GAP[type] ?? 50;
    if (n - (this.last[type] ?? -1e9) < g) return false;
    this.last[type] = n; this.peakVoices = Math.max(this.peakVoices, this.voices); return true;
  }
  private tone(f0: number, f1: number, dur: number, vol: number, wave: Wave = 'triangle', delay = 0): void {
    const c = this.ctx as AudioContext, t = c.currentTime + delay, o = c.createOscillator(), g = c.createGain();
    o.type = wave; o.frequency.setValueAtTime(Math.max(20, f0), t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.out as GainNode); this.voices++; o.onended = () => { this.voices--; g.disconnect(); }; o.start(t); o.stop(t + dur + 0.02);
  }
  private hiss(f0: number, f1: number, dur: number, vol: number, q = 1, type: BiquadFilterType = 'bandpass', delay = 0): void {
    const c = this.ctx as AudioContext, t = c.currentTime + delay, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noise; f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(this.out as GainNode); this.voices++; s.onended = () => { this.voices--; g.disconnect(); }; s.start(t, Math.random() * 0.5, dur + 0.02);
  }
  // ── UI
  click(): void { if (this.ok('ui')) this.tone(520, 380, 0.05, 0.1, 'square'); }
  tick(k = 0): void { if (this.ok('tick')) this.tone(900 + k * 60, 700, 0.03, 0.09, 'square'); }
  levelUp(): void { if (this.ok('lvl')) [0, 4, 7, 12].forEach((n, i) => this.tone(392 * semi(n), 392 * semi(n), 0.5, 0.13, 'triangle', i * 0.07)); }
  jackpot(tier: number): void { if (!this.ok('jack')) return; const N = tier === 5 ? [0, 4, 7, 12, 16, 19, 24] : tier === 3 ? [0, 4, 7, 12, 16] : [0, 7, 12]; N.forEach((n, i) => { this.tone(330 * semi(n), 330 * semi(n), 0.55, 0.14, 'triangle', i * 0.08); this.tone(660 * semi(n), 660 * semi(n), 0.3, 0.04, 'square', i * 0.08); }); this.hiss(200, 60, 0.5, 0.3, 0.7, 'lowpass'); }
  prize(i: number): void { if (this.ok('prize' + i)) this.tone(440 * semi(SCALE[i + 2]), 440 * semi(SCALE[i + 2]), 0.3, 0.13); }
  gameOver(): void { if (!this.ok('over')) return; [0, -3, -7, -12].forEach((n, i) => this.tone(220 * semi(n), 216 * semi(n), 0.9, 0.16, 'sawtooth', i * 0.22)); }

  /** 消費模擬事件；單幀同類事件由節流器合併為一聲 */
  consume(w: World): void {
    if (!this.ctx || this.muted) return;
    for (let i = 0; i < w.evN; i++) {
      const e = w.events[i];
      switch (e.type) {
        case 'kill': if (e.a === 0) { if (this.ok('kill')) { const k = SCALE[Math.min(SCALE.length - 1, Math.floor(e.d / 12))]; this.hiss(900 * semi(k * 0.5), 260, 0.07, 0.14, 1.2); this.tone(150 * semi(k), 90 * semi(k), 0.07, 0.09, 'square'); } } else if (this.ok('boom')) { this.tone(120, 40, 0.3, 0.3, 'sine'); this.hiss(700, 90, 0.3, 0.26, 0.8, 'lowpass'); } break;
        case 'gem': if (this.ok('gem')) { const n = performance.now(); this.gemRun = n - this.gemAt < 650 ? Math.min(13, this.gemRun + 1) : 0; this.gemAt = n; const f = 660 * semi(SCALE[this.gemRun] * 0.75 + e.a * 2); this.tone(f, f * 1.02, 0.09, 0.075, 'sine'); } break;
        case 'arc': if (e.s.startsWith('exec')) { if (this.ok('exec')) { this.hiss(500, 2600, 0.2, 0.26, 1.4); this.tone(110, 50, 0.2, 0.2, 'sawtooth'); } } else if (this.ok('slash')) this.hiss(2600, 700, 0.11, 0.14, 1.6); break;
        case 'line': if (e.s !== 'banner' && this.ok('slash')) { this.hiss(3600, 1200, 0.08, 0.15, 2.4); } break;
        case 'chain': if (this.ok('zap')) { this.tone(1500, 500, 0.09, 0.05, 'square'); } break;
        case 'shot': this.shot(e.s, e.a); break;
        case 'burst': if (e.s === 'thunder') { if (this.ok('zap')) { this.hiss(4000, 200, 0.22, 0.24, 0.6); this.tone(180, 45, 0.22, 0.18, 'sawtooth'); } } else if (e.s === 'frost') { if (this.ok('ice')) { this.tone(1900, 1300, 0.16, 0.06, 'triangle'); this.hiss(6000, 3000, 0.14, 0.09, 2); } } else if ((e.s === 'fire' || e.s === 'rock') && this.ok('boom')) { this.hiss(500, 70, 0.26, 0.28, 0.7, 'lowpass'); this.tone(95, 38, 0.24, 0.2, 'sine'); } break;
        case 'slam': if (this.ok('slam')) { this.tone(85, 34, 0.26, 0.26, 'sine'); this.hiss(320, 60, 0.2, 0.2, 0.7, 'lowpass'); } break;
        case 'playerCC': if (this.ok('hurt')) this.tone(e.a === 1 ? 520 : 300, e.a === 1 ? 180 : 120, 0.16, 0.18, 'square'); break;
        case 'playerHurt': if (this.ok('hurt')) { this.tone(240, 90, 0.22, 0.24, 'sawtooth'); this.hiss(900, 200, 0.14, 0.2); } break;
        case 'heal': if (this.ok('heal')) [0, 7].forEach((n, k) => this.tone(520 * semi(n), 540 * semi(n), 0.2, 0.09, 'sine', k * 0.07)); break;
        case 'pickup': if (this.ok('pick')) this.tone(440, 880, 0.14, 0.1, 'triangle'); break;
        case 'crate': if (this.ok('crate')) { this.hiss(1300, 300, 0.12, 0.2, 0.9); this.tone(190, 80, 0.08, 0.1, 'square'); } break;
        case 'block': if (this.ok('block')) this.tone(2100, 1700, 0.06, 0.045, 'square'); break;
        case 'bomb': if (this.ok('bomb')) { this.hiss(1800, 50, 0.9, 0.5, 0.5, 'lowpass'); this.tone(130, 28, 0.8, 0.4, 'sine'); } break;
        case 'bossSpawn': if (this.ok('horn')) { [[0, 0], [7, 0.5]].forEach(([n, d]) => { this.tone(73 * semi(n), 72 * semi(n), 1.2, 0.2, 'sawtooth', d); this.tone(110 * semi(n), 109 * semi(n), 1.2, 0.1, 'sawtooth', d); }); } break;
        case 'bossRage': if (this.ok('rage')) { this.tone(70, 130, 0.7, 0.28, 'sawtooth'); this.hiss(200, 1400, 0.6, 0.22, 0.8); } break;
        case 'bossKill': if (this.ok('bkill')) { this.hiss(1200, 40, 1, 0.45, 0.5, 'lowpass'); [0, 5, 12].forEach((n, k) => this.tone(262 * semi(n), 262 * semi(n), 0.7, 0.14, 'triangle', 0.1 + k * 0.1)); } break;
        case 'plate': if (this.ok('plate')) { this.tone(196 * semi(e.a * 2), 196 * semi(e.a * 2), 0.5, 0.14, 'triangle'); this.hiss(900, 200, 0.15, 0.2, 0.8, 'lowpass'); } break;
        case 'legendWake': case 'greyBlood': case 'tideRise': if (this.ok('wake')) { this.tone(48, 96, 1.6, 0.3, 'sawtooth'); this.hiss(120, 1600, 1.4, 0.25, 0.7); } break;
        case 'ban': case 'plague': case 'devour': case 'timeStop': if (this.ok('ban')) this.tone(520, 90, 0.5, 0.16, 'square'); break;
        case 'vacuum': if (this.ok('vac')) this.tone(260, 1040, 0.5, 0.1, 'triangle'); break;
        case 'shrine': case 'twinFall': if (this.ok('rune')) [0, 7, 12].forEach((n, k) => this.tone(330 * semi(n), 330 * semi(n), 0.5, 0.09, 'triangle', k * 0.08)); break;
        case 'twinRise': if (this.ok('rage')) { this.tone(60, 180, 0.8, 0.26, 'sawtooth'); this.hiss(200, 1800, 0.7, 0.2, 0.8); } break;
        case 'warp': case 'rift': if (this.ok('warp')) { this.tone(320, 1100, 0.2, 0.09, 'sine'); this.hiss(1500, 300, 0.2, 0.12, 1); } break;
        case 'splat': if (this.ok('splat')) { this.hiss(900, 120, 0.3, 0.3, 0.8, 'lowpass'); this.tone(180, 50, 0.25, 0.2, 'sine'); } break;
        case 'blinkLost': if (this.ok('blinkLost')) this.tone(500, 90, 0.3, 0.16, 'sawtooth'); break;
        case 'blink': if (this.ok('blink')) { this.hiss(2200, 500, 0.18, 0.2, 1.2); this.tone(700, 1500, 0.12, 0.08, 'sine'); } break;
        case 'pvp': if (this.ok('horn')) { this.tone(110, 110, 0.5, 0.2, 'sawtooth'); this.tone(165, 165, 0.7, 0.18, 'sawtooth', 0.2); } break;
        case 'dash': if (this.ok('whoosh')) this.hiss(300, 1800, 0.25, 0.22, 1); break;
        case 'exBoss': if (this.ok('ex')) [12, 7, 0].forEach((n, k) => this.tone(196 * semi(n), 196 * semi(n), 0.35, 0.1, 'triangle', k * 0.12)); break;
      }
    }
  }
  private shot(id: string, boss: number): void {
    if (boss) { if (this.ok('orb')) this.tone(420, 190, 0.13, 0.1, 'square'); return; }
    switch (id) {
      case 'throwing_dagger': case 'bolt': case 'holy_nails': case 'splinter_star': if (this.ok('bolt')) { this.hiss(5200, 2400, 0.045, 0.1, 2.5); this.tone(1200, 700, 0.04, 0.03, 'triangle'); } break;
      case 'ballista_bolt': case 'cavalry_lance': if (this.ok('heavy')) { this.hiss(900, 260, 0.12, 0.22, 1.2); this.tone(210, 70, 0.1, 0.16, 'square'); } break;
      case 'resonance_bell': if (this.ok('bell')) { this.tone(196, 194, 0.8, 0.15, 'sine'); this.tone(523, 520, 0.5, 0.06, 'sine'); this.tone(831, 828, 0.3, 0.035, 'sine'); } break;
      case 'cursed_banner': case 'siege_turret': case 'martyr_sigil': if (this.ok('heavy')) this.tone(130, 60, 0.16, 0.18, 'square'); break;
      case 'chrono_hourglass': case 'abyss_vortex': if (this.ok('heavy')) this.tone(300, 900, 0.3, 0.06, 'sine'); break;
      default: if (this.ok('whoosh')) this.hiss(700, 1700, 0.09, 0.08, 1.4);
    }
  }
}
