// Small Web Audio building blocks shared by the effect recipes and the score.
export type Rand = () => number;

export function seeded(seed: number): Rand {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

export const midiHz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

export function noiseBuffer(context: BaseAudioContext, seconds: number, rand: Rand): AudioBuffer {
  const buffer = context.createBuffer(1, Math.ceil(context.sampleRate * seconds), context.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i += 1) data[i] = rand() * 2 - 1;
  return buffer;
}

/** Exponentially decaying, progressively darker noise: a synthetic room. */
export function impulse(context: BaseAudioContext, seconds: number, rand: Rand): AudioBuffer {
  const length = Math.ceil(context.sampleRate * seconds);
  const buffer = context.createBuffer(2, length, context.sampleRate);
  for (let channel = 0; channel < 2; channel += 1) {
    const data = buffer.getChannelData(channel);
    let low = 0;
    for (let i = 0; i < length; i += 1) {
      const t = i / length;
      low += (rand() * 2 - 1 - low) * (0.85 - 0.7 * t);
      data[i] = low * Math.exp(-6.9 * t) * Math.min(1, i / (context.sampleRate * 0.012));
    }
  }
  return buffer;
}

export function filter(context: BaseAudioContext, type: BiquadFilterType, frequency: number, q = 0.7): BiquadFilterNode {
  return new BiquadFilterNode(context, { type, frequency, Q: q });
}

export function gainNode(context: BaseAudioContext, gain: number, to?: AudioNode): GainNode {
  const node = new GainNode(context, { gain });
  if (to) node.connect(to);
  return node;
}

/** Click-free attack and exponential decay on a gain param, ending at exactly zero at t + duration. */
export function pluck(param: AudioParam, t: number, peak: number, attack: number, duration: number): void {
  param.setValueAtTime(0, t);
  param.linearRampToValueAtTime(peak, t + attack);
  param.exponentialRampToValueAtTime(peak * 0.002, t + duration);
  param.linearRampToValueAtTime(0, t + duration + 0.008);
}
