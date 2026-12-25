import { TOTAL_WAVES, WAVES_PER_ARENA } from '../config';
import type { DroneClass } from './formation';

export interface WaveDesign {
  /** Rear rank first, front rank last. M mite, L lancer, B bulwark, S splitter, W warder, R reaper. */
  layout: readonly string[];
  /** Seconds between dive attacks (0 = nobody leaves formation) and how many go at once. */
  dive: number;
  group: number;
  /** Share of dives that sweep across the field from the side instead of coming straight down. */
  flank: number;
  /** Seconds between whole-rank volleys, which always leave a gap (0 = none). */
  volley: number;
  /** One line shown in the wave intro when the wave introduces something. */
  hint?: string;
}

const CLASSES: Record<string, DroneClass> = { M: 'Mite', L: 'Lancer', B: 'Bulwark', S: 'Splitter', W: 'Warder', R: 'Reaper' };

const wave = (layout: string, dive = 0, group = 1, flank = 0, volley = 0, hint?: string): WaveDesign => ({ layout: layout.trim().split(/\s+/), dive, group, flank, volley, hint });

// Each arena introduces one idea, combines it with the last, then tests it with a boss.
const WAVES: Record<number, WaveDesign> = {
  // High orbit: ranks, armour, dives
  1: wave('.MMMMMMMMM. MMMMMMMMMMM MMMMMMMMMMM .MMM...MMM.'),
  2: wave('MMMMMMMMMMM .MMMMMMMMM. MMMMMMMMMMM BB..BBB..BB', 0, 1, 0, 0, 'Armoured aliens take several hits. Break their plates off.'),
  3: wave('MMM.MMM.MMM LLLLLLLLLLL .MMMMMMMMM. .MM.MMM.MM.', 6, 1, 0, 0, 'Lancers leave the formation and dive at you. Keep moving.'),
  4: wave('LL...L...LL MLL.MLM.LLM MMMLMMMLMMM BMMMBBBMMMB .BB.....BB.', 5, 2),
  // Debris field: splitters, flanking
  6: wave('MMMMMMMMMMM SSSSSSSSSSS .MMMMMMMMM. ..MMMMMMM..', 6, 1, 0, 0, 'Splitters break into two when you destroy them.'),
  7: wave('L.L.L.L.L.L SMSMSMSMSMS MMMMMMMMMMM BBB.....BBB', 5, 1, 0.6, 0, 'Some divers now sweep in from the side.'),
  8: wave('LLL.....LLL SSS.LLL.SSS MMM.SSS.MMM BBB.BBB.BBB', 4.5, 2, 0.5),
  9: wave('....LLL.... ..SSSSSSS.. .MMMLLLMMM. SSMMMMMMMSS BBB.LLL.BBB', 4, 2, 0.4),
  // Re-entry: warders, volleys
  11: wave('MMMMMMMMMMM LLLLLLLLLLL ..W.....W.. MMMMMMMMMMM', 5, 1, 0.3, 0, 'Warders shield everything near them. Destroy them first.'),
  12: wave('LLLLLLLLLLL .SSSSSSSSS. MMMMWMWMMMM MMMMMMMMMMM', 5, 2, 0.3, 7, 'When a whole rank lights up, find the gap.'),
  13: wave('W..LLLLL..W SSSLLLLLSSS MMMMMMMMMMM .BBBBBBBBB.', 4.5, 2, 0.5, 7),
  14: wave('LL.L.W.L.LL SSSSWSWSSSS LLLSSSSSLLL .MM.BBB.MM. BBB.....BBB', 4, 2, 0.4, 6.5),
  // Storm layer: reapers
  16: wave('R....R....R LLLLLLLLLLL MMMMMMMMMMM .MMMMMMMMM.', 5, 1, 0.3, 0, 'Reapers side-step your shots and snipe. Leave the red line.'),
  17: wave('..R..W..R.. SSSSSSSSSSS LLL.LLL.LLL BBBBB.BBBBB', 4.5, 2, 0.4, 7),
  18: wave('R.L.R.R.L.R LLLSSSSSLLL ..W..S..W.. MMMMMMMMMMM', 4, 2, 0.6, 6),
  19: wave('RR...W...RR SSLLSSSLLSS LLSSLLLSSLL BBMMBWBMMBB ..BB...BB..', 3.8, 3, 0.4, 6),
  // Last city: everything
  21: wave('LRL.LRL.LRL SSSSSSSSSSS MMWMMMMMWMM BBB.BBB.BBB', 4, 2, 0.5, 6, 'Protect the buildings beside you. Each one still standing scores 500.'),
  22: wave('R.R.R.R.R.R LLLLLLLLLLL SSWSSSSSWSS LLLLLLLLLLL', 3.5, 3, 0.6, 6),
  23: wave('R..W...W..R SSSSSSSSSSS SLSLSLSLSLS BBBB...BBBB', 3.5, 3, 0.4, 5.5),
  24: wave('RRW.LLL.WRR LLLLSWSLLLL SSSLLLLLSSS LLBBSSSBBLL BBB..W..BBB', 3, 3, 0.5, 5),
};

/** Endless mode loops the campaign after its last wave. */
export function campaignWave(number: number): number { return (number - 1) % TOTAL_WAVES + 1; }
export function isBossWave(number: number): boolean { return number % WAVES_PER_ARENA === 0; }
export function waveDesign(number: number): WaveDesign { return WAVES[campaignWave(number)] ?? WAVES[1]!; }
export function classAt(design: WaveDesign, rankFromFront: number, column: number): DroneClass | undefined {
  return CLASSES[design.layout[design.layout.length - 1 - rankFromFront]?.[column] ?? '.'];
}
