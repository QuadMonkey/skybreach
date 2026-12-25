import * as THREE from 'three';
import { BOSS, COLORS, ENEMY, WEAPONS, WORLD } from '../../config';
import type { PickupKind, SimEvent } from '../../sim/events';
import type { Projectile } from '../../sim/types';
import type { WaveSim } from '../../sim/wave';
import { BOSS_COLOR, DUST, EMBER, Explosions, GOLD, HOT, WARD, WHITE, rand, tint } from './explosions';
import { Quads, Shape } from './quads';

type Quality = 'Low' | 'Medium' | 'High';

const Y = WORLD.planeY;
/** Where the ship's engines and nose are, relative to its position. */
const SHIP_REAR = 1.25;
const SHIP_NOSE = -1.6;
const SHIELD_SHOW = 0.35;
const DETAIL: Record<Quality, number> = { Low: 0.45, Medium: 0.75, High: 1 };
const ROCK = tint('#4a423a');
const SMOKE = tint('#141318');
const TRAIL = tint('#6d7884');
const CHIP = tint('#6b6a64');
const PICKUP_WHITE = tint('#fff2c0');

const SHIELD_VERTEX = /* glsl */ `
varying vec3 vNormalW;
varying vec3 vView;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vNormalW = mat3(modelMatrix) * (normal / vec3(3.61, 1.44, 3.61));
  vView = cameraPosition - world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;
const SHIELD_FRAGMENT = /* glsl */ `
uniform vec3 uColor;
uniform float uLevel;
varying vec3 vNormalW;
varying vec3 vView;
void main() {
  float fresnel = pow(1.0 - abs(dot(normalize(vNormalW), normalize(vView))), 4.0);
  gl_FragColor = vec4(uColor * fresnel * 3.2 * uLevel, 0.0);
}
`;

export class Vfx {
  readonly group = new THREE.Group();
  /** Where the ship is drawn relative to where it is simulated (the wave intro slides it in). */
  readonly shipOffset = new THREE.Vector3();
  onShock: (x: number, z: number, strength: number) => void = () => {};

  private readonly fx = new Explosions();
  private readonly material = Quads.material();
  // Draw order: ground warnings and fire, then glows, then projectiles so no explosion ever hides a bolt.
  private readonly back = new Quads(1400, this.material, 10);
  private readonly front = new Quads(3400, this.material, 11);
  private readonly shots = new Quads(400, this.material, 12);
  private readonly layers = [this.back, this.front] as const;
  private readonly bodies: THREE.InstancedMesh;
  private readonly shield: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  private readonly player = new THREE.Color();
  private readonly enemy = new THREE.Color();
  private readonly playerDeep = new THREE.Color();
  private readonly dummy = new THREE.Object3D();
  private time = 0;
  private shieldFlash = 0;
  private dashTime = 0;
  private emitTimer = 0;
  private trailTimer = 0;
  private emit = false;
  private trail = false;
  private reduceMotion = false;

  constructor() {
    const body = new THREE.ConeGeometry(0.17, 0.85, 6).rotateX(Math.PI / 2);
    this.bodies = new THREE.InstancedMesh(body, new THREE.MeshBasicMaterial({ color: '#c3cbd1' }), 24);
    this.bodies.frustumCulled = false;
    this.bodies.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.shield = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color() }, uLevel: { value: 0 } },
      vertexShader: SHIELD_VERTEX, fragmentShader: SHIELD_FRAGMENT, transparent: true, depthWrite: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    }));
    this.shield.scale.set(1.9, 1.2, 1.9);
    this.shield.renderOrder = 11;
    this.shield.visible = false;
    this.group.add(this.fx.group, this.back.mesh, this.front.mesh, this.shots.mesh, this.bodies, this.shield);
    this.setColors(COLORS.defaultPlayerShot, COLORS.defaultEnemyCore);
  }

  setColors(player: string, enemy: string): void {
    this.player.set(player);
    // The HUD colour is nearly white; glows need the saturated version of it.
    this.playerDeep.set(player).offsetHSL(0, 0, -0.32);
    this.enemy.set(enemy);
    (this.shield.material.uniforms.uColor!.value as THREE.Color).copy(this.playerDeep);
  }

  setQuality(quality: Quality): void {
    this.fx.detail = DETAIL[quality];
    this.fx.particles.limit = quality === 'Low' ? 1200 : quality === 'Medium' ? 2200 : 3200;
    this.fx.particles.clear();
  }

  setReduceMotion(on: boolean): void { this.reduceMotion = this.fx.reduceMotion = on; }

  clear(): void {
    this.fx.clear();
    this.shieldFlash = this.dashTime = 0;
  }

  // ---- Events

  handle(event: SimEvent, wave: WaveSim): void {
    const fx = this.fx;
    switch (event.type) {
      case 'playerShot': {
        const z = event.z + SHIP_NOSE;
        const big = event.weapon === 'lance' ? 1 + event.charge * 2 : event.weapon === 'scatter' ? 1.4 : 1;
        fx.glow(event.x, Y, z, 0.065, 0.75 * big, 0.45 * big, this.playerDeep, 4, 0.9);
        fx.particles.spawn(Shape.Star, event.x, Y + 0.1, z, 0.07, 1.1 * big, 0.6 * big, this.player, 2);
        if (event.weapon === 'scatter') fx.sparks(event.x, Y, z, 7, 18, 0.14, this.player, 3, Math.PI, 0.7);
        if (event.charge > 0) {
          fx.ring(event.x, z, 0.3, 1.5 + event.charge * 2, 0.22, this.playerDeep, 3);
          fx.sparks(event.x, Y, z, 14 * event.charge, 20, 0.3, this.player, 4, 0, 2.2);
          fx.light(event.x, z, this.playerDeep, 20 * event.charge, 0.2);
        }
        break;
      }
      case 'missileLaunch':
        fx.glow(event.x, Y, event.z, 0.12, 1.2, 1.8, HOT, 3);
        for (let i = 0; i < 4; i += 1) fx.smoke(event.x + rand(-0.6, 0.6), Y, event.z + rand(0, 1), 0.6, 0.4, 1.2, SMOKE, 0.45);
        break;
      case 'missileBlast':
        fx.missileBlast(event.x, event.z, event.radius, this.playerDeep);
        this.onShock(event.x, event.z, 0.7);
        break;
      case 'chargeFull': {
        const x = wave.player.x;
        fx.ring(x, SHIP_NOSE, 2.2, 0.4, 0.16, this.playerDeep, 4, 0.14);
        fx.particles.spawn(Shape.Star, x, Y + 0.2, SHIP_NOSE, 0.2, 2.4, 1, WHITE, 4);
        break;
      }
      case 'dash':
        this.dashTime = 0.22;
        fx.sparks(event.x, Y, SHIP_REAR * 0.5, 12, 16, 0.25, this.playerDeep, 3, -event.direction * Math.PI / 2, 0.8);
        fx.ring(event.x, 0, 0.6, 2.4, 0.2, this.playerDeep, 2);
        break;
      case 'overdriveStart':
      case 'overdriveReady':
        fx.glow(wave.player.x, Y + 0.3, SHIP_NOSE, 0.2, 1.2, 0.5, this.playerDeep, 3, 0.8);
        break;
      case 'shieldBreak':
        this.shieldFlash = SHIELD_SHOW;
        for (let i = 0; i < 10; i += 1) {
          const a = i / 10 * Math.PI * 2;
          fx.shards.spawn(event.x + Math.sin(a) * 1.7, Y + 0.3, event.z + Math.cos(a) * 1.7, Math.sin(a) * 8, rand(1, 4), Math.cos(a) * 8, 0.2, 0.03, 0.2, this.playerDeep, this.player, 2, 0.35);
        }
        fx.light(event.x, event.z, this.playerDeep, 25, 0.25);
        break;
      case 'shieldReady':
        this.shieldFlash = SHIELD_SHOW;
        break;
      case 'playerDeath':
        fx.playerDeath(event.x, event.z, this.playerDeep);
        this.shieldFlash = 0;
        this.onShock(event.x, event.z, 0.8);
        break;
      case 'pickupSpawn':
        fx.ring(event.x, event.z, 0.2, 1.6, 0.3, GOLD, 2.5);
        break;
      case 'pickup':
        fx.flash(event.x, Y + 0.3, event.z, 0.8, PICKUP_WHITE);
        fx.ring(event.x, event.z, 0.3, 1.7, 0.22, GOLD, 2.5);
        for (let i = 0; i < 10; i += 1) {
          const p = fx.glow(event.x + rand(-0.8, 0.8), Y, event.z + rand(-0.5, 0.5), rand(0.25, 0.45), 0.18, 0.04, GOLD, 4, 1);
          p.vy = rand(3, 9);
          p.drag = 3;
        }
        break;
      case 'enemyShot':
        // Muzzle flare only: the bolt itself is drawn from the projectile pool.
        fx.glow(event.x, Y + 0.2, event.z, 0.1, 1.2, 0.5, this.enemy, 3, 0.7);
        break;
      case 'hit': {
        const armoured = event.drone === 'Bulwark';
        fx.hit(event.x, Y + 0.6, event.z + 0.8, armoured ? HOT : WHITE, 0, armoured ? 1.4 : 1);
        if (armoured) fx.debris(event.x, event.z + 0.6, 3, CHIP, 0.2);
        break;
      }
      case 'wardHit': {
        const hex = fx.particles.spawn(Shape.Hex, event.x, Y + 0.8, event.z + 0.4, 0.28, 1.35, 1.7, WARD, 2.6);
        hex.param = 0.15;
        fx.sparks(event.x, Y + 0.6, event.z + 1, 5, 10, 0.2, WARD, 3, 0, 2);
        break;
      }
      case 'kill': {
        const list = event.id >= 1000 ? wave.boss?.mites : wave.formation.drones;
        const drone = list?.find((d) => d.id === event.id);
        fx.kill(event.x, event.z, event.drone, drone?.vx, drone?.vz);
        break;
      }
      case 'dive':
        fx.ring(event.x, event.z, 2.4, 0.6, 0.3, this.enemy, 3, 0.1);
        break;
      case 'snipeWarning':
        fx.particles.spawn(Shape.Star, event.x, Y + 0.6, event.z + 0.8, 0.3, 2.2, 0.4, this.enemy, 4);
        break;
      case 'heraldKill':
        fx.kill(event.x, event.z, 'Warder');
        fx.flash(event.x, Y + 0.5, event.z, 3, PICKUP_WHITE);
        fx.ring(event.x, event.z, 0.6, 6, 0.5, GOLD, 3);
        fx.sparks(event.x, Y, event.z, 30, 22, 0.6, GOLD, 5);
        break;
      case 'bunkerHit': {
        const toward = event.owner === 'enemy' ? Math.PI : 0;
        fx.debris(event.x, event.z, Math.min(6, 2 + event.removed), CHIP, 0.16);
        fx.smoke(event.x, Y + 0.2, event.z, 0.55, 0.3, 1.1, DUST, 0.55);
        fx.sparks(event.x, Y, event.z, 4, 9, 0.2, event.owner === 'enemy' ? this.enemy : this.player, 3, toward, 2);
        break;
      }
      case 'rockHit':
        fx.hit(event.x, Y, event.z, HOT);
        fx.smoke(event.x, Y, event.z, 0.45, 0.3, 1, DUST, 0.6);
        break;
      case 'rockBreak':
        fx.debris(event.x, event.z, 18, ROCK, 0.45);
        for (let i = 0; i < 5; i += 1) fx.smoke(event.x + rand(-0.8, 0.8), Y, event.z + rand(-0.8, 0.8), 1, 0.8, 2.2, DUST, 0.6);
        fx.sparks(event.x, Y, event.z, 12, 12, 0.3, HOT, 3);
        break;
      case 'towerHit':
        fx.bossExplosion(event.x, event.z);
        fx.debris(event.x, event.z, 10, CHIP, 0.3);
        break;
      case 'bossHit':
        fx.hit(event.x, Y + 1.2, event.z + 0.6, BOSS_COLOR, 0, 1.4);
        break;
      case 'bossAbsorb':
        // A dull grey glance: no heat, no class colour, so it reads as "no damage".
        fx.glow(event.x, Y + 0.5, event.z, 0.09, 0.6, 0.8, DUST, 1.6, 0.6);
        fx.ring(event.x, event.z, 0.2, 0.9, 0.16, DUST, 1.4, 0.2);
        fx.sparks(event.x, Y + 0.5, event.z, 3, 12, 0.18, DUST, 2.2, 0, 2.6);
        break;
      case 'bossPhase':
        fx.bossPhase(event.x, event.z);
        this.onShock(event.x, event.z, 0.8);
        break;
      case 'laneStrike':
        fx.ring(event.x, event.z, 0.5, 3, 0.25, event.fire ? EMBER : this.enemy, 3);
        fx.sparks(event.x, Y, event.z, 14, 18, 0.35, event.fire ? EMBER : WHITE, 4);
        fx.light(event.x, event.z, event.fire ? EMBER : this.enemy, 35, 0.3);
        break;
      case 'beamStart':
        fx.flash(event.x, Y + 0.5, event.z + 2, 3, this.enemy);
        fx.light(event.x, -2, this.enemy, 30, BOSS.beamDuration);
        break;
      case 'bossDeath':
        fx.bossPhase(event.x, event.z);
        this.onShock(event.x, event.z, 0.5);
        break;
      case 'bossExplosion':
        fx.bossExplosion(event.x, event.z);
        break;
      case 'bossFinished':
        fx.bossFinale(event.x, event.z);
        this.onShock(event.x, event.z, 1);
        break;
    }
  }

  // ---- Per frame

  update(dt: number, alpha: number, wave: WaveSim, _camera: THREE.PerspectiveCamera, simRunning: boolean): void {
    this.time += dt;
    this.material.uniforms.uTime!.value = this.time;
    this.shieldFlash = Math.max(0, this.shieldFlash - dt);
    // Trails are emitted on fixed intervals so their density does not depend on frame rate.
    const live = simRunning && dt > 0;
    this.emit = live && (this.emitTimer += dt) >= 1 / 45;
    if (this.emit) this.emitTimer %= 1 / 45;
    this.trail = live && (this.trailTimer += dt) >= 1 / 90;
    if (this.trail) this.trailTimer %= 1 / 90;

    this.telegraphs(wave, alpha);
    this.playerEffects(dt, alpha, wave);
    this.projectiles(dt, alpha, wave);
    this.pickups(wave);
    this.fx.update(dt);
    this.fx.particles.update(dt, this.layers);
    this.back.end();
    this.front.end();
    this.shots.end();
  }

  private projectiles(dt: number, alpha: number, wave: WaveSim): void {
    let bodies = 0;
    for (const shot of wave.projectiles.items) {
      if (!shot.active) continue;
      const x = shot.previousX + (shot.x - shot.previousX) * alpha;
      const z = shot.previousZ + (shot.z - shot.previousZ) * alpha;
      const speed = Math.hypot(shot.vx, shot.vz) || 1;
      const dx = shot.vx / speed;
      const dz = shot.vz / speed;
      if (shot.kind === 'missile') {
        if (bodies < this.bodies.instanceMatrix.count) {
          this.dummy.position.set(x, Y, z);
          this.dummy.rotation.set(0, Math.atan2(dx, dz), 0);
          this.dummy.updateMatrix();
          this.bodies.setMatrixAt(bodies++, this.dummy.matrix);
        }
        this.missileTrail(x, z, dx, dz);
      } else this.bolt(shot, x, z, dx, dz, dt, speed);
    }
    this.bodies.count = bodies;
    this.bodies.visible = bodies > 0;
    this.bodies.instanceMatrix.needsUpdate = true;
  }

  /** `half` is the drawn half length; longer than the hitbox because the camera foreshortens depth. */
  private bolt(shot: Projectile, x: number, z: number, dx: number, dz: number, dt: number, speed: number): void {
    const r = shot.radius;
    // Enemy bolts are drawn a quarter smaller than their first pass, so the body matches the hit radius.
    const small = r * 0.75;
    const shots = this.shots;
    const put = (shape: Shape, half: number, width: number, color: THREE.Color, opacity = 1, offset = 0, radius = r): void => {
      const cx = x + dx * offset;
      const cz = z + dz * offset;
      shots.segment(shape, cx - dx * half, Y, cz - dz * half, cx + dx * half, Y, cz + dz * half, width, color, 1, opacity, radius);
    };
    switch (shot.kind) {
      case 'pulse': put(Shape.Pulse, 1.7, r * 3.6, this.playerDeep, 1, -0.5); break;
      case 'scatter': put(Shape.Shard, 0.75, r * 3.2, this.playerDeep, Math.min(1, shot.life * 6)); break;
      case 'lance': {
        const charged = r > WEAPONS.lance.radius + 0.05;
        put(Shape.Lance, charged ? 3.2 : 1.9, r * (charged ? 4 : 3.4), this.playerDeep, 1, -0.6);
        // The lingering trail: one segment per tick of travel, fading behind the spear.
        if (charged && dt > 0) {
          const p = this.fx.particles.spawn(Shape.Ribbon, x - dx, Y, z - dz, 0.35, r * 1.7, 0.02, this.playerDeep, 2.6);
          p.param = -1;
          p.vx = dx * 0.02;
          p.vz = dz * 0.02;
          p.stretch = speed * dt * 2 / 0.02;
          if (this.emit) this.fx.sparks(x, Y, z, 3, 7, 0.3, this.player, 4);
        }
        break;
      }
      case 'straight': put(Shape.Drop, 1.05, small * 3.2, this.enemy, 1, -0.35, small); break;
      case 'aimed': put(Shape.Dart, 1.15, small * 3.2, this.enemy, 1, -0.35, small); break;
      case 'fan': shots.billboard(Shape.Orb, x, Y, z, small * 3.3, this.enemy, 1, 1, small, 0, (shot.vx * 7.31) % 1); break;
      case 'snipe': put(Shape.Needle, 2, small * 3.2, this.enemy, 1, -0.95, small); break;
    }
  }

  private missileTrail(x: number, z: number, dx: number, dz: number): void {
    const tx = x - dx * 0.55;
    const tz = z - dz * 0.55;
    this.shots.segment(Shape.Spark, tx - dx * 1.5, Y, tz - dz * 1.5, tx + dx * 0.1, Y, tz + dz * 0.1, 0.3, EMBER, 5);
    this.shots.billboard(Shape.Glow, tx, Y, tz, 0.65, HOT, 3, 1, 0.8);
    this.shots.billboard(Shape.Glow, x, Y, z, 0.9, this.playerDeep, 0.9);
    if (!this.trail) return;
    const s = this.fx.smoke(tx, Y, tz, 0.5, 0.18, 0.62, TRAIL, 0.34);
    s.vx = -dx * 3 + rand(-0.6, 0.6);
    s.vz = -dz * 3 + rand(-0.6, 0.6);
    s.drag = 3;
    if (Math.random() < 0.5) this.fx.sparks(tx, Y, tz, 1, 6, 0.25, EMBER, 4, Math.atan2(-dx, -dz), 1);
  }

  private playerEffects(dt: number, alpha: number, wave: WaveSim): void {
    const player = wave.player;
    const x = player.previousX + (player.x - player.previousX) * alpha;
    this.shield.visible = false;
    if (wave.playerDied) return;
    const front = this.front;
    const fx = this.fx;

    if (this.shieldFlash > 0) {
      this.shield.visible = true;
      this.shield.position.set(x, Y, 0);
      this.shield.material.uniforms.uLevel!.value = Math.min(1, this.shieldFlash / SHIELD_SHOW * 1.6);
    }

    // Engines: flame cones that lengthen with speed and lean against the direction of travel.
    const speed = Math.min(1, Math.abs(player.vx) / player.stats.maxSpeed);
    const flicker = this.reduceMotion ? 0 : 0.7;
    const length = (1.25 + speed * 1.2 + (player.dashing ? 1.4 : 0)) * (1 + flicker * 0.1 * Math.sin(this.time * 47) * Math.sin(this.time * 31));
    const { x: ox, y: oy, z: oz } = this.shipOffset;
    const ey = Y + oy;
    const rear = SHIP_REAR + oz;
    for (const side of [-0.45, 0.45]) {
      const ex = x + ox + side;
      front.segment(Shape.Flame, ex - player.vx * 0.035, ey, rear + length, ex, ey, rear - 0.2, 0.42, this.playerDeep, 2.6, 1, flicker, 0, side + 0.5);
      front.billboard(Shape.Glow, ex, ey, rear, 0.34, this.player, 1.4, 1, 0.7);
    }

    // Dash afterimage: streaks left where the ship has just been.
    if (this.dashTime > 0 && dt > 0) {
      this.dashTime -= dt;
      for (const [offset, width] of [[-0.9, 0.12], [0, 0.45], [0.9, 0.12]] as const) {
        const p = fx.particles.spawn(Shape.Ribbon, x, Y, offset * 0.6 + 0.3, 0.26, width, 0.02, this.playerDeep, 1.8);
        p.param = -1;
        p.vx = player.vx * 0.02;
        p.stretch = dt * 2 / 0.02;
      }
    }

    if (player.charge > 0) {
      const c = player.charge;
      const beat = c === 1 && !this.reduceMotion ? 1 + 0.18 * Math.sin(this.time * 30) : 1;
      front.billboard(Shape.Glow, x, Y, SHIP_NOSE, (0.35 + c * 0.8) * beat, this.playerDeep, 1 + c * 2, 1, 0.8);
      front.billboard(Shape.Star, x, Y + 0.1, SHIP_NOSE, (0.6 + c * 1.2) * beat, this.player, c * 2);
      front.billboard(Shape.Ring, x, Y, SHIP_NOSE, 2.2 - c * 1.3, this.playerDeep, c, 1, 0.08);
      if (this.emit) fx.implode(x, Y, SHIP_NOSE, 2, 2.4 - c * 0.6, 0.2, this.player);
    }

    if (player.overdriveActive) {
      const beat = this.reduceMotion ? 1 : 1 + Math.sin(this.time * 18) * 0.15;
      front.billboard(Shape.Glow, x, Y + 0.2, SHIP_NOSE, 0.7 * beat, this.playerDeep, 2.2, 1, 0.8);
      for (const side of [-1.15, 1.15]) front.billboard(Shape.Glow, x + side, Y + 0.2, 0.4, 0.55 * beat, this.playerDeep, 1.8, 1, 0.8);
      if (this.emit) {
        const p = fx.glow(x + (Math.random() < 0.5 ? -1.15 : 1.15), Y + 0.2, 0.4, 0.3, 0.1, 0.02, this.player, 4, 1);
        p.vz = 6;
        p.vy = rand(0, 2);
      }
    }

    if (player.lives === 1 && this.emit && Math.random() < 0.5) {
      const s = fx.smoke(x + ox + rand(-0.5, 0.5), ey, rear + 0.3, 1, 0.25, 1.2, SMOKE, 0.6);
      s.vz = rand(2.5, 4);
      s.vy = rand(0.3, 1);
      s.vx = -player.vx * 0.1;
      if (Math.random() < 0.15) fx.sparks(x + rand(-0.6, 0.6), Y + 0.2, 0.4, 2, 6, 0.3, EMBER, 4);
    }
  }

  private pickups(wave: WaveSim): void {
    for (const pickup of wave.pickups) {
      if (!pickup.active) continue;
      const beat = this.reduceMotion ? 0 : Math.sin(this.time * 6) * 0.1;
      const { x, z } = pickup;
      this.back.flat(Shape.Ring, x, 0.5, z, 0, 1.35 + beat, 1.35 + beat, GOLD, 2.4, 1, 0.14);
      this.back.billboard(Shape.Glow, x, Y, z, 1.8, GOLD, 0.5);
      this.front.segment(Shape.Shaft, x, Y - 0.6, z, x, Y + 5.5, z, 0.55, GOLD, 1.3);
      if (this.emit && Math.random() < 0.3) {
        const p = this.fx.glow(x + rand(-0.8, 0.8), Y, z + rand(-0.4, 0.4), 0.7, 0.12, 0.02, pickup.kind === ('shield' satisfies PickupKind) ? PICKUP_WHITE : GOLD, 4, 1);
        p.vy = rand(2, 4);
      }
    }
  }

  // ---- Telegraphs

  private telegraphs(wave: WaveSim, alpha: number): void {
    const front = this.front;
    const back = this.back;
    const playerZ = WORLD.playerZ;
    for (const drone of wave.formation.drones) {
      if (!drone.active) continue;
      const x = drone.previousX + (drone.x - drone.previousX) * alpha;
      const z = drone.previousZ + (drone.z - drone.previousZ) * alpha;
      // March steps jump previous -> current over a whole tick; diving drones move continuously.
      if (drone.type === 'Reaper' && drone.warning > 0) this.snipeLine(drone.x, drone.z, drone.aimX, drone.warning);
      else if (drone.warning > 0) {
        const t = 1 - Math.min(1, drone.warning / ENEMY.volleyWarning);
        front.billboard(Shape.Star, drone.x, Y + 0.7, drone.z + 0.9, 0.7 + t * 0.9, this.enemy, 2 + t * 3);
        front.billboard(Shape.Glow, drone.x, Y + 0.5, drone.z + 0.9, 0.5 + t * 0.4, this.enemy, 1 + t * 3, 1, 0.8);
        back.segment(Shape.Ribbon, drone.x, Y, drone.z + 2 + t * 3.5, drone.x, Y, drone.z + 1, 0.11, this.enemy, 1 + t * 1.5);
      }
      if (drone.state === 'dive' || drone.state === 'flank') {
        const speed = Math.hypot(drone.vx, drone.vz) || 1;
        back.segment(Shape.Ribbon, x - drone.vx / speed * 4, Y, z - drone.vz / speed * 4, x, Y, z, 0.55, this.enemy, 0.9);
        back.flat(Shape.Ring, x, 0.4, z, 0, 1.45, 1.45, this.enemy, 1.8, 1, 0.12);
      }
    }
    const boss = wave.boss;
    if (!boss) return;
    for (const mite of boss.mites) if (mite.active) back.flat(Shape.Ring, mite.x, 0.4, mite.z, 0, 1.3, 1.3, this.enemy, 1.4, 1, 0.12);

    for (const lane of boss.lanes) {
      if (!lane.active) continue;
      const half = BOSS.laneWidth / 2;
      // From under the boss to just behind the ship.
      const z0 = boss.z + 2;
      const z1 = playerZ + 3.5;
      const centre = (z0 + z1) / 2;
      const length = (z1 - z0) / 2;
      const colour = lane.fire ? EMBER : this.enemy;
      if (lane.warning > 0) {
        const t = 1 - lane.warning / BOSS.laneWarning;
        back.flat(Shape.Lane, lane.x, 0.35, centre, 0, length, half, this.enemy, 1, Math.min(1, t * 5), t);
        if (lane.fire && this.emit && Math.random() < 0.25) {
          const p = this.fx.glow(lane.x + rand(-half, half), 0.4, rand(-8, 2), 0.5, 0.14, 0.02, EMBER, 4, 1);
          p.vy = 3;
        }
      } else if (lane.fire) {
        const fade = Math.min(1, lane.strike * 4);
        back.flat(Shape.Burn, lane.x, 0.35, centre, 0, length, half, EMBER, 1, fade, 0, 0, (lane.x * 0.13) % 1);
        if (this.emit) {
          for (let i = 0; i < 2; i += 1) {
            const p = this.fx.fire(lane.x + rand(-half, half) * 0.8, 0.6, rand(-20, 3), rand(0.3, 0.55), 0.5, rand(0.9, 1.4), EMBER);
            p.vy = rand(1, 3);
            p.alpha = 0.85 * fade;
          }
        }
      } else {
        const fade = Math.min(1, lane.strike / BOSS.laneStrike * 2);
        const seed = (lane.x * 0.31) % 1;
        back.flat(Shape.Lane, lane.x, 0.35, centre, 0, length, half, colour, 0.6, fade, 1);
        front.segment(Shape.Bolt, lane.x, 3.2, z0, lane.x, Y, z1, half * 1.15, colour, 1, fade, 0, 0, seed);
        front.segment(Shape.Bolt, lane.x, 12, z1 - 3, lane.x, Y, z1 - 2.5, half, colour, 1, fade, 0, 0, seed + 0.5);
        front.billboard(Shape.Glow, lane.x, Y, playerZ, 2, colour, fade);
      }
    }

    if (boss.beamWarning > 0 || boss.beamActive) this.beam(wave);
  }

  private snipeLine(x: number, z: number, aimX: number, warning: number): void {
    const t = Math.min(1, Math.max(0, 1 - warning / ENEMY.snipeWarning));
    const locked = warning <= ENEMY.snipeLock;
    const blink = locked && !this.reduceMotion ? (Math.sin(this.time * 45) > 0 ? 1.9 : 0.8) : locked ? 1.5 : 1;
    // Carry the line a little past the ship so it is read as "through me", not "up to me".
    const zEnd = WORLD.playerZ + 2.5;
    const xEnd = x + (aimX - x) * (zEnd - z) / (WORLD.playerZ - z);
    const tightness = locked ? 1 : t / (1 - ENEMY.snipeLock / ENEMY.snipeWarning) * 0.85;
    this.front.segment(Shape.Line, x, Y, z + 0.8, xEnd, Y, zEnd, 0.9, this.enemy, blink, 0.55 + 0.45 * t, tightness);
    this.front.billboard(Shape.Ring, aimX, Y, WORLD.playerZ, 1.7 - tightness * 0.9, this.enemy, 2.5 * blink, 1, 0.16);
    this.front.billboard(Shape.Star, x, Y + 0.7, z + 0.9, 0.8 + t * 1.2, this.enemy, 2 * blink);
  }

  private beam(wave: WaveSim): void {
    const boss = wave.boss!;
    const x = boss.beamX;
    const z0 = boss.z + 2;
    // Cover stops the sweep in the sim, so it must visibly stop the beam too.
    let z1 = WORLD.playerZ + 3;
    for (const cell of wave.bunkers.cells) if (cell.active && Math.abs(cell.x - x) <= BOSS.beamWidth / 2) z1 = Math.min(z1, cell.z + 0.3);
    const centre = (z0 + z1) / 2;
    const length = (z1 - z0) / 2;
    if (boss.beamWarning > 0) {
      const t = 1 - boss.beamWarning / BOSS.beamTelegraph;
      // Column where it will ignite, and an arrow-strip over the ground it will sweep.
      this.back.flat(Shape.Lane, x, 0.35, centre, 0, length, BOSS.beamWidth / 2, this.enemy, 1, 1, t);
      this.front.segment(Shape.Line, x, Y, z0, x, Y, z1, 0.9, this.enemy, 1, 1, t);
      const way = -Math.sign(x);
      for (let i = 1; i <= 4; i += 1) {
        const at = x + way * (i * 2.4 + (this.reduceMotion ? 0 : (this.time * 5) % 2.4));
        for (const side of [-1, 1]) this.front.segment(Shape.Ribbon, at - way * 0.9, Y, -3 + side * 0.9, at, Y, -3, 0.16, this.enemy, 2.5 * t, 1, 0.6);
      }
      this.front.billboard(Shape.Glow, x, Y + 0.3, z0, 1 + t * 2, this.enemy, 2 + t * 3, 1, 0.8);
      return;
    }
    const half = BOSS.beamWidth / 2;
    this.front.segment(Shape.Beam, x, Y + 0.4, z0, x, Y, z1, half * 2.6, this.enemy, 1, 1, 0, 0, 0.3);
    // A second sheet standing upright gives it height away from the screen centre.
    this.back.segment(Shape.Beam, x, 2.6, z0, x, 2.6, z1, half, this.enemy, 0.5, 0.7, 0, 0, 0.7);
    this.back.flat(Shape.Lane, x, 0.35, centre, 0, length, half, this.enemy, 1.3, 1, 1);
    this.front.billboard(Shape.Glow, x, Y, z0, 3.2, this.enemy, 3, 1, 0.9);
    this.front.billboard(Shape.Glow, x, Y, z1, 2.8, this.enemy, 3, 1, 0.9);
    this.front.billboard(Shape.Star, x, Y + 0.3, z1, this.reduceMotion ? 2.6 : 2.2 + Math.random(), HOT, 2.5);
    if (!this.emit) return;
    this.fx.sparks(x, Y, z1, 4, 18, 0.35, this.enemy, 5, 0, Math.PI * 1.4);
    if (Math.random() < 0.3) this.fx.smoke(x, Y, z1 + 0.3, 0.6, 0.5, 1.6, SMOKE, 0.45).vx = rand(-2, 2);
  }
}
