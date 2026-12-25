import { MAX_CATCHUP_TICKS, TICK_DT } from './config';

export function catchupTickCount(accumulator: number): number {
  return Math.min(MAX_CATCHUP_TICKS, Math.floor(accumulator / TICK_DT));
}
