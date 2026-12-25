import { ENEMY, FORMATION, RENDER, WAVES_PER_ARENA, WORLD } from '../config';
import { mulberry32, randomInt, randomRange, type Rng } from '../rng';
import { sweptHitTime, type BoxHitbox, type CapsuleHitbox, type CircleHitbox, type Hitbox } from './collisions';
import type { Emit } from './events';
import type { PlayerSim } from './player';
import type { ProjectilePool } from './projectiles';
import type { Projectile, ProjectileKind } from './types';
import { classAt, waveDesign, type WaveDesign } from './waves';

export const DRONE_CLASSES = ['Mite', 'Lancer', 'Bulwark', 'Splitter', 'Warder', 'Reaper'] as const;
export type DroneClass = (typeof DRONE_CLASSES)[number];
type Key = 'mite' | 'lancer' | 'bulwark' | 'splitter' | 'warder' | 'reaper';
export const droneKey = (type: DroneClass): Key => type.toLowerCase() as Key;

export interface Drone {
  active: boolean;
  id: number;
  type: DroneClass;
  column: number;
  rank: number;
  x: number;
  z: number;
  previousX: number;
  previousZ: number;
  hp: number;
  flash: number;
  child: boolean;
  /** march: in the grid. dive/flank: attacking. return: flying back to its slot. */
  state: 'march' | 'dive' | 'flank' | 'return';
  slotX: number;
  slotZ: number;
  vx: number;
  vz: number;
  side: number;
  leg: number;
  shots: number;
  /** Seconds until this drone fires; views light it up while it counts down. */
  warning: number;
  warded: boolean;
  ward: number;
  wardTimer: number;
  dodge: number;
  dodgeTarget: number;
  dodgeTimer: number;
  snipeTimer: number;
  aimX: number;
}

export interface HeraldState {
  active: boolean;
  x: number;
  z: number;
  previousX: number;
  direction: number;
  score: number;
}

export function stepInterval(alive: number, total: number = FORMATION.fullAlive): number {
  return FORMATION.intervalMinimum + FORMATION.intervalRange * Math.max(0, alive - 1) / Math.max(1, total - 1);
}

export function droneHp(type: DroneClass): number { return ENEMY[droneKey(type)].hp; }

export function createDrone(id: number): Drone {
  return {
    active: false, id, type: 'Mite', column: 0, rank: 0, x: 0, z: 0, previousX: 0, previousZ: 0, hp: 0, flash: 0, child: false,
    state: 'march', slotX: 0, slotZ: 0, vx: 0, vz: 0, side: 1, leg: 0, shots: 0, warning: 0, warded: false, ward: 0, wardTimer: 0,
    dodge: 0, dodgeTarget: 0, dodgeTimer: 0, snipeTimer: 0, aimX: 0,
  };
}

const NO_ATTACKS: WaveDesign = { layout: [], dive: 0, group: 0, flank: 0, volley: 0 };

export class Formation {
  readonly drones: Drone[] = [];
  readonly rng: Rng;
  readonly design: WaveDesign;
  direction = 1;
  stepTimer = 0;
  timeSinceStep = 0;
  countedAlive = 0;
  alive = 0;
  total = 0;
  fireTimer = 0;
  gameOver = false;
  marchCount = 0;
  nextFiringColumn = -1;
  spotterCountdown = -1;
  spotter = false;
  piercing = false;
  arcs = false;
  readonly herald: HeraldState = { active: false, x: 0, z: 0, previousX: 0, direction: 1, score: 100 };
  heraldTimer: number;
  private diveTimer: number;
  private volleyTimer: number;
  private volleyRank = -1;
  private volleyGap = 0;
  private wardTimer = 0;
  private pendingDrop = false;
  private readonly heraldBox: BoxHitbox = { shape: 'box', x: 0, z: 0, width: ENEMY.herald.width, depth: ENEMY.herald.depth };
  private readonly circle: CircleHitbox = { shape: 'circle', x: 0, z: 0, radius: 1 };
  private readonly capsule: CapsuleHitbox = { shape: 'capsule', x: 0, z: 0, radius: ENEMY.lancer.radius, length: ENEMY.lancer.length };
  private readonly candidates: number[] = [];

  constructor(readonly wave: number, seed: number, readonly stepMultiplier = 1, readonly fireMultiplier = 1, hasGrid = true, private readonly emit: Emit = () => {}) {
    this.rng = mulberry32(seed);
    for (let id = 0; id < RENDER.droneInstancesPerClass; id += 1) this.drones.push(createDrone(id));
    this.design = hasGrid ? waveDesign(wave) : NO_ATTACKS;
    const arenasCompleted = wave >= FORMATION.closerStartWave ? Math.min(4, Math.floor((wave - 1) / WAVES_PER_ARENA)) : 0;
    const frontZ = WORLD.formationFrontZ + arenasCompleted * FORMATION.closerPerArena;
    this.heraldTimer = randomRange(this.rng, ENEMY.heraldMinDelay, ENEMY.heraldMaxDelay);
    for (let rank = 0; rank < this.design.layout.length; rank += 1) {
      for (let column = 0; column < WORLD.columns; column += 1) {
        const type = classAt(this.design, rank, column);
        if (type) this.activate(type, column, rank, (column - (WORLD.columns - 1) / 2) * WORLD.columnSpacing, frontZ - rank * WORLD.rankSpacing, false);
      }
    }
    this.total = this.countedAlive;
    this.fireTimer = this.fireInterval;
    this.diveTimer = this.design.dive;
    this.volleyTimer = this.design.volley;
    this.stepTimer = this.interval;
  }

  get interval(): number { return stepInterval(this.countedAlive, this.total) * this.stepMultiplier; }

  get fireInterval(): number {
    const rate = Math.min(1 + ENEMY.fireWaveScale * (this.wave - 1), ENEMY.fireRateCap) * this.fireMultiplier;
    return ENEMY.fireBaseInterval / rate;
  }

  get boltCap(): number {
    return Math.min(ENEMY.baseBoltCap + Math.floor((this.wave - 1) / ENEMY.boltCapWaves), ENEMY.boltCapMaximum);
  }

  tick(dt: number, player: PlayerSim, projectiles: ProjectilePool): void {
    this.tickHerald(dt);
    if (this.alive === 0 || this.gameOver) return;
    this.timeSinceStep += dt;
    this.stepTimer -= dt;
    this.fireTimer -= dt;
    this.spotterCountdown = -1;
    if (this.spotter && this.fireTimer <= ENEMY.spotterLead) {
      if (this.nextFiringColumn < 0) this.nextFiringColumn = this.pickFiringColumn();
      if (this.nextFiringColumn >= 0) this.spotterCountdown = Math.max(0, this.fireTimer);
    }
    if (this.stepTimer <= 0) {
      this.step();
      this.stepTimer += this.interval;
    }
    if (this.fireTimer <= 0) {
      this.fireNow(player, projectiles);
      this.fireTimer += this.fireInterval;
    }
    this.tickDives(dt);
    this.tickVolley(dt, projectiles);
    this.wardTimer -= dt;
    if (this.wardTimer <= 0) {
      this.updateWards();
      this.wardTimer += 0.2;
    }
    for (const drone of this.drones) if (drone.active) this.tickDrone(drone, dt, player, projectiles);
  }

  private tickDrone(drone: Drone, dt: number, player: PlayerSim, projectiles: ProjectilePool): void {
    drone.flash = Math.max(0, drone.flash - dt);
    if (drone.warded && drone.ward < ENEMY.wardStrength) {
      drone.wardTimer -= dt;
      if (drone.wardTimer <= 0) drone.ward = ENEMY.wardStrength;
    }
    if (drone.state !== 'march') this.tickAttack(drone, dt, player, projectiles);
    else if (drone.type === 'Reaper') this.tickReaper(drone, dt, player, projectiles);
  }

  // ---- March

  step(): void {
    this.marchCount += 1;
    this.timeSinceStep = 0;
    const dx = this.pendingDrop ? 0 : FORMATION.stepDistance * this.direction;
    const dz = this.pendingDrop ? FORMATION.dropDistance : 0;
    let edge = false;
    let anchor = 0;
    for (const drone of this.drones) {
      if (!drone.active) continue;
      drone.slotX += dx;
      drone.slotZ += dz;
      if (drone.state !== 'march') continue;
      drone.previousX = drone.x;
      drone.previousZ = drone.z;
      drone.x += dx;
      drone.z += dz;
      anchor = drone.x;
      // Only the edge being approached: a slot still outside after a turn must not trigger another drop.
      if (drone.slotX * this.direction >= WORLD.formationEdge) edge = true;
      if (drone.z >= WORLD.gameOverZ) this.gameOver = true;
    }
    if (this.pendingDrop) {
      this.pendingDrop = false;
      this.direction *= -1;
    } else if (edge) this.pendingDrop = true;
    this.emit({ type: 'step', alive: this.alive, x: anchor });
  }

  // ---- Attacks

  private tickDives(dt: number): void {
    if (this.design.dive === 0) return;
    this.diveTimer -= dt * this.fireMultiplier;
    if (this.diveTimer > 0) return;
    this.diveTimer += this.design.dive;
    this.candidates.length = 0;
    this.drones.forEach((drone, index) => {
      if (drone.active && drone.state === 'march' && (drone.type === 'Lancer' || (drone.type === 'Mite' && !drone.child))) this.candidates.push(index);
    });
    const flank = this.rng() < this.design.flank;
    // A wing dives together: pick a leader, then its nearest neighbours.
    const leader = this.drones[this.candidates[randomInt(this.rng, Math.max(1, this.candidates.length))] ?? -1];
    if (!leader) return;
    const wing = this.candidates.map((index) => this.drones[index]!).sort((a, b) => Math.hypot(a.x - leader.x, a.z - leader.z) - Math.hypot(b.x - leader.x, b.z - leader.z)).slice(0, this.design.group);
    wing.forEach((drone, index) => {
      drone.state = flank ? 'flank' : 'dive';
      drone.side = leader.x >= 0 ? 1 : -1;
      drone.leg = 0;
      drone.shots = 0;
      drone.warning = 0;
      // Peel up and outward first: the swoop announces itself before it threatens.
      drone.vx = drone.side * (9 + index * 2);
      drone.vz = -8 + index * 2;
      this.emit({ type: 'dive', x: drone.x, z: drone.z });
    });
  }

  private tickAttack(drone: Drone, dt: number, player: PlayerSim, projectiles: ProjectilePool): void {
    drone.previousX = drone.x;
    drone.previousZ = drone.z;
    let targetX = drone.slotX;
    let targetZ = drone.slotZ;
    let speed: number = ENEMY.diveSpeed + this.wave * 0.15;
    if (drone.state === 'dive') {
      targetX = drone.z < ENEMY.diveCommitZ ? player.x : drone.x + drone.vx;
      targetZ = WORLD.projectileMaxZ + 4;
      if (drone.shots === 0 && drone.z > ENEMY.diveFireZ) {
        drone.shots = 1;
        this.shoot(projectiles, drone, player.x, ENEMY.lancer.speed, 'aimed');
      }
      if (drone.z > WORLD.projectileMaxZ) {
        drone.x = drone.previousX = drone.slotX;
        drone.z = drone.previousZ = WORLD.projectileMinZ - 6;
        drone.state = 'return';
      }
    } else if (drone.state === 'flank') {
      const across = drone.leg >= 2;
      targetX = drone.side * ENEMY.flankX * (across ? -1 : 1);
      targetZ = drone.leg === 0 ? -20 : ENEMY.flankZ;
      if (Math.hypot(targetX - drone.x, targetZ - drone.z) < 2) drone.leg += 1;
      if (across && drone.shots < 3 && drone.x * drone.side < 11 - drone.shots * 11) {
        drone.shots += 1;
        this.shoot(projectiles, drone, drone.x, ENEMY.mite.speed, 'straight');
      }
      if (drone.leg >= 3) drone.state = 'return';
    } else {
      speed = ENEMY.returnSpeed;
      if (Math.hypot(targetX - drone.x, targetZ - drone.z) < speed * dt * 2) {
        drone.state = 'march';
        drone.x = drone.previousX = drone.slotX;
        drone.z = drone.previousZ = drone.slotZ;
        return;
      }
    }
    const distance = Math.hypot(targetX - drone.x, targetZ - drone.z) || 1;
    const wantX = (targetX - drone.x) / distance * speed;
    const wantZ = (targetZ - drone.z) / distance * speed;
    const deltaX = wantX - drone.vx;
    const deltaZ = wantZ - drone.vz;
    const delta = Math.hypot(deltaX, deltaZ) || 1;
    const turn = Math.min(1, ENEMY.diveAcceleration * (drone.state === 'return' ? 3 : 1) * dt / delta);
    drone.vx += deltaX * turn;
    drone.vz += deltaZ * turn;
    drone.x += drone.vx * dt;
    drone.z += drone.vz * dt;
  }

  private tickVolley(dt: number, projectiles: ProjectilePool): void {
    if (this.design.volley === 0) return;
    if (this.volleyRank < 0) {
      this.volleyTimer -= dt * this.fireMultiplier;
      if (this.volleyTimer > ENEMY.volleyWarning) return;
      this.volleyRank = this.fullestRank();
      this.volleyGap = randomInt(this.rng, WORLD.columns - ENEMY.volleyGap + 1);
      for (const drone of this.drones) if (this.inVolley(drone)) drone.warning = ENEMY.volleyWarning;
      return;
    }
    this.volleyTimer -= dt;
    for (const drone of this.drones) if (this.inVolley(drone)) drone.warning = Math.max(0, this.volleyTimer);
    if (this.volleyTimer > 0) return;
    for (const drone of this.drones) if (this.inVolley(drone)) this.shoot(projectiles, drone, drone.x, ENEMY.mite.speed, 'straight');
    this.volleyRank = -1;
    this.volleyTimer = this.design.volley;
  }

  private inVolley(drone: Drone): boolean {
    return drone.active && drone.state === 'march' && drone.rank === this.volleyRank && drone.type !== 'Reaper'
      && (drone.column < this.volleyGap || drone.column >= this.volleyGap + ENEMY.volleyGap);
  }

  private fullestRank(): number {
    let best = 0;
    let most = 0;
    for (let rank = 0; rank < this.design.layout.length; rank += 1) {
      let count = 0;
      for (const drone of this.drones) if (drone.active && drone.state === 'march' && drone.rank === rank) count += 1;
      if (count > most) {
        most = count;
        best = rank;
      }
    }
    return best;
  }

  private tickReaper(drone: Drone, dt: number, player: PlayerSim, projectiles: ProjectilePool): void {
    drone.dodgeTimer = Math.max(0, drone.dodgeTimer - dt);
    if (drone.dodgeTimer === 0 && drone.warning === 0) {
      for (const shot of projectiles.items) {
        // It cannot read missiles or the lance: those are the answer to it.
        if (!shot.active || shot.owner !== 'player' || shot.kind === 'missile' || shot.kind === 'lance') continue;
        if (Math.abs(shot.x - drone.x) > 1.5 || shot.z < drone.z || shot.z - drone.z > 11) continue;
        drone.dodgeTarget = drone.dodgeTarget !== 0 ? 0 : (shot.x > drone.x ? -1 : 1) * ENEMY.dodgeDistance;
        drone.dodgeTimer = ENEMY.dodgeCooldown;
        break;
      }
    }
    const move = Math.max(-ENEMY.dodgeSpeed * dt, Math.min(ENEMY.dodgeSpeed * dt, drone.dodgeTarget - drone.dodge));
    drone.dodge += move;
    drone.x += move;
    drone.previousX += move;
    if (drone.warning > 0) {
      drone.warning = Math.max(0, drone.warning - dt);
      if (drone.warning > ENEMY.snipeLock) drone.aimX = player.x;
      if (drone.warning === 0) this.shoot(projectiles, drone, drone.aimX, ENEMY.reaper.speed, 'snipe');
      return;
    }
    drone.snipeTimer -= dt * this.fireMultiplier;
    if (drone.snipeTimer > 0) return;
    drone.snipeTimer = randomRange(this.rng, ENEMY.snipeMinDelay, ENEMY.snipeMaxDelay);
    drone.warning = ENEMY.snipeWarning;
    drone.aimX = player.x;
    this.emit({ type: 'snipeWarning', x: drone.x, z: drone.z, duration: ENEMY.snipeWarning });
  }

  private updateWards(): void {
    for (const drone of this.drones) {
      if (!drone.active) continue;
      let warded = false;
      if (drone.type !== 'Warder' && drone.state === 'march') {
        for (const warder of this.drones) {
          if (warder.active && warder.type === 'Warder' && Math.hypot(warder.x - drone.x, warder.z - drone.z) <= ENEMY.wardRadius) {
            warded = true;
            break;
          }
        }
      }
      if (warded && !drone.warded) drone.ward = ENEMY.wardStrength;
      else if (!warded) drone.ward = 0;
      drone.warded = warded;
    }
  }

  private shoot(projectiles: ProjectilePool, drone: Drone, targetX: number, speed: number, kind: ProjectileKind): boolean {
    const limit = kind === 'snipe' ? Math.PI / 3 : ENEMY.aimedMaxAngle;
    const angle = Math.max(-limit, Math.min(limit, Math.atan2(targetX - drone.x, WORLD.playerZ - drone.z)));
    const shot = projectiles.spawnEnemy(drone.x, drone.z + 0.8, Math.sin(angle) * speed, Math.cos(angle) * speed, kind);
    if (shot) this.emit({ type: 'enemyShot', x: shot.x, z: shot.z, kind });
    return Boolean(shot);
  }

  private pickFiringColumn(): number {
    this.candidates.length = 0;
    for (let column = 0; column < WORLD.columns; column += 1) if (this.frontmostInColumn(column)) this.candidates.push(column);
    return this.candidates.length === 0 ? -1 : this.candidates[randomInt(this.rng, this.candidates.length)]!;
  }

  fireNow(player: PlayerSim, projectiles: ProjectilePool): boolean {
    if (projectiles.count('enemy') >= this.boltCap) return false;
    const column = this.nextFiringColumn >= 0 && this.frontmostInColumn(this.nextFiringColumn) ? this.nextFiringColumn : this.pickFiringColumn();
    const drone = this.frontmostInColumn(column);
    if (!drone) return false;
    this.nextFiringColumn = -1;
    if (drone.type === 'Lancer') return this.shoot(projectiles, drone, player.x + player.vx * ENEMY.aimedPrediction, ENEMY.lancer.speed, 'aimed');
    return this.shoot(projectiles, drone, drone.x, drone.type === 'Bulwark' ? ENEMY.bulwark.speed : ENEMY.mite.speed, 'straight');
  }

  /** Reapers never take part in ordinary fire: their snipe is always announced. */
  frontmostInColumn(column: number): Drone | undefined {
    let frontmost: Drone | undefined;
    for (const drone of this.drones) {
      if (drone.active && drone.state === 'march' && drone.type !== 'Reaper' && drone.column === column && (!frontmost || drone.z > frontmost.z)) frontmost = drone;
    }
    return frontmost;
  }

  // ---- Herald

  private tickHerald(dt: number): void {
    const herald = this.herald;
    if (herald.active) {
      herald.previousX = herald.x;
      herald.x += herald.direction * ENEMY.herald.speed * dt;
      if (Math.abs(herald.x) > ENEMY.heraldDespawnX) this.stopHerald();
      return;
    }
    if (this.alive < ENEMY.heraldMinAlive) return;
    this.heraldTimer -= dt;
    if (this.heraldTimer > 0) return;
    herald.active = true;
    herald.direction = this.rng() < 0.5 ? 1 : -1;
    herald.x = herald.previousX = -herald.direction * ENEMY.heraldDespawnX;
    herald.z = this.rearmostZ() - ENEMY.heraldRearOffset;
    herald.score = ENEMY.herald.scores[randomInt(this.rng, ENEMY.herald.scores.length)]!;
    this.heraldTimer = randomRange(this.rng, ENEMY.heraldMinDelay, ENEMY.heraldMaxDelay);
    this.emit({ type: 'heraldSpawn', x: herald.x, z: herald.z });
  }

  private stopHerald(): void {
    this.herald.active = false;
    this.emit({ type: 'heraldStop' });
  }

  // ---- Damage

  resolvePlayerShots(projectiles: ProjectilePool): void {
    for (const projectile of projectiles.items) {
      if (!projectile.active || projectile.owner !== 'player') continue;
      // A piercing shot can pass through several drones in one tick.
      for (let guard = 0; projectile.active && guard < 12; guard += 1) {
        const hit = this.firstHit(projectile);
        if (!hit) break;
        projectiles.strike(projectile, hit.id);
        if (projectile.kind === 'missile') {
          this.blast(projectile.x, hit.z, projectile);
          projectile.active = false;
          break;
        }
        const killed = this.damage(hit, projectile.damage);
        if (projectile.pierceRemaining >= 99) continue;
        if (killed && projectile.pierceRemaining > 0) projectile.pierceRemaining -= 1;
        else projectile.active = false;
      }
      if (projectile.active) this.resolveHeraldShot(projectile);
    }
  }

  private blast(x: number, z: number, projectile: Projectile): void {
    this.emit({ type: 'missileBlast', x, z, radius: projectile.blast });
    for (const drone of this.drones) if (drone.active && Math.hypot(drone.x - x, drone.z - z) <= projectile.blast) this.damage(drone, projectile.damage);
  }

  private firstHit(projectile: Projectile): Drone | undefined {
    let hit: Drone | undefined;
    let earliest = Infinity;
    const reach = Math.abs(projectile.z - projectile.previousZ) + projectile.length + 2.5;
    for (const drone of this.drones) {
      if (!drone.active || projectile.struck.includes(drone.id) || Math.abs(drone.x - projectile.x) > 4 || Math.abs(drone.z - projectile.z) > reach) continue;
      const time = sweptHitTime(projectile.previousX, projectile.previousZ, projectile.x, projectile.z, projectile.radius, projectile.length, this.hitbox(drone));
      if (time !== undefined && time < earliest) {
        earliest = time;
        hit = drone;
      }
    }
    return hit;
  }

  /** Applies damage through the ward first. Returns true if the drone died. */
  damage(drone: Drone, amount: number): boolean {
    let left = amount;
    if (drone.ward > 0) {
      const absorbed = Math.min(drone.ward, left);
      drone.ward -= absorbed;
      drone.wardTimer = ENEMY.wardRegrow;
      left -= absorbed;
      this.emit({ type: 'wardHit', x: drone.x, z: drone.z });
      if (left <= 0) return false;
    }
    drone.hp -= left;
    drone.flash = ENEMY.flashDuration;
    if (drone.hp > 0.001) {
      this.emit({ type: 'hit', x: drone.x, z: drone.z, drone: drone.type, remaining: drone.hp / droneHp(drone.type) });
      return false;
    }
    this.kill(drone);
    return true;
  }

  kill(drone: Drone): void {
    const { x, z } = drone;
    drone.active = false;
    this.alive -= 1;
    if (!drone.child) this.countedAlive -= 1;
    this.emit({ type: 'kill', x: drone.x, z: drone.z, drone: drone.type, id: drone.id });
    const warder = drone.type === 'Warder';
    if (drone.type === 'Splitter') {
      const { slotX, slotZ, column, rank, state } = drone; // the pool may hand this same object to a child
      for (const side of [-1, 1]) {
        const offset = side * ENEMY.splitterChildOffset;
        const child = this.activate('Mite', column, rank, x + offset, z, true);
        // Killed mid-dive: the halves still belong to the grid and fly back to the parent's slot.
        if (child && state !== 'march') Object.assign(child, { state: 'return', slotX: slotX + offset, slotZ, vx: side * 8 });
      }
    }
    if (warder) this.updateWards();
    if (this.arcs) this.arc(x, z);
  }

  private arc(x: number, z: number): void {
    let nearest: Drone | undefined;
    let best: number = ENEMY.arcRadius;
    for (const drone of this.drones) {
      if (!drone.active || drone.child) continue;
      const distance = Math.hypot(drone.x - x, drone.z - z);
      if (distance < best) {
        best = distance;
        nearest = drone;
      }
    }
    // Half a point: an arc can finish something already wounded and carry on, but not unzip a fresh grid.
    if (nearest) this.damage(nearest, ENEMY.arcDamage);
  }

  private resolveHeraldShot(projectile: Projectile): void {
    if (!this.herald.active) return;
    this.heraldBox.x = this.herald.x;
    this.heraldBox.z = this.herald.z;
    if (sweptHitTime(projectile.previousX, projectile.previousZ, projectile.x, projectile.z, projectile.radius, projectile.length, this.heraldBox) === undefined) return;
    this.emit({ type: 'heraldKill', x: this.herald.x, z: this.herald.z, score: this.herald.score });
    this.stopHerald();
    if (projectile.pierceRemaining < 99) projectile.active = false;
  }

  /** The returned object is reused by the next call. */
  hitbox(drone: Drone): Hitbox {
    if (drone.type === 'Lancer') {
      this.capsule.x = drone.x;
      this.capsule.z = drone.z;
      return this.capsule;
    }
    this.circle.x = drone.x;
    this.circle.z = drone.z;
    this.circle.radius = (ENEMY[droneKey(drone.type)] as { radius: number }).radius;
    return this.circle;
  }

  activate(type: DroneClass, column: number, rank: number, x: number, z: number, child: boolean): Drone | undefined {
    const drone = this.drones.find((candidate) => !candidate.active);
    if (!drone) return undefined;
    Object.assign(drone, {
      active: true, type, column, rank, x, z, previousX: x, previousZ: z, slotX: x, slotZ: z, hp: droneHp(type), flash: 0, child, state: 'march',
      warning: 0, warded: false, ward: 0, dodge: 0, dodgeTarget: 0, dodgeTimer: 0, shots: 0, vx: 0, vz: 0,
      snipeTimer: type === 'Reaper' ? randomRange(this.rng, ENEMY.snipeMinDelay / 2, ENEMY.snipeMaxDelay) : 0,
    });
    this.alive += 1;
    if (!child) this.countedAlive += 1;
    return drone;
  }

  rearmostZ(): number {
    let z = Infinity;
    for (const drone of this.drones) if (drone.active) z = Math.min(z, drone.slotZ);
    return z;
  }

  frontmostZ(): number {
    let z: number = WORLD.projectileMinZ;
    for (const drone of this.drones) if (drone.active && drone.state === 'march') z = Math.max(z, drone.z);
    return z;
  }
}
