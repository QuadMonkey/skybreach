export type Rng = () => number;

export function mulberry32(seed: number): Rng {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

export function randomRange(rng: Rng, minimum: number, maximum: number): number {
  return minimum + (maximum - minimum) * rng();
}

export function randomInt(rng: Rng, maximum: number): number {
  return Math.floor(rng() * maximum);
}
