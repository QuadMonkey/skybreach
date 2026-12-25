import { ARENAS, ARENA_COUNT, ARENA_RULES, BOSS, CAMERA, FLOW, MODES, PLAYER, SCORING, TICK_DT, TOTAL_WAVES, WAVES_PER_ARENA, type GameMode, type ShipId } from './config';
import { randomInt } from './rng';
import type { SimEvent, WeaponId } from './sim/events';
import { Scoring } from './sim/scoring';
import type { PlayerInput } from './sim/types';
import { UPGRADE_IDS, type UpgradeId } from './sim/upgrades';
import { WaveSim } from './sim/wave';
import { isBossWave } from './sim/waves';
import { StateMachine } from './state';

type Listener = (event: SimEvent) => void;

export class Game {
  readonly machine = new StateMachine();
  readonly scoring = new Scoring();
  mode: GameMode = 'Standard';
  ship: ShipId = 'warden';
  weapon: WeaponId = 'pulse';
  wave = new WaveSim(1);
  upgrades: UpgradeId[] = [];
  upgradeChoices: UpgradeId[] = [];
  runSeed: number = FLOW.defaultRunSeed;
  /** Why the run ended, for the game-over screen. */
  overrun = false;
  /** Arena this run began in: only a full run counts for the Hard achievement. */
  startArena = 0;
  private lives: number = MODES.Standard.lives;
  private missiles: number | undefined;
  /** Quiet help: eases enemy fire after losses, sharpens it after flawless waves. */
  private assist = 1;
  private readonly listeners: Listener[] = [];

  constructor() {
    this.scoring.onExtraLife(() => {
      if (this.mode !== 'Ironclad') this.wave.player.lives += 1;
    });
  }

  on(listener: Listener): void { this.listeners.push(listener); }

  private readonly handle = (event: SimEvent): void => {
    const scoring = this.scoring;
    if (event.type === 'playerShot') scoring.registerShot();
    else if (event.type === 'kill') scoring.registerKill(event.drone, event.x, event.z);
    else if (event.type === 'heraldKill') scoring.registerBonusKill(event.x, event.z, event.score);
    else if (event.type === 'rockBreak') scoring.registerBonusKill(event.x, event.z, ARENA_RULES.rockScore);
    else if (event.type === 'bossDeath') {
      scoring.registerBonusKill(event.x, event.z, BOSS.score);
      if (this.mode !== 'Ironclad') this.wave.player.lives += 1;
    }
    else if (event.type === 'shieldBreak' || event.type === 'playerDeath') scoring.breakChain();
    for (const listener of this.listeners) listener(event);
  };

  get arenaIndex(): number { return this.wave.arena.arenaIndex; }
  get arenaName(): string { return ARENAS[this.arenaIndex]!.name; }
  get endless(): boolean { return this.mode === 'Endless'; }

  /** startArena > 0 continues the campaign there, with one upgrade per arena skipped. */
  startRun(startArena = 0, seed: number = FLOW.defaultRunSeed): void {
    const campaign = this.mode !== 'Endless' && this.mode !== 'BossRush';
    const arena = campaign ? Math.max(0, Math.min(ARENA_COUNT - 1, startArena)) : 0;
    this.startArena = arena;
    this.runSeed = seed;
    this.scoring.resetRun();
    this.upgrades = [];
    this.missiles = undefined;
    this.assist = 1;
    this.overrun = false;
    this.lives = MODES[this.mode].lives;
    for (let index = 0; index < arena && MODES[this.mode].upgrades; index += 1) {
      const available = UPGRADE_IDS.filter((id) => !this.upgrades.includes(id));
      this.upgrades.push(available[(seed + index * 7) % available.length]!);
    }
    this.startWave(this.mode === 'BossRush' ? WAVES_PER_ARENA : arena * WAVES_PER_ARENA + 1);
  }

  startWave(number: number): void {
    const modifiers = MODES[this.mode];
    const loops = Math.floor((number - 1) / TOTAL_WAVES);
    this.wave = new WaveSim(number, this.runSeed, {
      ship: this.ship,
      weapon: this.weapon,
      stepMultiplier: modifiers.stepMultiplier * 0.9 ** loops,
      fireMultiplier: modifiers.fireMultiplier * this.assist * 1.15 ** loops,
      emit: this.handle,
    });
    const player = this.wave.player;
    player.lives = this.lives;
    player.reentry = this.arenaIndex === 2;
    this.wave.setUpgrades(this.upgrades);
    // Missiles carry over, with one restocked per wave.
    if (this.missiles !== undefined) player.missiles = Math.min(player.missileCapacity, this.missiles + 1);
    this.scoring.resetWave();
    this.machine.set('WAVE_INTRO');
  }

  get introDuration(): number { return this.wave.boss ? CAMERA.bossIntroDuration : CAMERA.introDuration; }

  tick(input: PlayerInput, dt = TICK_DT): void {
    this.machine.tick(dt);
    switch (this.machine.state) {
      case 'WAVE_INTRO':
        if (this.machine.time >= this.introDuration) this.machine.set('PLAYING');
        break;
      case 'PLAYING':
        this.scoring.tick(dt);
        this.wave.tick(input, dt);
        this.scoring.waveHits = this.wave.projectiles.landed.size;
        if (this.upgrades.includes('Reactive plating')) this.wave.bunkers.applyReactivePlating(this.wave.formation.rng);
        if (this.wave.formation.gameOver) {
          this.overrun = true;
          this.machine.set('GAME_OVER');
        } else if (this.wave.playerDied) {
          this.upgrades.pop();
          this.wave.setUpgrades(this.upgrades);
          this.assist = Math.max(0.75, this.assist - 0.08);
          this.machine.set('PLAYER_DEATH');
        } else if (this.wave.cleared) this.beginWaveClear();
        break;
      case 'PLAYER_DEATH':
        if (this.machine.time < PLAYER.deathDuration) break;
        if (this.wave.player.lives > 0) {
          this.wave.player.respawn();
          this.wave.playerDied = false;
          this.machine.set('PLAYING');
        } else this.machine.set('GAME_OVER');
        break;
      case 'WAVE_CLEAR':
        this.wave.settle(dt);
        this.wave.bunkers.tickRebuild(dt);
        if (this.machine.time < FLOW.waveClearDuration) break;
        if (!this.endless && this.wave.wave >= TOTAL_WAVES) this.machine.set('VICTORY');
        else if (!MODES[this.mode].upgrades || this.upgrades.length >= SCORING.maxUpgrades) this.nextWave();
        else {
          this.prepareUpgrades();
          this.machine.set('UPGRADE');
        }
        break;
      default:
        break;
    }
  }

  private nextWave(): void {
    this.missiles = this.wave.player.missiles;
    this.startWave(this.wave.wave + (this.mode === 'BossRush' ? WAVES_PER_ARENA : 1));
  }

  private beginWaveClear(): void {
    const flawless = this.wave.playerHits === 0;
    if (flawless) this.assist = Math.min(1.1, this.assist + 0.03);
    this.scoring.completeWave(this.wave.bunkers.intactCount(), this.wave.arena.standingTowers(), flawless);
    this.lives = this.wave.player.lives;
    this.wave.bunkers.startRebuild(this.wave.formation.rng);
    this.machine.set('WAVE_CLEAR');
  }

  private prepareUpgrades(): void {
    const available = UPGRADE_IDS.filter((id) => !this.upgrades.includes(id));
    this.upgradeChoices = [];
    while (this.upgradeChoices.length < SCORING.upgradeChoices && available.length > 0) {
      this.upgradeChoices.push(available.splice(randomInt(this.wave.formation.rng, available.length), 1)[0]!);
    }
  }

  selectUpgrade(index: number): void {
    const selected = this.upgradeChoices[index];
    if (this.machine.state !== 'UPGRADE' || !selected) return;
    this.upgrades.push(selected);
    this.nextWave();
  }

  pause(): void { if (this.machine.state === 'PLAYING') this.machine.set('PAUSED'); }
  resume(): void { if (this.machine.state === 'PAUSED') this.machine.set('PLAYING'); }
  skipIntro(): void { if (this.machine.state === 'WAVE_INTRO') this.machine.set('PLAYING'); }
  toTitle(): void { this.machine.set('TITLE'); }

  /** Development only. */
  debugSkipWave(): void {
    const next = this.wave.wave % TOTAL_WAVES + 1;
    this.startWave(this.mode === 'BossRush' && !isBossWave(next) ? WAVES_PER_ARENA : next);
  }
}
