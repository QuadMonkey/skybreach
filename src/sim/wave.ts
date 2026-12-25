import { ENEMY, FLOW, PLAYER, TICK_DT, TOTAL_WAVES, WAVES_PER_ARENA, WEAPONS, WORLD, type ShipId } from '../config';
import { randomInt } from '../rng';
import { ArenaHazards } from './arena';
import { BossSim } from './boss';
import { BunkerGrid } from './bunkers';
import { circleOverlapsBox, sweptHitTime, type BoxHitbox } from './collisions';
import type { Emit, PickupKind, WeaponId } from './events';
import { Formation } from './formation';
import { PlayerSim } from './player';
import { ProjectilePool } from './projectiles';
import type { PlayerInput, Projectile } from './types';
import type { UpgradeId } from './upgrades';
import { isBossWave } from './waves';

export interface Pickup {
  active: boolean;
  kind: PickupKind;
  x: number;
  z: number;
}

const PICKUPS: readonly PickupKind[] = ['shield', 'missile', 'overdrive'];

export interface WaveOptions {
  ship?: ShipId;
  weapon?: WeaponId;
  stepMultiplier?: number;
  fireMultiplier?: number;
  emit?: Emit;
}

export class WaveSim {
  readonly player: PlayerSim;
  readonly projectiles = new ProjectilePool();
  readonly bunkers: BunkerGrid;
  readonly formation: Formation;
  readonly arena: ArenaHazards;
  readonly boss: BossSim | undefined;
  readonly pickups: Pickup[] = Array.from({ length: 6 }, () => ({ active: false, kind: 'shield' as PickupKind, x: 0, z: 0 }));
  kills = 0;
  /** Times the player was hit this wave, shield included. */
  playerHits = 0;
  playerDied = false;
  private salvage = false;
  private readonly emit: Emit;
  private readonly playerBox: BoxHitbox;

  constructor(readonly wave: number = 1, readonly runSeed: number = FLOW.defaultRunSeed, options: WaveOptions = {}) {
    this.emit = (event) => {
      if (event.type === 'kill') {
        this.kills += 1;
        this.player.cool(PLAYER.overdriveKillCredit);
        if (this.formation.rng() < ENEMY.pickupChance * (this.salvage ? 3 : 1)) this.dropPickup(event.x, event.z);
      } else if (event.type === 'heraldKill') this.dropPickup(event.x, event.z);
      else if (event.type === 'bossDeath') this.projectiles.clearEnemy(); // a beaten boss cannot still kill you
      options.emit?.(event);
    };
    const bossWave = isBossWave(wave);
    this.player = new PlayerSim(options.ship, options.weapon, this.emit);
    this.bunkers = new BunkerGrid(this.emit);
    this.formation = new Formation(wave, runSeed + wave, options.stepMultiplier, options.fireMultiplier, !bossWave, this.emit);
    this.arena = new ArenaHazards(Math.floor(((wave - 1) % TOTAL_WAVES) / WAVES_PER_ARENA), this.formation.rng, this.emit);
    this.boss = bossWave ? new BossSim(this.arena.arenaIndex, this.formation.rng, options.fireMultiplier, this.emit) : undefined;
    this.playerBox = { shape: 'box', x: 0, z: WORLD.playerZ, width: this.player.stats.hitboxWidth, depth: PLAYER.hitboxDepth };
  }

  get cleared(): boolean { return this.boss ? this.boss.finished : this.formation.alive === 0; }

  setUpgrades(upgrades: readonly UpgradeId[]): void {
    this.player.setUpgrades(upgrades);
    this.formation.spotter = upgrades.includes('Spotter');
    this.formation.arcs = upgrades.includes('Chain arc');
    this.salvage = upgrades.includes('Salvage');
  }

  tick(input: PlayerInput, dt = TICK_DT): void {
    this.player.tick(dt, input, this.projectiles);
    if (this.boss) this.boss.tick(dt, this.player, this.projectiles, this.bunkers);
    else this.formation.tick(dt, this.player, this.projectiles);
    this.arena.tick(dt);
    this.steerMissiles(dt);
    this.projectiles.update(dt);
    this.arena.resolveRocks(this.projectiles);
    this.bunkers.resolveProjectiles(this.projectiles);
    if (this.boss) this.boss.resolvePlayerShots(this.projectiles);
    else this.formation.resolvePlayerShots(this.projectiles);
    this.arena.resolveTowers(this.projectiles);
    this.bunkers.crush(this.formation.drones);
    this.tickPickups(dt);
    this.resolveThreats();
  }

  /** After the last kill: shots fly on and pickups still falling come to the ship. */
  settle(dt = TICK_DT): void {
    this.projectiles.update(dt);
    for (const pickup of this.pickups) {
      if (!pickup.active) continue;
      const dx = this.player.x - pickup.x;
      const dz = WORLD.playerZ - pickup.z;
      const step = Math.min(1, 34 * dt / (Math.hypot(dx, dz) || 1));
      pickup.x += dx * step;
      pickup.z += dz * step;
    }
    this.tickPickups(dt);
  }

  private resolveThreats(): void {
    const box = this.playerBox;
    box.x = this.player.x;
    for (const shot of this.projectiles.items) {
      if (!shot.active || shot.owner !== 'enemy' || shot.z < WORLD.playerZ - 3) continue;
      const hit = sweptHitTime(shot.previousX, shot.previousZ, shot.x, shot.z, shot.radius, shot.length, box) !== undefined;
      if (!hit) continue;
      if (this.player.phasing) shot.active = false;
      else if (this.player.invulnerability <= 0) {
        shot.active = false;
        this.hurt();
      }
    }
    for (const drone of this.formation.drones) {
      if (!drone.active || drone.state === 'march' || drone.z < WORLD.playerZ - 3) continue;
      if (this.player.invulnerability > 0 || !circleOverlapsBox(drone.x, drone.z, ENEMY.mite.radius * 0.8, box.x, box.z, box.width, box.depth)) continue;
      this.formation.kill(drone);
      this.hurt();
    }
    if (this.boss?.consumePlayerHit()) this.hurt();
  }

  private hurt(): void {
    if (this.playerDied) return;
    const result = this.player.damage();
    if (result === 'none') return;
    this.playerHits += 1;
    if (result !== 'life') return;
    this.playerDied = true;
    this.projectiles.clearEnemy();
    this.boss?.clearHazards();
  }

  // ---- Missiles

  private steerMissiles(dt: number): void {
    for (const missile of this.projectiles.items) {
      if (!missile.active || missile.kind !== 'missile') continue;
      const target = this.missileTarget(missile);
      const wanted = target ? Math.atan2(target.x - missile.x, -(target.z - missile.z)) : 0;
      const heading = Math.atan2(missile.vx, -missile.vz);
      const turn = Math.atan2(Math.sin(wanted - heading), Math.cos(wanted - heading));
      const next = heading + Math.max(-WEAPONS.missile.turn * dt, Math.min(WEAPONS.missile.turn * dt, turn));
      const speed = Math.min(WEAPONS.missile.speed, Math.hypot(missile.vx, missile.vz) + 60 * dt);
      missile.vx = Math.sin(next) * speed;
      missile.vz = -Math.cos(next) * speed;
    }
  }

  private missileTarget(missile: Projectile): { x: number; z: number } | undefined {
    if (this.boss) return this.boss.exposed === undefined ? undefined : { x: this.boss.weakX(this.boss.exposed), z: this.boss.weakZ(this.boss.exposed) };
    let best: { x: number; z: number } | undefined;
    let lowest = Infinity;
    for (const drone of this.formation.drones) {
      if (!drone.active || drone.z > missile.z) continue;
      // Straight ahead first, with a pull toward the enemies the cannon handles worst.
      const priority = drone.type === 'Warder' ? -9 : drone.type === 'Reaper' ? -7 : drone.state !== 'march' ? -5 : 0;
      const cost = Math.abs(drone.x - missile.x) * 1.6 + Math.abs(drone.z - missile.z) * 0.3 + priority;
      if (cost < lowest) {
        lowest = cost;
        best = drone;
      }
    }
    return best;
  }

  // ---- Pickups

  private dropPickup(x: number, z: number): void {
    const pickup = this.pickups.find((candidate) => !candidate.active);
    if (!pickup) return;
    pickup.active = true;
    const kind = PICKUPS[randomInt(this.formation.rng, PICKUPS.length)]!;
    pickup.kind = kind === 'shield' && this.player.shield ? 'missile' : kind; // never a wasted drop
    pickup.x = Math.max(WORLD.playerMinX, Math.min(WORLD.playerMaxX, x));
    pickup.z = z;
    this.emit({ type: 'pickupSpawn', x: pickup.x, z, kind: pickup.kind });
  }

  private tickPickups(dt: number): void {
    for (const pickup of this.pickups) {
      if (!pickup.active) continue;
      pickup.z += ENEMY.pickupSpeed * dt;
      if (pickup.z > WORLD.projectileMaxZ) pickup.active = false;
      if (!circleOverlapsBox(pickup.x, pickup.z, ENEMY.pickupRadius, this.player.x, WORLD.playerZ, this.playerBox.width, this.playerBox.depth)) continue;
      pickup.active = false;
      if (pickup.kind === 'shield') this.player.restoreShield();
      else if (pickup.kind === 'missile') this.player.addMissiles(2);
      else this.player.cool(Infinity);
      this.emit({ type: 'pickup', x: pickup.x, z: pickup.z, kind: pickup.kind });
    }
  }
}
