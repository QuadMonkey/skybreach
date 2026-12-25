// The adaptive sci-fi score: synth bass, arpeggios, pads and electronic drums. March steps are the clock; the rest fills in around them.
import type { BossId } from '../sim/events';
import { smoothInterval, stepsPerBeat, stepsPerNote } from './clock';
import { filter, gainNode, midiHz, pluck } from './synth';

export type Scene =
  | { kind: 'title' }
  | { kind: 'arena'; arena: number }
  | { kind: 'boss'; arena: number; boss: BossId }
  | { kind: 'defeat' }
  | { kind: 'victory' };

type Note = readonly [semitones: number | null, beats: number];

interface Theme {
  /** MIDI note of the bass tonic. */
  root: number;
  bpm: number;
  /** Four descending march notes, semitones from the root. */
  march: readonly number[];
  /** Chords (semitones from the root), one every `hold` beats. The first note is the bass. */
  chords: readonly (readonly number[])[];
  hold: number;
  /** Pad level and filter cutoff. */
  pad: number;
  bright: number;
  drone: number;
  /** 16th-note lanes: K kick, S snare, h hat, p metal percussion. The second set joins at high intensity. */
  drums: readonly [readonly string[], readonly string[]];
  /** 16th-note synth bass over the chord's bass note: 0 root, b flat second, 3, 5 fifth, 7 flat seventh, o octave. */
  bass?: { steps: string; level: number };
  /** 16th-note arpeggio of chord tones: 0-3, then 4-7 an octave higher. */
  arp?: { steps: string; level: number };
  /** Synth lead as [semitones above root + 24, beats]. */
  lead?: { notes: readonly Note[]; level: number };
  swing?: number;
  /** March on every beat at fixed tempo (boss themes). */
  marches?: boolean;
}

// The title hook: a climbing synth line. Victory and the last boss answer it.
const HOOK: readonly Note[] = [[0, 0.75], [3, 0.75], [7, 2.5], [10, 0.75], [7, 0.75], [5, 2.5], [null, 8]];

const NOTES = {
  title: { root: 38, bpm: 84, march: [0, -2, -4, -5], chords: [[0, 7, 10, 14], [-4, 3, 7, 14], [3, 7, 10, 14], [-2, 5, 9, 14]], hold: 4, pad: 1, bright: 1100, drone: 0.6, drums: [['K.......K.......', '....h.......h...'], []], bass: { steps: '0.......0.....o.', level: 0.3 }, arp: { steps: '0.2.4.2.1.2.5.2.', level: 0.14 }, lead: { notes: HOOK, level: 0.3 } },
  // High orbit: wide and weightless.
  arena1: { root: 38, bpm: 76, march: [0, -2, -4, -5], chords: [[0, 7, 10, 14], [-4, 3, 7, 10]], hold: 8, pad: 1, bright: 900, drone: 0.7, drums: [['....h.......h...'], ['K.........K.....', '....S.......S...', '..h...h...h...h.']], bass: { steps: '0.....0.......0.', level: 0.22 }, arp: { steps: '0...2...4...2...', level: 0.12 } },
  // Lunar wreckage: hollow, with loose metal knocking about.
  arena2: { root: 37, bpm: 84, march: [0, -1, -4, -5], chords: [[0, 7, 12, 14], [1, 7, 13, 15], [0, 7, 10, 15], [-2, 5, 10, 12]], hold: 8, pad: 0.8, bright: 750, drone: 0.85, drums: [['......p.......p.', '..h.......h...h.'], ['K......K..K.....', '....S.......S...', '...p.....p...p..']], bass: { steps: '0..0............', level: 0.3 }, arp: { steps: '0.....1.....4...', level: 0.13 } },
  // Re-entry: a hard-driving 16th-note pulse.
  arena3: { root: 40, bpm: 104, march: [0, -2, -4, -5], chords: [[0, 7, 12, 15], [1, 8, 12, 15], [0, 7, 12, 15], [-2, 5, 10, 14]], hold: 4, pad: 0.6, bright: 1400, drone: 0.5, drums: [['h.h.h.h.h.h.h.h.'], ['K...K...K...K...', '....S.......S...', '.h.h.h.h.h.h.h.h']], bass: { steps: '00o000o000o000b0', level: 0.3 }, arp: { steps: '0120120120120124', level: 0.1 } },
  // Storm layer: unstable tritones over a broken beat.
  arena4: { root: 41, bpm: 92, march: [0, -1, -5, -6], chords: [[0, 6, 12, 13], [1, 7, 12, 18], [-1, 5, 11, 12], [0, 6, 11, 18]], hold: 4, pad: 0.85, bright: 1200, drone: 0.75, drums: [['..h..h....h..h..', '..........p.....'], ['K.....K..K......', '....S.......S..S', 'h.hh.h.hh.hh.h.h']], bass: { steps: '0.....0..b......', level: 0.34 }, arp: { steps: '0..3..1..3..2...', level: 0.12 } },
  // Last city: warm, urgent synthwave.
  arena5: { root: 43, bpm: 96, march: [0, -2, -4, -5], chords: [[0, 7, 10, 15], [-4, 3, 7, 14], [-2, 5, 10, 14], [-5, 2, 7, 10]], hold: 8, pad: 1, bright: 1500, drone: 0.4, drums: [['....h.......h...'], ['K.......K.K.....', '....S.......S...', 'h.h.h.h.h.h.h.h.']], bass: { steps: '0.0.0.0.0.0.0.o.', level: 0.22 }, arp: { steps: '0.1.2.3.4.3.2.1.', level: 0.11 }, lead: { notes: [[7, 3], [8, 1], [7, 4], [3, 2], [5, 6], [null, 16]], level: 0.2 } },
  // Carrier: heavy industrial half-time.
  carrier: { root: 36, bpm: 100, march: [0, -2, -4, -5], chords: [[0, 7, 12, 15], [-4, 3, 8, 12], [-5, 2, 7, 10]], hold: 4, pad: 0.7, bright: 800, drone: 0.75, marches: true, drums: [['K..K....K.......', '........S.......', '..h...h...h...p.'], ['......K......K..', 'h.h.h.h.h.h.h.h.']], bass: { steps: '0.0..0.3..0.0.b.', level: 0.36 }, arp: { steps: '0.......3.......', level: 0.12 } },
  // Eye: fast, cold, hypnotic sequence.
  eye: { root: 39, bpm: 128, march: [0, -2, -4, -5], chords: [[0, 7, 12, 14], [2, 8, 12, 17], [-4, 3, 7, 12], [-5, 2, 7, 11]], hold: 8, pad: 0.55, bright: 1600, drone: 0.4, marches: true, drums: [['K...K...K...K...', '..h...h...h...h.'], ['....S.......S...', 'h..h..h..h..h..h']], bass: { steps: '..0...0...0...o.', level: 0.3 }, arp: { steps: '0426153704261573', level: 0.14 } },
  // Scorcher: slow, swung, grinding.
  scorcher: { root: 40, bpm: 88, march: [0, -1, -4, -5], chords: [[0, 7, 12, 13], [1, 8, 12, 17]], hold: 4, pad: 0.7, bright: 700, drone: 1, marches: true, swing: 0.34, drums: [['K.......K.K.....', '....S.......S...', 'h.h.h.h.h.h.h.h.'], ['...p.......p..p.']], bass: { steps: '0.00..b.0.00..7.', level: 0.4 }, arp: { steps: '....1.......0...', level: 0.14 } },
  // Stormbringer: fast breakbeat and stabbing sequence.
  stormbringer: { root: 38, bpm: 140, march: [0, -2, -4, -5], chords: [[0, 7, 12, 15], [6, 12, 13, 18], [1, 8, 12, 17], [-5, 2, 6, 11]], hold: 4, pad: 0.6, bright: 1700, drone: 0.45, marches: true, drums: [['K.........K.....', '....S.......S...', 'h.h.h.h.h.h.h.h.'], ['.......K.K......', '.......S.S...S.S', '.h.h.h.h.h.h.h.h']], bass: { steps: '0..0..0...0..0b.', level: 0.34 }, arp: { steps: '3..3..2..5..5.4.', level: 0.13 } },
  // Overlord: everything at once.
  overlord: { root: 38, bpm: 120, march: [0, -2, -4, -5], chords: [[0, 7, 12, 15], [-4, 3, 7, 12], [-2, 5, 10, 14], [-5, 2, 6, 11]], hold: 4, pad: 0.9, bright: 1900, drone: 0.55, marches: true, drums: [['K...K...K...K...', '....S.......S...', '..h...h...h...h.'], ['.K.........K..K.', 'h.hhh.hhh.hhh.hh', '.......p.......p']], bass: { steps: '0o0o0o0o0o0o0ob7', level: 0.26 }, arp: { steps: '0246024613571357', level: 0.1 }, lead: { notes: HOOK, level: 0.24 } },
  // Victory: defiant, straight ahead.
  victory: { root: 38, bpm: 112, march: [0, -1, -3, -5], chords: [[0, 7, 12, 16], [-4, 3, 8, 12], [-2, 5, 10, 14], [0, 7, 12, 16]], hold: 4, pad: 0.9, bright: 2200, drone: 0.3, drums: [['K...K...K...K...', '....S.......S...', '..h...h...h...h.'], []], bass: { steps: '0.o.0.o.0.o.0.o.', level: 0.24 }, arp: { steps: '0124012401240124', level: 0.11 }, lead: { notes: [[0, 1], [7, 1.5], [10, 1.5], [12, 4], [14, 1.5], [12, 1.5], [16, 5], [null, 16]], level: 0.34 } },
  // Defeat: a failing heartbeat under dim pads.
  defeat: { root: 36, bpm: 60, march: [0, -1, -5, -6], chords: [[0, 7, 10, 15], [-4, 3, 7, 14], [-7, 0, 7, 10], [-5, 2, 7, 10]], hold: 4, pad: 1, bright: 650, drone: 0.9, drums: [['K..K............'], []], arp: { steps: '2.......1.......', level: 0.12 }, lead: { notes: [[7, 2], [5, 2], [3, 4], [2, 2], [0, 6], [null, 16]], level: 0.3 } },
} satisfies Record<string, Theme>;

const THEMES: Record<keyof typeof NOTES, Theme> = NOTES;

export function themeFor(scene: Scene): Theme {
  if (scene.kind === 'boss') return THEMES[scene.boss];
  if (scene.kind === 'arena') return THEMES[`arena${Math.max(1, Math.min(5, scene.arena))}` as keyof typeof NOTES];
  return THEMES[scene.kind];
}

const BASS_STEPS: Record<string, number> = { '0': 0, b: 1, '3': 3, '5': 7, '7': 10, o: 12 };

/** One scene's worth of music: its own gain (for crossfades), a persistent pad and drone, and an echo. */
class Deck {
  readonly out: GainNode;
  /** Send into the tempo-synced echo. */
  readonly echo: GainNode;
  private readonly pad: GainNode;
  private readonly cutoff: BiquadFilterNode;
  private readonly voices: OscillatorNode[][] = [];
  private readonly sources: OscillatorNode[] = [];

  constructor(private readonly c: BaseAudioContext, readonly theme: Theme, to: AudioNode, reverb: AudioNode) {
    this.out = gainNode(c, 0, to);
    const send = gainNode(c, 0.25, reverb);
    this.out.connect(send);

    this.echo = gainNode(c, 1);
    const delay = new DelayNode(c, { delayTime: Math.min(1, 45 / theme.bpm), maxDelayTime: 1 });
    const darken = filter(c, 'lowpass', 2500);
    const feedback = gainNode(c, 0.35, delay);
    this.echo.connect(delay).connect(darken).connect(feedback);
    darken.connect(this.out);

    this.pad = gainNode(c, theme.pad, this.out);
    this.cutoff = filter(c, 'lowpass', theme.bright, 1.5);
    this.cutoff.connect(this.pad);
    const mix = gainNode(c, 0.035, this.cutoff);
    for (let voice = 0; voice < 4; voice += 1) {
      this.voices.push([-9, 8].map((detune) => this.osc('sawtooth', 0, detune + voice * 1.7, mix)));
    }
    // Slow filter movement keeps a held chord alive.
    this.osc('sine', 0.07, 0, gainNode(c, theme.bright * 0.3)).connect(this.cutoff.frequency);
    const hz = midiHz(theme.root);
    this.osc('sine', hz, 0, gainNode(c, theme.drone * 0.1, this.out));
    const grit = filter(c, 'lowpass', 260, 4);
    grit.connect(gainNode(c, theme.drone * 0.07, this.out));
    this.osc('sawtooth', hz, 6, grit);

    this.sources[0]!.onended = () => {
      this.out.disconnect();
      feedback.disconnect();
    };
  }

  private osc<T extends AudioNode>(type: OscillatorType, frequency: number, detune: number, to: T): OscillatorNode {
    const node = new OscillatorNode(this.c, { type, frequency, detune });
    node.connect(to);
    node.start();
    this.sources.push(node);
    return node;
  }

  chord(semitones: readonly number[], t: number): void {
    this.voices.forEach((voice, i) => {
      const hz = midiHz(this.theme.root + 12 + semitones[i]!);
      for (const osc of voice) osc.frequency.setTargetAtTime(hz, t, 0.08);
    });
  }

  /** Opens the pad filter as the fight heats up. */
  open(heat: number, t: number): void {
    this.cutoff.frequency.setTargetAtTime(this.theme.bright * (1 + heat), t, 0.5);
  }

  /** Side-chain style dip on each kick. */
  pump(t: number): void {
    this.pad.gain.setTargetAtTime(this.theme.pad * 0.45, t, 0.008);
    this.pad.gain.setTargetAtTime(this.theme.pad, t + 0.07, 0.09);
  }

  fade(to: number, t: number, seconds: number): void {
    this.out.gain.cancelScheduledValues(t);
    this.out.gain.setTargetAtTime(to, t, seconds / 4);
    if (to === 0) for (const source of this.sources) source.stop(t + seconds * 2);
  }
}

export interface Instruments {
  /** Plays a rendered buffer on the music bus. */
  sample(name: string, t: number, gain: number, rate: number, to: AudioNode): void;
}

/** [buffer, base level, extra level at full intensity] per drum lane symbol. */
const DRUMS: Record<string, readonly [string, number, number]> = {
  K: ['kick', 0.26, 0.1],
  S: ['snare', 0.13, 0.06],
  h: ['hat', 0.035, 0.03],
  p: ['perc', 0.09, 0.05],
};
const LOOKAHEAD = 0.16;
/** Length of the rendered 'riser' buffer. */
const RISER_SECONDS = 2;

export class Score {
  private deck: Deck | undefined;
  private theme: Theme | undefined;
  private scene: Scene['kind'] = 'title';
  private sub = 0;
  private nextSub = 0;
  private chordIndex = -1;
  private leadIndex = 0;
  private leadAt = 0;
  private marchNote = 0;
  private stepCount = 0;
  private lastStep = -10;
  private interval: number | undefined;
  private perBeat = 1;
  private beatLength = 0.8;
  intensity = 0;
  phase = 0;
  lastLife = false;
  /** Times of recent march notes, for the dev page's alignment check. */
  readonly marched: number[] = [];

  constructor(private readonly c: BaseAudioContext, private readonly bus: AudioNode, private readonly reverb: AudioNode, private readonly instruments: Instruments) {}

  setScene(scene: Scene): void {
    const theme = themeFor(scene);
    if (theme === this.theme) return;
    const now = this.c.currentTime;
    this.deck?.fade(0, now, scene.kind === 'defeat' || scene.kind === 'victory' ? 0.8 : 2.2);
    this.theme = theme;
    this.scene = scene.kind;
    this.deck = new Deck(this.c, theme, this.bus, this.reverb);
    this.deck.fade(1, now, 2);
    this.beatLength = 60 / theme.bpm;
    this.sub = 0;
    this.nextSub = now + 0.05;
    this.chordIndex = -1;
    this.leadIndex = 0;
    this.leadAt = scene.kind === 'title' ? 8 : 0;
    this.marchNote = 0;
    this.stepCount = 0;
    this.lastStep = -10;
    this.interval = undefined;
    this.perBeat = 1;
    this.phase = 0;
    this.intensity = 0;
    this.deck.chord(theme.chords[0]!, now);
  }

  /** Silences and stops the current deck, before the engine replaces this score. */
  stop(): void {
    this.deck?.fade(0, this.c.currentTime, 0.05);
  }

  /** A formation step: the beat. Called the moment the fleet moves, so sound and sight agree. */
  step(): void {
    const theme = this.theme;
    if (!theme || this.scene !== 'arena') return;
    const now = this.c.currentTime + 0.004;
    const delta = now - this.lastStep;
    // Steps closer than the sim's fastest march (a catch-up frame) would drive the beat length to zero and hang tick().
    if (delta < 0.05) return;
    this.lastStep = now;
    if (delta < 2) this.interval = smoothInterval(this.interval, delta);
    const interval = this.interval ?? 0.9;
    this.perBeat = stepsPerBeat(interval, this.perBeat);
    const onBeat = this.stepCount % this.perBeat === 0;
    if (this.stepCount % stepsPerNote(interval, this.perBeat) === 0) this.march(now);
    if (onBeat) {
      // Re-anchor the grid on the fleet: this step is a downbeat.
      this.beatLength = Math.min(1.1, interval * this.perBeat);
      this.sub = Math.ceil(this.sub / 4) * 4;
      this.play(this.sub, now);
      this.sub += 1;
      this.nextSub = now + this.beatLength / 4;
    }
    this.stepCount += 1;
  }

  tick(): void {
    const now = this.c.currentTime;
    if (!this.theme) return;
    if (this.nextSub < now - 0.2) this.nextSub = now + 0.02;
    const locked = now - this.lastStep < Math.max(1.2, this.beatLength * 1.6);
    if (!locked) this.beatLength = 60 / this.theme.bpm;
    while (this.nextSub < now + LOOKAHEAD) {
      const downbeat = this.sub % 4 === 0;
      // While the fleet is driving, downbeats come from step(), never from the scheduler.
      if (downbeat && locked) {
        if (now < this.nextSub + this.beatLength / 2) return;
      }
      const swing = this.sub % 4 === 2 ? (this.theme.swing ?? 0) * this.beatLength / 4 : 0;
      this.play(this.sub, this.nextSub + swing);
      if (downbeat && this.theme.marches) this.march(this.nextSub);
      this.sub += 1;
      this.nextSub += this.beatLength / 4;
    }
  }

  private march(t: number): void {
    const theme = this.theme!;
    const deck = this.deck!;
    const hz = midiHz(theme.root + theme.march[this.marchNote % 4]!);
    this.marchNote += 1;
    this.marched.push(t);
    if (this.marched.length > 64) this.marched.shift();
    const length = Math.max(0.28, Math.min(0.75, this.beatLength * 0.9));
    const strength = 0.8 + this.intensity * 0.2;
    // Sub body with a fast pitch drop, plus a filtered saw two octaves' worth of harmonics for small speakers.
    const sub = new OscillatorNode(this.c, { frequency: hz * 2.2 });
    sub.frequency.setValueAtTime(hz * 2.2, t);
    sub.frequency.exponentialRampToValueAtTime(hz, t + 0.05);
    const subGain = gainNode(this.c, 0, deck.out);
    pluck(subGain.gain, t, 0.55 * strength, 0.004, length);
    sub.connect(subGain);
    const growl = new OscillatorNode(this.c, { type: 'sawtooth', frequency: hz * 2 });
    const tone = filter(this.c, 'lowpass', 400, 3);
    tone.frequency.setValueAtTime(600 + this.intensity * 1600, t);
    tone.frequency.exponentialRampToValueAtTime(160, t + length);
    const growlGain = gainNode(this.c, 0, deck.out);
    pluck(growlGain.gain, t, 0.2 * strength, 0.006, length);
    growl.connect(tone).connect(growlGain);
    for (const osc of [sub, growl]) {
      osc.start(t);
      osc.stop(t + length + 0.05);
    }
    this.instruments.sample('kick', t, 0.2 * strength, 1, deck.out);
    deck.pump(t);
  }

  /** One short filtered synth note: two oscillators through an enveloped low-pass. */
  private note(t: number, midi: number, length: number, level: number, types: readonly [OscillatorType, OscillatorType], detune: number, cutoff: number, q: number, to: AudioNode, echo = false): void {
    const gain = gainNode(this.c, 0, to);
    if (echo) gain.connect(this.deck!.echo);
    pluck(gain.gain, t, level, 0.006, length);
    const tone = filter(this.c, 'lowpass', cutoff, q);
    tone.frequency.setValueAtTime(cutoff, t);
    tone.frequency.exponentialRampToValueAtTime(cutoff * 0.25, t + length);
    tone.connect(gain);
    types.forEach((type, i) => {
      const osc = new OscillatorNode(this.c, { type, frequency: midiHz(midi), detune: i ? detune : -detune });
      osc.connect(tone);
      osc.start(t);
      osc.stop(t + length + 0.02);
    });
  }

  private play(sub: number, t: number): void {
    const theme = this.theme!;
    const deck = this.deck!;
    const beat = sub / 4;
    const chordAt = Math.floor(beat / theme.hold) % theme.chords.length;
    const chord = theme.chords[chordAt]!;
    if (chordAt !== this.chordIndex) {
      this.chordIndex = chordAt;
      deck.chord(chord, t);
    }
    const step = sub % 16;
    const heat = Math.max(this.intensity, this.phase / 2);
    if (step === 0) deck.open(heat, t);
    for (const lane of theme.drums[0].concat(heat > 0.45 ? theme.drums[1] : [])) {
      const symbol = lane[step]!;
      const drum = DRUMS[symbol];
      if (!drum) continue;
      this.instruments.sample(drum[0], t, drum[1] + heat * drum[2], 1, deck.out);
      if (symbol === 'K') deck.pump(t);
    }
    const bass = theme.bass;
    const low = BASS_STEPS[bass?.steps[step] ?? ''];
    // In the arenas the march carries the low end until the fight warms up.
    if (bass && low !== undefined && (this.scene !== 'arena' || heat > 0.3)) {
      this.note(t, theme.root + chord[0]! + low, Math.max(0.12, this.beatLength / 3), bass.level * 0.5, ['sawtooth', 'square'], 7, 500 + heat * 900, 6, deck.out);
    }
    const arp = theme.arp;
    const tone = arp?.steps[step];
    if (arp && tone !== undefined && tone !== '.') {
      const i = Number(tone);
      const midi = theme.root + 24 + chord[i % 4]! + (i >= 4 ? 12 : 0);
      const level = arp.level * (0.7 + heat * 0.3) * (this.phase >= 1 ? 1.2 : 1);
      this.note(t, midi, this.beatLength * 0.4, level, ['square', 'sawtooth'], 6, 1400 + heat * 2000, 3, deck.out, true);
      // Boss phase 2 adds an octave sparkle between the notes.
      if (this.phase >= 2) this.note(t + this.beatLength / 8, midi + 12, this.beatLength * 0.2, level * 0.4, ['square', 'square'], 6, 3000, 2, deck.out);
    }
    const lead = theme.lead;
    if (lead && sub % 2 === 0 && beat >= this.leadAt) {
      const [note, beats] = lead.notes[this.leadIndex % lead.notes.length]!;
      this.leadIndex += 1;
      this.leadAt = beat + beats;
      if (note !== null) this.note(t, theme.root + 24 + note, beats * this.beatLength * 1.2, lead.level * 0.45, ['sawtooth', 'sawtooth'], 11, 2400, 2, deck.out, true);
    }
    // A noise riser into every eighth bar once the fight is hot.
    if (heat > 0.6 && sub % 128 === 112) this.instruments.sample('riser', t, 0.1, RISER_SECONDS / (4 * this.beatLength), deck.out);
    if (this.lastLife && sub % 8 < 2 && this.scene !== 'title') this.instruments.sample('kick', t, sub % 8 === 0 ? 0.3 : 0.18, 0.7, deck.out);
  }
}
