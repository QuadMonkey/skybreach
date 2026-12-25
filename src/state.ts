export const GAME_STATES = [
  'TITLE',
  'WAVE_INTRO',
  'PLAYING',
  'PAUSED',
  'PLAYER_DEATH',
  'WAVE_CLEAR',
  'UPGRADE',
  'GAME_OVER',
  'VICTORY',
] as const;

export type GameState = (typeof GAME_STATES)[number];

export class StateMachine {
  private current: GameState = 'TITLE';
  private elapsed = 0;

  get state(): GameState {
    return this.current;
  }

  get time(): number {
    return this.elapsed;
  }

  set(state: GameState): void {
    this.current = state;
    this.elapsed = 0;
  }

  tick(dt: number): void {
    this.elapsed += dt;
  }
}
