import { FLOW, SETTINGS_DEFAULTS, STORAGE_KEYS, type GameMode } from './config';

export type Quality = 'Low' | 'Medium' | 'High';
export type ColorPreset = 'Default' | 'Deuteranopia' | 'Protanopia' | 'Tritanopia';

export interface Settings {
  masterVolume: number;
  musicVolume: number;
  sfxVolume: number;
  uiVolume: number;
  quality: Quality;
  reduceMotion: boolean;
  colorPreset: ColorPreset;
  uiScale: number;
}

export interface ScoreEntry {
  initials: string;
  score: number;
  wave: number;
}

export type ScoreTable = Record<GameMode, ScoreEntry[]>;

const MODES: GameMode[] = ['Story', 'Standard', 'Ironclad', 'Endless', 'BossRush'];

function finiteNumber(value: unknown, fallback: number, minimum: number, maximum: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(minimum, Math.min(maximum, value)) : fallback;
}

export function parseSettings(text: string | null): Settings {
  let value: Partial<Settings> = {};
  if (text) {
    try {
      const parsed: unknown = JSON.parse(text);
      if (parsed && typeof parsed === 'object') value = parsed as Partial<Settings>;
    } catch {
      value = {};
    }
  }
  const quality: Quality = value.quality === 'Low' || value.quality === 'Medium' || value.quality === 'High' ? value.quality : SETTINGS_DEFAULTS.quality;
  const colors: ColorPreset[] = ['Default', 'Deuteranopia', 'Protanopia', 'Tritanopia'];
  const colorPreset = colors.includes(value.colorPreset as ColorPreset) ? value.colorPreset as ColorPreset : SETTINGS_DEFAULTS.colorPreset;
  return {
    masterVolume: finiteNumber(value.masterVolume, SETTINGS_DEFAULTS.masterVolume, 0, 100),
    musicVolume: finiteNumber(value.musicVolume, SETTINGS_DEFAULTS.musicVolume, 0, 100),
    sfxVolume: finiteNumber(value.sfxVolume, SETTINGS_DEFAULTS.sfxVolume, 0, 100),
    uiVolume: finiteNumber(value.uiVolume, SETTINGS_DEFAULTS.uiVolume, 0, 100),
    quality,
    reduceMotion: typeof value.reduceMotion === 'boolean' ? value.reduceMotion : SETTINGS_DEFAULTS.reduceMotion,
    colorPreset,
    uiScale: finiteNumber(value.uiScale, SETTINGS_DEFAULTS.uiScale, 80, 150),
  };
}

export function emptyScores(): ScoreTable {
  return { Story: [], Standard: [], Ironclad: [], Endless: [], BossRush: [] };
}

export function insertScore(entries: ScoreEntry[], entry: ScoreEntry): ScoreEntry[] {
  return [...entries, entry].sort((first, second) => second.score - first.score).slice(0, FLOW.scoresPerMode);
}

export class Persistence {
  settings: Settings;
  scores: ScoreTable;
  endlessUnlocked = false;

  constructor() {
    this.settings = this.read(STORAGE_KEYS.settings, parseSettings, { ...SETTINGS_DEFAULTS });
    this.scores = this.read(STORAGE_KEYS.scores, (text) => this.parseScores(text), emptyScores());
    try {
      this.endlessUnlocked = localStorage.getItem(STORAGE_KEYS.endless) === 'true';
    } catch {
      this.endlessUnlocked = false;
    }
  }

  private read<T>(key: string, parse: (text: string | null) => T, fallback: T): T {
    try {
      return parse(localStorage.getItem(key));
    } catch {
      return fallback;
    }
  }

  private parseScores(text: string | null): ScoreTable {
    const result = emptyScores();
    if (!text) return result;
    try {
      const parsed: unknown = JSON.parse(text);
      if (!parsed || typeof parsed !== 'object') return result;
      for (const mode of MODES) {
        const entries = (parsed as Partial<ScoreTable>)[mode];
        if (!Array.isArray(entries)) continue;
        result[mode] = entries.filter((entry): entry is ScoreEntry => {
          return Boolean(entry && typeof entry === 'object' && typeof entry.initials === 'string' && typeof entry.score === 'number' && Number.isFinite(entry.score) && typeof entry.wave === 'number');
        }).map((entry) => ({ initials: entry.initials.slice(0, FLOW.maxInitials).toUpperCase(), score: Math.max(0, Math.round(entry.score)), wave: Math.max(1, Math.round(entry.wave)) })).sort((a, b) => b.score - a.score).slice(0, FLOW.scoresPerMode);
      }
    } catch {
      return emptyScores();
    }
    return result;
  }

  saveSettings(): void {
    this.write(STORAGE_KEYS.settings, JSON.stringify(this.settings));
  }

  qualifies(mode: GameMode, score: number): boolean {
    const entries = this.scores[mode];
    return score > 0 && (entries.length < FLOW.scoresPerMode || score > (entries[entries.length - 1]?.score ?? 0));
  }

  addScore(mode: GameMode, initials: string, score: number, wave: number): void {
    const clean = initials.toUpperCase().replace(/[^A-Z]/g, '').padEnd(FLOW.maxInitials, 'A').slice(0, FLOW.maxInitials);
    this.scores[mode] = insertScore(this.scores[mode], { initials: clean, score: Math.round(score), wave });
    this.write(STORAGE_KEYS.scores, JSON.stringify(this.scores));
  }

  unlockEndless(): void {
    this.endlessUnlocked = true;
    try {
      localStorage.setItem(STORAGE_KEYS.endless, 'true');
    } catch {
      // The current session still retains the unlock.
    }
  }

  private write(key: string, value: string): void {
    try {
      localStorage.setItem(key, value);
    } catch {
      // Storage can be unavailable in privacy modes; gameplay continues.
    }
  }
}
