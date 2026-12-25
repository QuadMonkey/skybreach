import { ENEMY, PLAYER, SCORING } from '../config';
import { droneKey, type DroneClass } from './formation';

export interface ScorePopup {
  x: number;
  z: number;
  amount: number;
  chain: number;
}

export class Scoring {
  score = 0;
  chain = 1;
  /** Kills in the current streak; every few raise the multiplier. */
  streak = 0;
  bestChain = 1;
  elapsed = 0;
  waveShots = 0;
  /** Shots that hit something. */
  waveHits = 0;
  lastAccuracyBonus = 0;
  lastBunkerBonus = 0;
  lastTowerBonus = 0;
  lastFlawlessBonus = 0;
  extraLifeAwarded = false;
  private waveStart = 0;
  private lastKillTime = -Infinity;
  private popupListener: ((popup: ScorePopup) => void) | undefined;
  private extraLifeListener: (() => void) | undefined;

  onPopup(listener: (popup: ScorePopup) => void): void { this.popupListener = listener; }
  onExtraLife(listener: () => void): void { this.extraLifeListener = listener; }

  tick(dt: number): void {
    this.elapsed += dt;
    if (this.streak > 0 && this.elapsed - this.lastKillTime > SCORING.chainWindow) this.breakChain();
  }

  /** 1 just after a kill, 0 when the combo runs out. */
  get chainTime(): number { return this.streak === 0 ? 0 : Math.max(0, 1 - (this.elapsed - this.lastKillTime) / SCORING.chainWindow); }

  breakChain(): void {
    this.streak = 0;
    this.chain = 1;
  }

  private extendChain(): void {
    this.lastKillTime = this.elapsed;
    this.streak += 1;
    this.chain = Math.min(SCORING.chainMaximum, 1 + Math.floor(this.streak / SCORING.killsPerChain));
    this.bestChain = Math.max(this.bestChain, this.chain);
  }

  registerShot(): void { this.waveShots += 1; }

  registerKill(type: DroneClass, x: number, z: number): number {
    this.extendChain();
    const base = ENEMY[droneKey(type)].score;
    const amount = base * this.chain;
    this.add(amount);
    this.popupListener?.({ x, z, amount, chain: this.chain });
    return amount;
  }

  registerBonusKill(x: number, z: number, base: number): void {
    this.extendChain();
    const amount = base * this.chain;
    this.add(amount);
    this.popupListener?.({ x, z, amount, chain: this.chain });
  }

  add(amount: number): void {
    this.score += amount;
    if (!this.extraLifeAwarded && this.score >= PLAYER.extraLifeScore) {
      this.extraLifeAwarded = true;
      this.extraLifeListener?.();
    }
  }

  completeWave(intactCells: number, standingTowers: number, flawless = false): number {
    this.lastAccuracyBonus = this.waveShots === 0 ? 0 : Math.round(Math.min(1, this.waveHits / this.waveShots) * SCORING.accuracyMaximum);
    this.lastBunkerBonus = intactCells * SCORING.bunkerCellBonus;
    this.lastTowerBonus = standingTowers * SCORING.towerBonus;
    this.lastFlawlessBonus = flawless ? SCORING.flawlessBonus : 0;
    const total = this.lastAccuracyBonus + this.lastBunkerBonus + this.lastTowerBonus + this.lastFlawlessBonus;
    this.add(total);
    return total;
  }

  get waveElapsed(): number { return this.elapsed - this.waveStart; }

  resetWave(): void {
    this.waveStart = this.elapsed;
    this.waveShots = 0;
    this.waveHits = 0;
    this.breakChain();
    this.lastKillTime = -Infinity;
  }

  resetRun(): void {
    this.score = 0;
    this.breakChain();
    this.bestChain = 1;
    this.elapsed = 0;
    this.waveShots = 0;
    this.waveHits = 0;
    this.extraLifeAwarded = false;
    this.lastKillTime = -Infinity;
  }
}
