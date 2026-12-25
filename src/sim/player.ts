import { PLAYER, SHIPS, WEAPONS, WORLD, type ShipId } from '../config';
import type { Emit, WeaponId } from './events';
import type { ProjectilePool } from './projectiles';
import type { PlayerInput } from './types';
import type { UpgradeId } from './upgrades';

function moveToward(value: number, target: number, amount: number): number {
  return value < target ? Math.min(value + amount, target) : Math.max(value - amount, target);
}

export class PlayerSim {
  x = 0;
  previousX = 0;
  vx = 0;
  lives: number = PLAYER.standardLives;
  invulnerability = 0;
  shield = true;
  shieldTimer = 0;
  missiles: number;
  dashTime = 0;
  dashDirection = 0;
  dashCooldown = 0;
  charge = 0;
  overdriveActive = false;
  overdriveElapsed = 0;
  overdriveCooldown = 0;
  overdriveCooldownDuration = 0;
  recoil = 0;
  reentry = false;
  private readonly upgrades = new Set<UpgradeId>();
  private fireTimer = 0;
  charging = false;
  private dashHeld = false;
  private missileHeld = false;

  constructor(readonly ship: ShipId = 'warden', readonly weapon: WeaponId = 'pulse', private readonly emit: Emit = () => {}) {
    this.missiles = this.missileCapacity;
  }

  get stats(): (typeof SHIPS)[ShipId] { return SHIPS[this.ship]; }
  get missileCapacity(): number { return this.stats.missiles + (this.upgrades.has('Missile rack') ? WEAPONS.missile.rackBonus : 0); }
  get missileBlast(): number { return this.upgrades.has('Missile rack') ? WEAPONS.missile.rackBlast : WEAPONS.missile.blast; }
  get shieldRecharge(): number { return this.stats.shieldRecharge * (this.upgrades.has('Quick shield') ? 0.5 : 1); }
  get dashCooldownDuration(): number { return this.stats.dashCooldown * (this.upgrades.has('Phase dash') ? 0.5 : 1); }
  get dashing(): boolean { return this.dashTime > 0; }
  get phasing(): boolean { return this.dashing && this.upgrades.has('Phase dash'); }
  get overdriveReady(): boolean { return !this.overdriveActive && this.overdriveCooldown <= 0; }

  setUpgrades(upgrades: readonly UpgradeId[]): void {
    const spare = this.missileCapacity - this.missiles;
    this.upgrades.clear();
    for (const upgrade of upgrades) this.upgrades.add(upgrade);
    this.missiles = Math.max(0, this.missileCapacity - spare);
  }

  tick(dt: number, input: PlayerInput, projectiles: ProjectilePool): void {
    this.invulnerability = Math.max(0, this.invulnerability - dt);
    this.recoil = Math.max(0, this.recoil - dt);
    this.dashCooldown = Math.max(0, this.dashCooldown - dt);
    this.fireTimer = Math.max(0, this.fireTimer - dt);
    if (this.overdriveCooldown > 0) this.cool(dt);
    if (!this.shield) {
      this.shieldTimer -= dt;
      if (this.shieldTimer <= 0) this.restoreShield();
    }
    this.move(dt, input);
    if (input.missile && !this.missileHeld && this.missiles > 0) this.launchMissile(projectiles);
    this.missileHeld = input.missile;
    if (input.overdrive && this.overdriveReady) {
      this.overdriveActive = true;
      this.overdriveElapsed = 0;
      this.fireTimer = 0;
      this.emit({ type: 'overdriveStart' });
    }
    if (this.overdriveActive) this.tickOverdrive(dt, projectiles);
    else if (this.weapon === 'lance') this.tickLance(dt, input.fire, projectiles);
    else if (input.fire && this.fireTimer <= 0) this.fire(projectiles);
  }

  private move(dt: number, input: PlayerInput): void {
    this.previousX = this.x;
    if (input.dash && !this.dashHeld && this.dashCooldown <= 0) {
      this.dashDirection = Math.sign(input.move) || Math.sign(this.vx) || 1;
      this.dashTime = PLAYER.dashDuration;
      this.dashCooldown = this.dashCooldownDuration;
      this.invulnerability = Math.max(this.invulnerability, PLAYER.dashDuration + PLAYER.dashGrace);
      this.emit({ type: 'dash', x: this.x, z: WORLD.playerZ, direction: this.dashDirection });
    }
    this.dashHeld = input.dash;
    if (this.dashTime > 0) {
      this.dashTime = Math.max(0, this.dashTime - dt);
      this.vx = this.dashDirection * PLAYER.dashSpeed;
      if (this.dashTime === 0) this.vx = this.dashDirection * this.stats.maxSpeed;
    } else {
      this.vx = moveToward(this.vx, input.move * this.stats.maxSpeed, (input.move === 0 ? PLAYER.deceleration : PLAYER.acceleration) * dt);
    }
    this.x = Math.max(WORLD.playerMinX, Math.min(WORLD.playerMaxX, this.x + this.vx * dt));
    if (this.x === WORLD.playerMinX || this.x === WORLD.playerMaxX) this.vx = 0;
  }

  private tickOverdrive(dt: number, projectiles: ProjectilePool): void {
    this.overdriveElapsed += dt;
    if (this.fireTimer <= 0) {
      this.pulse(projectiles);
      this.fireTimer += PLAYER.overdriveFireInterval;
    }
    if (this.overdriveElapsed < PLAYER.overdriveDuration) return;
    this.endOverdrive();
  }

  private endOverdrive(): void {
    this.overdriveActive = false;
    this.overdriveCooldownDuration = (this.reentry ? PLAYER.reentryOverdriveCooldown : PLAYER.overdriveCooldown) * (this.upgrades.has('Coolant loop') ? PLAYER.coolantCooldownMultiplier : 1);
    this.overdriveCooldown = this.overdriveCooldownDuration;
    this.emit({ type: 'overdriveEnd' });
  }

  /** Shortens the rapid-fire recharge; used by time, kills and pickups. */
  cool(seconds: number): void {
    if (this.overdriveCooldown <= 0) return;
    this.overdriveCooldown = Math.max(0, this.overdriveCooldown - seconds);
    if (this.overdriveCooldown === 0) this.emit({ type: 'overdriveReady' });
  }

  private tickLance(dt: number, held: boolean, projectiles: ProjectilePool): void {
    const lance = WEAPONS.lance;
    if (held && (this.charging || this.fireTimer <= 0)) {
      if (!this.charging) {
        this.charging = true;
        this.emit({ type: 'chargeStart' });
      }
      const before = this.charge;
      this.charge = Math.min(1, this.charge + dt / (this.upgrades.has('Twin feed') ? lance.twinChargeTime : lance.chargeTime));
      if (before < 1 && this.charge === 1) this.emit({ type: 'chargeFull' });
    } else if (this.charging) {
      const charge = this.charge < lance.tapCharge ? 0 : this.charge;
      const damage = lance.damage + (lance.chargedDamage - lance.damage) * charge;
      const radius = lance.radius + (lance.chargedRadius - lance.radius) * charge;
      projectiles.beginVolley();
      projectiles.spawnPlayer('lance', this.x, WORLD.playerZ - 1, 0, -lance.speed, radius, lance.length, damage, charge > 0 ? 99 : this.pierce);
      this.charging = false;
      this.charge = 0;
      this.shotFired(lance.interval, charge);
    }
  }

  private get pierce(): number { return this.upgrades.has('Piercing round') ? 1 : 0; }

  private fire(projectiles: ProjectilePool): void {
    if (this.weapon !== 'scatter') {
      this.pulse(projectiles);
      this.fireTimer = WEAPONS.pulse.interval * this.stats.fireInterval;
      return;
    }
    const scatter = WEAPONS.scatter;
    projectiles.beginVolley();
    const count = this.upgrades.has('Twin feed') ? scatter.twinCount : scatter.count;
    for (let index = 0; index < count; index += 1) {
      const angle = scatter.spread * (index / (count - 1) * 2 - 1);
      projectiles.spawnPlayer('scatter', this.x, WORLD.playerZ - 1, Math.sin(angle) * scatter.speed, -Math.cos(angle) * scatter.speed, scatter.radius, scatter.length, scatter.damage, this.pierce, scatter.life);
    }
    this.shotFired(scatter.interval, 0);
  }

  private pulse(projectiles: ProjectilePool): void {
    const pulse = WEAPONS.pulse;
    projectiles.beginVolley();
    const twin = this.upgrades.has('Twin feed');
    for (const side of twin ? [-1, 1] : [0]) {
      projectiles.spawnPlayer('pulse', this.x + side * pulse.twinOffset, WORLD.playerZ - 1, 0, -pulse.speed, pulse.radius, pulse.length, twin ? pulse.twinDamage : pulse.damage, this.pierce);
    }
    this.recoil = PLAYER.recoilDuration;
    this.emit({ type: 'playerShot', x: this.x, z: WORLD.playerZ, weapon: 'pulse', charge: 0 });
  }

  private shotFired(interval: number, charge: number): void {
    this.fireTimer = interval * this.stats.fireInterval;
    this.recoil = PLAYER.recoilDuration;
    this.emit({ type: 'playerShot', x: this.x, z: WORLD.playerZ, weapon: this.weapon, charge });
  }

  private launchMissile(projectiles: ProjectilePool): void {
    const missile = WEAPONS.missile;
    this.missiles -= 1;
    const shot = projectiles.spawnPlayer('missile', this.x, WORLD.playerZ - 0.5, Math.sign(this.vx) * 6, -missile.speed * 0.5, missile.radius, missile.length, missile.damage);
    if (shot) shot.blast = this.missileBlast;
    this.emit({ type: 'missileLaunch', x: this.x, z: WORLD.playerZ });
  }

  addMissiles(count: number): void { this.missiles = Math.min(this.missileCapacity, this.missiles + count); }

  restoreShield(): void {
    if (this.shield) return;
    this.shield = true;
    this.emit({ type: 'shieldReady' });
  }

  /** Returns what the hit cost. The shield takes the first one. */
  damage(): 'none' | 'shield' | 'life' {
    if (this.invulnerability > 0) return 'none';
    if (this.shield) {
      this.shield = false;
      this.shieldTimer = this.shieldRecharge;
      this.invulnerability = PLAYER.shieldGrace;
      this.emit({ type: 'shieldBreak', x: this.x, z: WORLD.playerZ });
      return 'shield';
    }
    this.lives -= 1;
    this.emit({ type: 'playerDeath', x: this.x, z: WORLD.playerZ });
    return 'life';
  }

  respawn(): void {
    this.x = this.previousX = this.vx = 0;
    this.dashTime = 0;
    this.charge = 0;
    this.charging = false;
    if (this.overdriveActive) this.endOverdrive();
    this.invulnerability = PLAYER.invulnerabilityDuration;
    this.shield = true;
  }
}
