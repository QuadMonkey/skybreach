import * as THREE from 'three';
import { ARENA_RULES, BUNKER, RENDER, WORLD } from '../config';
import type { PickupKind } from '../sim/events';
import type { WaveSim } from '../sim/wave';
import { Crowd, entityMaterial, type Models } from './assets';

const pose = new THREE.Object3D();
const CELLS = BUNKER.columns * BUNKER.rows * WORLD.bunkerXs.length;

/** Far scenery per arena: model, part, position, rotation, scale. Kept outside and below the play field. */
type Scenery = [string, string, [number, number, number], [number, number, number], number];
const SCENERY: Scenery[][] = [
  [['station', 'Station', [-74, -48, -125], [0.5, 0.4, 0.15], 1.25]],
  [
    ['wreck', 'WreckA', [-52, -34, -84], [0.25, 0.7, 0.2], 1.3],
    ['wreck', 'WreckB', [58, -38, -96], [0.3, -0.5, -0.3], 1.5],
    ['wreck', 'WreckC', [38, -24, -44], [0.6, 1.2, 0.4], 0.9],
    ['asteroid', 'RockA', [-40, -24, -36], [1, 0.4, 0], 2.4],
    ['asteroid', 'RockB', [62, -30, -60], [0.4, 1.4, 0], 3.4],
  ],
  [], [], [],
];

/** Bunkers, rocks, buildings, pickups, missiles, far scenery and the title-screen pad. */
export class WorldView {
  readonly group = new THREE.Group();
  private readonly hangar: THREE.Mesh;
  private readonly crowds: Crowd[] = [];
  private readonly cells: Crowd;
  private readonly frames: Crowd;
  private readonly rocks: Crowd[];
  private readonly towers: Crowd;
  private readonly pickups: Record<PickupKind, Crowd>;
  private readonly missiles: Crowd;
  private readonly scenery: THREE.Group[] = [];

  constructor(models: Models) {
    const crowd = (model: string, part: string, capacity: number, still = false): Crowd => {
      const result = new Crowd(models[model]!.parts[part]!, entityMaterial(models[model]!.material, true, still), capacity);
      this.crowds.push(result);
      this.group.add(result.mesh);
      return result;
    };
    this.cells = crowd('barrier', 'Barrier', CELLS, true);
    (this.cells.mesh.material as THREE.MeshStandardMaterial).color.setScalar(2.4); // the baked graphite is too dark for cover the player relies on
    this.frames = crowd('barrier_frame', 'Frame', WORLD.bunkerXs.length);
    this.rocks = ['RockA', 'RockB', 'RockC'].map((part) => crowd('asteroid', part, RENDER.rockPool));
    this.towers = crowd('tower', 'Tower', ARENA_RULES.towerXs.length);
    this.pickups = { shield: crowd('pickup', 'Shield', 6), missile: crowd('pickup', 'Missile', 6), overdrive: crowd('pickup', 'Overdrive', 6) };
    this.missiles = crowd('missile', 'Missile', 8);
    this.hangar = new THREE.Mesh(models.hangar!.parts.Hangar!.geometry, entityMaterial(models.hangar!.material, false));
    this.hangar.receiveShadow = this.hangar.castShadow = true;
    this.hangar.rotation.y = Math.PI; // clutter to the back
    this.group.add(this.hangar);
    for (const items of SCENERY) {
      const set = new THREE.Group();
      for (const [model, part, position, rotation, scale] of items) {
        const mesh = new THREE.Mesh(models[model]!.parts[part]!.geometry.clone().deleteAttribute('uState'), entityMaterial(models[model]!.material, false));
        mesh.position.set(...position);
        mesh.rotation.set(...rotation);
        mesh.scale.setScalar(scale);
        set.add(mesh);
      }
      set.visible = false;
      this.scenery.push(set);
      this.group.add(set);
    }
  }

  setArena(index: number): void { this.scenery.forEach((set, at) => { set.visible = at === index; }); }

  update(wave: WaveSim, alpha: number, time: number, dt: number, title: boolean): void {
    this.hangar.visible = title;
    for (const set of this.scenery) if (set.visible) set.children.forEach((item, index) => { item.rotation.y += dt * (index % 2 ? -0.008 : 0.008); });
    for (const crowd of this.crowds) crowd.begin();
    if (!title) this.fill(wave, alpha, time);
    for (const crowd of this.crowds) crowd.end();
  }

  private fill(wave: WaveSim, alpha: number, time: number): void {
    pose.rotation.set(0, 0, 0);
    pose.scale.setScalar(1);
    for (const x of WORLD.bunkerXs) {
      pose.position.set(x, WORLD.planeY - 0.5, WORLD.bunkerZ);
      this.frames.add(pose);
    }
    for (const cell of wave.bunkers.cells) {
      if (!cell.active) continue;
      pose.position.set(cell.x, WORLD.planeY - 0.5, cell.z);
      pose.scale.setScalar(cell.scale);
      this.cells.add(pose, 0, 0, cell.hp < BUNKER.cellHp ? 0.6 : 0);
    }
    pose.scale.setScalar(1);
    if (wave.arena.arenaIndex === 1) wave.arena.rocks.forEach((rock, index) => {
      if (!rock.active) return;
      pose.position.set(THREE.MathUtils.lerp(rock.previousX, rock.x, alpha), WORLD.planeY, rock.z);
      pose.rotation.set(time * 0.4, time * 0.3 + index * 2, 0);
      this.rocks[index % 3]!.add(pose, 0, 0, 1 - rock.hp / ARENA_RULES.rockHp);
    });
    pose.rotation.set(0, 0, 0);
    if (wave.arena.arenaIndex === 4) for (const tower of wave.arena.towers) {
      if (!tower.active) continue;
      pose.position.set(tower.x, WORLD.planeY - 1.2, tower.z);
      this.towers.add(pose, 0, 0, 0, 0.45);
    }
    for (const pickup of wave.pickups) {
      if (!pickup.active) continue;
      pose.position.set(pickup.x, WORLD.planeY + Math.sin(time * 4) * 0.12, pickup.z);
      pose.rotation.set(0.45, Math.sin(time * 2.4) * 0.7, 0);
      pose.scale.setScalar(1.35);
      this.pickups[pickup.kind].add(pose, 0, 0, 0, 1.2 + Math.sin(time * 8) * 0.4);
    }
    for (const shot of wave.projectiles.items) {
      if (!shot.active || shot.kind !== 'missile') continue;
      pose.position.set(THREE.MathUtils.lerp(shot.previousX, shot.x, alpha), WORLD.planeY, THREE.MathUtils.lerp(shot.previousZ, shot.z, alpha));
      pose.rotation.set(0, Math.atan2(-shot.vx, -shot.vz), 0);
      pose.scale.setScalar(1.6);
      this.missiles.add(pose);
    }
  }
}
