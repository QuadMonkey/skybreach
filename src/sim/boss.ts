import { BOSS, ENEMY, SHIPS, WORLD } from '../config';
import { randomInt, randomRange, type Rng } from '../rng';
import type { BunkerGrid } from './bunkers';
import { segmentBoxTime, sweptHitTime, type CircleHitbox } from './collisions';
import type { BossId, Emit } from './events';
import { createDrone, type Drone } from './formation';
import type { PlayerSim } from './player';
import type { ProjectilePool } from './projectiles';
import type { ProjectileKind } from './types';

type Pattern =
  | { kind: 'mites'; every: number }
  | { kind: 'beam'; every: number }
  | { kind: 'fan'; every: number; count: number; spread: number }
  | { kind: 'curtain'; every: number; count: number } // a wide arc with a hole in it
  | { kind: 'spiral'; every: number; count: number }
  | { kind: 'burst'; every: number; count: number } // aimed
  | { kind: 'lanes'; every: number; count: number; fire: boolean };

interface Phase {
  weak: number;
  patterns: readonly Pattern[];
}

export interface BossDesign {
  id: BossId;
  name: string;
  hint: string;
  width: number;
  depth: number;
  /** Health relative to other bosses, for one that is hard to hit. */
  toughness?: number;
  move: 'sway' | 'hover' | 'pendulum';
  weak: readonly { x: number; z: number; r: number }[];
  phases: readonly Phase[];
}

/** One boss per arena. Offsets match the pivots in art/bosses.py (three.js z = -Blender y). */
export const BOSSES: readonly BossDesign[] = [
  {
    id: 'carrier', name: 'The Carrier', hint: 'Hit the glowing weak spot. Hide behind a bunker or dash when the beam sweeps.', width: 17, depth: 5, move: 'sway',
    weak: [{ x: -6, z: 2, r: 1.5 }, { x: 6, z: 2, r: 1.5 }, { x: 0, z: 2.4, r: 1.5 }],
    phases: [
      { weak: 0, patterns: [{ kind: 'mites', every: 6 }, { kind: 'fan', every: 3, count: 3, spread: 24 }] },
      { weak: 1, patterns: [{ kind: 'mites', every: 6 }, { kind: 'beam', every: 8 }, { kind: 'burst', every: 4, count: 2 }] },
      { weak: 2, patterns: [{ kind: 'mites', every: 7 }, { kind: 'beam', every: 9 }, { kind: 'fan', every: 2.2, count: 5, spread: 40 }] },
    ],
  },
  {
    id: 'eye', name: 'The Eye', hint: 'A turning ring guards it. Fire when the gap faces you.', width: 6, depth: 4, toughness: 0.7, move: 'hover',
    weak: [{ x: 0, z: 1, r: 1.7 }],
    phases: [
      { weak: 0, patterns: [{ kind: 'curtain', every: 3.4, count: 11 }] },
      { weak: 0, patterns: [{ kind: 'curtain', every: 4, count: 13 }, { kind: 'spiral', every: 6, count: 16 }] },
      { weak: 0, patterns: [{ kind: 'curtain', every: 3, count: 13 }, { kind: 'spiral', every: 5, count: 22 }, { kind: 'mites', every: 7 }] },
    ],
  },
  {
    id: 'scorcher', name: 'The Scorcher', hint: 'It leaves fire where it strikes. Stay out of the burning lanes.', width: 8, depth: 4, move: 'pendulum',
    weak: [{ x: 0, z: 1.6, r: 1.6 }, { x: -3, z: 1, r: 1.3 }, { x: 3, z: 1, r: 1.3 }],
    phases: [
      { weak: 1, patterns: [{ kind: 'lanes', every: 4, count: 2, fire: true }, { kind: 'fan', every: 2.8, count: 3, spread: 30 }] },
      { weak: 2, patterns: [{ kind: 'lanes', every: 4, count: 3, fire: true }, { kind: 'burst', every: 3, count: 3 }] },
      { weak: 0, patterns: [{ kind: 'lanes', every: 3.4, count: 3, fire: true }, { kind: 'curtain', every: 3.6, count: 11 }, { kind: 'mites', every: 8 }] },
    ],
  },
  {
    id: 'stormbringer', name: 'The Stormbringer', hint: 'When a lane glows, lightning is about to strike it.', width: 19, depth: 5, move: 'sway',
    weak: [{ x: -6.5, z: 2, r: 1.5 }, { x: 6.5, z: 2, r: 1.5 }, { x: 0, z: 2.4, r: 1.6 }],
    phases: [
      { weak: 0, patterns: [{ kind: 'lanes', every: 2.8, count: 4, fire: false }, { kind: 'burst', every: 3.6, count: 2 }] },
      { weak: 1, patterns: [{ kind: 'lanes', every: 2.6, count: 5, fire: false }, { kind: 'fan', every: 2.6, count: 5, spread: 44 }] },
      { weak: 2, patterns: [{ kind: 'lanes', every: 2.3, count: 6, fire: false }, { kind: 'spiral', every: 5, count: 18 }, { kind: 'beam', every: 10 }] },
    ],
  },
  {
    id: 'overlord', name: 'The Overlord', hint: 'It leads the invasion. Destroy both claws, then its core.', width: 10, depth: 5, move: 'sway',
    weak: [{ x: -6.5, z: 2, r: 1.6 }, { x: 6.5, z: 2, r: 1.6 }, { x: 0, z: 2.2, r: 1.7 }],
    phases: [
      { weak: 0, patterns: [{ kind: 'curtain', every: 3.4, count: 13 }, { kind: 'burst', every: 3, count: 3 }] },
      { weak: 1, patterns: [{ kind: 'lanes', every: 3, count: 5, fire: false }, { kind: 'mites', every: 6 }, { kind: 'fan', every: 2.6, count: 5, spread: 40 }] },
      { weak: 2, patterns: [{ kind: 'beam', every: 8 }, { kind: 'lanes', every: 4.5, count: 3, fire: true }, { kind: 'spiral', every: 6, count: 20 }] },
      { weak: 2, patterns: [{ kind: 'curtain', every: 2.8, count: 13 }, { kind: 'lanes', every: 3, count: 5, fire: false }, { kind: 'beam', every: 9 }, { kind: 'mites', every: 8 }] },
    ],
  },
];

export interface Lane {
  active: boolean;
  x: number;
  warning: number;
  strike: number;
  fire: boolean;
}

const BOSS_ID = -100;

export class BossSim {
  readonly design: BossDesign;
  x = 0;
  z: number = BOSS.z;
  phase = 0;
  readonly hp: number[];
  readonly maxHp: number;
  flash = 0;
  elapsed = 0;
  destroyed = false;
  finished = false;
  deathElapsed = 0;
  playerHit = false;
  /** Angle of the gap in the Eye's ring, 0 = facing the player. */
  ringAngle = 0;
  beamWarning = 0;
  beamActive = false;
  beamX = 0;
  readonly lanes: Lane[] = [];
  readonly mites: Drone[] = [];
  private explosions = 0;
  private beamElapsed = 0;
  private beamDirection = 1;
  private timers: number[] = [];
  private spiralLeft = 0;
  private spiralTimer = 0;
  private spiralAngle = 0;
  private spiralTurn = 1;
  private burstLeft = 0;
  private burstTimer = 0;
  private readonly target: CircleHitbox = { shape: 'circle', x: 0, z: 0, radius: 1 };

  constructor(readonly arenaIndex: number, private readonly rng: Rng, private readonly fireMultiplier = 1, private readonly emit: Emit = () => {}) {
    this.design = BOSSES[arenaIndex]!;
    this.maxHp = Math.round((BOSS.baseHp + BOSS.hpPerArena * arenaIndex) * (this.design.toughness ?? 1));
    this.hp = this.design.phases.map(() => this.maxHp);
    for (let id = 0; id < BOSS.mitePool; id += 1) this.mites.push(createDrone(1000 + id));
    for (let index = 0; index < BOSS.lanePool; index += 1) this.lanes.push({ active: false, x: 0, warning: 0, strike: 0, fire: false });
    this.startPhase();
  }

  private startPhase(): void {
    this.timers = (this.design.phases[this.phase]?.patterns ?? []).map((pattern, index) => Math.min(pattern.every, 1.6 + index * 1.7));
    this.spiralLeft = this.burstLeft = 0;
  }

  get exposed(): number | undefined { return this.destroyed ? undefined : this.design.phases[this.phase]?.weak; }
  /** How the fight is going, 0..1; drives music and damage effects. */
  get progress(): number { return Math.min(1, (this.phase + 1 - (this.hp[this.phase] ?? 0) / this.maxHp) / this.hp.length); }

  /** The Overlord's hands move on their own; every other weak point is fixed to the hull. */
  weakX(index: number): number {
    const claws = this.design.id === 'overlord' && index < 2;
    return this.x + this.design.weak[index]!.x + (claws ? Math.sin(this.elapsed * 0.9 + index * 2.4) * 2 : 0);
  }

  weakZ(index: number): number {
    const claws = this.design.id === 'overlord' && index < 2;
    return this.z + this.design.weak[index]!.z + (claws ? Math.max(0, Math.sin(this.elapsed * 0.7 + index * Math.PI)) * 4 : 0);
  }

  /** The Eye's ring lets a shot in only through its gap. */
  ringBlocks(x: number): boolean {
    if (this.design.id !== 'eye') return false;
    const dx = x - this.x;
    if (Math.abs(dx) >= BOSS.ringRadius) return false;
    const angle = Math.atan2(dx, Math.sqrt(BOSS.ringRadius ** 2 - dx * dx));
    const difference = Math.atan2(Math.sin(angle - this.ringAngle), Math.cos(angle - this.ringAngle));
    return Math.abs(difference) > BOSS.ringGap;
  }

  tick(dt: number, player: PlayerSim, projectiles: ProjectilePool, bunkers: BunkerGrid): void {
    if (this.finished) return;
    this.flash = Math.max(0, this.flash - dt);
    if (this.destroyed) {
      this.tickDeath(dt);
      return;
    }
    this.elapsed += dt;
    this.move();
    this.tickMites(dt);
    this.tickBeam(dt, player, bunkers);
    this.tickLanes(dt, player);
    this.tickStreams(dt, player, projectiles);
    this.design.phases[this.phase]!.patterns.forEach((pattern, index) => {
      this.timers[index]! -= dt * this.fireMultiplier;
      if (this.timers[index]! > 0) return;
      this.timers[index]! += pattern.every;
      this.attack(pattern, player, projectiles);
    });
  }

  private move(): void {
    const t = this.elapsed;
    const ease = Math.min(1, t / 3);
    if (this.design.move === 'pendulum') {
      this.x = 11.5 * Math.sin(t * 0.85) * ease;
      this.z = BOSS.z - 3 + 9 * Math.cos(t * 0.85) ** 2 * ease;
    } else {
      this.x = (this.design.move === 'sway' ? 7.5 : 4) * Math.sin(t * 0.75) * ease;
      this.z = BOSS.z + Math.sin(t * 0.5) * 1.2;
    }
    // The gap swings across the front, faster as the fight goes on.
    this.ringAngle = Math.sin(t * (0.9 + this.phase * 0.25)) * 1.2;
  }

  private attack(pattern: Pattern, player: PlayerSim, projectiles: ProjectilePool): void {
    const degrees = Math.PI / 180;
    if (pattern.kind === 'mites') this.spawnMites();
    else if (pattern.kind === 'beam') this.startBeam(player);
    else if (pattern.kind === 'lanes') this.startLanes(pattern.count, pattern.fire, player);
    else if (pattern.kind === 'spiral') {
      this.spiralLeft = pattern.count;
      this.spiralTimer = 0;
      this.spiralTurn = this.rng() < 0.5 ? 1 : -1;
      this.spiralAngle = -this.spiralTurn * 55 * degrees;
    } else if (pattern.kind === 'burst') {
      this.burstLeft = pattern.count;
      this.burstTimer = 0;
    } else if (pattern.kind === 'fan') {
      for (let index = 0; index < pattern.count; index += 1) this.shoot(projectiles, (index / (pattern.count - 1) - 0.5) * pattern.spread * degrees, BOSS.boltSpeed, 'fan');
      this.emit({ type: 'enemyShot', x: this.x, z: this.z, kind: 'fan' });
    } else {
      const hole = 2 + randomInt(this.rng, pattern.count - 5);
      for (let index = 0; index < pattern.count; index += 1) {
        if (index === hole || index === hole + 1) continue;
        this.shoot(projectiles, (index / (pattern.count - 1) - 0.5) * 96 * degrees, BOSS.boltSpeed * 0.85, 'fan');
      }
      this.emit({ type: 'enemyShot', x: this.x, z: this.z, kind: 'fan' });
    }
  }

  private shoot(projectiles: ProjectilePool, angle: number, speed: number, kind: ProjectileKind): void {
    projectiles.spawnEnemy(this.x, this.z + 2.4, Math.sin(angle) * speed, Math.cos(angle) * speed, kind);
  }

  private tickStreams(dt: number, player: PlayerSim, projectiles: ProjectilePool): void {
    if (this.spiralLeft > 0 && (this.spiralTimer -= dt) <= 0) {
      this.spiralTimer += 0.11;
      this.spiralLeft -= 1;
      this.shoot(projectiles, this.spiralAngle, BOSS.boltSpeed, 'fan');
      this.spiralAngle += this.spiralTurn * 0.125;
      this.emit({ type: 'enemyShot', x: this.x, z: this.z, kind: 'fan' });
    }
    if (this.burstLeft > 0 && (this.burstTimer -= dt) <= 0) {
      this.burstTimer += 0.22;
      this.burstLeft -= 1;
      this.shoot(projectiles, Math.atan2(player.x - this.x, WORLD.playerZ - this.z), ENEMY.lancer.speed, 'aimed');
      this.emit({ type: 'enemyShot', x: this.x, z: this.z, kind: 'aimed' });
    }
  }

  private spawnMites(): void {
    for (const side of [-1, 1]) {
      const mite = this.mites.find((candidate) => !candidate.active);
      if (!mite) return;
      mite.active = true;
      mite.state = 'dive'; // off the grid: drawn at its exact position
      mite.hp = ENEMY.mite.hp;
      mite.x = mite.previousX = this.x + side * Math.min(6, this.design.width / 2);
      mite.z = mite.previousZ = this.z + 2;
    }
  }

  private tickMites(dt: number): void {
    for (const mite of this.mites) {
      if (!mite.active) continue;
      mite.previousZ = mite.z;
      mite.z += ENEMY.bossMiteDescentSpeed * dt;
      if (mite.z < WORLD.gameOverZ) continue;
      mite.active = false;
      this.playerHit = true;
      this.emit({ type: 'bossExplosion', x: mite.x, z: mite.z }); // it got through: no kill credit
    }
  }

  // ---- Beam and lanes

  private startBeam(player: PlayerSim): void {
    if (this.beamWarning > 0 || this.beamActive) return;
    // Starts on the far side from the player, so there is always time to reach cover.
    this.beamDirection = player.x > 0 ? 1 : -1;
    this.beamX = -this.beamDirection * BOSS.beamReach;
    this.beamWarning = BOSS.beamTelegraph;
    this.emit({ type: 'beamWarning', x: this.beamX, z: this.z, duration: BOSS.beamTelegraph });
  }

  private tickBeam(dt: number, player: PlayerSim, bunkers: BunkerGrid): void {
    if (this.beamWarning > 0) {
      this.beamWarning = Math.max(0, this.beamWarning - dt);
      if (this.beamWarning === 0) {
        this.beamActive = true;
        this.beamElapsed = 0;
        this.emit({ type: 'beamStart', x: this.beamX, z: this.z, duration: BOSS.beamDuration });
      }
      return;
    }
    if (!this.beamActive) return;
    this.beamElapsed += dt;
    this.beamX = this.beamDirection * BOSS.beamReach * (2 * Math.min(1, this.beamElapsed / BOSS.beamDuration) - 1);
    let blocked = false;
    for (const cell of bunkers.cells) {
      if (!cell.active || Math.abs(cell.x - this.beamX) > BOSS.beamWidth / 2) continue;
      blocked = true;
      cell.hp -= dt * 9; // a sweep scorches cover, a second sweep breaks it
      if (cell.hp > 0) continue;
      cell.active = false;
      cell.scale = 0;
      this.emit({ type: 'bunkerHit', x: cell.x, z: cell.z, removed: 1, owner: 'enemy' });
    }
    if (!blocked && Math.abs(player.x - this.beamX) <= (BOSS.beamWidth + SHIPS[player.ship].hitboxWidth) / 2) this.playerHit = true;
    if (this.beamElapsed >= BOSS.beamDuration) this.beamActive = false;
  }

  private startLanes(count: number, fire: boolean, player: PlayerSim): void {
    const slots = Math.floor((WORLD.playerMaxX - WORLD.playerMinX) / BOSS.laneWidth);
    const chosen = new Set<number>();
    // The first lane always targets the player; at least a third of the field stays safe.
    chosen.add(Math.min(slots - 1, Math.floor((player.x - WORLD.playerMinX) / BOSS.laneWidth)));
    while (chosen.size < Math.min(count, slots - 4)) chosen.add(randomInt(this.rng, slots));
    for (const slot of chosen) {
      const lane = this.lanes.find((candidate) => !candidate.active);
      if (!lane) return;
      lane.active = true;
      lane.x = WORLD.playerMinX + (slot + 0.5) * BOSS.laneWidth;
      lane.warning = BOSS.laneWarning;
      lane.strike = fire ? BOSS.laneBurn : BOSS.laneStrike;
      lane.fire = fire;
      this.emit({ type: 'laneWarning', x: lane.x, z: WORLD.playerZ, duration: BOSS.laneWarning, fire });
    }
  }

  private tickLanes(dt: number, player: PlayerSim): void {
    for (const lane of this.lanes) {
      if (!lane.active) continue;
      if (lane.warning > 0) {
        lane.warning -= dt;
        if (lane.warning <= 0) this.emit({ type: 'laneStrike', x: lane.x, z: WORLD.playerZ, fire: lane.fire });
        continue;
      }
      lane.strike -= dt;
      // Forgiving edges: only the middle of the ship counts.
      if (Math.abs(player.x - lane.x) < BOSS.laneWidth / 2 + 0.3) this.playerHit = true;
      if (lane.strike <= 0) lane.active = false;
    }
  }

  clearHazards(): void {
    for (const lane of this.lanes) lane.active = false;
    for (const mite of this.mites) mite.active = false;
    this.beamActive = false;
    this.beamWarning = 0;
    this.spiralLeft = this.burstLeft = 0;
    this.playerHit = false;
  }

  // ---- Damage

  resolvePlayerShots(projectiles: ProjectilePool): void {
    for (const shot of projectiles.items) {
      if (!shot.active || shot.owner !== 'player' || this.destroyed) continue;
      for (const mite of this.mites) {
        if (!mite.active || !this.sweep(shot, mite.x, mite.z, ENEMY.mite.radius)) continue;
        mite.active = false;
        projectiles.strike(shot, mite.id);
        this.emit({ type: 'kill', x: mite.x, z: mite.z, drone: 'Mite', id: mite.id });
        if (shot.pierceRemaining > 0) shot.pierceRemaining -= shot.pierceRemaining >= 99 ? 0 : 1;
        else shot.active = false;
        break;
      }
      const weak = this.exposed;
      if (!shot.active || weak === undefined ) continue;
      if (this.design.id === 'eye' && this.ringBlocks(shot.x) && Math.abs(shot.x - this.x) < BOSS.ringRadius) {
        const wall = this.z + Math.sqrt(BOSS.ringRadius ** 2 - (shot.x - this.x) ** 2);
        if (shot.z <= wall && shot.previousZ >= wall - 1.2) {
          this.absorb(shot);
          continue;
        }
      }
      const point = this.design.weak[weak]!;
      const hitWeak = this.sweep(shot, this.weakX(weak), this.weakZ(weak), point.r);
      const hitHull = segmentBoxTime(shot.previousX, shot.previousZ, shot.x, shot.z, this.x, this.z, this.design.width, this.design.depth, shot.radius) !== undefined;
      if (hitWeak) {
        projectiles.strike(shot, BOSS_ID);
        if (shot.kind === 'missile') this.emit({ type: 'missileBlast', x: shot.x, z: shot.z, radius: shot.blast });
        this.damage(shot.damage * (shot.kind === 'missile' ? 2 : 1), shot.x);
        shot.active = false;
      } else if (hitHull) this.absorb(shot);
    }
  }

  private absorb(shot: { x: number; z: number; active: boolean }): void {
    shot.active = false;
    this.emit({ type: 'bossAbsorb', x: shot.x, z: shot.z });
  }

  private sweep(shot: { previousX: number; previousZ: number; x: number; z: number; radius: number; length: number }, x: number, z: number, radius: number): boolean {
    this.target.x = x;
    this.target.z = z;
    this.target.radius = radius;
    return sweptHitTime(shot.previousX, shot.previousZ, shot.x, shot.z, shot.radius, shot.length, this.target) !== undefined;
  }

  damage(amount: number, x = this.x): void {
    if (this.destroyed) return;
    this.hp[this.phase] = Math.max(0, this.hp[this.phase]! - amount);
    this.flash = ENEMY.flashDuration;
    const weak = this.design.phases[this.phase]!.weak;
    const z = this.weakZ(weak);
    this.emit({ type: 'bossHit', x, z, remaining: this.hp[this.phase]! / this.maxHp });
    if (this.hp[this.phase]! > 0) return;
    this.phase += 1;
    this.clearHazards();
    if (this.phase < this.hp.length) {
      this.emit({ type: 'bossPhase', x: this.weakX(weak), z, phase: this.phase });
      this.startPhase();
    } else {
      this.destroyed = true;
      this.emit({ type: 'bossDeath', x: this.x, z: this.z, boss: this.design.id });
    }
  }

  private tickDeath(dt: number): void {
    this.deathElapsed += dt;
    // Explosions quicken toward the end.
    while (this.explosions < BOSS.deathExplosions && this.deathElapsed >= BOSS.deathDuration * 0.92 * Math.sqrt(this.explosions / BOSS.deathExplosions)) {
      this.explosions += 1;
      this.emit({ type: 'bossExplosion', x: this.x + randomRange(this.rng, -0.5, 0.5) * this.design.width, z: this.z + randomRange(this.rng, -0.5, 0.5) * this.design.depth });
    }
    if (this.deathElapsed < BOSS.deathDuration) return;
    this.finished = true;
    this.emit({ type: 'bossFinished', x: this.x, z: this.z });
  }

  consumePlayerHit(): boolean {
    const hit = this.playerHit;
    this.playerHit = false;
    return hit;
  }
}
