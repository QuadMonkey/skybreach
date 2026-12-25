// One-shot recipes: everything that bursts, sparks or flashes and then dies on its own.
import * as THREE from 'three';
import { COLORS, WORLD } from '../../config';
import type { DroneClass } from '../../sim/formation';
import { Particles, Shards, type Particle } from './particles';
import { Shape } from './quads';

const Y = WORLD.planeY;
const TAU = Math.PI * 2;
export const rand = (min: number, max: number): number => min + Math.random() * (max - min);

export const tint = (hex: string): THREE.Color => new THREE.Color(hex);
export const WHITE = tint('#ffffff');
export const HOT = tint('#ffe2b8');
export const EMBER = tint('#ff8a30');
export const GOLD = tint('#ffc633');
export const WARD = tint('#8fc4ff');
export const DUST = tint('#8d877c');
const STEEL = tint('#20242b');
const LACQUER = tint('#0c0a0e');
const BONE = tint('#c9bfa6');
const GILT = tint('#9a6b1c');
const HULL = tint('#9aa0a4');
const HAZARD = tint('#c2571a');
const CLASS_COLOR: Record<DroneClass, THREE.Color> = {
  Mite: tint(COLORS.mite), Lancer: tint(COLORS.lancer), Bulwark: tint(COLORS.bulwark),
  Splitter: tint(COLORS.splitter), Warder: tint(COLORS.warder), Reaper: tint(COLORS.reaper),
};
export const BOSS_COLOR = tint(COLORS.boss);

interface Flash { light: THREE.PointLight; life: number; age: number; peak: number }

export class Explosions {
  readonly particles = new Particles(3200);
  readonly shards = new Shards();
  readonly group = new THREE.Group();
  /** Lower quality emits fewer particles. */
  detail = 1;
  reduceMotion = false;
  private readonly flashes: Flash[] = [];

  constructor() {
    // Always in the scene, dimmed when idle: changing the light count recompiles every shader.
    for (let i = 0; i < 4; i += 1) {
      const light = new THREE.PointLight(0xffffff, 0, 11, 1.6);
      this.group.add(light);
      this.flashes.push({ light, life: 0, age: 0, peak: 0 });
    }
    this.group.add(this.shards.mesh);
  }

  update(dt: number): void {
    for (const f of this.flashes) {
      f.age += dt;
      const t = f.life > 0 ? Math.min(1, f.age / f.life) : 1;
      f.light.intensity = f.peak * (1 - t) * (1 - t);
      if (t === 1) f.life = f.peak = 0;
    }
    this.shards.update(dt);
  }

  clear(): void {
    this.particles.clear();
    this.shards.clear();
    for (const f of this.flashes) f.life = f.peak = f.light.intensity = 0;
  }

  light(x: number, z: number, color: THREE.Color, peak: number, life: number): void {
    let weakest = this.flashes[0]!;
    for (const f of this.flashes) if (f.light.intensity < weakest.light.intensity) weakest = f;
    weakest.light.position.set(x, Y + 1.4, z);
    weakest.light.color.copy(color);
    weakest.peak = this.reduceMotion ? peak * 0.4 : peak;
    weakest.life = life;
    weakest.age = 0;
    weakest.light.intensity = weakest.peak;
  }

  private count(n: number): number { return Math.max(1, Math.round(n * this.detail)); }

  glow(x: number, y: number, z: number, life: number, size0: number, size1: number, color: THREE.Color, intensity: number, core = 0.5): Particle {
    const p = this.particles.spawn(Shape.Glow, x, y, z, life, size0, size1, color, intensity);
    p.param = core;
    return p;
  }

  /** The 1-2 frame white-hot pop that sells a hit. */
  flash(x: number, y: number, z: number, size: number, color = WHITE): void {
    const dim = this.reduceMotion ? 0.35 : 1;
    this.glow(x, y, z, 0.085, size, size * 1.3, color, 5 * dim, 0.9);
    this.particles.spawn(Shape.Star, x, y + 0.2, z, 0.1, size * 2.4, size * 1.6, color, 3 * dim);
  }

  ring(x: number, z: number, from: number, to: number, life: number, color: THREE.Color, intensity: number, thickness = 0.12, delay = 0): Particle {
    const p = this.particles.spawn(Shape.Ring, x, Y, z, life, from, to, color, intensity);
    p.param = thickness;
    p.flat = true;
    p.age = -delay;
    return p;
  }

  fire(x: number, y: number, z: number, life: number, from: number, to: number, color: THREE.Color, delay = 0): Particle {
    const p = this.particles.spawn(Shape.Fire, x, y, z, life, from, to, color, 1);
    p.age = -delay;
    p.spin = rand(-1.2, 1.2);
    p.vy = rand(0.2, 1);
    return p;
  }

  smoke(x: number, y: number, z: number, life: number, from: number, to: number, color: THREE.Color, alpha: number): Particle {
    const p = this.particles.spawn(Shape.Smoke, x, y, z, life, from, to, color, 1);
    p.alpha = alpha;
    p.spin = rand(-1, 1);
    return p;
  }

  /** Streaks stretched along their velocity; `heading` and `cone` restrict them to a fan (radians, 0 = +Z). */
  sparks(x: number, y: number, z: number, n: number, speed: number, life: number, color: THREE.Color, intensity: number, heading = 0, cone = TAU, delay = 0): void {
    for (let i = this.count(n); i > 0; i -= 1) {
      const a = heading + rand(-cone / 2, cone / 2);
      const v = speed * rand(0.35, 1);
      const p = this.particles.spawn(Shape.Spark, x, y, z, life * rand(0.5, 1), 0.085, 0.03, color, intensity);
      p.vx = Math.sin(a) * v;
      p.vz = Math.cos(a) * v;
      p.vy = rand(-0.2, 0.7) * v;
      p.drag = 4;
      p.gravity = -7;
      p.stretch = 0.055;
      p.age = -delay;
    }
  }

  private embers(x: number, z: number, n: number, speed: number, life: number, color: THREE.Color, spread = 0.5): void {
    for (let i = this.count(n); i > 0; i -= 1) {
      const a = rand(0, TAU);
      const v = speed * rand(0.2, 1);
      const p = this.glow(x + rand(-spread, spread), Y + rand(-0.3, 0.6), z + rand(-spread, spread), life * rand(0.4, 1), rand(0.08, 0.17), 0.03, color, 4, 1);
      p.vx = Math.sin(a) * v;
      p.vz = Math.cos(a) * v;
      p.vy = rand(-0.5, 1.5) * v * 0.4;
      p.drag = 1.8;
      p.gravity = -1.6;
    }
  }

  private hull(x: number, z: number, n: number, speed: number, size: number, vx: number, vz: number, glow: THREE.Color, plate = false, long = false): void {
    for (let i = this.count(n); i > 0; i -= 1) {
      const a = rand(0, TAU);
      const v = speed * rand(0.4, 1);
      const material = [LACQUER, LACQUER, BONE, GILT][i & 3]!;
      const s = size * rand(0.7, 1.4);
      this.shards.spawn(x + Math.sin(a) * 0.3, Y, z + Math.cos(a) * 0.3, Math.sin(a) * v + vx * 0.6, rand(-1, 6), Math.cos(a) * v + vz * 0.6,
        s * (long ? 0.4 : 1), s * (plate ? 0.25 : long ? 0.35 : 0.55), s * (long ? 2.6 : 1), material, glow, 1.5, plate ? 1.1 : 0.8);
    }
  }

  private fireball(x: number, z: number, size: number, color: THREE.Color, n: number, vx = 0, vz = 0): void {
    for (let i = 0; i < n; i += 1) {
      const a = rand(0, TAU);
      const off = i === 0 ? 0 : size * rand(0.35, 0.75);
      const p = this.fire(x + Math.sin(a) * off, Y + 0.5, z + Math.cos(a) * off, rand(0.42, 0.68) * (i === 0 ? 1.15 : 1), size * 0.55, size * (i === 0 ? 1.5 : rand(0.8, 1.15)), color, i * 0.018);
      p.vx = Math.sin(a) * off * 2.2 + vx * 0.35;
      p.vz = Math.cos(a) * off * 2.2 + vz * 0.35;
      p.drag = 3.5;
    }
  }

  kill(x: number, z: number, type: DroneClass, vx = 0, vz = 0): void {
    const c = CLASS_COLOR[type];
    const y = Y + 0.4;
    switch (type) {
      case 'Mite':
        this.flash(x, y, z, 1.5);
        this.fireball(x, z, 1.25, c, 3, vx, vz);
        this.sparks(x, y, z, 12, 17, 0.32, c, 4);
        this.hull(x, z, 6, 7, 0.22, vx, vz, c);
        this.ring(x, z, 0.4, 2.3, 0.22, c, 2.4);
        break;
      case 'Lancer': {
        // Splinters fly along the direction it was travelling, or out sideways from a parked one.
        const moving = Math.hypot(vx, vz) > 2;
        const heading = moving ? Math.atan2(vx, vz) : Math.PI / 2;
        this.flash(x, y, z, 1.6);
        this.fireball(x, z, 1.25, c, 3, vx, vz);
        this.sparks(x, y, z, 10, 26, 0.32, c, 5, heading, 0.5);
        if (!moving) this.sparks(x, y, z, 10, 26, 0.32, c, 5, -heading, 0.5);
        this.hull(x, z, 7, 9, 0.24, vx, vz, c, false, true);
        this.ring(x, z, 0.4, 2.6, 0.22, c, 2.2);
        break;
      }
      case 'Bulwark':
        this.flash(x, y, z, 2.3);
        this.fireball(x, z, 1.9, c, 5, vx, vz);
        this.sparks(x, y, z, 18, 15, 0.45, HOT, 4);
        this.hull(x, z, 9, 6, 0.46, vx, vz, c, true);
        this.ring(x, z, 0.6, 3.8, 0.3, c, 2, 0.09);
        this.embers(x, z, 12, 5, 0.9, c);
        this.smoke(x, y, z, 0.95, 1, 2.6, LACQUER, 0.6);
        this.light(x, z, c, 30, 0.22);
        return;
      case 'Splitter':
        this.flash(x, y, z, 1.6);
        for (const side of [-1, 1]) this.fireball(x + side * 0.9, z, 1.05, c, 2, side * 9, 0);
        this.particles.spawn(Shape.Spark, x, y, z, 0.16, 0.3, 0.05, c, 4).vx = 0.01;
        for (const side of [-1, 1]) this.sparks(x, y, z, 7, 22, 0.28, c, 5, side * Math.PI / 2, 0.35);
        this.hull(x, z, 6, 8, 0.24, vx, vz, c);
        break;
      case 'Warder': {
        this.flash(x, y, z, 1.8, WARD);
        this.fireball(x, z, 1.35, c, 3, vx, vz);
        const hex = this.particles.spawn(Shape.Hex, x, y, z, 0.42, 1.2, 4.3, WARD, 2.6);
        hex.param = 0.25;
        hex.flat = true;
        this.ring(x, z, 0.5, 4.3, 0.42, WARD, 2, 0.06);
        this.sparks(x, y, z, 12, 14, 0.35, WARD, 4);
        for (let i = this.count(10); i > 0; i -= 1) {
          const a = i / 10 * TAU;
          this.shards.spawn(x + Math.sin(a), Y, z + Math.cos(a), Math.sin(a) * 8, rand(1, 4), Math.cos(a) * 8, 0.34, 0.05, 0.34, BONE, WARD, 3, 0.7);
        }
        break;
      }
      case 'Reaper':
        // Sucked into itself, then thrown out.
        this.ring(x, z, 3, 0.2, 0.13, c, 4, 0.1);
        this.glow(x, y, z, 0.13, 2.4, 0.4, c, 3);
        this.fire(x, y, z, 0.55, 0.6, 2.2, c, 0.12);
        this.glow(x, y, z, 0.1, 2, 2.6, WHITE, 5, 0.9).age = -0.12;
        this.sparks(x, y, z, 14, 24, 0.3, c, 6, 0, TAU, 0.12);
        this.ring(x, z, 0.3, 3.4, 0.24, c, 3.5, 0.05, 0.12);
        this.hull(x, z, 8, 10, 0.24, vx, vz, c, false, true);
        break;
    }
    this.embers(x, z, 5, 5, 0.7, c);
    this.light(x, z, c, 18, 0.16);
  }

  missileBlast(x: number, z: number, radius: number, color: THREE.Color): void {
    this.flash(x, Y + 0.6, z, radius * 0.75);
    this.ring(x, z, 0.5, radius * 1.15, 0.38, color, 3.5, 0.14);
    this.ring(x, z, 0.2, radius * 1.6, 0.5, WHITE, 1.2, 0.05, 0.05);
    this.fireball(x, z, radius * 0.55, EMBER, 6);
    this.sparks(x, Y + 0.5, z, 24, 24, 0.45, HOT, 4);
    this.embers(x, z, 14, 7, 1, EMBER);
    this.light(x, z, EMBER, 45, 0.3);
  }

  playerDeath(x: number, z: number, color: THREE.Color): void {
    const y = Y + 0.3;
    // Core collapse first: rings and streaks fall inward, then the ship comes apart.
    this.ring(x, z, 4, 0.2, 0.22, color, 4, 0.1);
    this.implode(x, y, z, 26, 4, 0.22, color);
    this.glow(x, y, z, 0.24, 2.6, 0.8, color, 3);
    this.glow(x, y, z, 0.14, 3.4, 4.4, WHITE, this.reduceMotion ? 1.5 : 6, 0.9).age = -0.22;
    for (let i = 0; i < 5; i += 1) this.fire(x + rand(-1, 1), y + 0.3, z + rand(-0.8, 0.8), 0.9, 0.8, i ? 2 : 3, color, 0.22 + i * 0.03);
    this.ring(x, z, 0.5, 9, 0.6, color, 3, 0.035, 0.22);
    this.ring(x, z, 0.5, 5, 0.45, WHITE, 1.5, 0.06, 0.26);
    this.sparks(x, y, z, 34, 24, 0.7, color, 5, 0, TAU, 0.22);
    for (let i = this.count(22); i > 0; i -= 1) {
      const a = rand(0, TAU);
      const v = rand(2, 9);
      this.shards.spawn(x, Y, z, Math.sin(a) * v, rand(1, 9), Math.cos(a) * v * 0.6, rand(0.2, 0.55), rand(0.08, 0.2), rand(0.2, 0.55),
        [HULL, HULL, STEEL, HAZARD][i & 3]!, color, 2.5, 1.5);
    }
    this.light(x, z, color, 50, 0.7);
  }

  /** Particles that converge on a point. */
  implode(x: number, y: number, z: number, n: number, radius: number, life: number, color: THREE.Color): void {
    for (let i = this.count(n); i > 0; i -= 1) {
      const a = rand(0, TAU);
      const r = radius * rand(0.6, 1.2);
      const p = this.particles.spawn(Shape.Spark, x + Math.sin(a) * r, y + rand(-0.6, 1.4), z + Math.cos(a) * r, life, 0.09, 0.05, color, 5);
      p.vx = -Math.sin(a) * r / life;
      p.vz = -Math.cos(a) * r / life;
      p.vy = (y - p.y) / life;
      p.stretch = 0.04;
    }
  }

  bossExplosion(x: number, z: number): void {
    const y = Y + 1;
    this.flash(x, y, z, 2.6);
    this.fireball(x, z, 2.2, EMBER, 4);
    this.sparks(x, y, z, 18, 20, 0.5, HOT, 4);
    this.hull(x, z, 7, 9, 0.4, 0, 0, BOSS_COLOR, true);
    this.ring(x, z, 0.5, 4.5, 0.3, BOSS_COLOR, 2);
    this.smoke(x, y, z, 1.2, 1.2, 3.4, LACQUER, 0.55);
    this.light(x, z, EMBER, 40, 0.25);
  }

  bossPhase(x: number, z: number): void {
    const y = Y + 1;
    this.flash(x, y, z, 4);
    this.fireball(x, z, 3, BOSS_COLOR, 6);
    this.sparks(x, y, z, 40, 26, 0.6, BOSS_COLOR, 5);
    this.hull(x, z, 16, 11, 0.5, 0, 0, BOSS_COLOR, true);
    this.ring(x, z, 1, 11, 0.55, BOSS_COLOR, 3, 0.1);
    this.embers(x, z, 30, 8, 1.4, BOSS_COLOR, 2);
    this.light(x, z, BOSS_COLOR, 60, 0.5);
  }

  /** Implosion of light, white bloom, expanding rings, then three seconds of embers. */
  bossFinale(x: number, z: number): void {
    const y = Y + 1.2;
    const burst = 0.55;
    this.implode(x, y, z, 70, 14, burst, BOSS_COLOR);
    this.implode(x, y, z, 30, 9, burst, WHITE);
    this.ring(x, z, 14, 0.5, burst, BOSS_COLOR, 3, 0.06);
    this.glow(x, y, z, burst, 6, 1.2, BOSS_COLOR, 4, 0.8);
    if (!this.reduceMotion) this.glow(x, y, z, 0.5, 9, 24, HOT, 3.5, 0.35).age = -burst;
    this.glow(x, y, z, 0.3, 5, 8, WHITE, this.reduceMotion ? 1.5 : 7, 0.9).age = -burst;
    for (let i = 0; i < 4; i += 1) this.ring(x, z, 1, 14 + i * 5, 0.8 + i * 0.2, i & 1 ? WHITE : BOSS_COLOR, 2.4 - i * 0.4, 0.035, burst + i * 0.14);
    for (let i = 0; i < 12; i += 1) this.fire(x + rand(-5, 5), y + rand(0, 1), z + rand(-2.5, 2.5), rand(0.9, 1.5), 1.5, rand(3, 5), i & 1 ? EMBER : BOSS_COLOR, burst + i * 0.03);
    this.sparks(x, y, z, 90, 34, 1, BOSS_COLOR, 5, 0, TAU, burst);
    for (let i = this.count(220); i > 0; i -= 1) {
      const a = rand(0, TAU);
      const v = rand(2, 14);
      const p = this.glow(x + rand(-4, 4), y, z + rand(-2, 2), rand(1.6, 3), rand(0.1, 0.24), 0.04, i % 3 ? EMBER : BOSS_COLOR, 4, 1);
      p.vx = Math.sin(a) * v;
      p.vz = Math.cos(a) * v;
      p.vy = rand(-1, 4);
      p.drag = 1.5;
      p.gravity = -1.5;
      p.age = -burst;
    }
    this.hull(x, z, 60, 15, 0.55, 0, 0, BOSS_COLOR, true);
    this.light(x, z, HOT, 120, 1.6);
  }

  /** A shot landing: `heading` points back toward the shooter. */
  hit(x: number, y: number, z: number, color: THREE.Color, heading = 0, size = 1): void {
    this.glow(x, y, z, 0.08, 0.8 * size, 1 * size, color, 3.5, 0.8);
    this.sparks(x, y, z, 6 * size, 13, 0.24, color, 4, heading, 2);
  }

  debris(x: number, z: number, n: number, color: THREE.Color, size: number): void {
    for (let i = this.count(n); i > 0; i -= 1) {
      this.shards.spawn(x + rand(-0.3, 0.3), Y, z + rand(-0.2, 0.2), rand(-4, 4), rand(1, 6), rand(-2, 4), size, size * 0.6, size, color, EMBER, 0.5, 0.7);
    }
  }
}
