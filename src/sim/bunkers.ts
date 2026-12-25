import { BUNKER, ENEMY, WORLD } from '../config';
import { randomInt, type Rng } from '../rng';
import { circleOverlapsBox, pointSegmentDistanceSquared, segmentBoxTime } from './collisions';
import type { Emit } from './events';
import { droneKey, type Drone } from './formation';
import type { ProjectilePool } from './projectiles';

export interface BunkerCell {
  bunker: number;
  column: number;
  row: number;
  x: number;
  z: number;
  allowed: boolean;
  active: boolean;
  /** Hits left. Your own shots chip a cell; enemy bolts break it outright. */
  hp: number;
  scale: number;
  rebuildOrder: number;
}

export class BunkerGrid {
  readonly cells: BunkerCell[] = [];
  rebuilding = false;
  rebuildElapsed = 0;
  private rebuildTotal = 0;
  private reactiveUsed = [false, false, false, false];

  constructor(private readonly emit: Emit = () => {}) {
    for (let bunker = 0; bunker < WORLD.bunkerXs.length; bunker += 1) {
      const centerX = WORLD.bunkerXs[bunker]!;
      for (let row = 0; row < BUNKER.rows; row += 1) {
        for (let column = 0; column < BUNKER.columns; column += 1) {
          const allowed = !this.isCorner(column, row);
          this.cells.push({
            bunker,
            column,
            row,
            x: centerX + (column - (BUNKER.columns - 1) / 2) * BUNKER.cellSize,
            z: WORLD.bunkerZ + (row - (BUNKER.rows - 1) / 2) * BUNKER.cellSize,
            allowed,
            active: allowed,
            hp: BUNKER.cellHp,
            scale: 1,
            rebuildOrder: -1,
          });
        }
      }
    }
  }

  private isCorner(column: number, row: number): boolean {
    const fromLeft = column;
    const fromRight = BUNKER.columns - 1 - column;
    const fromFront = row;
    const fromBack = BUNKER.rows - 1 - row;
    return fromLeft + fromFront < BUNKER.cornerDepth || fromRight + fromFront < BUNKER.cornerDepth || fromLeft + fromBack < BUNKER.cornerDepth || fromRight + fromBack < BUNKER.cornerDepth;
  }

  resolveProjectiles(projectiles: ProjectilePool): void {
    for (const projectile of projectiles.items) {
      if (!projectile.active || projectile.kind === 'missile') continue;
      let target: BunkerCell | undefined;
      let earliest = Infinity;
      for (const cell of this.cells) {
        if (!cell.active) continue;
        const time = segmentBoxTime(
          projectile.previousX, projectile.previousZ, projectile.x, projectile.z,
          cell.x, cell.z, BUNKER.cellSize, BUNKER.cellSize, projectile.radius,
        );
        if (time !== undefined && time < earliest) {
          target = cell;
          earliest = time;
        }
      }
      if (!target || earliest === Infinity) continue;
      const x = projectile.previousX + (projectile.x - projectile.previousX) * earliest;
      const z = projectile.previousZ + (projectile.z - projectile.previousZ) * earliest;
      const removed = projectile.owner === 'enemy' ? this.damageAt(target.x, target.z, BUNKER.enemyImpactRadius, target.bunker) : this.chip(target, projectile.damage);
      if (projectile.pierceRemaining < 99) projectile.active = false;
      this.emit({ type: 'bunkerHit', x, z, removed, owner: projectile.owner });
    }
  }

  private chip(cell: BunkerCell, damage: number): number {
    cell.hp -= damage;
    if (cell.hp > 0) return 0;
    cell.active = false;
    cell.scale = 0;
    return 1;
  }

  damageAt(x: number, z: number, radius: number, onlyBunker = -1): number {
    let removed = 0;
    const radiusSquared = radius * radius;
    for (const cell of this.cells) {
      if (!cell.active || (onlyBunker >= 0 && cell.bunker !== onlyBunker)) continue;
      const dx = cell.x - x;
      const dz = cell.z - z;
      if (dx * dx + dz * dz <= radiusSquared) {
        cell.active = false;
        cell.scale = 0;
        removed += 1;
      }
    }
    return removed;
  }

  crush(drones: Drone[]): void {
    for (const drone of drones) {
      if (!drone.active || drone.state !== 'march' || drone.z < WORLD.bunkerCrushZ - 1.5) continue;
      for (const cell of this.cells) {
        if (!cell.active) continue;
        let overlap = false;
        if (drone.type === 'Lancer') {
          const halfLength = ENEMY.lancer.length / 2;
          overlap = pointSegmentDistanceSquared(cell.x, cell.z, drone.x, drone.z - halfLength, drone.x, drone.z + halfLength) <= ENEMY.lancer.radius ** 2;
        } else {
          overlap = circleOverlapsBox(drone.x, drone.z, ENEMY[droneKey(drone.type) as 'mite'].radius, cell.x, cell.z, BUNKER.cellSize, BUNKER.cellSize);
        }
        if (overlap) {
          cell.active = false;
          cell.scale = 0;
        }
      }
    }
  }

  startRebuild(rng: Rng): void {
    this.rebuilding = true;
    this.rebuildElapsed = 0;
    this.rebuildTotal = 0;
    for (const cell of this.cells) {
      cell.rebuildOrder = -1;
      if (cell.allowed && !cell.active) {
        cell.rebuildOrder = this.rebuildTotal;
        this.rebuildTotal += 1;
      }
    }
    for (let order = this.rebuildTotal - 1; order > 0; order -= 1) {
      const other = randomInt(rng, order + 1);
      let first: BunkerCell | undefined;
      let second: BunkerCell | undefined;
      for (const cell of this.cells) {
        if (cell.rebuildOrder === order) first = cell;
        if (cell.rebuildOrder === other) second = cell;
      }
      if (first && second) {
        first.rebuildOrder = other;
        second.rebuildOrder = order;
      }
    }
  }

  tickRebuild(dt: number): void {
    if (!this.rebuilding) return;
    this.rebuildElapsed = Math.min(BUNKER.rebuildDuration, this.rebuildElapsed + dt);
    const staggerDuration = BUNKER.rebuildDuration - BUNKER.rebuildScaleDuration;
    for (const cell of this.cells) {
      if (cell.rebuildOrder < 0) continue;
      const start = this.rebuildTotal <= 1 ? 0 : cell.rebuildOrder / (this.rebuildTotal - 1) * staggerDuration;
      const progress = Math.max(0, Math.min(1, (this.rebuildElapsed - start) / BUNKER.rebuildScaleDuration));
      cell.scale = progress;
      cell.active = progress > 0;
    }
    if (this.rebuildElapsed >= BUNKER.rebuildDuration) {
      this.rebuilding = false;
      for (const cell of this.cells) {
        if (!cell.allowed) continue;
        cell.active = true;
        cell.hp = BUNKER.cellHp;
        cell.scale = 1;
        cell.rebuildOrder = -1;
      }
    }
  }

  intactCount(): number {
    let count = 0;
    for (const cell of this.cells) if (cell.active) count += 1;
    return count;
  }

  originalCount(bunker: number): number {
    let count = 0;
    for (const cell of this.cells) if (cell.bunker === bunker && cell.allowed) count += 1;
    return count;
  }

  intactCountFor(bunker: number): number {
    let count = 0;
    for (const cell of this.cells) if (cell.bunker === bunker && cell.active) count += 1;
    return count;
  }

  applyReactivePlating(rng: Rng): void {
    for (let bunker = 0; bunker < WORLD.bunkerXs.length; bunker += 1) {
      if (this.reactiveUsed[bunker]) continue;
      const original = this.originalCount(bunker);
      if (this.intactCountFor(bunker) >= original * BUNKER.reactiveThreshold) continue;
      const candidates = this.cells.filter((cell) => cell.bunker === bunker && cell.allowed && !cell.active);
      const amount = Math.min(candidates.length, Math.ceil(original * BUNKER.reactiveRegrow));
      for (let index = 0; index < amount; index += 1) {
        const selected = randomInt(rng, candidates.length);
        const cell = candidates[selected]!;
        cell.active = true;
        cell.hp = BUNKER.cellHp;
        cell.scale = 1;
        candidates.splice(selected, 1);
      }
      this.reactiveUsed[bunker] = true;
    }
  }

}
