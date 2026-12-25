import { ENEMY, RENDER, WORLD } from '../config';
import type { Projectile, ProjectileKind, ProjectileOwner } from './types';

export class ProjectilePool {
  readonly items: Projectile[] = [];
  /** Trigger pulls that hit something. */
  readonly landed = new Set<number>();
  private volley = 0;

  constructor() {
    for (let index = 0; index < RENDER.playerProjectilePool + RENDER.enemyProjectilePool; index += 1) {
      this.items.push({
        active: false, owner: 'player', kind: 'pulse', x: 0, z: 0, previousX: 0, previousZ: 0, vx: 0, vz: 0,
        radius: 0, length: 0, damage: 1, pierceRemaining: 0, blast: 0, life: Infinity, struck: [], volley: 0,
      });
    }
  }

  spawnPlayer(kind: ProjectileKind, x: number, z: number, vx: number, vz: number, radius: number, length: number, damage: number, pierce = 0, life = Infinity): Projectile | undefined {
    return this.spawn('player', kind, x, z, vx, vz, radius, length, damage, pierce, life);
  }

  spawnEnemy(x: number, z: number, vx: number, vz: number, kind: ProjectileKind = 'straight'): Projectile | undefined {
    return this.spawn('enemy', kind, x, z, vx, vz, ENEMY.boltRadius, ENEMY.boltLength, 1, 0, Infinity);
  }

  private spawn(owner: ProjectileOwner, kind: ProjectileKind, x: number, z: number, vx: number, vz: number, radius: number, length: number, damage: number, pierceRemaining: number, life: number): Projectile | undefined {
    for (const projectile of this.items) {
      if (projectile.active) continue;
      projectile.active = true;
      projectile.owner = owner;
      projectile.kind = kind;
      projectile.x = projectile.previousX = x;
      projectile.z = projectile.previousZ = z;
      projectile.vx = vx;
      projectile.vz = vz;
      projectile.radius = radius;
      projectile.length = length;
      projectile.damage = damage;
      projectile.pierceRemaining = pierceRemaining;
      projectile.blast = 0;
      projectile.life = life;
      projectile.struck.length = 0;
      projectile.volley = this.volley;
      return projectile;
    }
    return undefined;
  }

  /** Call once per trigger pull, before spawning its shots. */
  beginVolley(): void { this.volley += 1; }

  strike(shot: Projectile, id: number): void {
    shot.struck.push(id);
    if (shot.kind !== 'missile') this.landed.add(shot.volley);
  }

  update(dt: number): void {
    for (const projectile of this.items) {
      if (!projectile.active) continue;
      projectile.previousX = projectile.x;
      projectile.previousZ = projectile.z;
      projectile.x += projectile.vx * dt;
      projectile.z += projectile.vz * dt;
      projectile.life -= dt;
      if (projectile.life <= 0 || projectile.z < WORLD.projectileMinZ || projectile.z > WORLD.projectileMaxZ || Math.abs(projectile.x) > WORLD.projectileMaxX) projectile.active = false;
    }
  }

  count(owner: ProjectileOwner): number {
    let count = 0;
    for (const projectile of this.items) if (projectile.active && projectile.owner === owner) count += 1;
    return count;
  }

  /** Called when the player loses a ship: they must not respawn into the same bullets. */
  clearEnemy(): void {
    for (const projectile of this.items) if (projectile.owner === 'enemy') projectile.active = false;
  }
}
