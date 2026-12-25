// Every one-shot effect, layered as transient + body + tail + sub and rendered once at start-up.
import { filter, gainNode, noiseBuffer, pluck, seeded, type Rand } from './synth';

const RATE = 48000;

/** Drawing surface for one rendered variation. `v` is the variation's random source. */
class Kit {
  readonly out: AudioNode;
  private readonly noise: AudioBuffer;
  private readonly dirt: AudioNode;
  constructor(private readonly c: OfflineAudioContext, seconds: number, readonly v: Rand, drive: number) {
    this.noise = noiseBuffer(c, seconds + 0.1, v);
    const master = gainNode(c, 1, c.destination);
    this.out = master;
    const shaper = new WaveShaperNode(c, { oversample: '2x' });
    const curve = new Float32Array(1025);
    for (let i = 0; i < curve.length; i += 1) curve[i] = Math.tanh((i / 512 - 1) * drive) / Math.tanh(drive);
    shaper.curve = curve;
    shaper.connect(master);
    this.dirt = shaper;
  }

  /** Random factor within +/- amount. */
  j(amount = 0.06): number { return 1 + (this.v() * 2 - 1) * amount; }

  tone(type: OscillatorType, f0: number, f1: number, t: number, d: number, g: number, a = 0.002, dirty = false): void {
    const osc = new OscillatorNode(this.c, { type, frequency: f0 });
    osc.frequency.setValueAtTime(f0, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + d);
    const env = gainNode(this.c, 0, dirty ? this.dirt : this.out);
    pluck(env.gain, t, g, a, d);
    osc.connect(env);
    osc.start(t);
    osc.stop(t + d + 0.02);
  }

  hiss(type: BiquadFilterType, f0: number, f1: number, q: number, t: number, d: number, g: number, a = 0.001, dirty = false): void {
    const source = new AudioBufferSourceNode(this.c, { buffer: this.noise, loop: true });
    const band = filter(this.c, type, f0, q);
    band.frequency.setValueAtTime(f0, t);
    band.frequency.exponentialRampToValueAtTime(Math.max(10, f1), t + d);
    const env = gainNode(this.c, 0, dirty ? this.dirt : this.out);
    // Filtered noise loses most of its power, so bright layers get make-up gain.
    pluck(env.gain, t, type === 'bandpass' ? g * 2 : g, a, d);
    source.connect(band).connect(env);
    source.start(t, this.v() * 0.05);
    source.stop(t + d + 0.02);
  }

  /** Synth note: a square or saw through a closing low-pass. */
  synth(type: OscillatorType, f0: number, f1: number, t: number, d: number, g: number, a = 0.004, cutoff = 3500): void {
    const osc = new OscillatorNode(this.c, { type, frequency: f0 });
    osc.frequency.setValueAtTime(f0, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + d);
    const tone = filter(this.c, 'lowpass', cutoff, 4);
    tone.frequency.setValueAtTime(cutoff, t);
    tone.frequency.exponentialRampToValueAtTime(cutoff * 0.25, t + d);
    const env = gainNode(this.c, 0, this.out);
    pluck(env.gain, t, g, a, d);
    osc.connect(tone).connect(env);
    osc.start(t);
    osc.stop(t + d + 0.02);
  }

  /** Short inharmonic partials: a metal clank or glass crack. Higher partials die first. Keep `d` small. */
  ring(base: number, ratios: readonly number[], t: number, d: number, g: number, a = 0.001): void {
    ratios.forEach((ratio, i) => this.tone('sine', base * ratio * this.j(0.008), base * ratio * 0.995, t, d / (1 + i * 0.35), g / (1 + i * 0.45), a));
  }

  /** Irregular small impacts: debris, crackle. */
  debris(count: number, t: number, span: number, lo: number, hi: number, g: number): void {
    for (let i = 0; i < count; i += 1) {
      const at = t + this.v() * this.v() * span;
      const f = lo + this.v() * (hi - lo);
      this.hiss('bandpass', f, f * 0.7, 3, at, 0.02 + this.v() * 0.06, g * (0.4 + this.v() * 0.6));
    }
  }

  boom(t: number, d: number, g: number, f0 = 120, f1 = 32): void {
    this.tone('sine', f0, f1, t, d, g, 0.003, true);
    this.hiss('lowpass', 900, 60, 0.6, t, d * 0.8, g * 0.9, 0.002, true);
  }
}

export interface Recipe {
  seconds: number;
  variants: number;
  /** Playback gain: the loudness hierarchy lives here. */
  level: number;
  /** Higher survives voice stealing. */
  priority: number;
  cap: number;
  reverb?: number;
  long?: boolean;
  drive?: number;
  build: (k: Kit) => void;
}

const METAL = [1, 1.47, 2.09, 2.56, 3.41, 4.17];
const GLASS = [1, 1.83, 2.71, 3.77];

const r = (seconds: number, level: number, priority: number, cap: number, build: Recipe['build'], more: Partial<Recipe> = {}): Recipe =>
  ({ seconds, level, priority, cap, variants: 1, build, ...more });

export const RECIPES = {
  pulse: r(0.24, 0.42, 3, 4, (k) => {
    k.hiss('highpass', 3200, 2000, 0.7, 0, 0.018, 0.7);
    k.tone('sine', 190 * k.j(), 62, 0, 0.17, 0.75, 0.002, true);
    k.tone('sawtooth', 880 * k.j(), 170, 0, 0.085, 0.45);
    k.hiss('bandpass', 1500 * k.j(), 500, 1.2, 0.004, 0.15, 0.35);
  }, { variants: 5, reverb: 0.07 }),
  scatter: r(0.34, 0.55, 3, 3, (k) => {
    for (let i = 0; i < 3; i += 1) k.tone('sawtooth', 700 * k.j(0.2), 120, i * 0.007, 0.09, 0.25);
    k.hiss('lowpass', 7000, 500, 0.8, 0, 0.22, 0.9, 0.001, true);
    k.tone('sine', 150, 48, 0, 0.26, 1, 0.002, true);
  }, { variants: 4, reverb: 0.1 }),
  lance: r(1.1, 0.75, 6, 2, (k) => {
    k.hiss('highpass', 4000, 1500, 0.7, 0, 0.04, 0.8);
    k.tone('sawtooth', 1400, 90, 0, 0.45, 0.45, 0.002, true);
    k.tone('sawtooth', 1413, 93, 0, 0.45, 0.45, 0.002, true);
    k.boom(0, 0.8, 1, 140, 34);
    k.hiss('bandpass', 2600, 300, 3, 0.02, 1.0, 0.5);
  }, { variants: 3, reverb: 0.25 }),
  chargeFull: r(0.6, 0.45, 7, 1, (k) => {
    k.synth('sawtooth', 330, 1320, 0, 0.3, 0.4, 0.05, 5000);
    k.synth('square', 660, 660, 0.2, 0.3, 0.3);
    k.tone('sine', 110, 110, 0, 0.3, 0.6);
    k.hiss('highpass', 6000, 7000, 0.7, 0, 0.12, 0.12);
  }, { reverb: 0.15 }),
  missileLaunch: r(0.9, 0.5, 5, 3, (k) => {
    k.hiss('highpass', 2500, 2500, 0.7, 0, 0.03, 0.6);
    k.tone('sine', 130, 50, 0, 0.25, 0.9, 0.002, true);
    k.hiss('bandpass', 400 * k.j(), 2400, 1.4, 0.02, 0.8, 0.9, 0.08, true);
    k.tone('sawtooth', 70, 190, 0.02, 0.6, 0.25, 0.05);
  }, { variants: 3, reverb: 0.15 }),
  missileBlast: r(1.8, 0.85, 7, 2, (k) => {
    k.hiss('highpass', 1800, 900, 0.7, 0, 0.05, 1);
    k.boom(0, 1.4, 1, 130, 30);
    k.hiss('lowpass', 3000, 120, 0.7, 0.03, 1.6, 0.7, 0.02, true);
    k.debris(22, 0.08, 1.2, 500, 4000, 0.3);
  }, { variants: 3, reverb: 0.35, long: true, drive: 2.5 }),
  dash: r(0.45, 0.4, 5, 2, (k) => {
    k.hiss('bandpass', 300, 3200, 2, 0, 0.2, 0.9, 0.05);
    k.hiss('bandpass', 3200, 400, 2, 0.12, 0.3, 0.6, 0.03);
    k.tone('sine', 90, 45, 0, 0.3, 0.7, 0.01);
  }, { variants: 3, reverb: 0.1 }),
  overdriveStart: r(1.0, 0.5, 7, 1, (k) => {
    k.tone('sawtooth', 80, 640, 0, 0.7, 0.3, 0.15, true);
    k.hiss('bandpass', 500, 5000, 1.5, 0, 0.7, 0.4, 0.3);
    k.boom(0.55, 0.4, 0.8, 110, 40);
    k.synth('sawtooth', 523, 1046, 0.55, 0.4, 0.3, 0.01, 4500);
  }, { reverb: 0.2 }),
  overdriveEnd: r(0.7, 0.35, 5, 1, (k) => {
    k.tone('sawtooth', 500, 55, 0, 0.65, 0.35, 0.01, true);
    k.hiss('lowpass', 3000, 150, 0.7, 0, 0.6, 0.4, 0.02);
  }),
  overdriveReady: r(0.8, 0.38, 6, 1, (k) => {
    k.synth('square', 392, 392, 0, 0.12, 0.45);
    k.synth('square', 784, 784, 0.13, 0.2, 0.4);
    k.hiss('bandpass', 700, 4000, 3, 0, 0.45, 0.3, 0.2);
    k.tone('sine', 98, 98, 0, 0.35, 0.5, 0.01);
  }, { reverb: 0.2 }),
  shieldBreak: r(1.1, 0.75, 9, 2, (k) => {
    k.hiss('highpass', 5000, 2500, 0.7, 0, 0.09, 0.9);
    k.ring(720, GLASS, 0, 0.16, 0.45);
    k.synth('sawtooth', 900, 60, 0, 0.7, 0.35, 0.002, 4000);
    k.debris(26, 0.01, 0.6, 2500, 9000, 0.35);
    k.tone('sine', 160, 38, 0, 0.6, 1, 0.002, true);
  }, { reverb: 0.3 }),
  shieldReady: r(0.9, 0.34, 6, 1, (k) => {
    k.hiss('bandpass', 600, 3500, 4, 0, 0.5, 0.35, 0.25);
    k.synth('sawtooth', 110, 440, 0, 0.75, 0.4, 0.3, 2500);
    k.synth('square', 221, 884, 0.1, 0.65, 0.2, 0.3, 2000);
  }, { reverb: 0.2 }),
  playerDeath: r(3.6, 1, 10, 1, (k) => {
    k.hiss('highpass', 1500, 600, 0.7, 0, 0.08, 1);
    k.boom(0, 2.2, 1, 160, 26);
    k.ring(83, METAL, 0.02, 0.5, 0.5);
    k.debris(50, 0.05, 2, 300, 5000, 0.45);
    k.boom(0.42, 1.8, 0.8, 90, 28);
    k.tone('sawtooth', 330, 30, 0.1, 2.6, 0.25, 0.05, true);
    k.hiss('lowpass', 1200, 40, 0.7, 0.3, 3.2, 0.6, 0.1, true);
  }, { reverb: 0.5, long: true, drive: 3 }),
  pickupSpawn: r(0.8, 0.22, 3, 2, (k) => {
    k.hiss('bandpass', 700, 3000, 6, 0, 0.6, 0.4, 0.3);
    k.synth('square', 440, 880, 0, 0.25, 0.3, 0.02);
    k.synth('square', 440, 880, 0.2, 0.4, 0.25, 0.02);
  }, { reverb: 0.25 }),
  pickupShield: r(0.8, 0.45, 7, 2, (k) => {
    k.tone('sine', 110, 220, 0, 0.3, 0.8, 0.01);
    k.synth('sawtooth', 220, 880, 0.02, 0.6, 0.35, 0.1);
    k.hiss('bandpass', 1000, 4000, 3, 0, 0.3, 0.3, 0.1);
  }, { reverb: 0.3 }),
  pickupMissile: r(0.5, 0.5, 7, 2, (k) => {
    k.ring(240, METAL, 0, 0.18, 0.4);
    k.hiss('bandpass', 2000, 2000, 2, 0, 0.03, 0.8);
    k.ring(320, METAL, 0.11, 0.3, 0.45);
    k.tone('sine', 140, 60, 0.11, 0.2, 0.8);
  }, { reverb: 0.15 }),
  pickupOverdrive: r(0.8, 0.45, 7, 2, (k) => {
    k.tone('sawtooth', 110, 440, 0, 0.35, 0.3, 0.03, true);
    for (let i = 0; i < 4; i += 1) k.synth('sawtooth', 220 * (1 + i * 0.5), 330 * (1 + i * 0.5), i * 0.06, 0.14, 0.35);
    k.hiss('bandpass', 800, 5000, 2, 0, 0.55, 0.3, 0.3);
  }, { reverb: 0.2 }),
  shotStraight: r(0.4, 0.3, 4, 4, (k) => {
    k.tone('sawtooth', 420 * k.j(), 90, 0, 0.28, 0.5, 0.008, true);
    k.tone('square', 213 * k.j(), 55, 0, 0.3, 0.25, 0.008);
    k.hiss('bandpass', 900, 250, 3, 0, 0.3, 0.6, 0.01);
  }, { variants: 4, reverb: 0.15 }),
  shotAimed: r(0.45, 0.42, 6, 3, (k) => {
    k.hiss('highpass', 3000, 3000, 0.7, 0, 0.02, 0.6);
    k.tone('sawtooth', 1250 * k.j(), 240, 0, 0.3, 0.4, 0.003, true);
    k.tone('sawtooth', 1330 * k.j(), 262, 0, 0.3, 0.4, 0.003, true);
    k.tone('sine', 130, 60, 0, 0.2, 0.5);
  }, { variants: 3, reverb: 0.15 }),
  shotFan: r(0.55, 0.45, 6, 2, (k) => {
    for (let i = 0; i < 4; i += 1) k.tone('sawtooth', 500 * (1 + i * 0.19) * k.j(), 110, i * 0.022, 0.3, 0.3, 0.005, true);
    k.hiss('bandpass', 1800, 300, 2, 0, 0.5, 0.6, 0.01);
    k.tone('sine', 110, 50, 0, 0.3, 0.6);
  }, { variants: 3, reverb: 0.2 }),
  shotSnipe: r(1.1, 0.75, 9, 2, (k) => {
    k.hiss('highpass', 2000, 2000, 0.7, 0, 0.05, 1);
    k.tone('sawtooth', 2600, 130, 0, 0.5, 0.4, 0.001, true);
    k.tone('square', 1837, 97, 0, 0.6, 0.25, 0.001, true);
    k.boom(0, 0.7, 0.8, 150, 35);
    k.hiss('bandpass', 4200, 700, 6, 0.05, 1.0, 0.45);
  }, { variants: 2, reverb: 0.4, long: true }),
  armour: r(0.35, 0.4, 4, 4, (k) => {
    k.hiss('highpass', 2500, 2500, 0.7, 0, 0.015, 0.9);
    k.ring(520 * k.j(0.04), METAL, 0, 0.28, 0.4);
    k.tone('sine', 170, 80, 0, 0.09, 0.7);
  }, { variants: 4, reverb: 0.12 }),
  ward: r(0.7, 0.42, 5, 3, (k) => {
    k.synth('sawtooth', 660 * k.j(0.03), 330, 0, 0.45, 0.3, 0.003, 4000);
    k.synth('sawtooth', 671, 338, 0, 0.45, 0.3, 0.003, 4000);
    k.hiss('bandpass', 5000, 2500, 8, 0, 0.3, 0.5);
    k.tone('sine', 220, 180, 0, 0.12, 0.5);
  }, { variants: 3, reverb: 0.35 }),
  killMite: r(0.55, 0.45, 4, 4, (k) => {
    k.hiss('highpass', 2200, 1500, 0.7, 0, 0.025, 0.8);
    k.tone('sine', 230 * k.j(), 55, 0, 0.22, 1, 0.002, true);
    k.hiss('bandpass', 2400 * k.j(), 400, 0.9, 0.005, 0.4, 0.6, 0.002, true);
    k.debris(8, 0.04, 0.3, 1500, 6000, 0.3);
  }, { variants: 5, reverb: 0.18 }),
  killLancer: r(0.8, 0.5, 4, 4, (k) => {
    k.hiss('highpass', 1800, 1800, 0.7, 0, 0.03, 0.8);
    k.tone('sawtooth', 620 * k.j(), 70, 0, 0.4, 0.35, 0.002, true);
    k.boom(0, 0.5, 0.8, 170, 45);
    k.ring(690 * k.j(), GLASS, 0.01, 0.12, 0.15);
    k.debris(10, 0.05, 0.45, 1000, 5000, 0.3);
  }, { variants: 4, reverb: 0.22 }),
  killBulwark: r(1.3, 0.62, 5, 3, (k) => {
    k.hiss('highpass', 1200, 1200, 0.7, 0, 0.035, 0.9);
    k.boom(0, 0.9, 1, 120, 32);
    k.ring(150 * k.j(), METAL, 0.01, 0.35, 0.4);
    k.debris(16, 0.06, 0.8, 300, 2500, 0.45);
  }, { variants: 4, reverb: 0.3 }),
  killSplitter: r(0.8, 0.5, 4, 4, (k) => {
    k.hiss('lowpass', 4000, 300, 6, 0, 0.3, 0.8, 0.002, true);
    k.tone('sine', 300 * k.j(), 80, 0, 0.18, 0.8, 0.002, true);
    k.tone('sine', 260 * k.j(), 60, 0.09, 0.25, 0.8, 0.002, true);
    k.hiss('bandpass', 700, 2600, 5, 0.08, 0.3, 0.5, 0.02);
    k.debris(8, 0.1, 0.4, 900, 4000, 0.3);
  }, { variants: 4, reverb: 0.2 }),
  killWarder: r(1.4, 0.6, 6, 2, (k) => {
    k.ring(830 * k.j(), GLASS, 0, 0.14, 0.35);
    k.debris(20, 0.01, 0.5, 3000, 9000, 0.3);
    k.boom(0, 0.6, 0.8, 140, 40);
    k.tone('sine', 900, 110, 0.05, 1.1, 0.25, 0.02);
  }, { variants: 3, reverb: 0.45, long: true }),
  killReaper: r(1.4, 0.65, 6, 2, (k) => {
    k.hiss('highpass', 2000, 2000, 0.7, 0, 0.05, 0.9);
    k.tone('sawtooth', 988, 62, 0, 1.0, 0.3, 0.004, true);
    k.tone('sawtooth', 1046, 66, 0, 1.0, 0.3, 0.004, true);
    k.boom(0, 0.8, 0.9, 150, 33);
    k.debris(14, 0.1, 0.7, 700, 5000, 0.3);
  }, { variants: 3, reverb: 0.4, long: true }),
  dive: r(1.3, 0.38, 6, 3, (k) => {
    k.tone('sawtooth', 520 * k.j(), 170, 0, 1.2, 0.25, 0.5);
    k.tone('sawtooth', 527 * k.j(), 168, 0, 1.2, 0.25, 0.5);
    k.hiss('bandpass', 1800, 350, 3, 0, 1.25, 0.6, 0.6);
  }, { variants: 3, reverb: 0.25 }),
  snipeWarning: r(0.75, 0.9, 9, 2, (k) => {
    for (let i = 0; i < 3; i += 1) k.synth('square', 1480 + i * 110, 1480 + i * 110, i * 0.2, 0.13, 0.5, 0.003, 5000);
    k.tone('sawtooth', 370, 740, 0, 0.68, 0.18, 0.4);
  }, { reverb: 0.2 }),
  heraldKill: r(1.8, 0.6, 7, 1, (k) => {
    k.boom(0, 0.8, 0.9, 150, 40);
    k.synth('sawtooth', 1200, 70, 0.02, 1.2, 0.35, 0.005, 5000);
    k.hiss('bandpass', 4000, 300, 3, 0.05, 1.1, 0.4, 0.02);
    k.debris(12, 0.05, 0.6, 2000, 7000, 0.3);
  }, { reverb: 0.5, long: true }),
  bunkerHit: r(0.4, 0.34, 2, 3, (k) => {
    k.hiss('lowpass', 1400 * k.j(0.2), 250, 0.8, 0, 0.18, 0.9, 0.001, true);
    k.tone('sine', 120, 60, 0, 0.12, 0.6);
    k.debris(9, 0.02, 0.28, 600, 3000, 0.35);
  }, { variants: 5, reverb: 0.1 }),
  rockHit: r(0.25, 0.32, 2, 3, (k) => {
    k.hiss('bandpass', 1100 * k.j(0.2), 600, 2, 0, 0.09, 1);
    k.tone('sine', 210 * k.j(), 110, 0, 0.09, 0.7);
    k.debris(3, 0.02, 0.15, 1500, 3500, 0.3);
  }, { variants: 4, reverb: 0.1 }),
  rockBreak: r(1.0, 0.45, 4, 3, (k) => {
    k.hiss('lowpass', 2500, 150, 0.7, 0, 0.5, 0.9, 0.002, true);
    k.tone('sine', 110, 40, 0, 0.45, 0.9, 0.003, true);
    k.debris(20, 0.03, 0.8, 250, 2200, 0.5);
  }, { variants: 3, reverb: 0.25 }),
  towerHit: r(2.6, 0.6, 5, 2, (k) => {
    k.boom(0, 1.0, 0.8, 90, 30);
    k.ring(62, METAL, 0, 0.4, 0.3, 0.02);
    k.hiss('lowpass', 700, 90, 0.7, 0.1, 2.4, 0.8, 0.4, true);
    k.debris(40, 0.15, 2.0, 300, 2500, 0.35);
  }, { variants: 2, reverb: 0.35, long: true }),
  bossHit: r(0.45, 0.42, 4, 3, (k) => {
    k.hiss('highpass', 1500, 1500, 0.7, 0, 0.02, 0.7);
    k.ring(190 * k.j(0.04), METAL, 0, 0.38, 0.35);
    k.tone('sine', 140, 48, 0, 0.22, 1, 0.002, true);
  }, { variants: 4, reverb: 0.2 }),
  bossAbsorb: r(0.5, 0.32, 3, 2, (k) => {
    k.ring(98, [1, 2.76, 5.4], 0, 0.42, 0.55);
    k.hiss('lowpass', 800, 200, 1, 0, 0.12, 0.5);
  }, { variants: 3, reverb: 0.2 }),
  bossPhase: r(3.2, 0.85, 9, 1, (k) => {
    k.boom(0, 1.6, 1, 140, 28);
    k.ring(73, METAL, 0, 0.5, 0.4);
    k.tone('sawtooth', 55, 220, 0.1, 1.8, 0.25, 0.9, true);
    k.tone('sawtooth', 58, 233, 0.1, 1.8, 0.25, 0.9, true);
    k.hiss('bandpass', 300, 3500, 2, 0.2, 2.0, 0.4, 1.2);
    k.debris(20, 0.02, 0.9, 700, 5000, 0.3);
  }, { reverb: 0.6, long: true }),
  beamWarning: r(1.2, 0.75, 10, 1, (k) => {
    for (let i = 0; i < 4; i += 1) {
      k.tone('sawtooth', 466, 494, i * 0.27, 0.2, 0.3, 0.015);
      k.tone('sawtooth', 659, 698, i * 0.27, 0.2, 0.3, 0.015);
    }
    k.tone('sine', 60, 180, 0, 1.15, 0.5, 0.5);
    k.hiss('bandpass', 800, 5000, 3, 0, 1.15, 0.3, 0.9);
  }, { reverb: 0.2 }),
  laneWarning: r(0.9, 0.75, 9, 4, (k) => {
    for (const at of [0, 0.3]) {
      k.synth('square', 554, 554, at, 0.2, 0.45);
      k.synth('square', 783, 783, at, 0.2, 0.3);
    }
    k.hiss('bandpass', 2000, 6000, 4, 0, 0.85, 0.25, 0.6);
  }, { reverb: 0.15 }),
  laneLightning: r(2.0, 0.8, 8, 3, (k) => {
    k.hiss('highpass', 1200, 3000, 0.7, 0, 0.12, 1, 0.001, true);
    k.debris(18, 0.0, 0.25, 2000, 9000, 0.7);
    k.boom(0.03, 1.5, 1, 110, 30);
    k.hiss('lowpass', 2000, 80, 0.7, 0.1, 1.8, 0.7, 0.05, true);
  }, { variants: 3, reverb: 0.4, long: true, drive: 3 }),
  laneFire: r(1.8, 0.7, 8, 3, (k) => {
    k.hiss('bandpass', 250, 1600, 0.8, 0, 0.6, 1, 0.06, true);
    k.hiss('lowpass', 1500, 250, 0.7, 0.2, 1.5, 0.7, 0.2);
    k.debris(40, 0.1, 1.4, 1200, 5000, 0.3);
    k.boom(0, 0.7, 0.8, 95, 40);
  }, { variants: 3, reverb: 0.25 }),
  bossDeath: r(4.5, 1, 10, 1, (k) => {
    k.hiss('highpass', 900, 900, 0.7, 0, 0.1, 1);
    k.boom(0, 2.5, 1, 130, 24);
    k.ring(55, METAL, 0, 0.7, 0.4);
    k.hiss('bandpass', 3000, 100, 2, 0.05, 3.8, 0.5, 0.05, true);
    k.tone('sawtooth', 660, 40, 0.1, 3.5, 0.22, 0.1, true);
    k.tone('sawtooth', 700, 43, 0.1, 3.5, 0.22, 0.1, true);
    k.debris(60, 0.1, 3, 400, 5000, 0.35);
    k.boom(1.1, 1.6, 0.7, 100, 30);
    k.boom(2.0, 1.8, 0.8, 90, 26);
  }, { reverb: 0.7, long: true, drive: 2.5 }),
  bossExplosion: r(1.2, 0.6, 7, 3, (k) => {
    k.hiss('highpass', 1500, 1500, 0.7, 0, 0.03, 0.8);
    k.boom(0, 0.8, 1, 140 * k.j(0.25), 35);
    k.hiss('bandpass', 1500 * k.j(0.4), 200, 0.7, 0.02, 1.0, 0.6, 0.005, true);
    k.debris(14, 0.05, 0.7, 700, 5000, 0.3);
  }, { variants: 5, reverb: 0.35, long: true }),
  bossFinished: r(5, 1, 10, 1, (k) => {
    k.hiss('lowpass', 6000, 100, 0.7, 0, 3, 0.9, 0.004, true);
    k.boom(0, 3.5, 1, 110, 22);
    k.tone('sawtooth', 220, 27, 0.05, 4.6, 0.35, 0.05, true);
    k.hiss('bandpass', 200, 3500, 2, 0.4, 1.8, 0.4, 1.2);
    k.debris(50, 0.05, 2.5, 500, 6000, 0.3);
  }, { reverb: 0.8, long: true }),
  uiMove: r(0.09, 0.3, 5, 2, (k) => {
    k.hiss('bandpass', 2600, 2000, 4, 0, 0.03, 0.8);
    k.synth('square', 620, 760, 0, 0.06, 0.35, 0.002);
  }),
  uiConfirm: r(0.45, 0.45, 8, 2, (k) => {
    k.hiss('bandpass', 1800, 900, 2, 0, 0.04, 0.8);
    k.tone('sine', 150, 70, 0, 0.14, 0.8);
    k.synth('sawtooth', 330, 660, 0.01, 0.22, 0.4);
  }, { reverb: 0.12 }),
  uiBack: r(0.35, 0.4, 8, 2, (k) => {
    k.hiss('bandpass', 1200, 500, 2, 0, 0.05, 0.7);
    k.synth('sawtooth', 440, 147, 0, 0.22, 0.45);
  }),
  uiUnlock: r(2.0, 0.55, 9, 1, (k) => {
    k.tone('sine', 73, 73, 0, 1.2, 0.6, 0.05);
    k.synth('sawtooth', 147, 588, 0, 0.9, 0.3, 0.4, 3000);
    k.synth('sawtooth', 148, 594, 0, 0.9, 0.3, 0.4, 3000);
    k.boom(0.8, 0.6, 0.6, 110, 45);
    for (const f of [294, 440, 588]) k.synth('sawtooth', f, f, 0.8, 1.1, 0.22, 0.02, 4000);
    k.hiss('highpass', 5000, 6000, 0.7, 0.8, 0.8, 0.08, 0.2);
  }, { reverb: 0.3, long: true }),
  uiWaveIntro: r(2.0, 0.55, 9, 1, (k) => {
    k.boom(0, 1.0, 0.8, 100, 36);
    for (const f of [73.4, 110, 146.8]) k.tone('sawtooth', f, f * 1.005, 0, 1.6, 0.22, 0.12, true);
    for (const at of [0.05, 0.3]) k.synth('square', 587, 587, at, 0.14, 0.2);
    k.hiss('bandpass', 400, 4000, 2, 0, 1.2, 0.35, 0.8);
  }, { reverb: 0.3, long: true }),
  uiBossIntro: r(4.0, 0.75, 10, 1, (k) => {
    k.boom(0, 2.0, 1, 120, 26);
    for (const f of [36.7, 55, 77.8, 110]) k.tone('sawtooth', f, f * 0.985, 0.05, 3.6, 0.22, 0.5, true);
    // Klaxon: three falling alarm sweeps.
    for (let i = 0; i < 3; i += 1) {
      k.synth('sawtooth', 440, 294, 0.3 + i * 0.75, 0.6, 0.3, 0.03, 2500);
      k.synth('sawtooth', 446, 298, 0.3 + i * 0.75, 0.6, 0.3, 0.03, 2500);
    }
    k.hiss('bandpass', 200, 2500, 2, 0.3, 3, 0.35, 2.2);
  }, { reverb: 0.4, long: true }),
  uiWaveClear: r(2.4, 0.55, 9, 1, (k) => {
    k.boom(0, 0.6, 0.6, 110, 45);
    [0, 7, 12].forEach((semi, i) => {
      const f = 147 * 2 ** (semi / 12);
      k.tone('sawtooth', f, f, i * 0.13, 1.9 - i * 0.13, 0.16, 0.05, true);
      k.synth('sawtooth', f * 2, f * 2, i * 0.13, 0.5, 0.25);
    });
    k.hiss('bandpass', 5000, 400, 2, 0.3, 1.8, 0.3, 0.1);
  }, { reverb: 0.3, long: true }),
  uiUpgrade: r(1.3, 0.55, 9, 1, (k) => {
    k.ring(200, METAL, 0, 0.3, 0.35);
    k.tone('sine', 120, 50, 0, 0.3, 0.8);
    k.tone('sawtooth', 110, 440, 0.08, 0.6, 0.2, 0.3, true);
    k.synth('sawtooth', 587, 587, 0.6, 0.6, 0.35, 0.01, 4000);
    k.synth('sawtooth', 880, 880, 0.6, 0.6, 0.25, 0.01, 4000);
  }, { reverb: 0.3 }),
  uiTick: r(0.05, 0.24, 2, 2, (k) => {
    k.hiss('bandpass', 3500, 3000, 5, 0, 0.018, 0.9);
    k.synth('square', 1900, 1900, 0, 0.03, 0.3, 0.002, 4000);
  }),
  // Drum machine and ambience one-shots used by the score.
  kick: r(0.45, 1, 1, 8, (k) => {
    k.tone('sine', 140 * k.j(0.03), 45, 0, 0.35, 1, 0.002, true);
    k.hiss('lowpass', 2500, 200, 0.7, 0, 0.03, 0.5);
  }, { variants: 2 }),
  snare: r(0.3, 1, 1, 8, (k) => {
    k.hiss('bandpass', 1900 * k.j(), 1200, 0.8, 0, 0.22, 1);
    k.tone('triangle', 230 * k.j(), 160, 0, 0.11, 0.6);
  }, { variants: 3 }),
  hat: r(0.09, 1, 1, 8, (k) => {
    k.hiss('bandpass', 6000 * k.j(0.08), 6000, 2.5, 0, 0.055, 1);
  }, { variants: 4 }),
  perc: r(0.25, 1, 1, 8, (k) => {
    k.hiss('highpass', 3000, 3000, 0.7, 0, 0.012, 0.4);
    k.ring(230 * k.j(0.2), METAL, 0, 0.16, 0.45);
  }, { variants: 4 }),
  riser: r(2, 1, 1, 2, (k) => {
    k.hiss('bandpass', 300, 5000, 2, 0, 1.98, 0.8, 1.9);
    k.synth('sawtooth', 110, 440, 0, 1.98, 0.25, 1.8, 2000);
  }),
  creak: r(2.2, 1, 1, 2, (k) => {
    k.hiss('bandpass', 380 * k.j(0.4), 210, 30, 0, 2, 1, 0.7);
    k.hiss('bandpass', 910 * k.j(0.4), 1100, 40, 0.2, 1.7, 0.6, 0.8);
  }, { variants: 4 }),
  thunder: r(4, 1, 1, 2, (k) => {
    k.debris(10, 0, 0.3, 800, 4000, 0.5);
    k.hiss('lowpass', 500, 60, 0.7, 0.05, 3.8, 1, 0.15, true);
    k.hiss('lowpass', 250, 80, 0.7, 0.9, 2.8, 0.8, 0.5);
    k.tone('sine', 55, 30, 0.1, 2.5, 0.6, 0.2);
  }, { variants: 3 }),
} satisfies Record<string, Recipe>;

export type SfxName = keyof typeof RECIPES;
export type Bank = Map<string, AudioBuffer[]>;

/** Removes DC and sub-sonics, normalises, and fades the edges so no buffer can click. */
function finish(buffer: AudioBuffer): AudioBuffer {
  const data = buffer.getChannelData(0);
  const pole = 1 - (2 * Math.PI * 18) / buffer.sampleRate;
  let x = 0;
  let y = 0;
  let peak = 0;
  for (let i = 0; i < data.length; i += 1) {
    const input = data[i]!;
    y = input - x + pole * y;
    x = input;
    data[i] = y;
    peak = Math.max(peak, Math.abs(y));
  }
  const scale = peak > 0 ? 0.9 / peak : 0;
  const tail = Math.min(data.length, Math.floor(buffer.sampleRate * 0.012));
  for (let i = 0; i < data.length; i += 1) data[i] = data[i]! * scale * Math.min(1, i / 24, (data.length - 1 - i) / tail);
  return buffer;
}

async function renderOne(recipe: Recipe, seed: number): Promise<AudioBuffer> {
  const c = new OfflineAudioContext(1, Math.ceil(RATE * (recipe.seconds + 0.05)), RATE);
  recipe.build(new Kit(c, recipe.seconds, seeded(seed), recipe.drive ?? 1.8));
  return finish(await c.startRendering());
}

/** Fills `bank` a few renders at a time, yielding between batches so the main thread stays responsive. */
export async function renderBank(bank: Bank): Promise<void> {
  const jobs: (() => Promise<void>)[] = [];
  Object.entries(RECIPES as Record<string, Recipe>).forEach(([name, recipe], index) => {
    const list: AudioBuffer[] = [];
    for (let variant = 0; variant < recipe.variants; variant += 1) {
      jobs.push(async () => {
        list.push(await renderOne(recipe, (index + 1) * 7919 + variant * 104729));
        bank.set(name, list);
      });
    }
  });
  for (let i = 0; i < jobs.length; i += 4) {
    await Promise.all(jobs.slice(i, i + 4).map((job) => job()));
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}
