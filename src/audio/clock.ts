// Pure timing maths: how march steps map to musical beats.

/** Smoothed step interval: follows sudden changes (pause, new wave) at once, jitter slowly. */
export function smoothInterval(previous: number | undefined, delta: number): number {
  delta = Math.max(0.05, delta);
  if (previous === undefined || delta > previous * 1.5 || delta < previous / 1.5) return delta;
  return previous + (delta - previous) * 0.5;
}

/** Power-of-two number of steps per beat, keeping the beat near 0.42..0.84 s; `current` gives hysteresis. */
export function stepsPerBeat(interval: number, current = 1): number {
  const beat = interval * current;
  if (beat >= 0.37 && beat <= 0.94) return current;
  let n = 1;
  while (interval * n < 0.42 && n < 16) n *= 2;
  return n;
}

/** How many steps between march notes, so the motif never machine-guns (>= 0.23 s apart). */
export function stepsPerNote(interval: number, perBeat: number): number {
  let m = 1;
  while (interval * m < 0.23 && m < perBeat) m *= 2;
  return m;
}
