import { ARENA_COUNT, WAVES_PER_ARENA, type GameMode, type ShipId } from './config';
import type { Game } from './game';
import type { BossId, SimEvent, WeaponId } from './sim/events';

export const PROGRESS_KEY = 'descent-protocol.progress.v1';

export interface Stats {
  runs: number;
  victories: number;
  kills: number;
  shots: number;
  hits: number;
  deaths: number;
  dashes: number;
  heralds: number;
  bestChain: number;
  bestWave: number;
  seconds: number;
}

export interface ProgressData {
  stats: Stats;
  /** Highest arena reached in the campaign, 0-based: where "Continue" can start. */
  arena: number;
  bosses: BossId[];
  achievements: string[];
  ship: ShipId;
  weapon: WeaponId;
}

export interface Unlock { name: string; how: string; open: (data: ProgressData) => boolean }

const beaten = (id: BossId) => (data: ProgressData) => data.bosses.includes(id);
export const SHIP_UNLOCKS: Record<ShipId, Unlock> = {
  warden: { name: 'Warden', how: '', open: () => true },
  kestrel: { name: 'Kestrel', how: 'Beat the Carrier (wave 5)', open: beaten('carrier') },
  anvil: { name: 'Anvil', how: 'Beat the Scorcher (wave 15)', open: beaten('scorcher') },
};
export const WEAPON_UNLOCKS: Record<WeaponId, Unlock> = {
  pulse: { name: 'Pulse', how: '', open: () => true },
  scatter: { name: 'Scatter', how: 'Reach wave 3', open: (data) => data.stats.bestWave >= 3 },
  lance: { name: 'Lance', how: 'Beat the Eye (wave 10)', open: beaten('eye') },
};
export const MODE_UNLOCKS: Partial<Record<GameMode, Unlock>> = {
  BossRush: { name: 'Boss rush', how: 'Beat the Scorcher (wave 15)', open: beaten('scorcher') },
  Endless: { name: 'Endless', how: 'Finish the campaign', open: (data) => data.stats.victories > 0 },
};

export interface Achievement { id: string; name: string; how: string }
export const ACHIEVEMENTS: readonly Achievement[] = [
  { id: 'first-wave', name: 'First contact', how: 'Clear your first wave' },
  { id: 'carrier', name: 'Sunk', how: 'Beat the Carrier' },
  { id: 'eye', name: 'Poke in the eye', how: 'Beat the Eye' },
  { id: 'scorcher', name: 'Fire out', how: 'Beat the Scorcher' },
  { id: 'stormbringer', name: 'Calm after the storm', how: 'Beat the Stormbringer' },
  { id: 'overlord', name: 'Earth is saved', how: 'Beat the Overlord' },
  { id: 'chain-8', name: 'Unstoppable', how: 'Reach a ×8 combo' },
  { id: 'flawless', name: 'Untouched', how: 'Clear a wave without being hit' },
  { id: 'flawless-boss', name: 'Not a scratch', how: 'Beat a boss without being hit' },
  { id: 'sharpshooter', name: 'Sharpshooter', how: 'Clear a wave with 90% accuracy' },
  { id: 'blast-5', name: 'Big bang', how: 'Destroy 5 aliens with one missile' },
  { id: 'heralds-10', name: 'Supply line cut', how: 'Destroy 10 bonus ships' },
  { id: 'kills-1000', name: 'Alien hunter', how: 'Destroy 1,000 aliens' },
  { id: 'ironclad', name: 'One ship, one chance', how: 'Finish the campaign on Hard from wave 1' },
];

function empty(): ProgressData {
  return {
    stats: { runs: 0, victories: 0, kills: 0, shots: 0, hits: 0, deaths: 0, dashes: 0, heralds: 0, bestChain: 1, bestWave: 0, seconds: 0 },
    arena: 0, bosses: [], achievements: [], ship: 'warden', weapon: 'pulse',
  };
}

/** Anything malformed falls back to a default, field by field, so a bad save never blocks play or wipes the rest. */
export function parseProgress(text: string | null): ProgressData {
  const result = empty();
  let raw: Partial<Record<keyof ProgressData, unknown>>;
  try {
    raw = (JSON.parse(text ?? '{}') ?? {}) as typeof raw;
  } catch {
    return result;
  }
  const stats = (raw.stats ?? {}) as Record<string, unknown>;
  for (const key of Object.keys(result.stats) as (keyof Stats)[]) {
    const value = stats[key];
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0) result.stats[key] = value;
  }
  if (Number.isInteger(raw.arena)) result.arena = Math.max(0, Math.min(ARENA_COUNT - 1, raw.arena as number));
  const known = ACHIEVEMENTS.map((achievement) => achievement.id);
  const strings = (value: unknown, allowed: string[]) => (Array.isArray(value) ? [...new Set(value)].filter((item) => allowed.includes(item as string)) : []) as string[];
  result.achievements = strings(raw.achievements, known);
  result.bosses = strings(raw.bosses, ['carrier', 'eye', 'scorcher', 'stormbringer', 'overlord']) as BossId[];
  if (typeof raw.ship === 'string' && Object.hasOwn(SHIP_UNLOCKS, raw.ship) && SHIP_UNLOCKS[raw.ship as ShipId].open(result)) result.ship = raw.ship as ShipId;
  if (typeof raw.weapon === 'string' && Object.hasOwn(WEAPON_UNLOCKS, raw.weapon) && WEAPON_UNLOCKS[raw.weapon as WeaponId].open(result)) result.weapon = raw.weapon as WeaponId;
  return result;
}

/** Lifetime statistics, unlocks and achievements. Calls onUnlock with a line of player-facing text. */
export class Progress {
  readonly data: ProgressData;
  onUnlock: (title: string, detail: string) => void = () => {};
  private blastKills = 0;
  private blastFrame = -1;

  constructor(private readonly storage: Pick<Storage, 'getItem' | 'setItem'> | undefined) {
    let saved: string | null = null;
    try {
      saved = storage?.getItem(PROGRESS_KEY) ?? null;
    } catch { /* storage blocked: play on with a fresh profile */ }
    this.data = parseProgress(saved);
  }

  save(): void {
    try {
      this.storage?.setItem(PROGRESS_KEY, JSON.stringify(this.data));
    } catch { /* storage blocked or full: keep the session's progress in memory */ }
  }

  award(id: string): void {
    if (this.data.achievements.includes(id)) return;
    const achievement = ACHIEVEMENTS.find((candidate) => candidate.id === id);
    if (!achievement) return;
    this.data.achievements.push(id);
    this.onUnlock(achievement.name, achievement.how);
  }

  /** Runs a change and announces anything it unlocked. */
  private change(update: () => void): void {
    const all = [...Object.values(SHIP_UNLOCKS), ...Object.values(WEAPON_UNLOCKS), ...Object.values(MODE_UNLOCKS)];
    const before = all.map((unlock) => unlock.open(this.data));
    update();
    all.forEach((unlock, index) => {
      if (!before[index] && unlock.open(this.data)) this.onUnlock(`${unlock.name} unlocked`, 'Available from the main menu');
    });
  }

  handle(event: SimEvent, game: Game): void {
    const { stats } = this.data;
    if (event.type === 'kill') {
      stats.kills += 1;
      if (stats.kills >= 1000) this.award('kills-1000');
      if (game.scoring.chain > stats.bestChain) stats.bestChain = game.scoring.chain;
      if (game.scoring.chain >= 8) this.award('chain-8');
      // Missile kills arrive in the same tick as their blast event.
      if (this.blastFrame === game.scoring.elapsed && (this.blastKills += 1) === 5) this.award('blast-5');
    } else if (event.type === 'missileBlast') {
      this.blastFrame = game.scoring.elapsed;
      this.blastKills = 0;
    } else if (event.type === 'playerShot') stats.shots += 1;
    else if (event.type === 'playerDeath') stats.deaths += 1;
    else if (event.type === 'dash') stats.dashes += 1;
    else if (event.type === 'heraldKill') {
      stats.heralds += 1;
      if (stats.heralds >= 10) this.award('heralds-10');
    } else if (event.type === 'bossDeath') {
      this.change(() => { if (!this.data.bosses.includes(event.boss)) this.data.bosses.push(event.boss); });
      this.award(event.boss);
      if (game.wave.playerHits === 0) this.award('flawless-boss');
    }
  }

  runStarted(): void {
    this.data.stats.runs += 1;
    this.save();
  }

  waveStarted(game: Game): void {
    this.change(() => { this.data.stats.bestWave = Math.max(this.data.stats.bestWave, game.wave.wave); });
    if (game.mode !== 'Endless' && game.mode !== 'BossRush') this.data.arena = Math.max(this.data.arena, Math.min(ARENA_COUNT - 1, Math.floor((game.wave.wave - 1) / WAVES_PER_ARENA)));
    this.save();
  }

  waveCleared(game: Game): void {
    this.data.stats.hits += game.scoring.waveHits;
    this.data.stats.seconds = Math.round(this.data.stats.seconds + game.scoring.waveElapsed);
    this.award('first-wave');
    if (game.wave.playerHits === 0) this.award('flawless');
    if (game.scoring.waveShots >= 20 && game.scoring.waveHits / game.scoring.waveShots >= 0.9) this.award('sharpshooter');
    this.save();
  }

  victory(game: Game): void {
    if (game.mode === 'BossRush') return;
    this.change(() => { this.data.stats.victories += 1; });
    if (game.mode === 'Ironclad' && game.startArena === 0) this.award('ironclad');
    this.save();
  }
}
