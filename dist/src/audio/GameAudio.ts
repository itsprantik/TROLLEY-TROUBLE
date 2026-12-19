import type { DriveState } from '../cart/CartController';
import type { Settings } from '../save/SaveSystem';

const BPM = 112;
const STEP_S = 60 / BPM / 4;
const ROOTS = [110, 87.31, 130.81, 98]; // Am F C G
const ARP = [
  [0, 3, 7, 12],
  [0, 4, 7, 12],
  [0, 4, 7, 12],
  [0, 4, 7, 11],
]; // semitone offsets (minor / major third)

const hz = (root: number, semis: number) => root * 2 ** (semis / 12);

/** Fully procedural audio. Nothing starts until unlock() runs from a user gesture. */
export class GameAudio {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private music!: GainNode;
  private sfx!: GainNode;
  private rollGain!: GainNode;
  private rollFilter!: BiquadFilterNode;
  private noise!: AudioBuffer;
  private nextNote = 0;
  private step = 0;
  private lastSqueak = 0;

  constructor(private vol: Settings) {}

  /** Create/resume the audio context. Safe to call repeatedly. */
  unlock(): void {
    try {
      if (!this.ctx) this.build();
      if (this.ctx?.state === 'suspended') void this.ctx.resume();
    } catch {
      this.ctx = null; // audio unavailable: the game runs silent
    }
  }

  setVolumes(v: Settings): void {
    this.vol = v;
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(v.master, t, 0.02);
    this.music.gain.setTargetAtTime(v.music * 0.35, t, 0.02);
    this.sfx.gain.setTargetAtTime(v.sfx, t, 0.02);
  }

  /** Per-frame: rolling and squeak sounds follow the cart. */
  update(st: DriveState, active: boolean): void {
    const c = this.ctx;
    if (!c) return;
    const t = c.currentTime;
    const sp = active ? st.speed : 0;
    this.rollGain.gain.setTargetAtTime(Math.min(sp / 16, 1) ** 0.8 * 0.3, t, 0.06);
    this.rollFilter.frequency.setTargetAtTime(250 + sp * 110, t, 0.06);
    if (active && (st.drifting || Math.abs(st.vr) > 2.5) && t > this.lastSqueak + 0.13) {
      this.lastSqueak = t;
      this.tone(1500 + Math.random() * 700, 0.1, 'sawtooth', 0.035, 1200);
    }
  }

  click(): void {
    this.unlock(); // iOS suspends the context when backgrounded; any click resumes it
    this.tone(660, 0.06, 'square', 0.12);
  }
  countdown(): void { this.tone(440, 0.16, 'square', 0.18); }
  go(): void { this.tone(880, 0.45, 'square', 0.2); }

  pickup(mult: number): void {
    const f = 560 + mult * 70;
    this.tone(f, 0.07, 'triangle', 0.22);
    this.tone(f * 1.5, 0.1, 'triangle', 0.18, undefined, 0.05);
  }

  combo(): void {
    [523, 659, 784].forEach((f, i) => this.tone(f, 0.12, 'square', 0.12, undefined, i * 0.07));
  }

  gold(): void {
    [784, 988, 1175, 1568, 1976].forEach((f, i) => this.tone(f, 0.18, 'triangle', 0.18, undefined, i * 0.06));
  }

  crash(impact: number): void {
    const v = Math.min(impact / 10, 1);
    this.burst(0.28, 0.5 * v + 0.2, 900);
    this.tone(110, 0.22, 'sine', 0.5 * v + 0.2, 40);
  }

  bump(impact: number): void {
    this.burst(0.1, Math.min(impact / 12, 0.3), 1400);
  }

  tip(): void {
    this.crash(10);
    this.tone(300, 0.5, 'sawtooth', 0.12, 60, 0.05);
  }

  finish(): void {
    [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.3, 'triangle', 0.25, undefined, i * 0.12));
  }

  timeUp(): void {
    [440, 392, 330, 262].forEach((f, i) => this.tone(f, 0.3, 'sawtooth', 0.14, undefined, i * 0.14));
  }

  // ---- internals ---------------------------------------------------------

  private build(): void {
    const c = new AudioContext();
    this.ctx = c;
    this.master = c.createGain();
    this.music = c.createGain();
    this.sfx = c.createGain();
    this.music.connect(this.master);
    this.sfx.connect(this.master);
    this.master.connect(c.destination);

    this.noise = c.createBuffer(1, c.sampleRate, c.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

    const src = c.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    this.rollFilter = c.createBiquadFilter();
    this.rollFilter.type = 'bandpass';
    this.rollFilter.Q.value = 0.8;
    this.rollGain = c.createGain();
    this.rollGain.gain.value = 0;
    src.connect(this.rollFilter).connect(this.rollGain).connect(this.sfx);
    src.start();

    this.setVolumes(this.vol);
    this.nextNote = c.currentTime + 0.1;
    window.setInterval(() => this.schedule(), 30);
  }

  private tone(freq: number, dur: number, type: OscillatorType, vol: number, slideTo?: number, delay = 0, dest?: AudioNode): void {
    const c = this.ctx;
    if (!c) return;
    const t = c.currentTime + delay;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(dest ?? this.sfx);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private burst(dur: number, vol: number, cutoff: number, t0 = 0, dest?: AudioNode): void {
    const c = this.ctx;
    if (!c) return;
    const t = c.currentTime + t0;
    const s = c.createBufferSource();
    s.buffer = this.noise;
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = cutoff;
    const g = c.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(dest ?? this.sfx);
    s.start(t, Math.random() * 0.5, dur + 0.05);
  }

  /** Lookahead step sequencer: bass + arp + kick + hats, looping 4 bars. */
  private schedule(): void {
    const c = this.ctx;
    if (!c) return;
    if (this.nextNote < c.currentTime - 0.1) this.nextNote = c.currentTime; // timers stall in background tabs
    while (this.nextNote < c.currentTime + 0.15) {
      const s = this.step % 64;
      const bar = (s >> 4) & 3;
      const n = s & 15;
      const root = ROOTS[bar];
      const d = this.nextNote - c.currentTime;
      if (n % 4 === 0) this.kick(d);
      if (n % 4 === 2) this.burst(0.04, 0.12, 8000, d, this.music);
      if (n === 0 || n === 6 || n === 10) this.tone(root, STEP_S * 2.5, 'triangle', 0.5, undefined, d, this.music);
      if (n % 2 === 0) this.tone(hz(root * 2, ARP[bar][(n >> 1) & 3]), STEP_S * 1.6, 'square', 0.1, undefined, d, this.music);
      this.nextNote += STEP_S;
      this.step++;
    }
  }

  private kick(delay: number): void {
    this.tone(120, 0.12, 'sine', 0.7, 40, delay, this.music);
  }

}
