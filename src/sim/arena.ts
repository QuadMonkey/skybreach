import { ARENA_RULES, RENDER } from '../config';
import { randomRange, type Rng } from '../rng';
import { segmentCircleTime, segmentBoxTime } from './collisions';
import type { Emit } from './events';
import type { ProjectilePool } from './projectiles';

export interface RockState {
  active: boolean;
  x: number;
  z: number;
  previousX: number;
  direction: number;
  hp: number;
}

export interface TowerState {
  active: boolean;
  x: number;
  z: number;
}

export class ArenaHazards {
  readonly rocks: RockState[] = [];
  readonly towers: TowerState[] = ARENA_RULES.towerXs.map((x) => ({ active: true, x, z: ARENA_RULES.towerZ }));
  lightningTimer = 0;
  lightningRemaining = 0;
  splitterAfterglow = 0;
  private rockTimer = ARENA_RULES.rockInterval;

  constructor(readonly arenaIndex: number, private readonly rng: Rng, private readonly emit: Emit = () => {}) {
    for (let index = 0; index < RENDER.rockPool; index += 1) this.rocks.push({ active: false, x: 0, z: 0, previousX: 0, direction: 1, hp: 0 });
    this.lightningTimer = randomRange(rng, ARENA_RULES.lightningMinDelay, ARENA_RULES.lightningMaxDelay);
  }

  tick(dt: number): void {
    if (this.arenaIndex === 1) {
      this.rockTimer -= dt;
      if (this.rockTimer <= 0) {
        this.spawnRock();
        this.rockTimer += ARENA_RULES.rockInterval;
      }
    }
    for (const rock of this.rocks) {
      if (!rock.active) continue;
      rock.previousX = rock.x;
      rock.x += rock.direction * ARENA_RULES.rockSpeed * dt;
      if (Math.abs(rock.x) > ARENA_RULES.rockEndX) rock.active = false;
    }
    if (this.arenaIndex === 3) {
      this.lightningTimer -= dt;
      this.lightningRemaining = Math.max(0, this.lightningRemaining - dt);
      this.splitterAfterglow = Math.max(0, this.splitterAfterglow - dt);
      if (this.lightningTimer <= 0) {
        this.lightningRemaining = ARENA_RULES.lightningDuration;
        this.splitterAfterglow = ARENA_RULES.lightningDuration + ARENA_RULES.splitterAfterglow;
        this.lightningTimer += randomRange(this.rng, ARENA_RULES.lightningMinDelay, ARENA_RULES.lightningMaxDelay);
      }
    }
  }

  private spawnRock(): void {
    const rock = this.rocks.find((candidate) => !candidate.active) ?? this.rocks[0]!;
    rock.active = true;
    rock.hp = ARENA_RULES.rockHp;
    rock.direction = this.rng() < 0.5 ? 1 : -1;
    rock.x = rock.direction > 0 ? ARENA_RULES.rockStartX : ARENA_RULES.rockEndX;
    rock.previousX = rock.x;
    rock.z = randomRange(this.rng, ARENA_RULES.rockMinZ, ARENA_RULES.rockMaxZ);
  }

  resolveRocks(projectiles: ProjectilePool): void {
    if (this.arenaIndex !== 1) return;
    for (const projectile of projectiles.items) {
      if (!projectile.active) continue;
      for (const [index, rock] of this.rocks.entries()) {
        const id = -1 - index; // drones use ids from 0
        if (!rock.active || projectile.struck.includes(id)) continue;
        if (segmentCircleTime(projectile.previousX, projectile.previousZ, projectile.x, projectile.z, rock.x, rock.z, ARENA_RULES.rockRadius + projectile.radius) !== undefined) {
          projectile.active = projectile.pierceRemaining >= 99;
          this.emit({ type: 'rockHit', x: projectile.x, z: projectile.z });
          if (projectile.owner === 'player') {
            projectiles.strike(projectile, id);
            rock.hp -= projectile.damage;
          }
          if (rock.hp <= 0) {
            rock.active = false;
            this.emit({ type: 'rockBreak', x: rock.x, z: rock.z });
          }
          break;
        }
      }
    }
  }

  resolveTowers(projectiles: ProjectilePool): void {
    if (this.arenaIndex !== 4) return;
    for (const projectile of projectiles.items) {
      if (!projectile.active || projectile.owner !== 'enemy') continue;
      for (const tower of this.towers) {
        if (!tower.active) continue;
        if (segmentBoxTime(projectile.previousX, projectile.previousZ, projectile.x, projectile.z, tower.x, tower.z, ARENA_RULES.towerWidth, ARENA_RULES.towerDepth, projectile.radius) !== undefined) {
          tower.active = false;
          projectile.active = false;
          this.emit({ type: 'towerHit', x: tower.x, z: tower.z });
          break;
        }
      }
    }
  }

  standingTowers(): number {
    let count = 0;
    if (this.arenaIndex === 4) for (const tower of this.towers) if (tower.active) count += 1;
    return count;
  }

  get splitterGlowVisible(): boolean {
    return this.arenaIndex !== 3 || this.splitterAfterglow > 0;
  }
}
