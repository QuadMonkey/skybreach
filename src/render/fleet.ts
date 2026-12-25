import * as THREE from 'three';
import { ENEMY, FORMATION, RENDER, WORLD } from '../config';
import { DRONE_CLASSES, droneHp, type Drone, type DroneClass } from '../sim/formation';
import type { WaveSim } from '../sim/wave';
import { Crowd, entityMaterial, type Models } from './assets';

const pose = new THREE.Object3D();
pose.rotation.order = 'YXZ';
const SIZE = 1.04;

/** All ordinary aliens and the Herald. */
export class FleetView {
  readonly group = new THREE.Group();
  private readonly crowds = {} as Record<DroneClass, Crowd[]>;
  private readonly herald: Crowd;

  constructor(models: Models) {
    for (const type of DRONE_CLASSES) {
      const model = models[type.toLowerCase()]!;
      const material = entityMaterial(model.material, true);
      // The Bulwark's three plates are separate parts and drop off as it loses health.
      this.crowds[type] = Object.keys(model.parts).sort().map((name) => new Crowd(model.parts[name]!, material, RENDER.droneInstancesPerClass));
    }
    this.herald = new Crowd(models.herald!.parts.Herald!, entityMaterial(models.herald!.material, true), 1);
    this.group.add(...this.all.map((crowd) => crowd.mesh));
  }

  private get all(): Crowd[] { return [...DRONE_CLASSES.flatMap((type) => this.crowds[type]), this.herald]; }

  setLow(low: boolean): void { for (const crowd of this.all) crowd.setLow(low); }

  /** arrival runs 0..1 during the wave intro, then stays at 1. */
  update(wave: WaveSim, alpha: number, time: number, arrival: number): void {
    const formation = wave.formation;
    for (const type of DRONE_CLASSES) for (const crowd of this.crowds[type]) crowd.begin();
    const linear = Math.min(1, formation.timeSinceStep / FORMATION.visualEaseDuration);
    const eased = 1 - (1 - linear) ** FORMATION.visualEasePower;
    const beat = Math.exp(-formation.timeSinceStep * 7);
    for (const drone of formation.drones) if (drone.active) this.draw(drone, wave, alpha, time, arrival, eased, beat);
    if (wave.boss) for (const mite of wave.boss.mites) if (mite.active) this.draw(mite, wave, alpha, time, 1, 1, 0.3);
    for (const type of DRONE_CLASSES) for (const crowd of this.crowds[type]) crowd.end();

    this.herald.begin();
    if (formation.herald.active) {
      pose.position.set(THREE.MathUtils.lerp(formation.herald.previousX, formation.herald.x, alpha), WORLD.planeY + Math.sin(time * 2.2) * 0.25, formation.herald.z);
      pose.rotation.set(0.1, Math.sin(time * 1.3) * 0.15, -formation.herald.direction * 0.12);
      pose.scale.setScalar(1.15);
      this.herald.add(pose, 0, 0, 0, 1.3 + Math.sin(time * 9) * 0.5);
    }
    this.herald.end();
  }

  private draw(drone: Drone, wave: WaveSim, alpha: number, time: number, arrival: number, eased: number, beat: number): void {
    const formation = wave.formation;
    const marching = drone.state === 'march';
    const between = marching ? eased : alpha;
    const x = THREE.MathUtils.lerp(drone.previousX, drone.x, between);
    const z = THREE.MathUtils.lerp(drone.previousZ, drone.z, between);
    const lean = marching ? THREE.MathUtils.clamp(drone.x - drone.previousX, -1, 1) * beat : 0;
    pose.position.set(x, WORLD.planeY + Math.sin(time * 1.7 + drone.id * 1.3) * FORMATION.idleBob + beat * 0.12, z);
    pose.rotation.set(0.1 - beat * 0.08, Math.sin(time * 0.9 + drone.id) * 0.05, -lean * 0.45);
    if (!marching) {
      const speed = Math.hypot(drone.vx, drone.vz);
      pose.rotation.y = speed > 1 ? Math.atan2(drone.vx, Math.abs(drone.vz) + 6) : 0;
      pose.rotation.z = THREE.MathUtils.clamp(-drone.vx * 0.05, -0.9, 0.9);
      pose.rotation.x = drone.state === 'return' ? -0.35 : 0.35;
    }
    if (arrival < 1) {
      // Each file sweeps in from the sky on its own curve, centre first.
      const delay = Math.abs(drone.column - (WORLD.columns - 1) / 2) * 0.045 + drone.rank * 0.05;
      const left = (1 - THREE.MathUtils.clamp((arrival * 1.5 - delay) / 1.05, 0, 1)) ** 3;
      pose.position.x += Math.sign(x || 1) * left * 26;
      pose.position.y += left * 30;
      pose.position.z -= left * 75;
      pose.rotation.z += Math.sign(x || 1) * left * 2.4;
    }
    const wounded = 1 - drone.hp / droneHp(drone.type);
    const aiming = drone.warning > 0 ? 1.5 + Math.sin(time * 40) * 0.8 : 0;
    const spotted = formation.spotterCountdown >= 0 && marching && drone.column === formation.nextFiringColumn ? 2 : 0;
    const dark = drone.type === 'Splitter' && !wave.arena.splitterGlowVisible;
    const glow = dark ? 0.1 : 0.85 + beat * 1.6 + aiming + spotted + (marching ? 0 : 0.8);
    pose.scale.setScalar((drone.child ? 0.8 : 1) * SIZE);
    this.crowds[drone.type].forEach((crowd, part) => {
      // Parts sort as Bulwark, Plate1..3: plate n is gone after n hits.
      if (part > 0 && ENEMY.bulwark.hp - drone.hp >= part) return;
      crowd.add(pose, drone.flash > 0 ? 0.75 : 0, drone.warded ? 0.35 + drone.ward / ENEMY.wardStrength * 0.65 : 0, wounded * 0.8, glow);
    });
  }
}
