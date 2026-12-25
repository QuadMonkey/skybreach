// The audio engine: mix buses, voice management, sim events, loops and ambience.
import type { BossId, SimEvent } from '../sim/events';
import { Score, type Scene } from './score';
import { RECIPES, renderBank, type Bank, type Recipe, type SfxName } from './sfx';
import { filter, gainNode, impulse, noiseBuffer, seeded } from './synth';

export type UiSound = 'move' | 'confirm' | 'back' | 'unlock' | 'waveIntro' | 'bossIntro' | 'waveClear' | 'upgrade' | 'tick';

const UI_SFX: Record<UiSound, SfxName> = {
  move: 'uiMove', confirm: 'uiConfirm', back: 'uiBack', unlock: 'uiUnlock', waveIntro: 'uiWaveIntro',
  bossIntro: 'uiBossIntro', waveClear: 'uiWaveClear', upgrade: 'uiUpgrade', tick: 'uiTick',
};

const MAX_VOICES = 28;
const PAN_RANGE = 20;
const FAR_Z = 44;
const MIX = { master: 0.9, music: 0.8, sfx: 0.8, ui: 0.8, ambience: 0.55 };

interface Voice {
  name: string;
  priority: number;
  started: number;
  source: AudioBufferSourceNode;
  gain: GainNode;
}

interface PlayOptions {
  x?: number;
  z?: number;
  gain?: number;
  rate?: number;
  delay?: number;
}

/** A sustained sound: ramp its level, pan it, stop it without a click. */
interface Loop {
  level: GainNode;
  pan: StereoPannerNode;
  stop: (fade?: number) => void;
}

interface Graph {
  c: BaseAudioContext;
  master: GainNode;
  music: GainNode;
  sfx: GainNode;
  ui: GainNode;
  ambience: GainNode;
  duck: GainNode;
  muffle: BiquadFilterNode;
  loops: GainNode;
  short: GainNode;
  long: GainNode;
  noise: AudioBuffer;
}

export class AudioEngine {
  readonly ready: Promise<void>;
  private readonly bank: Bank = new Map();
  private readonly rand = seeded(Date.now() % 100000);
  private graph: Graph | undefined;
  private score: Score | undefined;
  private scene: Scene | undefined;
  private voices: Voice[] = [];
  private lastPlayed = new Map<string, number>();
  private volumes = [80, 70, 80, 70];
  private paused = false;
  private charge: Loop | undefined;
  private herald: Loop | undefined;
  private heraldMissing = 0;
  private beam: Loop | undefined;
  private engine: (Loop & { tone: AudioParam[]; cutoff: AudioParam }) | undefined;
  private bed: Loop | undefined;
  private nextAmbient = 0;

  /** `context` is only for offline rendering (dev page); the game passes nothing. */
  constructor(private readonly injected?: BaseAudioContext) {
    this.ready = typeof OfflineAudioContext === 'undefined' ? Promise.resolve() : renderBank(this.bank).then(() => {
      // A scene chosen before the buffers existed restarts so its drum samples are present.
      if (this.scene && this.graph) this.restartScore();
    }).catch((error: unknown) => console.warn('Audio effects unavailable', error));
    if (typeof window !== 'undefined' && !injected) {
      const unlock = () => this.ensure();
      window.addEventListener('keydown', unlock, { once: true });
      window.addEventListener('pointerdown', unlock, { once: true });
    }
  }

  ensure(): void {
    if (this.graph) {
      const c = this.graph.c;
      if (c instanceof AudioContext && c.state === 'suspended') void c.resume();
      return;
    }
    if (!this.injected && typeof AudioContext === 'undefined') return;
    try {
      this.graph = this.build(this.injected ?? new AudioContext({ latencyHint: 'interactive' }));
    } catch (error) {
      console.warn('Audio unavailable', error);
      return;
    }
    this.restartScore();
    this.applyVolumes();
    // Keeps music scheduled if the render loop stalls; offline contexts are driven by update().
    if (!this.injected) setInterval(() => this.score?.tick(), 50);
  }

  private build(c: BaseAudioContext): Graph {
    // Glue compressor, then a soft clipper that cannot exceed -1 dBFS whatever arrives.
    const glue = new DynamicsCompressorNode(c, { threshold: -16, knee: 12, ratio: 2.5, attack: 0.012, release: 0.22 });
    const trim = gainNode(c, 0.4); // offsets the compressor's built-in make-up gain and halves into the clipper's range
    const clip = new WaveShaperNode(c);
    const curve = new Float32Array(2049);
    for (let i = 0; i < curve.length; i += 1) {
      const x = (i / 1024 - 1) * 2;
      const a = Math.abs(x);
      curve[i] = Math.sign(x) * (a < 0.6 ? a : 0.6 + 0.28 * Math.tanh((a - 0.6) / 0.28));
    }
    clip.curve = curve;
    const master = gainNode(c, 1, glue);
    glue.connect(trim).connect(clip).connect(c.destination);

    const muffle = filter(c, 'lowpass', 20000);
    muffle.connect(master);
    const duck = gainNode(c, 1, muffle);
    const music = gainNode(c, 1, duck);
    const sfx = gainNode(c, 1, muffle);
    const ambience = gainNode(c, 1, muffle);
    const ui = gainNode(c, 1, master);
    const loops = gainNode(c, 1, sfx);
    const rand = seeded(9);
    const send = (seconds: number, level: number) => {
      const input = gainNode(c, 1);
      const reverb = new ConvolverNode(c, { buffer: impulse(c, seconds, rand) });
      input.connect(reverb).connect(gainNode(c, level, muffle));
      return input;
    };
    return { c, master, music, sfx, ui, ambience, duck, muffle, loops, short: send(1.1, 0.7), long: send(4.2, 0.7), noise: noiseBuffer(c, 3, rand) };
  }

  private restartScore(): void {
    const g = this.graph!;
    this.score?.stop();
    g.music.disconnect();
    g.music = gainNode(g.c, this.level(1, MIX.music), g.duck);
    this.score = new Score(g.c, g.music, g.short, { sample: (name, t, gain, rate, to) => this.sample(name, t, gain, rate, to) });
    if (this.scene) this.applyScene(this.scene);
  }

  private sample(name: string, t: number, gain: number, rate: number, to: AudioNode): void {
    const list = this.bank.get(name);
    if (!list?.length) return;
    const g = this.graph!;
    const source = new AudioBufferSourceNode(g.c, { buffer: list[Math.floor(this.rand() * list.length)]!, playbackRate: rate });
    const level = gainNode(g.c, gain, to);
    source.connect(level);
    source.start(t);
    source.onended = () => level.disconnect();
  }

  private play(name: SfxName, options: PlayOptions = {}): void {
    const g = this.graph;
    const list = this.bank.get(name);
    if (!g || !list?.length) return;
    const recipe: Recipe = RECIPES[name];
    const now = g.c.currentTime + 0.004 + (options.delay ?? 0);
    // Simultaneous copies of one sound only comb-filter and add level.
    if (now - (this.lastPlayed.get(name) ?? -1) < 0.028) return;
    const same = this.voices.filter((voice) => voice.name === name);
    if (same.length >= recipe.cap) this.steal(same[0]!);
    if (this.voices.length >= MAX_VOICES) {
      let victim = this.voices[0]!;
      for (const voice of this.voices) if (voice.priority < victim.priority) victim = voice;
      if (victim.priority > recipe.priority) return;
      this.steal(victim);
    }
    this.lastPlayed.set(name, now);

    const isUi = name.startsWith('ui');
    const far = Math.max(0, Math.min(1, -(options.z ?? 0) / FAR_Z)) * (recipe.priority >= 8 ? 0.4 : 1);
    const source = new AudioBufferSourceNode(g.c, {
      buffer: list[Math.floor(this.rand() * list.length)]!,
      playbackRate: (options.rate ?? 1) * (isUi ? 1 : 1 + (this.rand() - 0.5) * 0.07),
    });
    // Busy moments turn quieter sounds down so the mix keeps its shape.
    const crowd = recipe.priority >= 7 ? 1 : 1 / (1 + Math.max(0, this.voices.length - 6) * 0.07);
    const gain = gainNode(g.c, recipe.level * (options.gain ?? 1) * (1 - 0.4 * far) * crowd * (isUi ? 1 : 0.88 + this.rand() * 0.24));
    const pan = new StereoPannerNode(g.c, { pan: Math.max(-0.85, Math.min(0.85, (options.x ?? 0) / PAN_RANGE)) });
    let head: AudioNode = source;
    if (far > 0.05) head = source.connect(filter(g.c, 'lowpass', 18000 - 14000 * far));
    head.connect(gain).connect(pan).connect(isUi ? g.ui : g.sfx);
    if (recipe.reverb) pan.connect(gainNode(g.c, recipe.reverb * (1 + far), recipe.long ? g.long : g.short));
    const voice: Voice = { name, priority: recipe.priority, started: now, source, gain };
    this.voices.push(voice);
    source.onended = () => {
      pan.disconnect();
      const index = this.voices.indexOf(voice);
      if (index >= 0) this.voices.splice(index, 1);
    };
    source.start(now);
  }

  private steal(voice: Voice): void {
    const now = this.graph!.c.currentTime;
    voice.gain.gain.setTargetAtTime(0, now, 0.008);
    voice.source.stop(Math.max(now, voice.started) + 0.05);
    this.voices.splice(this.voices.indexOf(voice), 1);
  }

  private duck(depth: number, hold: number): void {
    const g = this.graph;
    if (!g) return;
    const now = g.c.currentTime;
    g.duck.gain.cancelScheduledValues(now);
    g.duck.gain.setTargetAtTime(depth, now, 0.012);
    g.duck.gain.setTargetAtTime(1, now + hold, 0.35);
  }

  /** Common wrapper for sustained sounds built from live nodes. */
  private loop(bus: AudioNode, wire: (level: GainNode, start: <T extends AudioScheduledSourceNode>(source: T) => T) => void): Loop {
    const c = this.graph!.c;
    const pan = new StereoPannerNode(c);
    const level = gainNode(c, 0, pan);
    pan.connect(bus);
    const sources: AudioScheduledSourceNode[] = [];
    wire(level, (source) => {
      sources.push(source);
      source.start();
      return source;
    });
    return {
      level,
      pan,
      stop: (fade = 0.08) => {
        const now = c.currentTime;
        level.gain.cancelScheduledValues(now);
        level.gain.setTargetAtTime(0, now, fade / 4);
        for (const source of sources) source.stop(now + fade * 2);
        sources[0]!.onended = () => pan.disconnect();
      },
    };
  }

  private startCharge(): void {
    const g = this.graph;
    if (!g) return;
    this.charge?.stop();
    const c = g.c;
    const now = c.currentTime;
    this.charge = this.loop(g.loops, (level, start) => {
      const tone = filter(c, 'lowpass', 300, 6);
      tone.frequency.setValueAtTime(300, now);
      tone.frequency.exponentialRampToValueAtTime(3200, now + 1.4);
      tone.connect(level);
      const tremolo = start(new OscillatorNode(c, { frequency: 7 }));
      tremolo.frequency.linearRampToValueAtTime(26, now + 1.4);
      tremolo.connect(gainNode(c, 0.05)).connect(level.gain);
      for (const [type, from] of [['sawtooth', 55], ['sawtooth', 55.6], ['sine', 110]] as const) {
        const osc = start(new OscillatorNode(c, { type, frequency: from }));
        osc.frequency.exponentialRampToValueAtTime(from * 4, now + 1.4);
        osc.connect(gainNode(c, 0.4, tone));
      }
    });
    this.charge.level.gain.setTargetAtTime(0.28, now, 0.25);
  }

  private stopCharge(): void {
    this.charge?.stop(0.05);
    this.charge = undefined;
  }

  private startHerald(x: number): void {
    const g = this.graph;
    if (!g) return;
    this.herald?.stop();
    const c = g.c;
    this.herald = this.loop(g.loops, (level, start) => {
      const pulse = gainNode(c, 0.5, level);
      const tremolo = start(new OscillatorNode(c, { frequency: 6.5 }));
      tremolo.connect(gainNode(c, 0.45)).connect(pulse.gain);
      const wobble = start(new OscillatorNode(c, { frequency: 3.1 }));
      const depth = gainNode(c, 90);
      wobble.connect(depth);
      const tone = filter(c, 'bandpass', 1200, 1.5);
      tone.connect(pulse);
      for (const frequency of [587, 622]) {
        const osc = start(new OscillatorNode(c, { type: 'sawtooth', frequency }));
        depth.connect(osc.detune);
        osc.connect(gainNode(c, 0.6, tone));
      }
    });
    this.herald.level.gain.setTargetAtTime(0.17, c.currentTime, 0.2);
    this.herald.pan.pan.value = Math.max(-0.9, Math.min(0.9, x / PAN_RANGE));
    this.heraldMissing = 0;
  }

  private stopHerald(): void {
    this.herald?.stop(0.2);
    this.herald = undefined;
  }

  private startBeam(x: number, duration: number): void {
    const g = this.graph;
    if (!g) return;
    this.beam?.stop();
    const c = g.c;
    this.beam = this.loop(g.loops, (level, start) => {
      const tone = filter(c, 'bandpass', 900, 0.8);
      tone.connect(level);
      for (const frequency of [55, 55.7, 110.9, 221]) {
        start(new OscillatorNode(c, { type: 'sawtooth', frequency })).connect(gainNode(c, 0.5, tone));
      }
      start(new AudioBufferSourceNode(c, { buffer: g.noise, loop: true })).connect(filter(c, 'highpass', 2500)).connect(gainNode(c, 0.35, level));
      start(new OscillatorNode(c, { frequency: 41 })).connect(gainNode(c, 0.8, level));
      start(new OscillatorNode(c, { frequency: 31 })).connect(gainNode(c, 0.25)).connect(level.gain);
    });
    const now = c.currentTime;
    this.beam.pan.pan.value = Math.max(-0.9, Math.min(0.9, x / PAN_RANGE));
    this.beam.level.gain.setTargetAtTime(0.42, now, 0.04);
    // shortcut: the end is timed on the audio clock, so a pause during a beam shortens its loop; drive from beamX if it matters.
    this.beam.level.gain.setTargetAtTime(0, now + duration, 0.08);
  }

  private stopBeam(): void {
    this.beam?.stop();
    this.beam = undefined;
  }

  handle(event: SimEvent): void {
    if (!this.graph) return;
    const at = 'x' in event ? { x: event.x, z: 'z' in event ? event.z : 0 } : {};
    switch (event.type) {
      case 'playerShot':
        if (event.weapon === 'lance') {
          this.stopCharge();
          const charge = Math.max(0, Math.min(1, event.charge));
          this.play('lance', { ...at, gain: 0.45 + 0.55 * charge, rate: 1.3 - 0.35 * charge });
        } else this.play(event.weapon, at);
        break;
      case 'missileLaunch': this.play('missileLaunch', at); break;
      case 'missileBlast': this.play('missileBlast', at); this.duck(0.45, 0.25); break;
      case 'chargeStart': this.startCharge(); break;
      case 'chargeFull': this.play('chargeFull'); break;
      case 'dash': this.play('dash', at); break;
      case 'overdriveStart': this.play('overdriveStart'); break;
      case 'overdriveEnd': this.play('overdriveEnd'); break;
      case 'overdriveReady': this.play('overdriveReady'); break;
      case 'shieldBreak': this.play('shieldBreak', at); this.duck(0.6, 0.2); break;
      case 'shieldReady': this.play('shieldReady'); break;
      case 'playerDeath': this.stopCharge(); this.play('playerDeath', at); this.duck(0.2, 1.2); break;
      case 'pickupSpawn': this.play('pickupSpawn', at); break;
      case 'pickup':
        this.play(event.kind === 'shield' ? 'pickupShield' : event.kind === 'missile' ? 'pickupMissile' : 'pickupOverdrive', at);
        break;
      case 'step': this.score?.step(); break;
      case 'enemyShot': {
        const kind = event.kind as string;
        this.play(kind === 'snipe' ? 'shotSnipe' : kind === 'aimed' ? 'shotAimed' : kind === 'fan' ? 'shotFan' : 'shotStraight', at);
        break;
      }
      case 'hit': this.play('armour', { ...at, rate: 1 + 0.2 * Math.max(0, 3 - event.remaining) }); break;
      case 'wardHit': this.play('ward', at); break;
      case 'kill': {
        const name = `kill${event.drone}`;
        this.play(name in RECIPES ? (name as SfxName) : 'killMite', at);
        break;
      }
      case 'dive': this.play('dive', at); break;
      case 'snipeWarning': this.play('snipeWarning', at); this.duck(0.65, event.duration); break;
      case 'heraldSpawn': this.startHerald(event.x); break;
      case 'heraldKill': this.stopHerald(); this.play('heraldKill', at); break;
      case 'heraldStop': this.stopHerald(); break;
      case 'bunkerHit': this.play('bunkerHit', { ...at, gain: event.owner === 'player' ? 0.7 : 1 }); break;
      case 'rockHit': this.play('rockHit', at); break;
      case 'rockBreak': this.play('rockBreak', at); break;
      case 'towerHit': this.play('towerHit', at); break;
      case 'bossHit': this.play('bossHit', at); break;
      case 'bossAbsorb': this.play('bossAbsorb', at); break;
      case 'bossPhase':
        if (this.score) this.score.phase = Math.max(0, Math.min(2, event.phase));
        this.play('bossPhase', at);
        this.duck(0.3, 0.8);
        break;
      case 'beamWarning': this.play('beamWarning', at); this.duck(0.6, event.duration); break;
      case 'beamStart': this.startBeam(event.x, event.duration); break;
      case 'laneWarning': this.play('laneWarning', at); break;
      case 'laneStrike': this.play(event.fire ? 'laneFire' : 'laneLightning', at); break;
      case 'bossDeath': this.stopBeam(); this.play('bossDeath', at); this.duck(0.15, 2.5); break;
      case 'bossExplosion': this.play('bossExplosion', at); break;
      case 'bossFinished': this.play('bossFinished', at); this.duck(0.25, 2); break;
      default: event satisfies never;
    }
  }

  ui(sound: UiSound): void {
    this.play(UI_SFX[sound]);
  }

  setScene(scene: Scene): void {
    const previous = this.scene;
    this.scene = scene;
    if (!this.graph || JSON.stringify(previous) === JSON.stringify(scene)) return;
    this.applyScene(scene);
  }

  private applyScene(scene: Scene): void {
    this.stopCharge();
    this.stopHerald();
    this.stopBeam();
    this.score?.setScene(scene);
    this.startAmbience(scene);
    const playing = scene.kind === 'arena' || scene.kind === 'boss';
    if (playing) this.startEngine();
    else {
      this.engine?.stop(0.5);
      this.engine = undefined;
    }
  }

  private startAmbience(scene: Scene): void {
    const g = this.graph!;
    const c = g.c;
    this.bed?.stop(1.5);
    const arena = scene.kind === 'arena' || scene.kind === 'boss' ? scene.arena : 1;
    // [filter, frequency, Q, level, LFO Hz] per layer
    const layers: [BiquadFilterType, number, number, number, number][] = [
      [['lowpass', 110, 1, 0.5, 0.07]],
      [['lowpass', 140, 1, 0.45, 0.09], ['bandpass', 1900, 9, 0.03, 0.13]],
      [['bandpass', 420, 0.9, 0.45, 0.21], ['bandpass', 1300, 2, 0.12, 0.34], ['lowpass', 90, 1, 0.4, 0.5]],
      [['highpass', 3800, 0.5, 0.09, 0.05], ['bandpass', 1100, 0.6, 0.1, 0.11], ['bandpass', 320, 1.5, 0.3, 0.17]],
      [['lowpass', 220, 0.7, 0.4, 0.05], ['bandpass', 700, 0.5, 0.05, 0.08]],
    ][Math.max(0, Math.min(4, arena - 1))] as [BiquadFilterType, number, number, number, number][];
    this.bed = this.loop(g.ambience, (level, start) => {
      layers.forEach(([type, frequency, q, amount, rate], i) => {
        const source = start(new AudioBufferSourceNode(c, { buffer: g.noise, loop: true, playbackRate: 1 - i * 0.07 }));
        const tone = filter(c, type, frequency, q);
        const gain = gainNode(c, amount, level);
        source.connect(tone).connect(gain);
        const lfo = start(new OscillatorNode(c, { frequency: rate }));
        lfo.connect(gainNode(c, amount * 0.6)).connect(gain.gain);
        lfo.connect(gainNode(c, frequency * 0.25)).connect(tone.frequency);
      });
    });
    this.bed.level.gain.setTargetAtTime(scene.kind === 'title' ? 0.4 : 0.55, c.currentTime, 0.6);
    this.nextAmbient = c.currentTime + 4;
  }

  /** Occasional events on top of the bed: creaks, thunder, distant sirens. */
  private ambientEvents(): void {
    const g = this.graph!;
    const now = g.c.currentTime;
    if (now < this.nextAmbient || !this.scene || !('arena' in this.scene)) return;
    const arena = this.scene.arena;
    this.nextAmbient = now + 6 + this.rand() * 9;
    const pan = new StereoPannerNode(g.c, { pan: this.rand() * 1.6 - 0.8 });
    pan.connect(g.ambience);
    pan.connect(gainNode(g.c, 0.5, g.long));
    if (arena === 2) this.sample('creak', now, 0.1, 0.7 + this.rand() * 0.5, pan);
    else if (arena === 4) this.sample('thunder', now, 0.3, 0.8 + this.rand() * 0.3, pan);
    else if (arena === 5) {
      const siren = new OscillatorNode(g.c, { type: 'triangle', frequency: 560 });
      const sweep = new OscillatorNode(g.c, { frequency: 0.28 });
      sweep.connect(gainNode(g.c, 190)).connect(siren.frequency);
      const gain = gainNode(g.c, 0, pan);
      gain.gain.setTargetAtTime(0.022, now, 1.2);
      gain.gain.setTargetAtTime(0, now + 4, 0.9);
      siren.connect(filter(g.c, 'lowpass', 900)).connect(gain);
      for (const osc of [siren, sweep]) {
        osc.start(now);
        osc.stop(now + 9);
      }
    }
  }

  private startEngine(): void {
    const g = this.graph!;
    if (this.engine) return;
    const c = g.c;
    const tone: AudioParam[] = [];
    let cutoff!: AudioParam;
    const loop = this.loop(g.loops, (level, start) => {
      const low = filter(c, 'lowpass', 180, 2);
      low.connect(level);
      cutoff = low.frequency;
      for (const [frequency, amount] of [[48, 0.5], [48.6, 0.5], [96.4, 0.2]] as const) {
        const osc = start(new OscillatorNode(c, { type: 'sawtooth', frequency }));
        tone.push(osc.detune);
        osc.connect(gainNode(c, amount, low));
      }
      start(new AudioBufferSourceNode(c, { buffer: g.noise, loop: true })).connect(gainNode(c, 0.25, low));
    });
    this.engine = { ...loop, tone, cutoff };
    loop.level.gain.setTargetAtTime(0.07, c.currentTime, 0.4);
  }

  update(state: { charging: boolean; pressure: number; alive: number; playerSpeed: number; heraldX: number | undefined; lives: number; beamX: number | undefined }): void {
    const g = this.graph;
    if (!g) return;
    const now = g.c.currentTime;
    if (this.score) {
      const thinned = this.scene?.kind === 'arena' ? 1 - Math.min(1, state.alive / 55) : 0;
      this.score.intensity = this.scene?.kind === 'arena' ? Math.max(0, Math.min(1, Math.max(state.pressure, thinned * thinned))) : 0.55;
      this.score.lastLife = state.lives === 1;
      this.score.tick();
    }
    if (this.engine) {
      const speed = Math.min(1, Math.abs(state.playerSpeed) / 14);
      this.engine.level.gain.setTargetAtTime(0.07 + speed * 0.09, now, 0.08);
      this.engine.cutoff.setTargetAtTime(180 + speed * 520, now, 0.08);
      for (const detune of this.engine.tone) detune.setTargetAtTime(speed * 500, now, 0.1);
    }
    if (this.charge && !state.charging) this.stopCharge();
    if (this.herald) {
      if (state.heraldX === undefined) {
        this.heraldMissing += 1;
        if (this.heraldMissing > 30) this.stopHerald();
      } else {
        this.heraldMissing = 0;
        this.herald.pan.pan.setTargetAtTime(Math.max(-0.9, Math.min(0.9, state.heraldX / PAN_RANGE)), now, 0.05);
      }
    }
    if (this.beam && state.beamX !== undefined) this.beam.pan.pan.setTargetAtTime(Math.max(-0.9, Math.min(0.9, state.beamX / PAN_RANGE)), now, 0.05);
    if (!this.paused) this.ambientEvents();
  }

  setPaused(paused: boolean): void {
    if (this.paused === paused) return;
    this.paused = paused;
    const g = this.graph;
    if (!g) return;
    const now = g.c.currentTime;
    g.muffle.frequency.cancelScheduledValues(now);
    g.muffle.frequency.setTargetAtTime(paused ? 520 : 20000, now, 0.06);
    g.loops.gain.setTargetAtTime(paused ? 0 : 1, now, 0.04);
  }

  setVolumes(master: number, music: number, sfx: number, ui: number): void {
    this.volumes = [master, music, sfx, ui];
    this.applyVolumes();
  }

  private level(index: number, mix: number): number {
    return (Math.max(0, Math.min(100, this.volumes[index]!)) / 100) * mix;
  }

  private applyVolumes(): void {
    const g = this.graph;
    if (!g) return;
    const now = g.c.currentTime;
    const set = (node: GainNode, value: number) => node.gain.setTargetAtTime(value, now, 0.02);
    set(g.master, this.level(0, MIX.master));
    set(g.music, this.level(1, MIX.music));
    set(g.sfx, this.level(2, MIX.sfx));
    set(g.ambience, this.level(2, MIX.ambience));
    set(g.ui, this.level(3, MIX.ui));
  }

  /** Diagnostics for the dev page. */
  stats(): { voices: number; marched: readonly number[] } {
    return { voices: this.voices.length, marched: this.score?.marched ?? [] };
  }
}

export type { BossId, Scene };
